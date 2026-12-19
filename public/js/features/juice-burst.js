// Client feature: level-up ring bursts, heavy-hit impact rings and knockout rings.
import { COLORS } from '../tokens.js';

const DEFAULT_CFG = Object.freeze({ hs: true, kb: true, mg: true, lv: true });
const CAP_BASE = 10;
const CAP_WARM = 6;
const CAP_TIGHT = 4;
const FX_DEDUPE_CAP = 64;
const LVL_TICKS = 8;
const HIT_TICKS = 6;
const KO_TICKS = 10;
const TAU = Math.PI * 2;

const S = {
  seenT: -1,
  lvl: new Map(),
  seenFx: new Set(),
  fxCap: FX_DEDUPE_CAP,
  burstCap: CAP_BASE,
  bursts: [],
  frameMs: 0,
  lastNow: 0,
  reduced: null,
  lastId: null,
  slowFrames: 0,
};

let cfg = null;

function onJuiceEvent(ev) {
  const d = ev && ev.detail;
  if (Array.isArray(d)) {
    cfg = { hs: !!d[0], kb: !!d[1], mg: !!d[2], lv: !!d[3] };
    return;
  }
  if (!d || typeof d !== 'object') {
    cfg = null;
    return;
  }
  const base = cfg || DEFAULT_CFG;
  cfg = {
    hs: d.hs === undefined ? base.hs : !!d.hs,
    kb: d.kb === undefined ? base.kb : !!d.kb,
    mg: d.mg === undefined ? base.mg : !!d.mg,
    lv: d.lv === undefined ? base.lv : !!d.lv,
  };
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  try {
    window.addEventListener('pk-juice', onJuiceEvent);
  } catch {}
}

function readLocalCfg() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage || typeof localStorage.getItem !== 'function') return null;
    const raw = localStorage.getItem('juice');
    if (!raw) return null;
    const j = JSON.parse(raw);
    if (!j || typeof j !== 'object') return null;
    return {
      hs: j.hs !== false,
      kb: j.kb !== false,
      mg: j.mg !== false,
      lv: j.lv !== false,
    };
  } catch {
    return null;
  }
}

function resolveCfg(f) {
  const frag = f && typeof f === 'object' ? f['juice-pack'] : null;
  const arr = frag && Array.isArray(frag.s) ? frag.s : null;
  if (arr) {
    cfg = { hs: !!arr[0], kb: !!arr[1], mg: !!arr[2], lv: !!arr[3] };
    return cfg;
  }
  const local = readLocalCfg();
  if (local) {
    cfg = local;
    return local;
  }
  if (!cfg) cfg = { ...DEFAULT_CFG };
  return cfg;
}

function readReduced() {
  try {
    if (
      typeof document !== 'undefined' &&
      document &&
      document.documentElement &&
      document.documentElement.dataset &&
      document.documentElement.dataset.motion === 'reduce'
    ) {
      return true;
    }
  } catch {}
  try {
    const mm =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia
        : typeof matchMedia === 'function'
          ? matchMedia
          : null;
    if (mm) {
      const mq = mm('(prefers-reduced-motion: reduce)');
      return !!(mq && mq.matches);
    }
  } catch {}
  return false;
}

function clearRound() {
  S.lvl.clear();
  S.seenFx.clear();
  S.bursts.length = 0;
  S.lastNow = 0;
  S.frameMs = 0;
  S.slowFrames = 0;
}

function pushBurst(b, cap) {
  while (S.bursts.length >= cap) S.bursts.shift();
  S.bursts.push(b);
  while (S.bursts.length > cap) S.bursts.shift();
}

function nearLocal(ev, row, localId, maxD) {
  if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) return true;
  if (localId !== null && localId !== undefined && ev.id === localId) return true;
  return Math.hypot(ev.x - row.x, ev.y - row.y) <= maxD;
}

