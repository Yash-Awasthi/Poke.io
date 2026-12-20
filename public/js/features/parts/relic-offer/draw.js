import { COLORS } from '../../../tokens.js';
import { CHIP, UI, splitRows } from './state.js';

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function') return;
  if (!state || state.id == null || !state.me || !UI.rows.length) return;
  const { incoming, outgoing } = splitRows(state);
  if (!incoming.length && !outgoing.length) return;
  const H = state.H || (ctx.canvas ? ctx.canvas.height : 0) || 0;
  const x = CHIP.x;
  const y = Math.min(H - CHIP.lift, CHIP.cap);
  const waiting = incoming.length > 0;
  const label = waiting ? 'RELIC OFFER ' + incoming.length : 'OFFER SENT ' + Math.ceil(outgoing[0].left) + 's';
  const border = waiting ? COLORS.gold : COLORS.trim;
  const canSave = typeof ctx.save === 'function';
  const canRestore = typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, CHIP.w, CHIP.h);
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeStyle = border;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, CHIP.w - 1, CHIP.h - 1);
    }
    if (typeof ctx.fillText === 'function') {
      ctx.font = CHIP.font;
      ctx.fillStyle = COLORS.onDark;
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + CHIP.padX, y + CHIP.h / 2);
    }
  } finally {
    if (canRestore) ctx.restore();
  }
}
