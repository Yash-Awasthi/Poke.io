// Climate survey HUD: region progress strip, climate squares and completion flash.
import { CLIMATES, climateSurveyFor } from '/shared/climates.js';
import { COLORS } from '../../../tokens.js';
import { UI, HUD_Y, HUD_H, HUD_W_MAX, FONT, FLASH_FONT, FLASH_MS, FLASH, popcount, climateColor, climateBit, regionIndex, regionName, reducedMotion, textWidth } from './state.js';

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !state.snap || !UI.has || !UI.my) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.strokeRect !== 'function' || typeof ctx.fillText !== 'function') return;
  const W = Number.isFinite(state.W) ? state.W : ctx.canvas && Number.isFinite(ctx.canvas.width) ? ctx.canvas.width : 0;
  const H = Number.isFinite(state.H) ? state.H : ctx.canvas && Number.isFinite(ctx.canvas.height) ? ctx.canvas.height : 0;
  if (W < 260 || H < 180) return;
  const my = UI.my;
  const region = regionIndex(state, my);
  const name = regionName(region);
  const survey = climateSurveyFor(region);
  const climates = survey && Array.isArray(survey.climates) ? survey.climates.slice(0, CLIMATES.length) : [];
  const w = Math.min(HUD_W_MAX, W - 28);
  const x = Math.round((W - w) / 2);
  const y = HUD_Y;
  const h = HUD_H;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const hasSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  if (hasSave) ctx.save();
  try {
    ctx.fillStyle = COLORS.toastBg;
    ctx.fillRect(x, y, w, h);
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.trim;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
    ctx.textBaseline = 'top';
    ctx.font = FONT;
    ctx.fillStyle = COLORS.paper;
    ctx.textAlign = 'left';
    ctx.fillText(`SURVEY ${name} ${my.have}/${my.need}`, x + 8, y + 5);
    const seasonText = UI.seasonName;
    ctx.textAlign = 'right';
    ctx.fillText(seasonText, x + w - 8, y + 5);
    const size = 10;
    const gap = 2;
    const py = y + h - size - 4;
    let px = x + 8;
    for (const c of climates) {
      const bit = climateBit(c.id);
      const seen = bit !== 0 && (my.rmask & bit) !== 0;
      if (seen) {
        ctx.fillStyle = climateColor(c.id);
        ctx.fillRect(px, py, size, size);
      } else {
        ctx.strokeStyle = COLORS.muted;
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, size - 1, size - 1);
      }
      px += size + gap;
    }
    ctx.textAlign = 'left';
    ctx.font = FONT;
    ctx.fillStyle = COLORS.paper;
    const globalText = `climates ${popcount(my.cmask)}/${CLIMATES.length}`;
    if (px + 6 + textWidth(ctx, globalText) <= x + w - 8) {
      ctx.fillText(globalText, px + 6, py - 1);
    }
    const elapsed = now - UI.flashAt;
    if (elapsed >= 0 && elapsed < FLASH_MS) {
      const alpha = reducedMotion() ? 1 : Math.max(0, 1 - elapsed / FLASH_MS);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = COLORS.green;
      ctx.font = FLASH_FONT;
      ctx.textAlign = 'center';
      ctx.fillText(FLASH, Math.round(W / 2), y + h + 12);
    }
  } finally {
    if (hasSave) ctx.restore();
  }
}
