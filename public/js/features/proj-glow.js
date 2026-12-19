// Soft type-coloured projectile halos: additive low-alpha discs with a slow breath,
// frame-budgeted drawing, and a static reduced-motion fallback.
import { fxColors, FX_TOKENS } from '../fx-theme.js';

const TAU = Math.PI * 2;
const CULL_PAD = 64;
const DEFAULT_RADIUS = 8;
const MAX_BUDGET = 48;
const MID_BUDGET = 24;
const MIN_BUDGET = 12;
const SLOW_MS = 16;
const FAST_MS = 14;
const HOT_FRAMES = 4;
const COOL_FRAMES = 90;
const FRAME_SMOOTH = 0.8;
const OUTER_SCALE = 2.8;
const MIDDLE_SCALE = 1.9;
const INNER_SCALE = 1.3;
const BALL_OUTER = 1.3;
const BALL_SCALE = BALL_OUTER / OUTER_SCALE;
const BREATH_AMOUNT = 0.08;
const BREATH_HZ = 4;
const PHASE_STEP = 1.7;
const STATIC_PHASE = 0.7;
const MS_PER_SECOND = 1000;
const VIEW_DIVISOR = 2;

const COLORS = Object.freeze({
  paper: FX_TOKENS.paper,
});

const ALPHA = Object.freeze({
  outer: 0.07,
  middle: 0.10,
  inner: 0.16,
  calmOuter: 0.06,
  calmMiddle: 0.08,
  calmInner: 0.08,
});

const S = { lastNow: 0, frameMs: 0, budget: 48, seenT: -1 };
let hotFrames = 0;
let coolFrames = 0;
let started = false;
let reducedCache = null;

