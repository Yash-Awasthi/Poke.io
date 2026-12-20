// Sustain aura draw helpers: screen size, active hot labels, stack bar panel
// and Second Wind diamond.

import { HOT_GREEN, BAR_W, BAR_H, SEG_W } from './state.js';

export function screenSize(ctx) {
  const c = ctx?.canvas || {};
  let sx = 1,
    sy = 1;
  try {
    if (typeof ctx?.getTransform === 'function') {
      const m = ctx.getTransform();
      if (m && m.a > 0 && m.d > 0) {
        sx = m.a;
        sy = m.d;
      }
    }
  } catch {
    sx = 1;
    sy = 1;
  }
  const W = (Number.isFinite(c.width) ? c.width : 960) / sx;
  const H = (Number.isFinite(c.height) ? c.height : 540) / sy;
  return { W, H };
}

export function activeHots(me) {
  if (!Array.isArray(me?.hots)) return [];
  return me.hots.map(x => (x && typeof x === 'object' ? x.mv : x)).filter(x => x != null && x !== '');
}

export function drawDiamond(ctx, cx, cy, r, fill) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

export function drawStackPanel(ctx, state, v, x, y) {
  const h = Math.max(0, Math.min(3, Number.isFinite(v.h) ? v.h : 0));
  ctx.fillStyle = 'rgba(10, 18, 14, 0.72)';
  ctx.fillRect(x - 2, y - 2, BAR_W + 4, BAR_H + 4);
  for (let i = 0; i < 3; i++) {
    const sx = x + i * SEG_W;
    ctx.fillStyle = i < h ? HOT_GREEN : 'rgba(123, 216, 143, 0.16)';
    ctx.fillRect(sx + 1, y, SEG_W - 2, BAR_H);
  }
  ctx.strokeStyle = 'rgba(123, 216, 143, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x - 1.5, y - 1.5, BAR_W + 3, BAR_H + 3);

  const labels = activeHots(state.me);
  if (labels.length) {
    ctx.font = '10px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#d9f5e0';
    const text = labels
      .slice(0, 2)
      .map(s => String(s).slice(0, 14))
      .join(', ');
    ctx.fillText(text, x + BAR_W + 8, y + BAR_H / 2);
  }

  const party = Array.isArray(state.me?.party) ? state.me.party : [];
  const dots = Math.min(3, party.length);
  for (let i = 0; i < dots; i++) {
    const cx = x + 5 + i * 14;
    const cy = y + BAR_H + 12;
    const lit = (party[i]?.ht || 0) > 0;
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    if (lit) {
      ctx.fillStyle = HOT_GREEN;
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(123, 216, 143, 0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
}
