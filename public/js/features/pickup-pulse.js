import { COLORS } from '../env-theme.js';

const ID = 'pickup-pulse';
const TAU = Math.PI * 2;
const BOUND_PAD = 48;
const LOCAL_CULL = 460;
const LOCAL_CULL2 = LOCAL_CULL * LOCAL_CULL;
const BASE = [6, 5, 8];
const COLS = [COLORS.info, COLORS.gold, COLORS.amber];

const S = { budget: 36, frameMs: 0, lastNow: 0, seenT: -1, hot: 0 };
const UI = { frag: null, entry: null, reduced: false, seenT: -1 };
let timed = false;

function reducedMotion() {
  try {
    const doc = typeof document !== 'undefined' ? document : globalThis.document;
    if (doc && doc.documentElement && doc.documentElement.dataset && doc.documentElement.dataset.motion === 'reduce') {
      return true;
    }
  } catch {
    // ignore inaccessible document
  }
  try {
    const mm = typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia
      : globalThis.window && typeof globalThis.window.matchMedia === 'function'
        ? globalThis.window.matchMedia
        : null;
    return !!(mm && mm('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

function resetTiming() {
  S.budget = 36;
  S.frameMs = 0;
  S.lastNow = 0;
  S.hot = 0;
  timed = false;
}

function pace(now) {
  if (!Number.isFinite(now)) return;
  if (!timed) {
    S.lastNow = now;
    timed = true;
    return;
  }
  const dt = now - S.lastNow;
  S.lastNow = now;
  if (!(dt > 0)) return;
  S.frameMs = S.frameMs > 0 ? S.frameMs * 0.75 + dt * 0.25 : dt;
  if (S.frameMs > 16) {
    S.hot = S.hot > 0 ? S.hot + 1 : 1;
    if (S.hot >= 4) {
      S.hot = 0;
      if (S.budget > 12) S.budget = S.budget > 24 ? 24 : 12;
    }
  } else if (S.frameMs < 14) {
    S.hot = S.hot < 0 ? S.hot - 1 : -1;
    if (S.hot <= -90) {
      S.hot = 0;
      if (S.budget < 36) S.budget = S.budget < 24 ? 24 : 36;
    }
  } else {
    S.hot = 0;
  }
}

function pickEntry(frag, state) {
  if (!frag || !Array.isArray(frag.p) || !frag.p.length) return null;
  const rows = frag.p;
  const sid = state?.id;
  let row = null;
  if (sid != null) {
    for (let i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i][0] === sid) {
        row = rows[i];
        break;
      }
    }
  }
  if (!row) row = rows[0];
  return row && Array.isArray(row[1]) ? row : null;
}

function onSnapshot(state, f) {
  const frag = f && typeof f === 'object' ? f[ID] : null;
  UI.frag = frag || null;
  UI.entry = pickEntry(UI.frag, state);
  UI.reduced = reducedMotion();

  const t = state?.snap?.t;
  if (Number.isFinite(t)) {
    if (t < UI.seenT) resetTiming();
    UI.seenT = t;
    S.seenT = t;
  }
  pace(state?.now);
}

function localRow(snap, state) {
  const rows = snap?.p;
  if (!Array.isArray(rows)) return null;
  const sid = state?.id ?? state?.me?.id;
  if (sid == null) return null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r && r.i === sid && Number.isFinite(r.x) && Number.isFinite(r.y)) return r;
  }
  return null;
}

function drawWorld(ctx, cam, state) {
  const entry = UI.entry;
  const snap = state?.snap;
  if (!ctx || !entry || !Array.isArray(snap?.p)) return;
  if (
    typeof ctx.save !== 'function' ||
    typeof ctx.restore !== 'function' ||
    typeof ctx.beginPath !== 'function' ||
    typeof ctx.arc !== 'function' ||
    typeof ctx.fill !== 'function' ||
    typeof ctx.stroke !== 'function'
  ) {
    return;
  }
  const orbs = entry[1];
  if (!Array.isArray(orbs) || !orbs.length) return;

  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  const cz = cam?.z;
  const z = Number.isFinite(cz) && cz > 0 ? cz : 1;
  const cx = cam?.x || 0;
  const cy = cam?.y || 0;
  const padX = W / (2 * z) + BOUND_PAD;
  const padY = H / (2 * z) + BOUND_PAD;

  const local = localRow(snap, state);
  const lx = local ? local.x : 0;
  const ly = local ? local.y : 0;
  const hasLocal = !!local;

  const reduced = !!UI.reduced;
  const now = Number.isFinite(state.now) ? state.now / 1000 : 0;
  const budget = Math.max(0, S.budget | 0);
  let drawn = 0;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  try {
    for (let i = 0; i < orbs.length && drawn < budget; i++) {
      const o = orbs[i];
      if (!o) continue;
      const ox = o[0];
      const oy = o[1];
      if (!Number.isFinite(ox) || !Number.isFinite(oy)) continue;
      if (Math.abs(ox - cx) > padX || Math.abs(oy - cy) > padY) continue;
      if (hasLocal) {
        const dx = ox - lx;
        const dy = oy - ly;
        if (dx * dx + dy * dy > LOCAL_CULL2) continue;
      }

      const kcRaw = o[2];
      const kc = kcRaw === 1 ? 1 : kcRaw === 0 ? 0 : 2;
      const base = BASE[kc];
      const col = COLS[kc];
      const oid = Number.isFinite(o[4]) ? o[4] : 0;
      const ph = reduced ? 0.5 : (now * 1.4 + (oid % 17) * 0.37) % 1;
      const R = 8 + base + ph * 10;
      const ringAlpha = reduced ? 0.25 : 0.55 * (1 - ph);

      ctx.fillStyle = col;
      ctx.globalAlpha = 0.06;
      ctx.beginPath();
      ctx.arc(ox, oy, R * 1.5, 0, TAU);
      ctx.fill();

      ctx.globalAlpha = 0.1;
      ctx.beginPath();
      ctx.arc(ox, oy, R, 0, TAU);
      ctx.fill();

      ctx.strokeStyle = col;
      ctx.lineWidth = 1.6 / z;
      ctx.globalAlpha = ringAlpha;
      ctx.beginPath();
      ctx.arc(ox, oy, R, 0, TAU);
      ctx.stroke();

      drawn++;
    }
  } finally {
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.restore();
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld };
