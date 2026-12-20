// Ability link HUD: ring around the trainer while a 1-2a link flares,
// plus a bottom-right badge with the link label and cooldown bar.
// Fragment shape (shared feature `ability-link`): { v: { [pid]: { l, k, t, c, i } } }.

export const COLORS = {
  field: '#4aa3ff',
  power: '#ff7b4a',
  guard: '#7bd88f',
  spiky: '#c58bff',
};
export const DEFAULT_COLOR = '#e8d7a8';

export const BADGE_W = 150;
export const BADGE_H = 26;
export const BADGE_MARGIN = 12;
export const BAR_H = 4;
export const COOLDOWN_MAX = 18;
export const COOL_LEFT = 12;
export const COOL_ALPHA = 0.3;
export const GLOW_ALPHA = 0.25;
export const RING_PAD = 16;
export const RING_PULSE = 3;
export const SPARK_COUNT = 4;
export const SPARK_R = 2.4;

export function clamp(x, lo, hi) {
  return Math.max(lo, Math.min(hi, x));
}

export function kindColor(k) {
  return COLORS[k] || DEFAULT_COLOR;
}

export function viewSize(ctx) {
  const cv = ctx?.canvas;
  if (!cv) return { w: 960, h: 600 };
  let k = 1;
  if (typeof ctx.getTransform === 'function') {
    const m = ctx.getTransform();
    if (m && m.d) k = m.d;
  }
  return { w: (cv.width || 960) / k, h: (cv.height || 600) / k };
}

export function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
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
