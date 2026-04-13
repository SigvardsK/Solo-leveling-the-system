#!/usr/bin/env python3
"""
The System — Activity Listener
Solo Leveling-inspired player stats engine for knowledge workers.
Scans real activity sources (git commits) and writes player-state.json
for the HUD.

Usage:
    python3 listener.py          # Standard scan
    python3 listener.py --full   # Complete rescan + backfill

Extend this listener with your own scanners — see the EXTEND sections below.
"""

import json
import os
import re
import sys
import fcntl
import subprocess
from datetime import datetime, date, timedelta
from pathlib import Path

# === CONFIGURATION ===

CONFIG_FILE = Path(__file__).parent.parent / "config.json"
OUTPUT_FILE = Path(__file__).parent / "player-state.json"
LOCK_FILE = Path(__file__).parent / ".listener.lock"

# Load config (or defaults)
def load_config():
    defaults = {
        "player_name": "HUNTER",
        "workspace_path": str(Path.home() / "projects"),
        "level_curve_base": 400,
        "level_curve_growth": 35,
        "decay_rate": 0.02,
        "decay_grace_days": 3,
        "decay_floor": 0.2,
        "streak_multiplier_cap": 1.25,
    }
    if CONFIG_FILE.exists():
        with open(CONFIG_FILE) as f:
            user = json.load(f)
        defaults.update(user)
    return defaults

CONFIG = load_config()
WORKSPACE = Path(CONFIG["workspace_path"]).expanduser()


def discover_repos():
    """Auto-discover all git repos under WORKSPACE."""
    if not WORKSPACE.exists():
        return []
    return [d.name for d in WORKSPACE.iterdir()
            if d.is_dir() and (d / ".git").exists()]

REPOS = discover_repos()


# XP values per activity
XP = {
    "commit": 5,
    "commit_feat": 8,
    "commit_fix": 6,
    "commit_docs": 4,
    "commit_merge": 2,
    # === EXTEND: Add your own XP values here ===
    # "task_complete": 5,
    # "document_written": 10,
    "daily_commit": 10,
}

# Rank thresholds — (min_level, max_level, rank_letter, rank_title, rank_color)
RANKS = [
    (0, 5, "E", "Apprentice", "#4d7aaa"),
    (6, 10, "D", "Operative", "#0078ff"),
    (11, 18, "C", "Specialist", "#4db8ff"),
    (19, 28, "B", "Hunter", "#00aaff"),
    (29, 40, "A", "Sovereign", "#a78bfa"),
    (41, 999, "S", "Monarch", "#fbbf24"),
]


# === SCANNERS ===

def scan_git_commits(repos_filter=None):
    """Scan git commits across all repos. Returns list of {date, repo, xp, msg}."""
    events = []
    repos = repos_filter or REPOS
    for repo_name in repos:
        repo_path = WORKSPACE / repo_name
        git_dir = repo_path / ".git"
        if not git_dir.exists():
            continue
        try:
            result = subprocess.run(
                ["git", "log", "--all", "--format=%H|%ai|%s|%P"],
                cwd=repo_path, capture_output=True, text=True, timeout=10
            )
            if result.returncode != 0:
                continue
            for line in result.stdout.strip().split("\n"):
                if not line:
                    continue
                parts = line.split("|", 3)
                if len(parts) < 3:
                    continue
                commit_hash, date_str, msg = parts[0], parts[1], parts[2]
                parents = parts[3] if len(parts) > 3 else ""
                commit_date = date_str[:10]  # YYYY-MM-DD

                # Determine XP based on commit type
                is_merge = " " in parents.strip()  # multiple parents
                msg_lower = msg.lower()
                if is_merge:
                    xp = XP["commit_merge"]
                elif msg_lower.startswith("feat") or msg_lower.startswith("add"):
                    xp = XP["commit_feat"]
                elif msg_lower.startswith("fix"):
                    xp = XP["commit_fix"]
                elif any(msg_lower.startswith(p) for p in ("doc", "refactor", "test", "chore")):
                    xp = XP["commit_docs"]
                else:
                    xp = XP["commit"]

                events.append({
                    "date": commit_date,
                    "repo": repo_name,
                    "xp": xp,
                    "stat": "BUILD",
                    "label": f"{msg[:50]} ({repo_name})",
                    "type": "commit",
                })
        except (subprocess.TimeoutExpired, Exception):
            continue
    return events


