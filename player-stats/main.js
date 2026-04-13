/**
 * THE SYSTEM — Player Stats HUD
 * Reads player-state.json and renders the Solo Leveling-inspired dashboard.
 */

const STAT_LABELS = {
  BUILD: 'Build',
  INTEL: 'Intelligence',
  HUSTLE: 'Productivity',
  SIGNAL: 'Signal',
  VISION: 'Focus',
  STREAK: 'Organization',
};

const STAT_TOOLTIPS = {
  BUILD: 'Execution power. Grows from git commits and shipping work across all repos.',
  INTEL: 'Pattern recognition. Grows from research, analysis, and learning activities.',
  HUSTLE: 'Outcome delivery. Grows from completing tasks and driving results.',
  SIGNAL: 'Environmental awareness. Grows from tracking themes and graduating ideas to active work.',
  VISION: 'Strategic judgment. Grows from writing decision records, learning records, and structured reasoning.',
  STREAK: 'Consistency. Tracks consecutive active days across all sources. Drives the XP multiplier (up to x1.25 at 25+ days).',
};

const STAT_ORDER = ['BUILD', 'INTEL', 'HUSTLE', 'SIGNAL', 'VISION', 'STREAK'];

let isFirstLoad = true;

// === FETCH & POLL ===

async function fetchState() {
  try {
    const resp = await fetch('player-state.json?t=' + Date.now());
    if (!resp.ok) throw new Error('Failed to load');
    return await resp.json();
  } catch (e) {
    console.error('Failed to fetch player state:', e);
    return null;
  }
}

async function update() {
  const state = await fetchState();
  if (!state) return;

  renderProfile(state.player, state.activity_counts, state.streak);
  renderStats(state.stats);
  renderRecentGains(state.recent_gains);
  renderQuests(state.quests);
  renderDailyBonus(state.daily_bonus, state.streak);
  renderLastSync(state.last_updated);

  isFirstLoad = false;
}

// === PROFILE ===

function renderProfile(player, counts, streak) {
  document.getElementById('player-name').textContent = player.name.toUpperCase();
  document.getElementById('level-badge').textContent = `Lv. ${player.level}`;

  const rankBadge = document.getElementById('rank-badge');
  rankBadge.textContent = `${player.rank}-RANK ${player.rank_label}`;
  rankBadge.style.color = player.rank_color;
  rankBadge.style.borderColor = player.rank_color;

  // XP bar
  const totalXp = player.xp_for_current_level - player.xp_to_next_level;
  document.getElementById('xp-current').textContent = `${totalXp} XP`;
  document.getElementById('xp-next').textContent = `/ ${player.xp_for_current_level} XP`;

  const fill = document.getElementById('xp-bar-fill');
  requestAnimationFrame(() => {
    fill.style.width = player.xp_progress_pct + '%';
  });

  // Activity counters
  const statsEl = document.getElementById('profile-stats');
  const items = [
    { icon: '\u25B2', label: 'Total XP', value: player.total_xp.toLocaleString() },
    { icon: '\u25A0', label: 'Commits', value: counts.total_commits },
    { icon: '\u25A0', label: 'Streak', value: `${streak.current}d (best: ${streak.longest}d)` },
    { icon: '\u25A0', label: 'Multiplier', value: `x${streak.multiplier}` },
  ];

  statsEl.innerHTML = items.map(item => `
    <div class="profile-stat-row">
      <span class="bullet">${item.icon}</span>
      <span>${item.label}:</span>
      <span class="value">${item.value}</span>
    </div>
  `).join('');
}

// === STATS ===

function renderStats(stats) {
  const grid = document.getElementById('stats-grid');

  // Only build DOM on first load
  if (isFirstLoad) {
    grid.innerHTML = STAT_ORDER.map(key => {
      const stat = stats[key];
      if (!stat) return '';
      return `
        <div class="stat-row" id="stat-${key}">
          <div class="stat-header">
            <span class="stat-label" data-tooltip="${STAT_TOOLTIPS[key] || ''}">${STAT_LABELS[key] || key}</span>
            <span class="stat-value" data-target="${Math.round(stat.value)}">0</span>
          </div>
          <div class="stat-track">
            <div class="stat-fill-clip" data-value="${stat.value}" style="width: 0%">
              <div class="stat-fill-gradient"></div>
            </div>
          </div>
          ${stat.decay_days > 3
            ? `<div class="stat-decay warning">DECAY: ${stat.decay_days - 3}d idle</div>`
            : stat.decay_days > 0
              ? `<div class="stat-decay">${stat.decay_days}d since last activity</div>`
              : ''
          }
        </div>
      `;
    }).join('');

    // Animate bars and counters
    requestAnimationFrame(() => {
      setTimeout(() => {
        grid.querySelectorAll('.stat-fill-clip').forEach(el => {
          const pct = parseFloat(el.dataset.value) || 1;
          el.style.width = pct + '%';
          // Stretch gradient so full range always maps to 0-100%
          const grad = el.querySelector('.stat-fill-gradient');
          if (grad) {
            grad.style.setProperty('--gradient-width', (100 / pct * 100) + '%');
          }
        });
        grid.querySelectorAll('.stat-value').forEach(el => {
          animateCountUp(el, parseInt(el.dataset.target) || 0, 1200);
        });
      }, 100);
    });
  } else {
    // Update existing values
    STAT_ORDER.forEach(key => {
      const stat = stats[key];
      if (!stat) return;
      const row = document.getElementById(`stat-${key}`);
      if (!row) return;

      const fill = row.querySelector('.stat-fill-clip');
      const value = row.querySelector('.stat-value');
      const pct = stat.value || 1;
      fill.style.width = pct + '%';
      const grad = fill.querySelector('.stat-fill-gradient');
      if (grad) {
        grad.style.setProperty('--gradient-width', (100 / pct * 100) + '%');
      }
      value.textContent = Math.round(stat.value);

      // Update decay label
      let decayEl = row.querySelector('.stat-decay');
      if (stat.decay_days > 3) {
        if (!decayEl) {
          decayEl = document.createElement('div');
          row.appendChild(decayEl);
        }
        decayEl.className = 'stat-decay warning';
        decayEl.textContent = `DECAY: ${stat.decay_days - 3}d idle`;
      } else if (stat.decay_days > 0) {
        if (!decayEl) {
          decayEl = document.createElement('div');
          row.appendChild(decayEl);
        }
        decayEl.className = 'stat-decay';
        decayEl.textContent = `${stat.decay_days}d since last activity`;
      } else if (decayEl) {
        decayEl.remove();
      }
    });
  }
}

