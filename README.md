# THE SYSTEM

> *"You have been chosen as a Player."*

A Solo Leveling-inspired gamification system that tracks your real work activity as RPG player stats. Built for knowledge workers who operate in structured systems — git repos, task trackers, decision logs, research workflows.

Your daily work becomes XP. XP becomes levels. Levels become ranks. **Arise.**

![THE SYSTEM — Player Stats HUD](screenshots/hud.png)

## Features

- **6 Stats** — BUILD (execution), INTEL (research), HUSTLE (delivery), SIGNAL (awareness), VISION (judgment), STREAK (consistency)
- **XP from real activity** — Git commits are scanned automatically. Extensible to any structured data source.
- **Rank progression** — E-Rank Apprentice through S-Rank Monarch, with level-based advancement
- **Stat decay** — Stop working, stats decay. Grace period + configurable rate. Use it or lose it.
- **Streak system** — Consecutive active days drive an XP multiplier (up to x1.25)
- **Daily & weekly quests** — Concrete goals with bonus XP rewards
- **Awakening sequence** — A 3D audio-reactive star sphere boot animation (Canvas 2D + Web Audio API)
- **Dark sci-fi aesthetic** — Scanlines, particle effects, chrome corner brackets, animated stat bars
- **Zero dependencies** — Pure Python listener + vanilla HTML/CSS/JS. No frameworks. No build step.

![Awakening Sequence](screenshots/awakening.png)

## Quick Start

```bash
# Clone
git clone https://github.com/SigvardsK/Solo-leveling-the-system.git
cd Solo-leveling-the-system

# Configure
cp config.json config.json  # Edit: set your player_name and workspace_path
# Point workspace_path to the directory containing your git repos

# Run the listener
python3 player-stats/listener.py

# Open the HUD
# Option 1: Open player-stats/index.html directly in your browser
# Option 2: Use a local server for auto-refresh:
python3 -m http.server 8080 -d player-stats
# Then open http://localhost:8080
```

## How It Works

```
                    config.json
                        |
  [Git Repos] --> [listener.py] --> player-state.json --> [index.html]
                        |                                      |
               Scans activity,                          Reads JSON,
               calculates XP,                           renders HUD
               applies decay                            with animations
```

1. **`listener.py`** scans your git repos, calculates XP per commit (feat/fix/docs get different values), applies streak multipliers and stat decay, then writes `player-state.json`
2. **`index.html` + `main.js`** reads that JSON and renders the HUD with animated stat bars, count-up effects, quest tracking, and particle effects
3. **`awakening.html`** is a standalone boot animation — a 3D star sphere that reacts to audio frequency data via the Web Audio API

Run the listener on a schedule (cron, shell hook, or manually) and keep the HUD open in a browser tab.

## Configuration

Edit `config.json`:

| Key | Default | Description |
|-----|---------|-------------|
| `player_name` | `"HUNTER"` | Your player name (displayed in the HUD) |
| `workspace_path` | `"~/projects"` | Directory containing your git repos |
| `level_curve_base` | `400` | Base XP needed per level |
| `level_curve_growth` | `35` | Additional XP per level (curve steepness) |
| `decay_rate` | `0.02` | Daily stat decay rate after grace period (2%) |
| `decay_grace_days` | `3` | Days of inactivity before decay begins |
| `decay_floor` | `0.2` | Minimum stat value as fraction of peak (20%) |
| `streak_multiplier_cap` | `1.25` | Maximum XP multiplier from streaks |

## Extending

The listener is designed to be extended. Search for `=== EXTEND` comments in `listener.py` to find all extension points.

### Adding a Custom Scanner

```python
def scan_my_source():
    """Example: scan a task tracker file for completed items."""
    events = []
    # Your logic here — read files, call APIs, parse logs
    events.append({
        "date": "2026-01-15",     # YYYY-MM-DD
        "xp": 10,                  # XP gained
        "stat": "HUSTLE",          # Which stat: BUILD, INTEL, HUSTLE, SIGNAL, VISION
        "label": "Completed task", # Display label (max ~50 chars)
        "type": "task_complete",   # Event type (used for quest tracking)
    })
    return events
```

Then add it to `build_state()`:
```python
all_events.extend(scan_my_source())
```

### Ideas for Custom Scanners

- **Task completion** — Parse TODO.md, Notion exports, or project management tool exports
- **Document writing** — Count new `.md` or `.doc` files created
- **Research logging** — Track bookmarks saved, articles annotated, notes taken
- **Meeting attendance** — Parse calendar exports for completed meetings
- **Learning** — Track courses completed, books read, certifications earned
- **Code review** — Parse PR review activity from GitHub API

### Adding Custom Quests

In `check_daily_quests()` and `check_weekly_quests()`, add entries to the quest list:

```python
{
    "id": "review",
    "label": "Review a document",
    "xp": 15,
    "stat": "INTEL",
    "completed": "document_review" in types_today,
}
```

## Rank System

| Level | Rank | Title |
|-------|------|-------|
| 1-5 | E | Apprentice |
| 6-10 | D | Operative |
| 11-18 | C | Specialist |
| 19-28 | B | Hunter |
| 29-40 | A | Sovereign |
| 41+ | S | Monarch |

## Awakening Sequence

Open `player-stats/awakening.html` for the boot animation — a 3D star sphere rendered on Canvas 2D that reacts to audio frequency data via the Web Audio API. Works standalone. Connect your own audio source or click to start with the built-in analyzer.

## Automation

### Cron (run every hour)
```bash
0 * * * * cd /path/to/Solo-leveling-the-system && python3 player-stats/listener.py
```

### Git hook (post-commit)
```bash
# In any repo's .git/hooks/post-commit:
#!/bin/sh
python3 /path/to/Solo-leveling-the-system/player-stats/listener.py &
```

### Shell alias
```bash
# In .bashrc / .zshrc:
alias arise="python3 /path/to/Solo-leveling-the-system/player-stats/listener.py && echo '[System] Stats updated.'"
```

## Advanced: Voice Greetings

The HUD can be paired with a text-to-speech greeting that reads your stats aloud on session start — like the System awakening its Player. This isn't included in the base repo, but here's the pattern:

1. Generate a greeting script from `player-state.json` (e.g., "Good morning, Hunter. Level 8. Streak: 12 days.")
2. Use any TTS engine (edge-tts, Google Cloud TTS, ElevenLabs, etc.) to produce an MP3
3. Play it alongside `awakening.html` for the full experience

## Credits

- Inspired by [Solo Leveling](https://en.wikipedia.org/wiki/Solo_Leveling) by Chugong
- Fonts: [Orbitron](https://fonts.google.com/specimen/Orbitron) + [Share Tech Mono](https://fonts.google.com/specimen/Share+Tech+Mono) (Google Fonts, loaded via CSS)
- License: MIT — do whatever you want with it

---

*"I alone level up."*
