/**
 * THE SYSTEM — Awakening Sequence
 * Audio-reactive star sphere with Solo Leveling aesthetic.
 *
 * Fibonacci sphere + 3D→2D projection + Web Audio API frequency analysis.
 */

// === CONFIG ===
const POINT_COUNT = 500;
const BASE_RADIUS_FACTOR = 0.20;  // fraction of min(width, height)
const FOV = 600;
const ROTATION_BASE_SPEED = 0.0008;
const BREATHING_PERIOD = 4000;  // ms
const BREATHING_AMPLITUDE = 0.06;

// Audio reactivity multipliers
const BASS_RADIUS_MULT = 0.45;
const MIDS_ROTATION_MULT = 4;
const HIGHS_JITTER_MULT = 0.18;
const PRESENCE_BRIGHTNESS_MIN = 0.3;
const PRESENCE_BRIGHTNESS_RANGE = 0.7;

// Smoothing (exponential moving average)
const SMOOTH_FACTOR = 0.18;

// Colors
const COLOR_DIM = { r: 0, g: 80, b: 204 };     // #0050cc
const COLOR_BRIGHT = { r: 77, g: 217, b: 255 };  // #4dd9ff
const CENTER_GLOW_COLOR = 'rgba(0, 120, 255, ';

// === STATE ===
let canvas, ctx;
let points = [];
let audioCtx, analyser, freqData;
let audioConnected = false;
let audioPlaying = false;
let audioEnded = false;
let rotationY = 0;
let startTime = Date.now();
let glowSprite = null;  // pre-rendered glow texture

// Smoothed frequency bands
let smoothBass = 0;
let smoothMids = 0;
let smoothHighs = 0;
let smoothPresence = 0;

// === SPHERE GEOMETRY ===

function generateSpherePoints(count) {
  const pts = [];
  const golden = (1 + Math.sqrt(5)) / 2;
  for (let i = 0; i < count; i++) {
    const theta = (2 * Math.PI * i) / golden;
    const phi = Math.acos(1 - 2 * (i + 0.5) / count);
    pts.push({
      // Unit sphere coordinates
      bx: Math.sin(phi) * Math.cos(theta),
      by: Math.sin(phi) * Math.sin(theta),
      bz: Math.cos(phi),
      // Per-point variation
      baseSize: 1.2 + Math.random() * 1.8,
      phase: Math.random() * Math.PI * 2,
      // Brightness flicker offset
      flickerSpeed: 0.5 + Math.random() * 1.5,
    });
  }
  return pts;
}

// === 3D PROJECTION ===

function rotateY(x, z, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    x: x * cos - z * sin,
    z: x * sin + z * cos,
  };
}

function project(x, y, z, cx, cy) {
  const scale = FOV / (FOV + z);
  return {
    sx: cx + x * scale,
    sy: cy + y * scale,
    scale,
  };
}

// === AUDIO SETUP ===

function setupAudio() {
  const audio = document.getElementById('greeting');
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const source = audioCtx.createMediaElementSource(audio);
  analyser = audioCtx.createAnalyser();

  analyser.fftSize = 256;
  analyser.smoothingTimeConstant = 0.7;

  source.connect(analyser);
  analyser.connect(audioCtx.destination);

  freqData = new Uint8Array(analyser.frequencyBinCount);
  audioConnected = true;

  audio.addEventListener('ended', onAudioEnded);
  audio.addEventListener('play', () => { audioPlaying = true; });
  audio.addEventListener('pause', () => { audioPlaying = false; });
}

function getFrequencyBands() {
  if (!audioConnected || !analyser) return;

  analyser.getByteFrequencyData(freqData);

  // Average bins in each band (0-255 range)
  const bass = avg(freqData, 0, 4);
  const mids = avg(freqData, 4, 13);
  const highs = avg(freqData, 13, 31);
  const presence = avg(freqData, 31, 61);

  // Normalize to 0-1
  const bassNorm = bass / 255;
  const midsNorm = mids / 255;
  const highsNorm = highs / 255;
  const presenceNorm = presence / 255;

  // Exponential smoothing
  smoothBass = smoothBass * (1 - SMOOTH_FACTOR) + bassNorm * SMOOTH_FACTOR;
  smoothMids = smoothMids * (1 - SMOOTH_FACTOR) + midsNorm * SMOOTH_FACTOR;
  smoothHighs = smoothHighs * (1 - SMOOTH_FACTOR) + highsNorm * SMOOTH_FACTOR;
  smoothPresence = smoothPresence * (1 - SMOOTH_FACTOR) + presenceNorm * SMOOTH_FACTOR;
}

