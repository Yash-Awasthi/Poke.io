// Sustain aura hooks: snapshot tracking, HUD panel/motes/ring drawing and the
// F3 stack panel toggle with info request.

import { HOT_GREEN, WIND_YELLOW, WIND_GREY, BAR_W, BAR_H, RING_MS, selfOf } from './state.js';
import { screenSize, drawDiamond, drawStackPanel } from './draw.js';

export function onSnapshot(state, f) {
  const self = selfOf(this);
  const v = f?.['sustain-aura']?.v?.[state?.id] || null;
  self.v = v;
  const h = v && Number.isFinite(v.h) ? v.h : 0;
  if (v && self._prevH >= 3 && h < 3) self.westAt = state?.now ?? 0;
  self._prevH = v ? h : 0;
  if (!Number.isFinite(self.westAt)) self.westAt = -9999;
}

export function drawHud(ctx, state) {
  const self = selfOf(this);
  const v = self.v;
  if (!v) return;
  const party = Array.isArray(state?.me?.party) ? state.me.party : [];
  const hasActive = v.h > 0 || v.b > 0 || party.length > 0;
  if (!hasActive) return;
  const { H } = screenSize(ctx);
  const x = 12;
  const y = Math.max(64, H - 150);
  ctx.save();
  if (self.show !== false) drawStackPanel(ctx, state, v, x, y);
  const ready = v.w <= 0;
  if (self.show !== false || ready) {
    drawDiamond(ctx, x + BAR_W + (self.show !== false ? 112 : 10), y + BAR_H / 2, 6, ready ? WIND_YELLOW : WIND_GREY);
  }
  ctx.restore();
}

export function drawWorld(ctx, cam, state) {
  const self = selfOf(this);
  const v = self.v;
  const now = state?.now ?? 0;
  const rows = state?.snap?.p;
  const row = Array.isArray(rows) ? rows.find(r => r.id === state?.id) : null;
  if (!row) return;
  const r0 = row.r || 20;
  const cx = row.x || 0;
  const cy = row.y || 0;
  ctx.save();
  if (v && v.h > 0) {
    const n = Math.min(3, Math.floor(v.h)) + 1;
    ctx.fillStyle = HOT_GREEN;
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < n; i++) {
      const rad = r0 + 10 + i * 4;
      const ang = now / 500 + i * 1.3;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const age = now - (self.westAt ?? -9999);
  if (age >= 0 && age < RING_MS) {
    const k = age / RING_MS;
    ctx.globalAlpha = Math.max(0, 1 - k) * 0.85;
    ctx.strokeStyle = WIND_YELLOW;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r0 + 10 + k * 40, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export const keys = {
  F3(state, ev) {
    const self = selfOf(this);
    self.show = self.show === false;
    if (typeof state?.send === 'function') state.send({ f: 'sustain-aura', act: 'info' });
    return true;
  },
};
