// Sustain aura HUD: orbit motes, stack bar, bench mend row and Second Wind pip. Canvas only, no DOM.
const HOT_GREEN = '#7bd88f';
const WIND_YELLOW = '#ffe066';
const WIND_GREY = '#6b7280';
const BAR_W = 72;
const BAR_H = 10;
const SEG_W = BAR_W / 3;
const RING_MS = 450;

function selfOf(ctx) {
  return ctx && typeof ctx === 'object' ? ctx : mod;
}

function screenSize(ctx) {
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

function activeHots(me) {
  if (!Array.isArray(me?.hots)) return [];
  return me.hots.map(x => (x && typeof x === 'object' ? x.mv : x)).filter(x => x != null && x !== '');
}

function drawDiamond(ctx, cx, cy, r, fill) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function drawStackPanel(ctx, state, v, x, y) {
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

const mod = {
  id: 'sustain-aura',
  on: true,
  v: null,
  show: true,
  westAt: -9999,
  _prevH: 0,

  onSnapshot(state, f) {
    const self = selfOf(this);
    const v = f?.['sustain-aura']?.v?.[state?.id] || null;
    self.v = v;
    const h = v && Number.isFinite(v.h) ? v.h : 0;
    if (v && self._prevH >= 3 && h < 3) self.westAt = state?.now ?? 0;
    self._prevH = v ? h : 0;
    if (!Number.isFinite(self.westAt)) self.westAt = -9999;
  },

  drawHud(ctx, state) {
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
  },

  drawWorld(ctx, cam, state) {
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
  },

  keys: {
    F3(state, ev) {
      const self = selfOf(this);
      self.show = self.show === false;
      if (typeof state?.send === 'function') state.send({ f: 'sustain-aura', act: 'info' });
      return true;
    },
  },
};

export default mod;