function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const snap = state.snap;
  if (!snap || typeof snap !== 'object') return;
  const nowMs = Number.isFinite(state.now) ? state.now : 0;
  S.reduced = readReduced();
  if (S.lastId !== state.id) {
    clearRound();
    S.lastId = state.id;
    S.seenT = -1;
  }
  if (Number.isFinite(snap.t)) {
    if (snap.t < S.seenT) clearRound();
    S.seenT = snap.t;
  }
  if (nowMs > 0 && S.lastNow > 0 && nowMs > S.lastNow) {
    const dt = nowMs - S.lastNow;
    S.frameMs = S.frameMs > 0 ? S.frameMs * 0.85 + dt * 0.15 : dt;
    if (S.frameMs > 16) S.slowFrames += 1;
    else S.slowFrames = 0;
  }
  if (nowMs > 0) S.lastNow = nowMs;
  const cap = S.slowFrames >= 4 ? CAP_TIGHT : S.frameMs > 16 ? CAP_WARM : CAP_BASE;
  if (S.bursts.length > cap) S.bursts.splice(0, S.bursts.length - cap);
  const c = resolveCfg(f && typeof f === 'object' ? f : state.f);
  const nowSec = nowMs / 1000;
  const rows = Array.isArray(snap.p) ? snap.p : [];
  let localRow = null;
  if (state.id !== null && state.id !== undefined) {
    for (const p of rows) {
      if (p && p.id === state.id && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        localRow = p;
        break;
      }
    }
  }
  for (const p of rows) {
    if (!p || typeof p !== 'object' || p.d) continue;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (!Number.isFinite(p.l)) continue;
    const prev = S.lvl.get(p.id);
    if (typeof prev === 'number' && p.l > prev && c.lv && S.bursts.length < cap) {
      pushBurst(
        {
          kind: 'lvl',
          x: p.x,
          y: p.y,
          r: Math.max(18, Number.isFinite(p.r) ? p.r : 16),
          t0: nowSec,
          life: 0.55,
          col: COLORS.gold,
          strong: p.id === state.id,
          seed: Number.isFinite(p.id) ? p.id : 0,
        },
        cap,
      );
    }
    S.lvl.set(p.id, p.l);
  }
  if (S.lvl.size > 48) {
    const alive = new Set();
    for (const p of rows) {
      if (p && p.id !== undefined) alive.add(p.id);
    }
    for (const id of S.lvl.keys()) {
      if (!alive.has(id)) S.lvl.delete(id);
    }
  }
  const fx = Array.isArray(snap.fx) ? snap.fx : [];
  for (const ev of fx) {
    if (!ev || typeof ev !== 'object') continue;
    const sig = `${ev.k}:${ev.id}:${ev.by}:${ev.x},${ev.y}:${ev.v}`;
    if (S.seenFx.has(sig)) continue;
    S.seenFx.add(sig);
    if (S.seenFx.size > S.fxCap) {
      const first = S.seenFx.values().next().value;
      S.seenFx.delete(first);
    }
    if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) continue;
    if (ev.k === 'dmg' && Number.isFinite(ev.v) && ev.v > 0 && (ev.c === 1 || ev.e > 1)) {
      if (!(c.hs || c.kb)) continue;
      if (!nearLocal(ev, localRow, state.id, 560)) continue;
      pushBurst(
        {
          kind: 'hit',
          x: ev.x,
          y: ev.y,
          r: 22,
          t0: nowSec,
          life: 0.24,
          col: ev.c === 1 ? COLORS.gold : COLORS.amber,
        },
        cap,
      );
      continue;
    }
    if (ev.k === 'ko') {
      if (!c.lv) continue;
      if (!nearLocal(ev, localRow, state.id, 620)) continue;
      pushBurst(
        {
          kind: 'ko',
          x: ev.x,
          y: ev.y,
          r: ev.b ? 46 : 32,
          t0: nowSec,
          life: 0.36,
          col: COLORS.red,
        },
        cap,
      );
    }
  }
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function inView(b, cam, W, H, z) {
  if (!cam || !Number.isFinite(cam.x) || !Number.isFinite(cam.y) || !W || !H) return true;
  const pad = b.r * 4 + 80;
  const hw = W / (2 * z) + pad;
  const hh = H / (2 * z) + pad;
  return Math.abs(b.x - cam.x) <= hw && Math.abs(b.y - cam.y) <= hh;
}

function drawRing(ctx, x, y, radius, col, alpha, width) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = col;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.5, radius), 0, TAU);
  ctx.stroke();
}

function drawTicks(ctx, x, y, radius, len, count, angOff, col, alpha, width) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = col;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const a = angOff + (TAU * i) / count;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    ctx.moveTo(x + ca * radius, y + sa * radius);
    ctx.lineTo(x + ca * (radius + len), y + sa * (radius + len));
  }
  ctx.stroke();
}

