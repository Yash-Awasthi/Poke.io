import { COLORS } from '../tokens.js';

const TRAIL = Object.freeze({
  samples: 6,
  life: 0.18,
  speed: 300,
  moveWindow: 0.16,
  moveDistance: 90,
  minStep: 2,
  pruneAfter: 2,
  maxRows: 48,
  maxBudget: 32,
  minBudget: 8,
  slowFrameMs: 16,
  slowRun: 5,
  goodRun: 120,
  frameAlpha: 0.15,
  cullPad: 240,
  alpha: 0.35,
  reducedAlpha: 0.28,
  headWidth: 0.42,
  tailWidth: 0.12,
  headMin: 2,
  tailMin: 1,
  coreScale: 1.5,
});

const S = { hist: new Map(), lastNow: 0, frameMs: 0, budget: 32, seenT: -1 };
const seen = new Map();
let timingStarted = false;
let badFrames = 0;
let goodFrames = 0;

function resetState() {
  S.hist.clear();
  S.lastNow = 0;
  S.frameMs = 0;
  S.budget = TRAIL.maxBudget;
  S.seenT = -1;
  seen.clear();
  timingStarted = false;
  badFrames = 0;
  goodFrames = 0;
}

function updateBudget() {
  if (S.frameMs > TRAIL.slowFrameMs) {
    badFrames += 1;
    goodFrames = 0;
    if (badFrames >= TRAIL.slowRun) {
      S.budget = Math.max(TRAIL.minBudget, Math.floor(S.budget / 2));
      badFrames = 0;
    }
    return;
  }
  badFrames = 0;
  if (S.budget >= TRAIL.maxBudget) {
    goodFrames = 0;
    return;
  }
  goodFrames += 1;
  if (goodFrames >= TRAIL.goodRun) {
    S.budget = Math.min(TRAIL.maxBudget, S.budget * 2);
    goodFrames = 0;
  }
}

function trackFrame(nowMs) {
  if (!Number.isFinite(nowMs)) return;
  if (timingStarted) {
    const delta = nowMs - S.lastNow;
    if (Number.isFinite(delta) && delta >= 0) {
      if (S.frameMs > 0) S.frameMs += (delta - S.frameMs) * TRAIL.frameAlpha;
      else S.frameMs = delta;
      updateBudget();
    }
  }
  S.lastNow = nowMs;
  timingStarted = true;
}

function capHistory() {
  while (S.hist.size > TRAIL.maxRows) {
    let oldestId = null;
    let oldestAt = Infinity;
    for (const id of S.hist.keys()) {
      const at = seen.get(id);
      const stamp = Number.isFinite(at) ? at : -Infinity;
      if (oldestId === null || stamp < oldestAt) {
        oldestId = id;
        oldestAt = stamp;
      }
    }
    if (oldestId === null) return;
    S.hist.delete(oldestId);
    seen.delete(oldestId);
  }
}

function pruneHistory(present, nowSec) {
  for (const [id] of S.hist) {
    if (present.has(id)) continue;
    const at = seen.get(id);
    const stamp = Number.isFinite(at) ? at : -Infinity;
    if (nowSec - stamp > TRAIL.pruneAfter) {
      S.hist.delete(id);
      seen.delete(id);
    }
  }
  capHistory();
}

function recordSample(p, nowSec) {
  const stored = S.hist.get(p.id);
  const hist = Array.isArray(stored) ? stored : null;
  const newest = hist && hist.length ? hist[hist.length - 1] : null;
  let speed = 0;
  let dist = Infinity;
  if (newest) {
    dist = Math.hypot(p.x - newest.x, p.y - newest.y);
    const dt = Math.max(0.001, nowSec - newest.t);
    speed = dist / dt;
  }
  const hot = p.rl === 1 || speed >= TRAIL.speed;
  if (newest && dist < TRAIL.minStep) {
    S.hist.set(p.id, hist);
    return hot;
  }
  const next = hist ? hist.slice() : [];
  next.push({ x: p.x, y: p.y, t: nowSec });
  while (next.length > TRAIL.samples) next.shift();
  S.hist.set(p.id, next);
  return hot;
}

function onSnapshot(state, f) {
  if (!state || !state.snap || !Array.isArray(state.snap.p)) {
    resetState();
    return;
  }
  const snap = state.snap;
  const nowMs = Number.isFinite(state.now) ? state.now : 0;
  const nowSec = nowMs / 1000;
  const worldT = Number.isFinite(snap.t) ? snap.t : 0;
  if (worldT < S.seenT) resetState();
  S.seenT = worldT;
  trackFrame(nowMs);
  const present = new Set();
  for (const p of snap.p) {
    if (!p || p.id == null) continue;
    present.add(p.id);
    if (seen.has(p.id)) seen.set(p.id, nowSec);
  }
  pruneHistory(present, nowSec);
  for (const p of snap.p) {
    if (!p || p.id == null || p.d) continue;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    seen.set(p.id, nowSec);
    recordSample(p, nowSec);
    capHistory();
  }
}

function validPoint(sample) {
  return (
    sample &&
    Number.isFinite(sample.x) &&
    Number.isFinite(sample.y) &&
    Number.isFinite(sample.t)
  );
}

function hasRecentFastSegment(hist, nowSec) {
  const last = hist.length - 1;
  for (let i = last; i > 0; i--) {
    const newer = hist[i];
    const older = hist[i - 1];
    if (!validPoint(newer) || !validPoint(older)) continue;
    const age = nowSec - newer.t;
    if (!Number.isFinite(age) || age > TRAIL.life) break;
    const dt = Math.max(0.001, newer.t - older.t);
    const speed = Math.hypot(newer.x - older.x, newer.y - older.y) / dt;
    if (speed >= TRAIL.speed) return true;
  }
  return false;
}

