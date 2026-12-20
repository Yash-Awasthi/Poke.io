import { COLORS } from '../../../tokens.js';
import { S, readReduced, LVL_TICKS, HIT_TICKS, KO_TICKS, TAU } from './state.js';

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

export { drawWorld };