function avg(arr, start, end) {
  let sum = 0;
  const count = Math.min(end, arr.length) - start;
  for (let i = start; i < Math.min(end, arr.length); i++) {
    sum += arr[i];
  }
  return count > 0 ? sum / count : 0;
}

// === AUDIO EVENT ===

function onAudioEnded() {
  audioPlaying = false;
  audioEnded = true;

  // Show "SYSTEM ONLINE"
  setTimeout(() => {
    const btn = document.getElementById('init-btn');
    btn.classList.add('hidden');
    const online = document.getElementById('system-online');
    online.classList.add('visible');
  }, 500);

  // Redirect to HUD after delay
  setTimeout(() => {
    document.body.classList.add('fade-out');
    setTimeout(() => {
      window.location.href = 'index.html';
    }, 1500);
  }, 4000);
}

// === RENDER ===

function render() {
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const baseRadius = Math.min(w, h) * BASE_RADIUS_FACTOR;
  const now = Date.now();
  const elapsed = (now - startTime) / 1000;

  // Update frequency bands
  if (audioConnected) {
    getFrequencyBands();
  }

  // Clear
  ctx.clearRect(0, 0, w, h);

  // Center glow (ambient + bass reactive)
  const glowIntensity = audioPlaying
    ? 0.06 + smoothBass * 0.15
    : 0.04 + Math.sin(now / 2000) * 0.02;
  const glowRadius = baseRadius * (audioPlaying ? 1.8 + smoothBass * 0.8 : 1.5);
  const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowRadius);
  gradient.addColorStop(0, CENTER_GLOW_COLOR + glowIntensity + ')');
  gradient.addColorStop(1, CENTER_GLOW_COLOR + '0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, w, h);

  // Breathing
  const breathe = Math.sin(now / BREATHING_PERIOD * Math.PI * 2) * BREATHING_AMPLITUDE;

  // Radius modulation
  const radius = baseRadius * (1 + breathe + (audioPlaying ? smoothBass * BASS_RADIUS_MULT : 0));

  // Rotation speed
  const rotSpeed = ROTATION_BASE_SPEED * (1 + (audioPlaying ? smoothMids * MIDS_ROTATION_MULT : 0));
  rotationY += rotSpeed;

  // Brightness base (ambient vs voice-active)
  const brightnessBase = audioPlaying
    ? PRESENCE_BRIGHTNESS_MIN + smoothPresence * PRESENCE_BRIGHTNESS_RANGE
    : 0.4 + Math.sin(now / 3000) * 0.1;

  // Build projected points array for z-sorting
  const projected = [];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];

    // Per-point displacement from highs
    const jitter = audioPlaying
      ? smoothHighs * Math.sin(p.phase + elapsed * p.flickerSpeed) * HIGHS_JITTER_MULT
      : Math.sin(p.phase + elapsed * 0.3) * 0.02;

    const r = radius * (1 + jitter);

    // World space
    let wx = p.bx * r;
    let wy = p.by * r;
    let wz = p.bz * r;

    // Rotate around Y axis
    const rot = rotateY(wx, wz, rotationY);
    wx = rot.x;
    wz = rot.z;

    // Slight X-axis tilt for visual interest
    const tiltAngle = 0.15;
    const cosT = Math.cos(tiltAngle);
    const sinT = Math.sin(tiltAngle);
    const ry = wy * cosT - wz * sinT;
    const rz = wy * sinT + wz * cosT;
    wy = ry;
    wz = rz;

    // Project
    const proj = project(wx, wy, wz, cx, cy);

    // Color interpolation based on highs + depth
    const colorMix = audioPlaying
      ? Math.min(1, smoothHighs * 2 + proj.scale * 0.3)
      : proj.scale * 0.5;

    projected.push({
      sx: proj.sx,
      sy: proj.sy,
      scale: proj.scale,
      size: p.baseSize * proj.scale,
      colorMix,
      depth: wz,
    });
  }

  // Z-sort: render far points first
  projected.sort((a, b) => a.depth - b.depth);

  // Draw points (no shadowBlur — use pre-rendered glow sprite for performance)
  for (let i = 0; i < projected.length; i++) {
    const p = projected[i];
    const alpha = brightnessBase * p.scale * (0.6 + p.colorMix * 0.4);
    const clampAlpha = Math.min(1, alpha);
    const size = Math.max(0.5, p.size);

    // Lerp color
    const r = Math.round(COLOR_DIM.r + (COLOR_BRIGHT.r - COLOR_DIM.r) * p.colorMix);
    const g = Math.round(COLOR_DIM.g + (COLOR_BRIGHT.g - COLOR_DIM.g) * p.colorMix);
    const b = Math.round(COLOR_DIM.b + (COLOR_BRIGHT.b - COLOR_DIM.b) * p.colorMix);

    // Draw glow sprite behind every 10th point (cheap: just a drawImage)
    if (i % 10 === 0 && p.scale > 0.6 && glowSprite) {
      const glowSize = size * (6 + (audioPlaying ? smoothBass * 8 : 0));
      ctx.globalAlpha = clampAlpha * 0.35;
      ctx.drawImage(glowSprite, p.sx - glowSize / 2, p.sy - glowSize / 2, glowSize, glowSize);
    }

    // Draw point
    ctx.globalAlpha = clampAlpha;
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, size, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.globalAlpha = 1;

  requestAnimationFrame(render);
}