function finiteNumber(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function resetCache() {
  S.lastNow = 0;
  S.frameMs = 0;
  S.budget = MAX_BUDGET;
  S.seenT = -1;
  hotFrames = 0;
  coolFrames = 0;
  started = false;
}

function resetWorld(t, now) {
  S.lastNow = finiteNumber(now, 0);
  S.frameMs = 0;
  S.budget = MAX_BUDGET;
  S.seenT = finiteNumber(t, -1);
  hotFrames = 0;
  coolFrames = 0;
  started = true;
}

function worldT(snap, fallback) {
  const t = snap?.t;
  return finiteNumber(t, fallback);
}

function snapshotNow(state) {
  return finiteNumber(state?.now, S.lastNow);
}

function worldNow(state) {
  return finiteNumber(state?.now, 0);
}

function prefersReducedMotion() {
  if (reducedCache !== null) return reducedCache;
  let reduce = false;
  const scope = typeof globalThis !== 'undefined' ? globalThis : null;
  const doc = typeof document !== 'undefined' ? document : scope?.document;
  try {
    if (doc?.documentElement?.dataset?.motion === 'reduce') {
      reduce = true;
    }
  } catch {
    reduce = false;
  }
  if (!reduce) {
    try {
      const mm = scope && typeof scope.matchMedia === 'function' ? scope.matchMedia : null;
      if (mm) {
        const query = mm('(prefers-reduced-motion: reduce)');
        reduce = !!(query && query.matches);
      }
    } catch {
      reduce = false;
    }
  }
  reducedCache = reduce;
  return reducedCache;
}

function budgetDownStep() {
  if (S.budget > MID_BUDGET) {
    S.budget = MID_BUDGET;
    return;
  }
  if (S.budget > MIN_BUDGET) {
    S.budget = MIN_BUDGET;
  }
}

function budgetUpStep() {
  if (S.budget >= MAX_BUDGET) return;
  if (S.budget <= MIN_BUDGET) {
    S.budget = MID_BUDGET;
    return;
  }
  S.budget = MAX_BUDGET;
}

function budgetLimit() {
  if (S.budget < MIN_BUDGET) return MIN_BUDGET;
  if (S.budget > MAX_BUDGET) return MAX_BUDGET;
  return S.budget;
}

function noteSlowFrame() {
  coolFrames = 0;
  hotFrames += 1;
  if (hotFrames < HOT_FRAMES) return;
  hotFrames = 0;
  budgetDownStep();
}

function noteFastFrame(dt) {
  hotFrames = 0;
  if (!(dt < FAST_MS)) {
    coolFrames = 0;
    return;
  }
  coolFrames += 1;
  if (coolFrames < COOL_FRAMES) return;
  coolFrames = 0;
  budgetUpStep();
}

function frameStep(now) {
  if (!Number.isFinite(now)) return;
  if (now < S.lastNow) {
    S.lastNow = now;
    return;
  }
  const dt = now - S.lastNow;
  S.lastNow = now;
  if (!(dt > 0)) return;
  if (S.frameMs <= 0) S.frameMs = dt;
  else S.frameMs += (dt - S.frameMs) * FRAME_SMOOTH;
  if (S.frameMs > SLOW_MS) {
    noteSlowFrame();
    return;
  }
  noteFastFrame(dt);
}

function onSnapshot(state, f) {
  if (!state?.snap) {
    resetCache();
    return;
  }
  const snap = state.snap;
  const now = snapshotNow(state);
  const t = worldT(snap, S.seenT);
  if (!started || t < S.seenT) {
    resetWorld(t, now);
    return;
  }
  S.seenT = t;
  frameStep(now);
}

function syncWorld(snap, now) {
  const t = worldT(snap, S.seenT);
  if (!started || t < S.seenT) {
    resetWorld(t, now);
    return;
  }
  if (t > S.seenT) S.seenT = t;
}

function safeFxColors(type) {
  try {
    return fxColors(type);
  } catch {
    return null;
  }
}

function pickTone(c) {
  if (typeof c === 'string' && c) return c;
  if (!c || typeof c !== 'object') return COLORS.paper;
  if (typeof c.core === 'string' && c.core) return c.core;
  if (typeof c.fill === 'string' && c.fill) return c.fill;
  return COLORS.paper;
}

function toneFor(b) {
  if (b.ball === 1) return COLORS.paper;
  return pickTone(safeFxColors(b.t));
}

function radiusFor(b) {
  const r = b.r;
  if (Number.isFinite(r) && r > 0) return r;
  return DEFAULT_RADIUS;
}

function phaseFor(id, now, reducedMode) {
  if (reducedMode) return STATIC_PHASE;
  return (now / MS_PER_SECOND) * BREATH_HZ + (Number(id) || 0) * PHASE_STEP;
}

function breathFor(phase, reducedMode) {
  if (reducedMode) return 1;
  return 1 + BREATH_AMOUNT * Math.sin(phase);
}

function zoomFor(cam) {
  const z = cam?.z;
  return Number.isFinite(z) && z > 0 ? z : 1;
}

function axisCenter(value) {
  return value || 0;
}

function halfExtent(size, z) {
  return size / (VIEW_DIVISOR * z) + CULL_PAD;
}

function isVisible(x, y, cx, cy, halfW, halfH) {
  if (Math.abs(x - cx) > halfW) return false;
  if (Math.abs(y - cy) > halfH) return false;
  return true;
}

function paintDisc(ctx, x, y, radius, tone, alpha) {
  if (!Number.isFinite(radius) || !(radius > 0)) return;
  ctx.fillStyle = tone;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function drawHalo(ctx, x, y, tone, r, isBall, breath, reducedMode) {
  const scale = isBall ? BALL_SCALE : 1;
  const outer = r * OUTER_SCALE * scale * breath;
  const middle = r * MIDDLE_SCALE * scale * breath;
  const inner = r * INNER_SCALE * scale;
  const outerAlpha = reducedMode ? ALPHA.calmOuter : ALPHA.outer;
  const middleAlpha = reducedMode ? ALPHA.calmMiddle : ALPHA.middle;
  const innerAlpha = reducedMode ? ALPHA.calmInner : ALPHA.inner;
  paintDisc(ctx, x, y, outer, tone, outerAlpha);
  paintDisc(ctx, x, y, middle, tone, middleAlpha);
  paintDisc(ctx, x, y, inner, tone, innerAlpha);
}

function drawOne(ctx, b, cx, cy, halfW, halfH, now, reducedMode) {
  if (!b || typeof b !== 'object') return false;
  const x = b.x;
  const y = b.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (!isVisible(x, y, cx, cy, halfW, halfH)) return false;
  const r = radiusFor(b);
  const isBall = b.ball === 1;
  const tone = toneFor(b);
  const phase = phaseFor(b.id, now, reducedMode);
  const breath = breathFor(phase, reducedMode);
  drawHalo(ctx, x, y, tone, r, isBall, breath, reducedMode);
  return true;
}

function drawWorld(ctx, cam, state) {
  if (!ctx) return;
  if (!state?.snap) {
    resetCache();
    return;
  }
  if (!Array.isArray(state.snap.pr)) return;
  const rows = state.snap.pr;
  const now = worldNow(state);
  syncWorld(state.snap, now);
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  const z = zoomFor(cam);
  const cx = axisCenter(cam?.x);
  const cy = axisCenter(cam?.y);
  const halfW = halfExtent(W, z);
  const halfH = halfExtent(H, z);
  const reducedMode = prefersReducedMotion();
  const budget = budgetLimit();
  let drawn = 0;
  ctx.save();
  try {
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < rows.length; i++) {
      if (drawn >= budget) break;
      if (drawOne(ctx, rows[i], cx, cy, halfW, halfH, now, reducedMode)) {
        drawn += 1;
      }
    }
  } finally {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }
}

export default {
  id: 'proj-glow',
  on: true,
  onSnapshot,
  drawWorld,
};
