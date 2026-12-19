// Terrain resonance HUD.
// Display-only client feature: reads the `terrain-react` fragment produced by
// shared/features/terrain-react.js and draws pips, a detonation flash, and a
// compact bottom-right status label. The Slash key asks the server for the
// current resonance line.

const TAU = Math.PI * 2;
const FLASH_MS = 500;
const FLASH_ALPHA = 0.7;
const PIP_COUNT = 3;
const PIP_RADIUS = 4;
const PIP_LINE_WIDTH = 1.5;
const RING_LINE_WIDTH = 3;
const HUD_W = 90;
const HUD_H = 18;
const HUD_MARGIN = 10;
const HUD_STACK_CLEAR = 64;
const HUD_PAD = 5;
const HUD_FONT = 'bold 10px system-ui, sans-serif';
const HUD_BG = 'rgba(10, 14, 20, 0.72)';
const HUD_DIM = 'rgba(184, 184, 184, 0.28)';

const COLORS = Object.freeze({
  conduct: '#ffe066',
  firePatch: '#ff7b4a',
  icePatch: '#8fd8ff',
});
const DEFAULT_COLOR = '#b8b8b8';

const LABEL = Object.freeze({
  conduct: 'Surge',
  firePatch: 'Wildfire',
  icePatch: 'Freeze',
});

function kindColor(kind) {
  return COLORS[kind] || DEFAULT_COLOR;
}

function kindLabel(kind) {
  return LABEL[kind] || String(kind || '');
}

function chargeCount(v) {
  if (!v) return 0;
  const n = Number(v.n);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.max(0, Math.min(PIP_COUNT, Math.floor(n)));
}

function rowFor(state) {
  const p = state && state.snap && state.snap.p;
  if (!Array.isArray(p)) return null;
  const id = state.id;
  return p.find(r => r && r.id === id) || null;
}

function saveCtx(ctx) {
  if (ctx && typeof ctx.save === 'function') {
    ctx.save();
    return true;
  }
  return false;
}

function restoreCtx(ctx, saved) {
  if (saved && ctx && typeof ctx.restore === 'function') ctx.restore();
}

function viewSize(ctx) {
  const canvas = ctx && ctx.canvas;
  let w = canvas && Number.isFinite(canvas.width) ? canvas.width : 0;
  let h = canvas && Number.isFinite(canvas.height) ? canvas.height : 0;
  let sx = 1;
  let sy = 1;
  if (ctx && typeof ctx.getTransform === 'function') {
    try {
      const m = ctx.getTransform();
      if (m) {
        if (Number.isFinite(m.a) && Math.abs(m.a) > 1e-6) sx = m.a;
        if (Number.isFinite(m.d) && Math.abs(m.d) > 1e-6) sy = m.d;
      }
    } catch (e) {
      sx = 1;
      sy = 1;
    }
  }
  if (w && sx !== 1) w /= sx;
  if (h && sy !== 1) h /= sy;
  return { w, h };
}

function drawPips(ctx, row, v, color) {
  const r = Number.isFinite(row.r) && row.r > 0 ? row.r : 20;
  const x = Number.isFinite(row.x) ? row.x : 0;
  const y = Number.isFinite(row.y) ? row.y : 0;
  const radius = r + 16;
  const filled = chargeCount(v);

  for (let i = 0; i < PIP_COUNT; i++) {
    const angle = -1.2 + i * 0.6 - Math.PI / 2;
    const px = x + Math.cos(angle) * radius;
    const py = y + Math.sin(angle) * radius;
    ctx.beginPath();
    ctx.arc(px, py, PIP_RADIUS, 0, TAU);
    if (i < filled) {
      ctx.fillStyle = color;
      ctx.fill();
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = PIP_LINE_WIDTH;
      ctx.stroke();
    }
  }
}

function drawFlashRing(ctx, row, color, state) {
  const flashAt = this.flashAt || -9999;
  const now = state && Number.isFinite(state.now) ? state.now : 0;
  const age = now - flashAt;
  if (age < 0 || age >= FLASH_MS) return;

  const r = Number.isFinite(row.r) && row.r > 0 ? row.r : 20;
  const x = Number.isFinite(row.x) ? row.x : 0;
  const y = Number.isFinite(row.y) ? row.y : 0;
  const ringRadius = r + 12 + age / 8;
  const fade = Math.max(0, Math.min(1, 1 - age / FLASH_MS));

  ctx.beginPath();
  ctx.arc(x, y, ringRadius, 0, TAU);
  ctx.globalAlpha = FLASH_ALPHA * fade;
  ctx.strokeStyle = color;
  ctx.lineWidth = RING_LINE_WIDTH;
  ctx.stroke();
}

function drawTickBar(ctx, x, y, n, color) {
  const innerW = HUD_W - (HUD_PAD + 1) * 2;
  const gap = 2;
  const segW = (innerW - gap * (PIP_COUNT - 1)) / PIP_COUNT;
  const segH = 3;
  const segY = y + HUD_H - segH - 2;

  for (let i = 0; i < PIP_COUNT; i++) {
    const segX = x + HUD_PAD + 1 + i * (segW + gap);
    ctx.fillStyle = i < n ? color : HUD_DIM;
    ctx.fillRect(segX, segY, segW, segH);
  }
}

export default {
  id: 'terrain-react',
  on: true,
  v: null,
  prevN: 0,
  flashAt: -9999,

  onSnapshot(state, f) {
    const prev = this.v || null;
    const prevN = Number.isFinite(this.prevN) ? this.prevN : 0;
    const raw = f && f['terrain-react'] && f['terrain-react'].v
      ? f['terrain-react'].v[state && state.id]
      : null;
    const v = raw && typeof raw === 'object' ? raw : null;
    const nextN = chargeCount(v);

    if (prev && prev.k && prevN > 0 && nextN === 0) {
      this.flashAt = state && Number.isFinite(state.now) ? state.now : 0;
    }

    this.v = v;
    this.prevN = nextN;
  },

  drawWorld(ctx, cam, state) {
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
  },

  drawHud(ctx, state) {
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
  },

  keys: {
    Slash(state) {
      if (state && typeof state.send === 'function') {
        state.send({ f: 'terrain-react', act: 'info' });
      }
      return true;
    },
  },
};
