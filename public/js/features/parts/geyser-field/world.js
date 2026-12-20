import { COLORS } from '../../../tokens.js';
import { BARS, RADIUS, PLUME_MS, TAU, FONT, WORLD_METHODS, HUD_METHODS, UI, finite } from './state.js';

function hasMethods(ctx, methods) {
  if (!ctx) return false;
  for (const key of methods) {
    if (typeof ctx[key] !== 'function') return false;
  }
  return true;
}

function dash(ctx, parts) {
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash(parts);
}

function drawText(ctx, text, x, y, fill, stroke, font) {
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 3;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function drawBase(ctx, x, y) {
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = COLORS.muted;
  ctx.beginPath();
  ctx.ellipse(x, y + 4, 24, 10, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = COLORS.ink;
  ctx.beginPath();
  ctx.ellipse(x, y + 4, 12, 5, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawIdle(ctx, x, y) {
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = COLORS.paper;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - 3, y - 12);
  ctx.lineTo(x - 3, y - 22);
  ctx.moveTo(x + 3, y - 12);
  ctx.lineTo(x + 3, y - 22);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function warnRadius(rem) {
  const r = 30 + (rem / 3) * 60;
  return Math.max(30, Math.min(RADIUS, r));
}

function drawWarn(ctx, x, y, rem) {
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = COLORS.amber;
  ctx.lineWidth = 3;
  dash(ctx, []);
  ctx.beginPath();
  ctx.arc(x, y, warnRadius(rem), 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 2;
  dash(ctx, [6, 6]);
  ctx.beginPath();
  ctx.arc(x, y, RADIUS, 0, TAU);
  ctx.stroke();
  dash(ctx, []);
  ctx.globalAlpha = 1;
  drawText(ctx, 'GEYSER ' + Math.ceil(rem) + 's', x, y - 78, COLORS.paper, COLORS.ink, FONT);
}

function drawPlume(ctx, x, y) {
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 2;
  for (const bar of BARS) {
    const bx = x - bar.w / 2;
    const by = y - bar.h;
    ctx.fillStyle = bar.fill;
    ctx.fillRect(bx, by, bar.w, bar.h);
    ctx.strokeRect(bx, by, bar.w, bar.h);
  }
}

function drawDrops(ctx, x, y) {
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = COLORS.info;
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * TAU + 0.35;
    const rad = 24 + (i % 2) * 9;
    const dx = Math.cos(ang) * rad;
    const dy = Math.sin(ang) * rad * 0.8;
    ctx.beginPath();
    ctx.arc(x + dx, y - 40 + dy, 2.5 - (i % 2) * 0.5, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function eruptionFade(rem) {
  if (!finite(rem)) return 0;
  return Math.max(0, Math.min(1, (rem * 1000) / PLUME_MS));
}

function drawErupt(ctx, x, y, rem) {
  ctx.globalAlpha = 0.6 * eruptionFade(rem);
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 2.5;
  dash(ctx, []);
  ctx.beginPath();
  ctx.arc(x, y, RADIUS, 0, TAU);
  ctx.stroke();
  drawPlume(ctx, x, y);
  drawDrops(ctx, x, y);
  ctx.globalAlpha = 1;
  drawText(ctx, 'ERUPT!', x, y - 92, COLORS.red, COLORS.ink, FONT);
}

function drawVent(ctx, row) {
  const x = row[1],
    y = row[2],
    ph = row[3],
    rem = row[4];
  drawBase(ctx, x, y);
  if (ph === 0) drawIdle(ctx, x, y);
  else if (ph === 1) drawWarn(ctx, x, y, rem);
  else drawErupt(ctx, x, y, rem);
  ctx.globalAlpha = 1;
  dash(ctx, []);
}

export function drawWorld(ctx, cam, state) {
  if (!hasMethods(ctx, WORLD_METHODS)) return;
  if (!state || state.id == null || !state.snap || !UI.v.length) return;
  ctx.save();
  try {
    for (const row of UI.v) drawVent(ctx, row);
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!hasMethods(ctx, HUD_METHODS)) return;
  if (!state || state.id == null || !state.me || !UI.near) return;
  const W = Number(state.W) || Number(ctx.canvas && ctx.canvas.width) || 0;
  const H = Number(state.H) || Number(ctx.canvas && ctx.canvas.height) || 0;
  if (W < 240) return;
  const { row, d } = UI.near;
  const ph = row[3];
  const w = Math.min(400, W - 24);
  const x = (W - w) / 2;
  const y = Math.max(10, H - 66);
  const accent = ph === 2 ? COLORS.red : ph === 1 ? COLORS.amber : COLORS.trim;
  const text = ph === 2 ? 'GEYSER ' + row[5] + ' — ERUPTING! stay back' : 'GEYSER ' + row[5] + ' · erupts in ' + Math.ceil(row[4]) + 's';
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, 26);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, 26);
    ctx.font = FONT;
    ctx.fillStyle = COLORS.paper;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W / 2, y + 13, Math.max(1, W - 60));
    if (ph === 1 && row[4] <= 1) {
      ctx.font = 'bold 14px sans-serif';
      ctx.fillStyle = COLORS.red;
      ctx.fillText('GET CLEAR', W / 2, y + 42);
    }
    if (d <= RADIUS) {
      const ty = Math.max(12, H - 96);
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(12, ty, 136, 22);
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 2;
      ctx.strokeRect(12, ty, 136, 22);
      ctx.fillStyle = COLORS.red;
      ctx.font = FONT;
      ctx.textAlign = 'left';
      ctx.fillText('IN BLAST RANGE', 20, ty + 11);
    }
  } finally {
    ctx.restore();
  }
}