# === EXTEND: Add your own scanners here ===
#
# A scanner is a function that returns a list of event dicts:
#
#   def scan_my_source():
#       events = []
#       events.append({
#           "date": "2026-01-15",     # YYYY-MM-DD
#           "xp": 10,                  # XP gained
#           "stat": "BUILD",           # Which stat: BUILD, INTEL, HUSTLE, SIGNAL, VISION
#           "label": "Did something",  # Display label (max ~50 chars)
#           "type": "my_source",       # Event type (for quest tracking)
#       })
#       return events
#
# Then add it to the build_state() function below.


# === CALCULATIONS ===

def calculate_streak(all_dates):
    """Calculate consecutive active days streak from today backwards."""
    if not all_dates:
        return 0, 0

    unique_dates = sorted(set(all_dates), reverse=True)
    today = date.today()

    # Find streak starting from today or yesterday
    streak = 0
    check_date = today
    # Allow for today not having activity yet (check yesterday too)
    if unique_dates and unique_dates[0] == today.isoformat():
        pass
    elif unique_dates and unique_dates[0] == (today - timedelta(days=1)).isoformat():
        check_date = today - timedelta(days=1)
    else:
        # No recent activity
        return 0, _longest_streak(unique_dates)

    for d in unique_dates:
        if d == check_date.isoformat():
            streak += 1
            check_date -= timedelta(days=1)
        elif d < check_date.isoformat():
            break

    longest = max(streak, _longest_streak(unique_dates))
    return streak, longest


def _longest_streak(sorted_dates_desc):
    """Find the longest consecutive-day streak in sorted date list."""
    if not sorted_dates_desc:
        return 0
    dates_asc = sorted(sorted_dates_desc)
    best = 1
    current = 1
    for i in range(1, len(dates_asc)):
        prev = date.fromisoformat(dates_asc[i - 1])
        curr = date.fromisoformat(dates_asc[i])
        if (curr - prev).days == 1:
            current += 1
            best = max(best, current)
        elif (curr - prev).days > 1:
            current = 1
    return best


def calculate_level(total_xp):
    """Calculate level from total XP.
    Curve: XP per level = base + growth * level.
    Default: 400 + 35*level. D-Rank (6-10) at ~2.5K-6K XP."""
    base = CONFIG["level_curve_base"]
    growth = CONFIG["level_curve_growth"]
    level = 0
    cumulative = 0
    while True:
        next_level = level + 1
        xp_needed = base + growth * next_level
        if cumulative + xp_needed > total_xp:
            xp_into_level = total_xp - cumulative
            return {
                "level": level,
                "xp_to_next_level": xp_needed - xp_into_level,
                "xp_for_current_level": xp_needed,
                "xp_progress_pct": round((xp_into_level / xp_needed) * 100, 1) if xp_needed > 0 else 0,
            }
        cumulative += xp_needed
        level = next_level
        if level > 200:
            return {"level": level, "xp_to_next_level": 0, "xp_for_current_level": 0, "xp_progress_pct": 100}


def get_rank(level):
    """Get rank info for a given level."""
    for low, high, rank, label, color in RANKS:
        if low <= level <= high:
            return {"rank": rank, "rank_label": label, "rank_color": color}
    return {"rank": "S", "rank_label": "Monarch", "rank_color": "#fbbf24"}


def apply_decay(raw_value, last_activity_date, peak_value=100):
    """Apply stat decay after grace period. Default: 2%/day after 3 days. Floor at 20% of peak."""
    if not last_activity_date:
        return raw_value
    try:
        last = date.fromisoformat(last_activity_date)
    except ValueError:
        return raw_value
    grace = CONFIG["decay_grace_days"]
    rate = CONFIG["decay_rate"]
    floor_pct = CONFIG["decay_floor"]
    days_idle = (date.today() - last).days
    if days_idle <= grace:
        return raw_value
    decayed = raw_value * ((1 - rate) ** (days_idle - grace))
    floor = peak_value * floor_pct
    return max(floor, decayed)


def normalize_stat(raw_xp, cap):
    """Normalize raw XP to 0-100 scale."""
    return min(100, round((raw_xp / cap) * 100, 1)) if cap > 0 else 0


def check_daily_quests(events_today):
    """Check daily quest completion against today's activities."""
    types_today = {e["type"] for e in events_today}

    quests = [
        {
            "id": "commit",
            "label": "Ship code (any repo)",
            "xp": XP["daily_commit"],
            "stat": "BUILD",
            "completed": "commit" in types_today,
        },
        # === EXTEND: Add your own daily quests here ===
        # {
        #     "id": "review",
        #     "label": "Review a document",
        #     "xp": 15,
        #     "stat": "INTEL",
        #     "completed": "document_review" in types_today,
        # },
    ]
    return quests


