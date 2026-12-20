// Daily modifiers client feature (draw part): HUD contract strip with modifier initials, goal text and bar.
import { COLORS } from '../../../tokens.js';
import { UI, TEXT, finite, clamp01, hudText, FLASH_MS, STRIP_MAX_W, STRIP_PAD, STRIP_H, STRIP_Y, MIN_W, MIN_H, BAR_H, FONT_PX } from './state.js';

function textWidth(ctx, text, fallbackPx) {
  try {
    const m = typeof ctx.measureText === 'function' ? ctx.measureText(text) : null;
    if (m && Number.isFinite(m.width)) return m.width;
  } catch {}
  return text.length * fallbackPx;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.my) return;
  const W = Number.isFinite(state.W) ? state.W : (ctx.canvas && ctx.canvas.width) || 0;
  const H = Number.isFinite(state.H) ? state.H : (ctx.canvas && ctx.canvas.height) || 0;
  if (W < MIN_W || H < MIN_H) return;
  const my = UI.my;
  const label = hudText();
  if (!label) return;
  const w = Math.min(STRIP_MAX_W, W - STRIP_PAD);
  if (w <= 0) return;
  const x = Math.round((W - w) / 2);
  const y = STRIP_Y;
  const h = STRIP_H;
  const cx = x + w / 2;
  const now = finite(state.now, 0);
  const age = now - UI.flashAt;
  const flashing = age >= 0 && age < FLASH_MS;
  ctx.save();
  try {
    roundRect(ctx, x, y, w, h, 6);
    ctx.fillStyle = COLORS.toastBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.trim;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${FONT_PX}px "Press Start 2P", monospace`;
    const room = Math.max(0, w - 16);
    const needW = textWidth(ctx, label, FONT_PX * 0.65);
    if (needW > room && room > 0 && needW > 0) {
      const fit = Math.max(5, Math.floor((FONT_PX * room) / needW));
      if (fit < FONT_PX) ctx.font = `${fit}px "Press Start 2P", monospace`;
    }
    ctx.fillStyle = my.st === 2 ? COLORS.gold : COLORS.paper;
    ctx.fillText(label, cx, y + 12);
    const bx = x + 8;
    const bw = room;
    const by = y + h - 10;
    const ratio = my.st === 2 ? 1 : my.need > 0 ? clamp01(my.have / my.need) : 0;
    ctx.fillStyle = COLORS.track;
    ctx.fillRect(bx, by, bw, BAR_H);
    const fw = Math.round(bw * ratio);
    if (fw > 0) {
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(bx, by, fw, BAR_H);
    }
    if (flashing) {
      ctx.globalAlpha = clamp01(1 - age / FLASH_MS);
      ctx.fillStyle = COLORS.green;
      ctx.font = `${FONT_PX}px "Press Start 2P", monospace`;
      ctx.fillText(TEXT.complete, cx, y + h + 12);
      ctx.globalAlpha = 1;
    }
  } finally {
    ctx.restore();
  }
}
