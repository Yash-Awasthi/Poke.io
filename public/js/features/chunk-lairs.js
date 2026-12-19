// Client HUD and ground overlay for chunk lairs (shared feature chunk-lairs).
// Draws dashed kind-coloured rings for nearby lairs, a discovery counter and a ping beacon.

const COLOURS = Object.freeze({
  cave: '#a58a6a',
  ruin: '#c9a24a',
  underwater: '#4aa3ff',
  island: '#e8d7a8',
});

const CULL_DIST = 1600;
const BEACON_MS = 2000;
const BEACON_TEXT = 'Lair ping sent';
const HUD_W = 110;
const HUD_H = 20;
const HUD_GAP = 4;
const HUD_PAD = 12;

function hudWidth(ctx) {
  const c = ctx.canvas;
  if (!c) return 1280;
  let sx = 1;
  if (typeof ctx.getTransform === 'function') {
    const m = ctx.getTransform();
    if (m && Number.isFinite(m.a) && m.a > 0) sx = m.a;
  }
  const w = Number.isFinite(c.width) && c.width > 0 ? c.width : 1280;
  return w / sx;
}

function drawChip(ctx, x, y, w, h, text) {
  ctx.fillStyle = 'rgba(12, 16, 24, 0.72)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') ctx.roundRect(x, y, w, h, 6);
  else ctx.rect(x, y, w, h);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f2f4f8';
  ctx.fillText(String(text), x + 8, y + h / 2 + 0.5);
}

const mod = {
  id: 'chunk-lairs',
  on: true,
  near: [],
  v: null,
  beaconUntil: 0,
  beaconText: '',
  lastBeacon: '',

  onSnapshot(state, f) {
    const frag =
      (f && typeof f === 'object' && f[mod.id]) ||
      (state && state.f && state.f[mod.id]) ||
      null;
    const sid = state ? state.id : null;
    this.near = Array.isArray(frag?.near) ? frag.near : [];
    this.v = (frag?.v && sid != null && frag.v[sid]) || null;
  },

  drawWorld(ctx, cam, state) {
    if (!ctx || !cam) return;
    const near = Array.isArray(this.near) ? this.near : [];
    if (!near.length) return;
    const now = Number(state?.now) || 0;
    const own = state?.snap?.p?.find(r => r.id === state.id) || null;

    for (const e of near) {
      if (!e || !Number.isFinite(e.x) || !Number.isFinite(e.y)) continue;
      if (Math.hypot(e.x - cam.x, e.y - cam.y) > CULL_DIST) continue;
      const col = COLOURS[e.k] || COLOURS.cave;
      const r = Number.isFinite(e.r) ? e.r : 0;
      if (r <= 0) continue;

      ctx.save();
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 8]);
      ctx.lineDashOffset = -now / 120;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
      ctx.stroke();

      if (
        own &&
        Number.isFinite(own.x) &&
        Number.isFinite(own.y) &&
        Math.hypot(own.x - e.x, own.y - e.y) <= r * 3
      ) {
        const d = Math.max(4, Math.min(9, r * 0.12));
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y - d);
        ctx.lineTo(e.x + d, e.y);
        ctx.lineTo(e.x, e.y + d);
        ctx.lineTo(e.x - d, e.y);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      ctx.setLineDash([]);
    }
  },

  drawHud(ctx, state) {
    if (!ctx) return;
    const v = this.v;
    const now = Number(state?.now) || 0;
    const showBeacon = Number(this.beaconUntil) > now;
    if (!v && !showBeacon) return;

    const W = hudWidth(ctx);
    const x = W - HUD_W - HUD_PAD;
    let y = HUD_PAD;

    ctx.save();
    ctx.font = '12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (v) {
      drawChip(ctx, x, y, HUD_W, HUD_H, `Lairs ${v.n ?? 0}`);
      y += HUD_H + HUD_GAP;
    }
    if (showBeacon) {
      drawChip(ctx, x, y, HUD_W, HUD_H, this.beaconText || BEACON_TEXT);
    }
    ctx.restore();
  },

  keys: {
    Backquote(state, ev) {
      if (!state || typeof state.send !== 'function') return false;
      state.send({ f: 'chunk-lairs', act: 'near' });
      const text = BEACON_TEXT;
      const until = (Number(state.now) || 0) + BEACON_MS;
      const self = this && typeof this === 'object' ? this : mod;
      self.lastBeacon = text;
      self.beaconText = text;
      self.beaconUntil = until;
      if (self !== mod) {
        mod.lastBeacon = text;
        mod.beaconText = text;
        mod.beaconUntil = until;
      }
      return true;
    },
  },
};

export default mod;