// === COUNT-UP ANIMATION ===

function animateCountUp(element, target, duration) {
  const start = performance.now();
  const from = 0;

  function tick(now) {
    const elapsed = now - start;
    const progress = Math.min(elapsed / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
    const current = Math.round(from + (target - from) * eased);
    element.textContent = current;
    if (progress < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

// === RECENT GAINS ===

function renderRecentGains(gains) {
  const el = document.getElementById('recent-gains');
  if (!gains || gains.length === 0) {
    el.innerHTML = '<div class="gain-row"><span class="gain-label">No recent activity</span></div>';
    return;
  }
  el.innerHTML = gains.slice(0, 6).map(g => `
    <div class="gain-row">
      <span class="gain-xp">+ ${g.xp} XP</span>
      <span class="gain-label">${truncate(g.label, 30)}</span>
      <span class="gain-stat">${STAT_LABELS[g.stat] || g.stat}</span>
    </div>
  `).join('');
}

// === QUESTS ===

function renderQuests(quests) {
  const el = document.getElementById('quests-panel');
  let html = '';

  // Daily
  html += '<div class="quest-section-label">DAILY</div>';
  html += (quests.daily || []).map(q => questRow(q)).join('');

  // Weekly
  html += '<div class="quest-section-label">WEEKLY</div>';
  html += (quests.weekly || []).map(q => questRow(q)).join('');

  el.innerHTML = html;
}

function questRow(q) {
  const done = q.completed;
  return `
    <div class="quest-row">
      <span class="quest-bullet ${done ? 'completed' : ''}"></span>
      <span class="quest-label ${done ? 'completed' : ''}">${q.label}</span>
      ${q.progress ? `<span class="quest-progress">${q.progress}</span>` : ''}
      <span class="quest-xp">${done ? '\u2713' : `+${q.xp}`}</span>
    </div>
  `;
}

// === DAILY BONUS ===

function renderDailyBonus(bonus, streak) {
  const el = document.getElementById('daily-bonus');
  let html = '';

  if (bonus.earned_xp > 0) {
    html += `
      <div class="bonus-row">
        <span class="bonus-value">+ ${bonus.earned_xp} XP</span>
        <span class="bonus-label">Daily Quest Bonus</span>
      </div>
    `;
  }

  if (streak.current > 0) {
    html += `
      <div class="bonus-row">
        <span class="bonus-value">x${streak.multiplier}</span>
        <span class="bonus-label">Streak Multiplier (${streak.current}d)</span>
      </div>
    `;
  }

  html += `
    <div class="streak-info">
      Next tier: <span class="highlight">${bonus.next_tier_label}</span>
      <br>
      ${bonus.streak_days_until_next > 0
        ? `${bonus.streak_days_until_next} days to go`
        : 'MAX STREAK ACHIEVED'
      }
    </div>
  `;

  el.innerHTML = html;
}

// === LAST SYNC ===

function renderLastSync(timestamp) {
  if (!timestamp) return;
  const dt = new Date(timestamp);
  document.getElementById('last-sync').textContent =
    dt.toLocaleString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }) +
    ' ' + dt.toLocaleDateString('en-GB');
}

// === PARTICLES ===

function initParticles() {
  const container = document.getElementById('particles');
  const count = 16;
  for (let i = 0; i < count; i++) {
    const p = document.createElement('div');
    p.className = 'particle';
    p.style.setProperty('--x', Math.random() * 100 + '%');
    p.style.setProperty('--size', (2 + Math.random() * 2) + 'px');
    p.style.setProperty('--opacity', (0.3 + Math.random() * 0.4).toFixed(2));
    p.style.setProperty('--duration', (8 + Math.random() * 8) + 's');
    p.style.setProperty('--delay', (Math.random() * 8) + 's');
    p.style.setProperty('--drift', (Math.random() * 40 - 20) + 'px');
    container.appendChild(p);
  }
}

// === UTILS ===

function truncate(str, len) {
  if (!str) return '';
  return str.length > len ? str.slice(0, len) + '\u2026' : str;
}

// === INIT ===

initParticles();
update();
setInterval(update, 60000); // Poll every 60s
