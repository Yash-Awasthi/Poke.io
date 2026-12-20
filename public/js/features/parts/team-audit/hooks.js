import { COLORS } from '../../../tokens.js';
import { ID, UI, syncState, parseRows, HUD_MIN_W, HUD_X, HUD_BOTTOM, HUD_Y_MAX, HUD_W, HUD_H, HUD_FONT, GRADE_TINT, tintOf } from './model.js';

export function onSnapshot(state, f) {
  const s = state && typeof state === 'object' ? state : {};
  syncState(s);
  const source = f && typeof f === 'object' ? f[ID] : null;
  UI.rows = parseRows(source);
}

export function canvasSize(ctx, state) {
  const canvas = ctx.canvas || {};
  const W = state.W || canvas.width || 0;
  const H = state.H || canvas.height || 0;
  return { W, H };
}

export function drawHud(ctx, state) {
  if (!ctx || !state || typeof state !== 'object') return;
  if (state.id == null || !state.me || UI.rows.size === 0) return;
  const row = UI.rows.get(state.id);
  if (!row) return;
  const { W, H } = canvasSize(ctx, state);
  if (!Number.isFinite(W) || W < HUD_MIN_W) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  const x = HUD_X;
  const y = Math.min(H - HUD_BOTTOM, HUD_Y_MAX);
  const tint = tintOf(GRADE_TINT[row.g]);
  const label = `TEAM ${row.g} · ${row.c.length} types`;
  const saved = typeof ctx.save === 'function';
  if (saved) ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, HUD_W, HUD_H);
    ctx.strokeStyle = tint;
    ctx.lineWidth = 1;
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeRect(x + 0.5, y + 0.5, HUD_W - 1, HUD_H - 1);
    }
    ctx.fillStyle = COLORS.onDark;
    ctx.font = HUD_FONT;
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 7, y + HUD_H / 2);
  } finally {
    if (saved && typeof ctx.restore === 'function') ctx.restore();
  }
}
