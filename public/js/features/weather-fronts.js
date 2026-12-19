// Weather front visuals: world tint discs with drifting particles and a top-left HUD strip.
// Reads the shared weather-fronts fragment; sends only the forecast action from the Period key.

const ID = 'weather-fronts';
const FRONT_COOLDOWN = 24;
const PARTICLE_COUNT = 24;
const PARTICLE_CAP = 72;
const CULL_DISTANCE = 1500;
const HUD_X = 12;
const HUD_Y = 56;
const HUD_W = 190;
const HUD_H = 24;
const BAR_X = HUD_X + 10;
const BAR_Y = HUD_Y + 17;
const BAR_W = HUD_W - 20;
const BAR_H = 4;

const KINDS = Object.freeze({
  rain: { hex: '#4aa3ff', rgb: '74,163,255', label: 'Rain' },
  sun: { hex: '#ffb347', rgb: '255,179,71', label: 'Harsh sun' },
  sand: { hex: '#d9b36c', rgb: '217,179,108', label: 'Sandstorm' },
  snow: { hex: '#dff3ff', rgb: '223,243,255', label: 'Snow' },
});

const clamp01 = n => (n < 0 ? 0 : n > 1 ? 1 : n);
const rgba = (kind, a) => `rgba(${kind.rgb},${a})`;

function visibleFronts(fr, cam) {
  const out = [];
  if (!Array.isArray(fr)) return out;
  const cx = Number.isFinite(cam?.x) ? cam.x : 0;
  const cy = Number.isFinite(cam?.y) ? cam.y : 0;
  for (const f of fr) {
    if (!f || !Number.isFinite(f.x) || !Number.isFinite(f.y)) continue;
    if (!Number.isFinite(f.r) || f.r <= 0) continue;
    if (Math.hypot(f.x - cx, f.y - cy) > CULL_DISTANCE) continue;
    out.push(f);
  }
  return out;
}

function paintDisc(ctx, f, kind) {
  const g = ctx.createRadialGradient(f.x, f.y, f.r * 0.2, f.x, f.y, f.r);
  g.addColorStop(0, rgba(kind, 0.1));
  g.addColorStop(1, rgba(kind, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
  ctx.fill();
}

function particleAt(f, now, i) {
  const angle = i * 0.785 + now / (700 + i * 37);
  const dist = (i * 53 + (now / 9) * (1 + (i % 3))) % f.r;
  return {
    x: f.x + Math.cos(angle) * dist,
    y: f.y + Math.sin(angle) * dist,
  };
}

function paintRain(ctx, f, kind, now, count) {
  ctx.strokeStyle = kind.hex;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.78;
  for (let i = 0; i < count; i++) {
    const p = particleAt(f, now, i);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x, p.y + 6);
    ctx.stroke();
  }
}

function paintSun(ctx, f, kind, now, count) {
  ctx.fillStyle = kind.hex;
  ctx.globalAlpha = 0.86;
  for (let i = 0; i < count; i++) {
    const p = particleAt(f, now, i);
    const rise = (now / 18 + i * 7) % 26;
    ctx.beginPath();
    ctx.arc(p.x, p.y - rise, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintSand(ctx, f, kind, now, count) {
  ctx.strokeStyle = kind.hex;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.7;
  for (let i = 0; i < count; i++) {
    const p = particleAt(f, now, i);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 9, p.y);
    ctx.stroke();
  }
}

function paintSnow(ctx, f, kind, now, count) {
  ctx.fillStyle = kind.hex;
  ctx.globalAlpha = 0.9;
  for (let i = 0; i < count; i++) {
    const p = particleAt(f, now, i);
    const fall = (now / 25 + i * 9) % 40;
    ctx.beginPath();
    ctx.arc(p.x, p.y + fall, 2, 0, Math.PI * 2);
    ctx.fill();
  }
}

const PAINTERS = Object.freeze({
  rain: paintRain,
  sun: paintSun,
  sand: paintSand,
  snow: paintSnow,
});

export default {
  id: ID,
  on: true,
  fr: [],
  v: null,

  onSnapshot(state, f) {
    if (!state || state.snap == null) {
      this.fr = [];
      this.v = null;
      return;
    }
    const sources = [f, state.f, state.snap?.f];
    let frag = null;
    for (const bag of sources) {
      if (!bag) continue;
      const hit = bag[ID] || (Array.isArray(bag.fr) ? bag : null);
      if (hit) {
        frag = hit;
        break;
      }
    }
    this.fr = frag?.fr || [];
    this.v = frag?.v?.[state.id] || null;
  },

  drawWorld(ctx, cam, state) {
    if (!ctx) return;
    const fronts = visibleFronts(this.fr, cam);
    if (!fronts.length) return;
    const now = Number.isFinite(state?.now) ? state.now : 0;
    const prevAlpha = ctx.globalAlpha;
    ctx.save();
    let remaining = PARTICLE_CAP;
    for (const f of fronts) {
      const kind = KINDS[f.k];
      const paint = PAINTERS[f.k];
      if (!kind || !paint) continue;
      ctx.globalAlpha = 1;
      paintDisc(ctx, f, kind);
      if (remaining <= 0) continue;
      const count = Math.min(PARTICLE_COUNT, remaining);
      paint(ctx, f, kind, now, count);
      remaining -= count;
    }
    ctx.globalAlpha = prevAlpha;
    ctx.restore();
  },

  drawHud(ctx, state) {
    const v = this.v;
    const kind = v && v.k ? KINDS[v.k] : null;
    if (!ctx || !kind) return;
    const raw = Number(v.c);
    const c = Number.isFinite(raw) ? Math.max(0, raw) : 0;
    const ready = 1 - clamp01(c / FRONT_COOLDOWN);
    const prevAlpha = ctx.globalAlpha;
    ctx.save();

    ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(18,20,30,0.72)';
    ctx.fillRect(HUD_X, HUD_Y, HUD_W, HUD_H);

    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(HUD_X + 0.5, HUD_Y + 0.5, HUD_W - 1, HUD_H - 1);

    ctx.fillStyle = kind.hex;
    ctx.fillRect(HUD_X, HUD_Y, 3, HUD_H);

    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(BAR_X, BAR_Y, BAR_W, BAR_H);
    ctx.fillStyle = kind.hex;
    ctx.fillRect(BAR_X, BAR_Y, BAR_W * ready, BAR_H);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = '600 12px sans-serif';
    ctx.fillStyle = '#f4f7fb';
    ctx.fillText(kind.label, HUD_X + 10, HUD_Y + 14);

    if (c > 0) {
      ctx.textAlign = 'right';
      ctx.font = '11px sans-serif';
      ctx.fillStyle = 'rgba(244,247,251,0.82)';
      ctx.fillText(`next in ${Math.ceil(c)}s`, HUD_X + HUD_W - 8, HUD_Y + 14);
    }

    ctx.globalAlpha = prevAlpha;
    ctx.restore();
  },

  keys: {
    Period(state, ev) {
      if (!state || typeof state.send !== 'function') return false;
      state.send({ f: ID, act: 'forecast' });
      return true;
    },
  },
};