function hasFastRecentMove(hist, nowSec) {
  const last = hist.length - 1;
  const newest = hist[last];
  if (!validPoint(newest)) return false;
  const headAge = nowSec - newest.t;
  if (!Number.isFinite(headAge) || headAge > TRAIL.moveWindow) return false;
  let moved = 0;
  let prev = newest;
  for (let i = last - 1; i >= 0; i--) {
    const older = hist[i];
    if (!validPoint(older)) break;
    if (nowSec - older.t > TRAIL.moveWindow) break;
    moved += Math.hypot(prev.x - older.x, prev.y - older.y);
    if (moved >= TRAIL.moveDistance) return true;
    prev = older;
  }
  return false;
}

function isDashHot(p, hist, nowSec) {
  if (!Array.isArray(hist) || hist.length < 2) return false;
  if (p.rl === 1) return true;
  if (hasRecentFastSegment(hist, nowSec)) return true;
  if (p.mv === 1 && hasFastRecentMove(hist, nowSec)) return true;
  return false;
}

function ribbonColor(p, localId) {
  if (p.rl === 1) return COLORS.info;
  if (p.b === 1) return COLORS.red;
  if (p.w === 1) return COLORS.amber;
  if (p.id === localId) return COLORS.gold;
  return COLORS.paper;
}

function isReducedMotion() {
  try {
    if (typeof document !== 'undefined') {
      const root = document.documentElement;
      if (root && root.dataset && root.dataset.motion === 'reduce') return true;
    }
    if (typeof matchMedia === 'function') {
      const query = matchMedia('(prefers-reduced-motion: reduce)');
      if (query && query.matches) return true;
    }
  } catch (err) {
    return false;
  }
  return false;
}

function strokeTrail(ctx, older, newer, width, color, alpha, head) {
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(older.x, older.y);
  ctx.lineTo(newer.x, newer.y);
  ctx.stroke();
  if (!head) return;
  ctx.lineWidth = width * TRAIL.coreScale;
  ctx.beginPath();
  ctx.moveTo(older.x, older.y);
  ctx.lineTo(newer.x, newer.y);
  ctx.stroke();
}

function drawRibbon(ctx, p, hist, nowSec, localId, reduced) {
  const radius = Number.isFinite(p.r) ? p.r : 0;
  const headWidth = Math.max(TRAIL.headMin, radius * TRAIL.headWidth);
  const tailWidth = Math.max(TRAIL.tailMin, radius * TRAIL.tailWidth);
  const color = ribbonColor(p, localId);
  const last = hist.length - 1;
  if (reduced) {
    const older = hist[last - 1];
    const newer = hist[last];
    if (!validPoint(older) || !validPoint(newer)) return false;
    strokeTrail(ctx, older, newer, headWidth, color, TRAIL.reducedAlpha, true);
    return true;
  }
  let drew = false;
  for (let i = 1; i <= last; i++) {
    const older = hist[i - 1];
    const newer = hist[i];
    if (!validPoint(older) || !validPoint(newer)) continue;
    const rawAge = nowSec - newer.t;
    if (!Number.isFinite(rawAge) || rawAge > TRAIL.life) continue;
    const age = Math.max(0, rawAge);
    const fade = Math.max(0, Math.min(1, 1 - age / TRAIL.life));
    const taper = Math.max(0, Math.min(1, age / TRAIL.life));
    const width = headWidth + (tailWidth - headWidth) * taper;
    const alpha = TRAIL.alpha * fade;
    const head = i === last;
    strokeTrail(ctx, older, newer, width, color, alpha, head);
    drew = true;
  }
  return drew;
}

function drawWorld(ctx, cam, state) {
  if (!ctx || !state || !state.snap || !Array.isArray(state.snap.p)) return;
  if (S.hist.size === 0) return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (typeof ctx.beginPath !== 'function' || typeof ctx.moveTo !== 'function') return;
  if (typeof ctx.lineTo !== 'function' || typeof ctx.stroke !== 'function') return;

  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  const camX = Number.isFinite(cam?.x) ? cam.x : 0;
  const camY = Number.isFinite(cam?.y) ? cam.y : 0;
  const rawZ = Number.isFinite(cam?.z) ? cam.z : 1;
  const z = rawZ > 0 ? rawZ : 1;
  const nowMs = Number.isFinite(state.now) ? state.now : 0;
  const nowSec = nowMs / 1000;
  const spanX = W / (2 * z) + TRAIL.cullPad;
  const spanY = H / (2 * z) + TRAIL.cullPad;

  const rows = new Map();
  for (const p of state.snap.p) {
    if (p && p.id != null) rows.set(p.id, p);
  }

  const reduced = isReducedMotion();
  const prevAlpha = ctx.globalAlpha;
  const prevCap = ctx.lineCap;
  const prevWidth = ctx.lineWidth;
  ctx.save();
  try {
    let ribbons = 0;
    for (const [id, hist] of S.hist) {
      if (ribbons >= S.budget) break;
      if (!Array.isArray(hist) || hist.length < 2) continue;
      const p = rows.get(id);
      if (!p || p.d) continue;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (Math.abs(p.x - camX) > spanX || Math.abs(p.y - camY) > spanY) continue;
      if (!isDashHot(p, hist, nowSec)) continue;
      if (drawRibbon(ctx, p, hist, nowSec, state.id, reduced)) ribbons += 1;
    }
  } finally {
    ctx.globalAlpha = prevAlpha;
    ctx.lineCap = prevCap;
    ctx.lineWidth = prevWidth;
    ctx.restore();
  }
}

export default { id: 'dash-trails', on: true, onSnapshot, drawWorld };