def check_weekly_quests(events_this_week):
    """Check weekly quest completion."""
    types_this_week = [e["type"] for e in events_this_week]

    commit_days = len(set(e["date"] for e in events_this_week if e["type"] == "commit"))

    quests = [
        {
            "id": "commit_5_days",
            "label": "Commit on 5 different days",
            "xp": 50,
            "stat": "BUILD",
            "completed": commit_days >= 5,
            "progress": f"{min(commit_days, 5)}/5",
        },
        # === EXTEND: Add your own weekly quests here ===
    ]
    return quests


# === MAIN ENGINE ===

def build_state():
    """Aggregate all activity sources and build player state."""
    all_events = []

    # Core scanner: git commits
    all_events.extend(scan_git_commits())

    # === EXTEND: Add your scanner calls here ===
    # all_events.extend(scan_my_source())

    # Group events by stat
    stat_xp = {"BUILD": 0, "INTEL": 0, "HUSTLE": 0, "SIGNAL": 0, "VISION": 0}
    stat_last_activity = {"BUILD": None, "INTEL": None, "HUSTLE": None, "SIGNAL": None, "VISION": None}

    today_str = date.today().isoformat()
    week_start = (date.today() - timedelta(days=date.today().weekday())).isoformat()

    events_today = []
    events_this_week = []
    all_dates = []

    for event in all_events:
        stat = event.get("stat", "BUILD")
        xp = event.get("xp", 0)
        event_date = event.get("date", "2026-01-01")

        if stat in stat_xp:
            stat_xp[stat] += xp

        # Track last activity per stat
        if stat in stat_last_activity:
            if stat_last_activity[stat] is None or event_date > stat_last_activity[stat]:
                stat_last_activity[stat] = event_date

        # Collect dates for streak
        all_dates.append(event_date)

        # Today's events
        if event_date == today_str:
            events_today.append(event)

        # This week's events
        if event_date >= week_start:
            events_this_week.append(event)

    # Add daily quest bonus XP
    daily_quests = check_daily_quests(events_today)
    daily_bonus_xp = sum(q["xp"] for q in daily_quests if q["completed"])

    # Streak
    current_streak, longest_streak = calculate_streak(all_dates)
    streak_cap = CONFIG["streak_multiplier_cap"]
    streak_multiplier = min(streak_cap, 1 + (current_streak * 0.01))

    # Total XP with streak multiplier
    base_xp = sum(stat_xp.values()) + daily_bonus_xp
    total_xp = int(base_xp * streak_multiplier)

    # Level & rank
    level_info = calculate_level(total_xp)
    rank_info = get_rank(level_info["level"])

    # Stat caps — calibrated so current activity produces values in 40-80 range
    stat_caps = {
        "BUILD": max(stat_xp["BUILD"] * 1.4, 5000),
        "INTEL": max(stat_xp["INTEL"] * 1.6, 2000),
        "HUSTLE": max(stat_xp["HUSTLE"] * 1.5, 1500),
        "SIGNAL": max(stat_xp["SIGNAL"] * 1.8, 1000),
        "VISION": max(stat_xp["VISION"] * 1.4, 2000),
    }

    # Build stats with decay
    stats = {}
    for stat_name in ["BUILD", "INTEL", "HUSTLE", "SIGNAL", "VISION"]:
        raw = normalize_stat(stat_xp[stat_name], stat_caps[stat_name])
        last_act = stat_last_activity[stat_name]
        days_idle = (date.today() - date.fromisoformat(last_act)).days if last_act else 30
        value = apply_decay(raw, last_act, 100)

        stat_entry = {
            "value": round(value, 1),
            "max": 100,
            "raw_xp": stat_xp[stat_name],
            "last_activity": last_act or "never",
            "decay_days": days_idle,
        }
        stats[stat_name] = stat_entry

    # STREAK stat is special — based on streak value
    streak_value = min(100, (current_streak / 30) * 100)
    stats["STREAK"] = {
        "value": round(streak_value, 1),
        "max": 100,
        "raw_xp": 0,
        "last_activity": today_str if current_streak > 0 else stat_last_activity.get("BUILD", "never"),
        "decay_days": 0 if current_streak > 0 else 1,
        "current_streak": current_streak,
        "longest_streak": longest_streak,
    }

    # Recent gains — diversified: most recent event per stat, then fill remaining slots
    recent_by_stat = {}
    sorted_events = sorted(all_events, key=lambda e: e.get("date", ""), reverse=True)
    for e in sorted_events:
        stat = e.get("stat", "BUILD")
        if stat not in recent_by_stat:
            recent_by_stat[stat] = e
    # Start with one per stat (diversified), then fill to 10 with remaining recent
    diverse = list(recent_by_stat.values())
    seen = {id(e) for e in diverse}
    for e in sorted_events:
        if len(diverse) >= 10:
            break
        if id(e) not in seen:
            diverse.append(e)
            seen.add(id(e))
    recent_gains = [
        {"xp": e["xp"], "stat": e["stat"], "label": e.get("label", ""), "timestamp": e.get("date", "")}
        for e in sorted(diverse, key=lambda e: e.get("date", ""), reverse=True)
    ]

    # Weekly quests
    weekly_quests = check_weekly_quests(events_this_week)

    # Streak bonus
    streak_tiers = [(3, 25), (7, 100), (14, 150), (30, 300)]
    next_tier = None
    for days, bonus in streak_tiers:
        if current_streak < days:
            next_tier = {"days": days, "bonus": bonus}
            break

    # Activity counts
    type_counts = {}
    for e in all_events:
        t = e["type"]
        type_counts[t] = type_counts.get(t, 0) + 1

    state = {
        "version": 1,
        "last_updated": datetime.now().astimezone().isoformat(),
        "player": {
            "name": CONFIG["player_name"],
            "level": level_info["level"],
            "rank": rank_info["rank"],
            "rank_label": rank_info["rank_label"],
            "rank_color": rank_info["rank_color"],
            "total_xp": total_xp,
            "xp_to_next_level": level_info["xp_to_next_level"],
            "xp_for_current_level": level_info["xp_for_current_level"],
            "xp_progress_pct": level_info["xp_progress_pct"],
        },
        "stats": stats,
        "streak": {
            "current": current_streak,
            "longest": longest_streak,
            "multiplier": round(streak_multiplier, 2),
        },
        "recent_gains": recent_gains,
        "quests": {
            "daily": daily_quests,
            "weekly": weekly_quests,
        },
        "daily_bonus": {
            "available": daily_bonus_xp > 0,
            "earned_xp": daily_bonus_xp,
            "streak_bonus_xp": next_tier["bonus"] if next_tier else 0,
            "streak_days_until_next": (next_tier["days"] - current_streak) if next_tier else 0,
            "next_tier_label": f"{next_tier['days']}-day: +{next_tier['bonus']} XP" if next_tier else "MAX STREAK",
        },
        "activity_counts": {
            "total_commits": type_counts.get("commit", 0),
            # === EXTEND: Add your own activity counts here ===
        },
    }

    return state


