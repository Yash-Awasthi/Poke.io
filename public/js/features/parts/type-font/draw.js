import { COLORS } from '../../../tokens.js';
import { UI, MARK_R, RING_GAP, DOT_R, PULSE_MS, STRIP_W, STRIP_H, STRIP_BOTTOM, LABEL_GAP, LABEL_H, LABEL_PAD, FONT_9, FONT_10, FONT_10_BOLD, KEY_LABEL, finite, nowOf, countBits } from './model.js';

export function diamondPath(ctx, x, y, r) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
}

export function labelWidth(ctx, text) {
  if (typeof ctx.measureText !== 'function') return text.length * 5;
  const m = ctx.measureText(text);
  if (m && finite(m.width)) return m.width;
  return text.length * 5;
}

export function drawLabel(ctx, x, y, text) {
  const w = labelWidth(ctx, text);
  ctx.globalAlpha = 1;
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x - w / 2 - LABEL_PAD, y - LABEL_H / 2, w + LABEL_PAD * 2, LABEL_H);
  ctx.fillStyle = COLORS.onDark;
  ctx.font = FONT_9;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

export function drawFont(ctx, font, now) {
  const pulse = 0.75 + 0.25 * Math.sin(now / PULSE_MS + font.r);
  ctx.save();
  try {
    ctx.globalAlpha = pulse;
    diamondPath(ctx, font.x, font.y, MARK_R);
    ctx.fillStyle = COLORS.surface;
    ctx.fill();
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(font.x, font.y, DOT_R, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.info;
    ctx.fill();

    if (UI.row && UI.row.nearIdx === font.r) {
      ctx.beginPath();
      ctx.arc(font.x, font.y, MARK_R + RING_GAP, 0, Math.PI * 2);
      ctx.strokeStyle = UI.row.nearDone ? COLORS.green : COLORS.gold;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    drawLabel(ctx, font.x, font.y - MARK_R - LABEL_GAP, font.type.toUpperCase());
  } finally {
    ctx.restore();
  }
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.save !== 'function' || !UI.fonts.length) return;
  if (!state || !state.me) return;
  const now = nowOf(state);
  for (let i = 0; i < UI.fonts.length; i++) drawFont(ctx, UI.fonts[i], now);
}

export function hudPrompt(state, attuned) {
  const row = UI.row;
  const dead = !!(state.me && state.me.dead);
  if (UI.nearType && !row.nearDone) {
    if (dead) return { text: 'DOWN', color: COLORS.red, font: FONT_10_BOLD };
    return {
      text: `${KEY_LABEL}: ATTUNE ${UI.nearType.toUpperCase()} FONT (${row.nearDist}px)`,
      color: COLORS.gold,
      font: FONT_10_BOLD,
    };
  }
  if (UI.nearType) {
    return {
      text: `${UI.nearType.toUpperCase()} FONT ATTUNED`,
      color: COLORS.green,
      font: FONT_10_BOLD,
    };
  }
  return { text: `FONTS ${attuned}/25`, color: COLORS.paper, font: FONT_10 };
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.save !== 'function') return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (!state || state.id == null || !state.me || !UI.row) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!finite(W) || !finite(H) || W < STRIP_W) return;
  const attuned = countBits(UI.row.mask);
  if (!UI.nearType && attuned <= 0) return;
  const x = (W - STRIP_W) / 2;
  const y = H - STRIP_BOTTOM;
  const prompt = hudPrompt(state, attuned);
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, STRIP_W, STRIP_H);
    ctx.fillStyle = prompt.color;
    ctx.font = prompt.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(prompt.text, x + STRIP_W / 2, y + STRIP_H / 2);
  } finally {
    ctx.restore();
  }
}
