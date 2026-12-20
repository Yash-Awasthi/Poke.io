// Ability link HUD hooks: snapshot reader, world ring, HUD badge and keys.
// `this` is the parent default export so `this.v` tracks the link fragment.

import { BADGE_W, BADGE_H, BADGE_MARGIN, BAR_H, COOLDOWN_MAX, COOL_LEFT, COOL_ALPHA, GLOW_ALPHA, RING_PAD, RING_PULSE, SPARK_COUNT, SPARK_R, clamp, kindColor, viewSize, roundRect } from './model.js';

export function onSnapshot(state, f) {
  const snap = state?.snap;
  const id = state?.id;
  const v = id == null || !snap ? null : f?.['ability-link']?.v?.[id] || null;
  this.v = v && typeof v === 'object' ? v : null;
}

export function drawWorld(ctx, cam, state) {
  const v = this.v;
  if (!v) return;
  const snap = state?.snap;
  const row = snap && Array.isArray(snap.p) ? snap.p.find(r => r && r.id === state.id) : null;
  if (!row) return;
  const now = state?.now || 0;
  const col = kindColor(v.k);
  const r0 = row.r || 20;
  const t = v.t || 0;
  const c = v.c || 0;
  const radius = r0 + RING_PAD + (t > 0 ? RING_PULSE * Math.sin(now / 90) : 0);
  const x = row.x || 0;
  const y = row.y || 0;
  ctx.save();
  ctx.translate(x, y);
  ctx.lineCap = 'round';

  // Soft outer glow while the link is flaring.
  if (t > 0) {
    ctx.save();
    ctx.globalAlpha = GLOW_ALPHA;
    ctx.strokeStyle = col;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(0, 0, radius + 4, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Dashed link ring; dimmed while cooling.
  ctx.save();
  if (c > COOL_LEFT) ctx.globalAlpha = COOL_ALPHA;
  ctx.strokeStyle = col;
  ctx.lineWidth = 2.5;
  ctx.setLineDash([6, 5]);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Orbiting sparks while the flare runs.
  if (t > 0) {
    ctx.save();
    ctx.fillStyle = col;
    const base = now / 400;
    for (let i = 0; i < SPARK_COUNT; i++) {
      const a = base + i * 1.57;
      const sx = Math.cos(a) * radius;
      const sy = Math.sin(a) * radius;
      ctx.beginPath();
      ctx.arc(sx, sy, SPARK_R, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.restore();
}

export function drawHud(ctx, state) {
  const v = this.v;
  if (!v) return;
  const size = viewSize(ctx);
  const x = size.w - BADGE_W - BADGE_MARGIN;
  const y = size.h - BADGE_H - BADGE_MARGIN;
  const col = kindColor(v.k);
  const frac = 1 - clamp((v.c || 0) / COOLDOWN_MAX, 0, 1);
  ctx.save();
  roundRect(ctx, x, y, BADGE_W, BADGE_H, 6);
  ctx.fillStyle = 'rgba(18,20,28,0.82)';
  ctx.fill();
  ctx.strokeStyle = col;
  ctx.lineWidth = 1;
  ctx.stroke();

  const label = String(v.l || '');
  const partner = 'P' + ((v.i | 0) + 1);
  ctx.font = '11px ui-monospace,Menlo,Consolas,monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f5efe0';
  ctx.fillText(label, x + 7, y + (BADGE_H - BAR_H) / 2);

  ctx.textAlign = 'right';
  ctx.fillStyle = col;
  ctx.fillText(partner, x + BADGE_W - 7, y + (BADGE_H - BAR_H) / 2);

  const barX = x + 5;
  const barW = BADGE_W - 10;
  const barY = y + BADGE_H - BAR_H - 3;
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(barX, barY, barW, BAR_H);
  const fillW = Math.round(barW * frac);
  if (fillW > 0) {
    ctx.fillStyle = col;
    ctx.fillRect(barX, barY, fillW, BAR_H);
  }
  ctx.restore();
}

export const keys = {
  Quote(state, ev) {
    if (state && typeof state.send === 'function') {
      state.send({ f: 'ability-link', act: 'cycle' });
    }
    return true;
  },
};