def write_state_atomic(state):
    """Write player-state.json atomically with file lock."""
    tmp_file = OUTPUT_FILE.with_suffix(".tmp")
    lock_fd = None

    try:
        # Acquire lock
        lock_fd = open(LOCK_FILE, "w")
        fcntl.flock(lock_fd.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)

        # Write to temp, rename
        tmp_file.write_text(json.dumps(state, indent=2))
        os.rename(tmp_file, OUTPUT_FILE)

    except BlockingIOError:
        # Another instance is running — skip silently
        if tmp_file.exists():
            tmp_file.unlink()
    finally:
        if lock_fd:
            fcntl.flock(lock_fd.fileno(), fcntl.LOCK_UN)
            lock_fd.close()


def emit_session_message(state):
    """Output a summary line. Useful as a hook or cron feedback message."""
    player = state["player"]
    streak = state["streak"]
    today_xp = sum(g["xp"] for g in state["recent_gains"]
                   if g["timestamp"] == date.today().isoformat())
    daily_done = sum(1 for q in state["quests"]["daily"] if q["completed"])
    daily_total = len(state["quests"]["daily"])

    msg = (
        f"[System] +{today_xp} XP today. "
        f"Level {player['level']} ({player['rank']}-Rank {player['rank_label']}). "
        f"Streak: {streak['current']}d. "
        f"Quests: {daily_done}/{daily_total}."
    )
    print(msg)


def main():
    state = build_state()
    write_state_atomic(state)
    emit_session_message(state)


if __name__ == "__main__":
    main()
