import { COLORS } from '../../../tokens.js';
import { UI, FLASH_MS, STRIP_X, STRIP_Y, STRIP_W, STRIP_H, STRIP_PAD, STRIP_BORDER, STRIP_FONT, MILESTONE_UI, isFiniteNumber, nowOf } from './model.js';

export function textWidth(ctx, text) {
  if (typeof ctx.measureText === 'function') {
    try {
      const measured = ctx.measureText(text);
      if (measured && isFiniteNumber(measured.width)) return measured.width;
    } catch {
      /* use fallback */
    }
  }
  return text.length * 6;
}
export function prefersReducedMotion() {
  try {
    let query = null;
    if (typeof window !== 'undefined' && window && typeof window.matchMedia === 'function') query = window.matchMedia.bind(window);
    else if (typeof globalThis !== 'undefined' && typeof globalThis.matchMedia === 'function') query = globalThis.matchMedia.bind(globalThis);
    if (!query) return false;
    const mq = query('(prefers-reduced-motion: reduce)');
    return !!(mq && mq.matches);
  } catch {
    return false;
  }
}
export function drawHud(ctx, state) {
  try {
    if (!ctx || !state || state.id == null || !state.me || state.me.dead || !UI.my) return;
    const my = UI.my;
    const trades = my.trades || 0;
    const wins = my.wins || 0;
    const losses = my.losses || 0;
    const teamWins = my.teamWins || 0;
    if (!(trades || wins || losses || teamWins)) return;
    const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
    const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
    if (W < 260 || H < 180) return;
    const age = nowOf(state) - UI.flashAt;
    const hot = age >= 0 && age < FLASH_MS;
    const border = hot && !prefersReducedMotion() ? COLORS.gold : COLORS.trim;
    const base = 'SOCIAL T' + trades + ' - D' + wins + 'W/' + losses + 'L - C' + teamWins;
    const canSave = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
    if (canSave) ctx.save();
    try {
      if (typeof ctx.fillRect === 'function') {
        ctx.fillStyle = COLORS.scrim;
        ctx.fillRect(STRIP_X, STRIP_Y, STRIP_W, STRIP_H);
      }
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeStyle = border;
        ctx.lineWidth = STRIP_BORDER;
        ctx.strokeRect(STRIP_X, STRIP_Y, STRIP_W, STRIP_H);
      }
      if (typeof ctx.fillText === 'function') {
        ctx.font = STRIP_FONT;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        const tx = STRIP_X + STRIP_PAD;
        const ty = STRIP_Y + STRIP_H / 2 + 0.5;
        ctx.fillStyle = COLORS.paper;
        ctx.fillText(base, tx, ty);
        if (hot) {
          const advance = textWidth(ctx, base);
          ctx.fillStyle = COLORS.gold;
          ctx.fillText(' *', tx + advance, ty);
        }
      }
    } finally {
      if (canSave) ctx.restore();
    }
  } catch {
    return;
  }
}
export function isSpectating(state) {
  return !state || !state.me || !!state.me.dead;
}
export function statusText() {
  const row = UI.my || null;
  const trades = row ? row.trades || 0 : 0;
  const wins = row ? row.wins || 0 : 0;
  const losses = row ? row.losses || 0 : 0;
  const teamWins = row ? row.teamWins || 0 : 0;
  const mask = row ? row.mask || 0 : 0;
  const lines = ['Trades ' + trades + ' - Duel ' + wins + '/' + losses + ' - Team wins ' + teamWins];
  for (let i = 0; i < MILESTONE_UI.length; i++) {
    const milestone = MILESTONE_UI[i];
    const mark = (mask & milestone.bit) !== 0 ? '[x]' : '[ ]';
    lines.push(mark + ' ' + milestone.label + ' - ' + milestone.need);
  }
  return lines.join('\n');
}