function drawLevelText(ctx, x, y, col, alpha, outline) {
  if (typeof ctx.strokeText !== 'function' || typeof ctx.fillText !== 'function') return;
  ctx.globalAlpha = alpha;
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = outline;
  ctx.strokeText('LEVEL UP', x, y);
  ctx.fillStyle = col;
  ctx.fillText('LEVEL UP', x, y);
}

function drawReduced(ctx, b, z) {
  const width = (b.kind === 'hit' ? 1.6 : 2.2) / z;
  drawRing(ctx, b.x, b.y, b.r, b.col, 0.35, width);
}

function drawLive(ctx, b, u, z, localRow) {
  const ease = 1 - (1 - u) * (1 - u);
  const radius = b.r + ease * b.r * 1.8;
  const fade = 1 - u;
  const lw = 2.2 / z;
  if (b.kind === 'lvl') {
    const strong = !!b.strong;
    const alpha = fade * (strong ? 0.85 : 0.6);
    drawRing(ctx, b.x, b.y, radius, COLORS.gold, alpha, lw);
    drawRing(ctx, b.x, b.y, radius * 0.68, COLORS.paper, alpha, lw);
    const tickLen = b.r * (0.5 + 0.8 * ease);
    drawTicks(ctx, b.x, b.y, radius, tickLen, LVL_TICKS, (Number.isFinite(b.seed) ? b.seed : 0) * 0.7, COLORS.gold, 0.5 * fade, 1.6 / z);
    let near = false;
    if (localRow && Number.isFinite(localRow.x) && Number.isFinite(localRow.y)) {
      near = Math.hypot(b.x - localRow.x, b.y - localRow.y) <= 560;
    }
    if (strong || near) {
      const ty = b.y - b.r * 2.4 - ease * 12;
      drawLevelText(ctx, b.x, ty, COLORS.paper, Math.min(1, fade * 1.2), COLORS.ink);
    }
    return;
  }
  if (b.kind === 'hit') {
    drawRing(ctx, b.x, b.y, radius, b.col, 0.55 * fade, 2 / z);
    drawTicks(ctx, b.x, b.y, radius, b.r * 0.45, HIT_TICKS, 0.3, b.col, 0.45 * fade, 1.5 / z);
    return;
  }
  drawRing(ctx, b.x, b.y, radius, COLORS.red, 0.7 * fade, lw);
  drawTicks(ctx, b.x, b.y, radius, b.r * (0.4 + 0.5 * ease), KO_TICKS, 0.15, COLORS.red, 0.55 * fade, 1.5 / z);
}

function drawWorld(ctx, cam, state) {
  if (!ctx) return;
  if (!state || typeof state !== 'object') return;
  if (!S.bursts.length) return;
  const nowMs = Number.isFinite(state.now) ? state.now : 0;
  const now = nowMs / 1000;
  let w = 0;
  for (let i = 0; i < S.bursts.length; i++) {
    const b = S.bursts[i];
    if (b && now - b.t0 < b.life) S.bursts[w++] = b;
  }
  S.bursts.length = w;
  if (!w) return;
  const canvas = ctx.canvas;
  const W = Number.isFinite(state.W) && state.W > 0 ? state.W : canvas && Number.isFinite(canvas.width) ? canvas.width : 0;
  const H = Number.isFinite(state.H) && state.H > 0 ? state.H : canvas && Number.isFinite(canvas.height) ? canvas.height : 0;
  const z = cam && Number.isFinite(cam.z) && cam.z > 0 ? cam.z : 1;
  let localRow = null;
  const snap = state.snap;
  const rows = snap && Array.isArray(snap.p) ? snap.p : null;
  if (rows && state.id !== null && state.id !== undefined) {
    for (const p of rows) {
      if (p && p.id === state.id && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        localRow = p;
        break;
      }
    }
  }
  const reduced = S.reduced === null ? readReduced() : S.reduced;
  for (let i = 0; i < S.bursts.length; i++) {
    const b = S.bursts[i];
    if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.r)) continue;
    if (!inView(b, cam, W, H, z)) continue;
    const life = b.life > 0 ? b.life : 0.3;
    const u = clamp01((now - b.t0) / life);
    ctx.save();
    try {
      if (reduced) drawReduced(ctx, b, z);
      else drawLive(ctx, b, u, z, localRow);
    } finally {
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
      ctx.restore();
    }
  }
}

export default { id: 'juice-burst', on: true, onSnapshot, drawWorld };
