// Partner Sync HUD: sync pips, preferred-partner dial and trailing chevrons for the assist-link feature. Canvas only, no DOM.

const GREEN = '#7bd88f';
const GREY = '#9aa3ad';
const TRACK = 'rgba(154, 163, 173, 0.35)';
const DARK = 'rgba(0, 0, 0, 0.45)';
const CALL_CD = 12;
const PULSE_MS = 350;
const FONT = '600 11px system-ui, -apple-system, Segoe UI, sans-serif';

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

// Sized viewport in CSS px, derived from the active transform when available.
function viewSize(ctx) {
  const c = ctx.canvas;
  const t = typeof ctx.getTransform === 'function' ? ctx.getTransform() : null;
  const sx = t && t.a ? t.a : 1;
  const sy = t && t.d ? t.d : 1;
  return { w: (c?.width || 0) / sx, h: (c?.height || 0) / sy };
}

function drawPip(ctx, x, y, r, filled) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  if (filled) {
    ctx.fillStyle = GREEN;
    ctx.fill();
  } else {
    ctx.fillStyle = DARK;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = GREEN;
    ctx.stroke();
  }
}

function drawDial(ctx, x, y, r, v) {
  // Track ring.
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = TRACK;
  ctx.stroke();
  const ready = !(v.c > 0);
  if (ready) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = GREEN;
    ctx.stroke();
    return true;
  }
  // Grey arc fills clockwise as the call cooldown drains.
  const k = 1 - clamp(v.c / CALL_CD, 0, 1);
  if (k > 0) {
    const start = -Math.PI / 2;
    ctx.beginPath();
    ctx.arc(x, y, r, start, start + k * Math.PI * 2);
    ctx.lineWidth = 3;
    ctx.strokeStyle = GREY;
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  return false;
}

function drawHud(ctx, state) {
  const v = this.v;
  if (!v) return;
  const party = state?.me?.party;
  if (!Array.isArray(party) || !party.length) return;
  const { w, h } = viewSize(ctx);
  if (!w || !h) return;

  const n = clamp(v.n | 0, 0, 3);
  const pIdx = clamp(v.p | 0, 0, party.length - 1);
  const baseX = 16;
  const baseY = Math.max(24, h - 96);

  ctx.save();
  ctx.font = FONT;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineCap = 'round';

  // Three sync pips above the move bar.
  let cursor = baseX;
  for (let i = 0; i < 3; i++) {
    drawPip(ctx, cursor + 4, baseY, 4, i < n);
    cursor += 14;
  }
  if (n >= 2) {
    ctx.fillStyle = GREEN;
    ctx.fillText('SYNC', cursor + 2, baseY);
    cursor += 42;
  }
  cursor += 8;

  // Call cooldown dial, green ring when the call is ready.
  const dialX = cursor + 11;
  const dialR = 11;
  const ready = drawDial(ctx, dialX, baseY, dialR, v);
  cursor = dialX + dialR + 8;

  // Preferred partner name with its 1-based slot prefix.
  const partner = party[pIdx];
  const rawName = partner && typeof partner.sp === 'string' ? partner.sp : '';
  const label = rawName ? 'P' + (pIdx + 1) + ' ' + rawName : 'P' + (pIdx + 1);
  ctx.fillStyle = ready ? '#e8f2e9' : 'rgba(232, 242, 233, 0.75)';
  ctx.fillText(label, cursor, baseY);
  const labelW = typeof ctx.measureText === 'function' ? ctx.measureText(label).width : label.length * 6;
  cursor += labelW + 8;

  if (ready) {
    ctx.fillStyle = GREEN;
    ctx.fillText('-', cursor, baseY);
  }

  ctx.restore();
}

function drawChevron(ctx, x, y, ax, ay, size) {
  const nx = -ay;
  const ny = ax;
  ctx.beginPath();
  ctx.moveTo(x - ax * size + nx * size * 0.85, y - ay * size + ny * size * 0.85);
  ctx.lineTo(x + ax * size, y + ay * size);
  ctx.lineTo(x - ax * size - nx * size * 0.85, y - ay * size - ny * size * 0.85);
  ctx.stroke();
}

function drawWorld(ctx, cam, state) {
  const v = this.v;
  if (!v || !(v.n > 0)) return;
  const rows = state?.snap?.p;
  if (!Array.isArray(rows)) return;
  const row = rows.find(r => r && r.id === state.id);
  if (!row) return;
  const x = Number(row.x) || 0;
  const y = Number(row.y) || 0;
  const a = Number(row.a) || 0;
  const r0 = Number(row.r) || 20;
  const n = clamp(v.n | 0, 0, 3);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = GREEN;

  // Small chevrons trailing behind the trainer, opposite its aim.
  const ax = Math.cos(a);
  const ay = Math.sin(a);
  ctx.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    const dist = r0 + 14 + i * 9;
    const px = x - ax * dist;
    const py = y - ay * dist;
    ctx.globalAlpha = 0.4 + 0.2 * i;
    drawChevron(ctx, px, py, ax, ay, 4);
  }

  // Expanding pulse ring when a new assist lands.
  const pulseAt = this.pulseAt;
  if (Number.isFinite(pulseAt)) {
    const age = (Number(state.now) || 0) - pulseAt;
    if (age >= 0 && age < PULSE_MS) {
      const k = age / PULSE_MS;
      const radius = r0 + 12 + age / 10;
      ctx.globalAlpha = (1 - k) * 0.8;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export default {
  id: 'assist-link',
  on: true,

  onSnapshot(state, f) {
    const v = f?.['assist-link']?.v?.[state?.id] || null;
    const prevN = this.v && Number.isFinite(this.v.n) ? this.v.n : 0;
    if (v && Number.isFinite(v.n) && v.n > prevN) this.pulseAt = state.now;
    this.v = v;
  },

  drawHud,
  drawWorld,

  keys: {
    Minus(state, ev) {
      if (typeof state?.send === 'function') state.send({ f: 'assist-link', act: 'call' });
      return true;
    },
    Equal(state, ev) {
      if (typeof state?.send === 'function') state.send({ f: 'assist-link', act: 'cycle' });
      return true;
    },
  },
};