// === GLOW SPRITE (pre-rendered for performance) ===

function createGlowSprite() {
  const size = 64;
  const offscreen = document.createElement('canvas');
  offscreen.width = size;
  offscreen.height = size;
  const octx = offscreen.getContext('2d');
  const half = size / 2;
  const grad = octx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, 'rgba(77, 217, 255, 0.6)');
  grad.addColorStop(0.3, 'rgba(0, 170, 255, 0.2)');
  grad.addColorStop(1, 'rgba(0, 80, 204, 0)');
  octx.fillStyle = grad;
  octx.fillRect(0, 0, size, size);
  return offscreen;
}

// === RESIZE ===

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

// === INIT ===

async function init() {
  canvas = document.getElementById('sphere');
  ctx = canvas.getContext('2d');
  resize();
  window.addEventListener('resize', resize);

  // Pre-render glow sprite (avoids expensive shadowBlur per frame)
  glowSprite = createGlowSprite();

  // Generate sphere points
  points = generateSpherePoints(POINT_COUNT);

  // Load player info
  await loadPlayerInfo();

  // Start ambient render
  requestAnimationFrame(render);

  // Initialize button
  const btn = document.getElementById('init-btn');
  btn.addEventListener('click', () => {
    setupAudio();
    audioCtx.resume().then(() => {
      const audio = document.getElementById('greeting');
      audio.play().catch(err => {
        console.error('Audio play failed:', err);
      });
    });
    btn.classList.add('hidden');

    // Show player info
    const info = document.getElementById('player-info');
    info.classList.add('visible');
  });
}

async function loadPlayerInfo() {
  try {
    const resp = await fetch('player-state.json?t=' + Date.now());
    if (!resp.ok) return;
    const state = await resp.json();
    const p = state.player;
    const info = document.getElementById('player-info');
    info.textContent = `Lv.${p.level} ${p.rank}-RANK ${p.rank_label.toUpperCase()}`;

    // Update subtitle with XP
    const sub = document.getElementById('subtitle');
    sub.textContent = `${p.total_xp.toLocaleString()} XP`;
  } catch (e) {
    // Player info is optional, continue without it
  }
}

document.addEventListener('DOMContentLoaded', init);
