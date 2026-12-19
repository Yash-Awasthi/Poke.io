// Fight rhythm HUD: renders the chain meter and the finisher halo from the shared fight-rhythm fragment.
// Draw hooks keep the canvas balanced with save/restore and never schedule timers or send input.

const ID = 'fight-rhythm';
const MAX_CHAIN = 6;

const BAR_W = 120;
const BAR_H = 14;
const SEGMENTS = 4;
const SEG_GAP = 4;
const BOTTOM_GAP = 64;
const SEG_W = (BAR_W - SEG_GAP * (SEGMENTS - 1)) / SEGMENTS;

const FILL = '#ffd166';
const EMPTY = '#5a5a5a';
const LABEL = '#ffe9a8';

function finite(n, fallback = 0) {
  return Number.isFinite(n) ? n : fallback;
}

function clampChain(n) {
  const k = Number(n);
  if (!Number.isFinite(k)) return 0;
  return Math.max(0, Math.min(MAX_CHAIN, k | 0));
}

// Convert backing-store pixels into the logical units of the current transform.
function viewport(ctx) {
  const canvas = ctx && ctx.canvas ? ctx.canvas : null;
  const bw = canvas && Number.isFinite(canvas.width) ? canvas.width : 0;
  const bh = canvas && Number.isFinite(canvas.height) ? canvas.height : 0;
  let sx = 1;
  let sy = 1;
  if (ctx && typeof ctx.getTransform === 'function') {
    try {
      const m = ctx.getTransform();
      if (m && Number.isFinite(m.a) && m.a > 0) sx = m.a;
      if (m && Number.isFinite(m.d) && m.d > 0) sy = m.d;
    } catch {
      sx = 1;
      sy = 1;
    }
  }
  return { w: bw / sx, h: bh / sy };
}

function drawMeter(ctx, n, now, view) {
  const cx = view.w / 2;
  const barBottom = view.h - BOTTOM_GAP;
  const barTop = barBottom - BAR_H;
  const left = cx - BAR_W / 2;
  const anchorY = barTop + BAR_H / 2;
  const filled = Math.min(SEGMENTS, n - 1);
  const showLabel = n >= 4;
  const pulse = showLabel ? 1 + 0.05 * Math.sin(finite(now) / 110) : 1;

  ctx.save();
  ctx.translate(cx, anchorY);
  ctx.scale(pulse, pulse);
  ctx.translate(-cx, -anchorY);

  for (let i = 0; i < SEGMENTS; i++) {
    const x = left + i * (SEG_W + SEG_GAP);
    if (i < filled) {
      ctx.fillStyle = FILL;
      ctx.fillRect(x, barTop, SEG_W, BAR_H);
    } else {
      ctx.strokeStyle = EMPTY;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, barTop + 0.5, SEG_W - 1, BAR_H - 1);
    }
  }

  if (showLabel) {
    ctx.fillStyle = LABEL;
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('RHYTHM', cx, barTop - 5);
  }

  ctx.restore();
}

function drawHalo(ctx, row, n, now) {
  const x = finite(row.x);
  const y = finite(row.y);
  const base = Number.isFinite(row.r) && row.r > 0 ? row.r : 20;
  const radius = base + 14;
  const alpha = 0.35 + 0.15 * Math.min(3, n - 2);
  const rot = finite(now) / 300;
  const span = (Math.PI * 2) / 3;
  const gap = span * 0.28;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = FILL;
  ctx.lineCap = 'round';

  ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    const start = rot + i * span + gap / 2;
    const end = rot + (i + 1) * span - gap / 2;
    ctx.beginPath();
    ctx.arc(x, y, radius, start, end);
    ctx.stroke();
  }

  if (n >= 5) {
    const inner = radius + 5;
    const outer = radius + 13;
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const a = rot + i * (Math.PI / 3);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      ctx.beginPath();
      ctx.moveTo(x + ca * inner, y + sa * inner);
      ctx.lineTo(x + ca * outer, y + sa * outer);
      ctx.stroke();
    }
  }

  ctx.restore();
}

const mod = {
  id: ID,
  on: true,
  n: 0,
  show: undefined,

  onSnapshot(state, f) {
    if (!state || state.snap == null) {
      this.n = 0;
      return;
    }
    const v = f?.[ID]?.v?.[state.id] || null;
    this.n = v ? clampChain(v.n) : 0;
  },

  drawWorld(ctx, cam, state) {
    if (!(this.n >= 3)) return;
    const rows = state?.snap?.p;
    if (!Array.isArray(rows)) return;
    const row = rows.find(r => r && r.id === state.id);
    if (!row) return;
    drawHalo(ctx, row, this.n, state?.now);
  },

  drawHud(ctx, state) {
    if (this.show === false || !(this.n >= 2)) return;
    drawMeter(ctx, this.n, state?.now, viewport(ctx));
  },

  keys: {
    Semicolon(state, ev) {
      const host = this && this !== mod.keys ? this : mod;
      host.show = host.show !== false ? false : true;
      if (host !== mod) mod.show = host.show;
      return true;
    },
  },
};

export default mod;
