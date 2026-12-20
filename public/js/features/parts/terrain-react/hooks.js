// Terrain resonance hooks: charge tracking, detonation flash timing, world pips
// and HUD label drawing, and the Slash key info request.

import {
  PIP_COUNT,
  HUD_W,
  HUD_H,
  HUD_MARGIN,
  HUD_STACK_CLEAR,
  HUD_PAD,
  HUD_FONT,
  HUD_BG,
  kindColor,
  kindLabel,
  chargeCount,
  rowFor,
  saveCtx,
  restoreCtx,
  viewSize,
  drawPips,
  drawFlashRing,
  drawTickBar,
} from './draw.js';

export function onSnapshot(state, f) {
  const prev = this.v || null;
  const prevN = Number.isFinite(this.prevN) ? this.prevN : 0;
  const raw = f && f['terrain-react'] && f['terrain-react'].v ? f['terrain-react'].v[state && state.id] : null;
  const v = raw && typeof raw === 'object' ? raw : null;
  const nextN = chargeCount(v);

  if (prev && prev.k && prevN > 0 && nextN === 0) {
    this.flashAt = state && Number.isFinite(state.now) ? state.now : 0;
  }

  this.v = v;
  this.prevN = nextN;
}

export function drawWorld(ctx, cam, state) {
  if (!ctx) return;
  const row = rowFor(state);
  const v = this.v;
  if (!row || !v || !v.k) return;

  const color = kindColor(v.k);
  const saved = saveCtx(ctx);
  try {
    drawPips(ctx, row, v, color);
    drawFlashRing.call(this, ctx, row, color, state);
  } finally {
    restoreCtx(ctx, saved);
  }
}

export function drawHud(ctx, state) {
  if (!ctx) return;
  const v = this.v;
  if (!v || !v.k || !(Number(v.n) > 0)) return;

  const n = chargeCount(v);
  const color = kindColor(v.k);
  const label = kindLabel(v.k) + ' ' + n + '/' + PIP_COUNT;
  const view = viewSize(ctx);
  const x = Math.max(4, view.w - HUD_W - HUD_MARGIN);
  const y = Math.max(4, view.h - HUD_H - HUD_MARGIN - HUD_STACK_CLEAR);

  const saved = saveCtx(ctx);
  try {
    ctx.fillStyle = HUD_BG;
    ctx.fillRect(x, y, HUD_W, HUD_H);

    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    if (typeof ctx.strokeRect === 'function') {
      ctx.strokeRect(x + 0.5, y + 0.5, HUD_W - 1, HUD_H - 1);
    }

    ctx.fillStyle = color;
    ctx.font = HUD_FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    if (typeof ctx.fillText === 'function') {
      ctx.fillText(label, x + HUD_PAD + 1, y + 2);
    }

    drawTickBar(ctx, x, y, n, color);
  } finally {
    restoreCtx(ctx, saved);
  }
}

export const keys = {
  Slash(state) {
    if (state && typeof state.send === 'function') {
      state.send({ f: 'terrain-react', act: 'info' });
    }
    return true;
  },
};
