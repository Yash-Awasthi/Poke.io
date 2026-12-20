// Daily Draft client feature (draw part): top-centre HUD strip and flash label.
import { COLORS } from '../../../tokens.js';
import { UI, FLASH_MS, STRIP_Y, STRIP_H, STRIP_MAX_W, MIN_W, MIN_H, READY, OPEN, CLAIMED, FLASH_CLAIMED, FLASH_OPEN, prefersReducedMotion, isClaimed, isOpenRow } from './state.js';

function textWidth(ctx, text) {
  try {
    if (ctx && typeof ctx.measureText === 'function') {
      const m = ctx.measureText(text);
      if (m && Number.isFinite(m.width)) return m.width;
    }
  } catch {}
  return String(text).length * 7;
}
export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.has) return;
  try {
    const cv = ctx.canvas;
    const W = Number.isFinite(state.W) ? state.W : cv && Number.isFinite(cv.width) ? cv.width : 0;
    const H = Number.isFinite(state.H) ? state.H : cv && Number.isFinite(cv.height) ? cv.height : 0;
    if (!(W >= MIN_W) || !(H >= MIN_H)) return;
    const w = Math.min(STRIP_MAX_W, W - 28);
    const h = STRIP_H;
    const x = Math.round((W - w) / 2);
    const y = STRIP_Y;
    const claimed = isClaimed();
    const opened = !claimed && isOpenRow();
    let main;
    let color;
    if (claimed) {
      const pick = UI.my ? UI.my.pick : -1;
      const name = pick >= 0 && pick < UI.offers.length ? UI.offers[pick].name : '';
      main = name ? `${CLAIMED} ${name}` : CLAIMED;
      color = COLORS.green;
    } else if (opened) {
      main = OPEN;
      color = COLORS.gold;
    } else {
      main = READY;
      color = COLORS.info;
    }
    const dayText = UI.day ? ` - ${UI.day}` : '';
    ctx.save();
    try {
      ctx.fillStyle = COLORS.toastBg;
      ctx.fillRect(x, y, w, h);
      ctx.lineWidth = 2;
      ctx.strokeStyle = COLORS.trim;
      ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
      ctx.font = '700 13px system-ui, -apple-system, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const mainW = textWidth(ctx, main);
      const dayW = dayText ? textWidth(ctx, dayText) : 0;
      const total = mainW + dayW;
      const tx = x + Math.max(6, (w - total) / 2);
      const ty = y + h / 2;
      ctx.beginPath();
      ctx.rect(x + 2, y + 2, w - 4, h - 4);
      ctx.clip();
      ctx.fillStyle = color;
      ctx.fillText(main, tx, ty);
      if (dayText) {
        ctx.globalAlpha = 0.7;
        ctx.fillStyle = COLORS.paper;
        ctx.fillText(dayText, tx + mainW, ty);
        ctx.globalAlpha = 1;
      }
    } finally {
      ctx.restore();
    }
    const age = state.now - UI.flashAt;
    if (UI.flashKind && Number.isFinite(age) && age >= 0 && age < FLASH_MS) {
      const label = UI.flashKind === 'claimed' ? FLASH_CLAIMED : FLASH_OPEN;
      const alpha = prefersReducedMotion() ? 1 : Math.max(0, 1 - age / FLASH_MS);
      ctx.save();
      try {
        ctx.globalAlpha = alpha;
        ctx.font = '700 14px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = UI.flashKind === 'claimed' ? COLORS.green : COLORS.gold;
        ctx.fillText(label, W / 2, y + h + 16);
      } finally {
        ctx.restore();
      }
    }
  } catch {}
}
