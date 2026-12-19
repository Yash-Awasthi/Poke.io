// Render world-art part 1: environment zone overlays, hidden site helpers and relic discovery checks.
// Split from render.js top-level slice 1914-2774 (part 1: functions 1914-2171 + moved constants); pure ESM, no side effects.
import { FX_TOKENS, fxColors } from './fx-theme.js';
import { typeColor, rgba as rgbaCss } from './tokens.js';
import { rng } from './art/geom.js';
import { ring as fxRing } from './art/fx.js';

export const TWO_PI = Math.PI * 2;
// BR-ENVCOMBAT: environmental zone overlays keyed by snapshot `env`; colours come only from fxColors()/FX_TOKENS and reduced=true keeps every animated term static.
export const ENV_ZONE_STYLE = Object.freeze({
  ice: Object.freeze({ tint: fxColors('ice').fill, core: fxColors('ice').core, outerDash: Object.freeze([10, 6]), innerDash: Object.freeze([5, 7]), marks: 7 }),
  fire: Object.freeze({ tint: fxColors('fire').fill, core: fxColors('fire').core, outerDash: Object.freeze([9, 6]), innerDash: null, marks: 9 }),
  water: Object.freeze({ tint: fxColors('water').fill, core: fxColors('water').core, outerDash: Object.freeze([12, 6]), innerDash: Object.freeze([4, 8]), marks: 4 }),
  grass: Object.freeze({ tint: fxColors('grass').fill, core: fxColors('grass').core, outerDash: Object.freeze([6, 7]), innerDash: null, marks: 6 }),
});
// BR-EXPLORE: hidden sites keyed by snapshot `sites[].t`; labels and fills come only from typeColor()/FX_TOKENS, and the marker stays static while opts.motion (reduced motion) is set.
export const SITE_DEFAULT_R = 48;
export const SITE_MIN_R = 24;
export const SITE_MAX_R = 160;
export const SITE_CULL_PAD = 160;
export const SITE_DRAW_MAX = 48;
export const SITE_LABELS_MAX = 8;
export const SITE_FADE_ALPHA = 0.5;
export const SITE_PLATE_ALPHA = 0.8;
export const SITE_RING_DASH = Object.freeze([12, 7]);
export const SITE_STYLE = Object.freeze({
  cave: Object.freeze({ label: 'CAVE', fill: typeColor('rock'), glyph: 'arch' }),
  ruin: Object.freeze({ label: 'RUIN', fill: typeColor('psychic'), glyph: 'pillar' }),
  underwater: Object.freeze({ label: 'GROTTO', fill: typeColor('water'), glyph: 'wave' }),
  island: Object.freeze({ label: 'ISLAND', fill: typeColor('grass'), glyph: 'palm' }),
});
// BR-STORY-S2: regional relic markers (ground, minimap and world map) use tokens only; gold diamond hidden, heal check found.
export const RELIC_DRAW_MAX = 25;

export function envAlpha(v, fallback) {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
}

// BR-ENVCOMBAT: token-tinted floor disc (alpha carried by rgbaCss, never a raw colour).
export function envDisc(g, x, y, radius, color, alpha) {
  g.globalAlpha = 1;
  g.fillStyle = rgbaCss(color, envAlpha(alpha, 0));
  g.beginPath();
  g.arc(x, y, radius, 0, TWO_PI);
  g.fill();
}

// BR-ENVCOMBAT: overlay for hazard zones carrying `env` (ice/fire/water/grass) on top of drawZoneRing.
// reduced=true => fully static: no animated read of `now`, dash offsets stay 0 and alphas stay constant.
export function drawEnvZoneFx(g, zn, now, z, reduced) {
  if (!g || !zn || typeof zn !== 'object') return;
  const x = zn.x,
    y = zn.y,
    r = zn.r;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r <= 0) return;
  const env = zn.env;
  if (typeof env !== 'string' || !Object.hasOwn(ENV_ZONE_STYLE, env)) return;
  const style = ENV_ZONE_STYLE[env];
  const zz = Number.isFinite(z) && z > 0 ? z : 1;
  const t = Number.isFinite(now) ? now : 0;
  const animate = !reduced;
  const id = Number.isFinite(zn.id) ? zn.id : 0;
  const phase = (((id % 31) + 31) % 31) * 0.21;
  const rnd = rng(id);
  const ink = FX_TOKENS.ink;

  g.save();
  g.globalAlpha = 1;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;

  if (env === 'ice') {
    envDisc(g, x, y, r, style.tint, 0.18);
    envDisc(g, x, y, r * 0.62, style.core, 0.07);
    fxRing(g, x, y, r, {
      ink,
      color: style.core,
      inkPx: 7,
      colorPx: 3,
      z: zz,
      alpha: 0.86,
      dash: style.outerDash,
      dashOffset: animate ? -t * 14 : 0,
    });
    fxRing(g, x, y, r * 0.78, {
      ink,
      color: style.tint,
      inkPx: 4,
      colorPx: 2,
      z: zz,
      alpha: 0.74,
      dash: style.innerDash,
      dashOffset: animate ? t * 18 : 0,
    });
    g.globalAlpha = 1;
    for (let i = 0; i < style.marks; i++) {
      const a = rnd() * TWO_PI;
      const d = (0.12 + rnd() * 0.7) * r;
      const gx = x + Math.cos(a) * d;
      const gy = y + Math.sin(a) * d;
      const s = Math.max(3.5, Math.min(10, r * (0.045 + rnd() * 0.035)));
      const rot = rnd() * (Math.PI / 2);
      const twinkle = animate ? envAlpha(0.62 + 0.3 * Math.sin(t * 3.2 + phase + i * 1.7), 0.82) : 0.82;
      g.fillStyle = rgbaCss(style.core, twinkle);
      g.beginPath();
      for (let k = 0; k < 8; k++) {
        const ang = rot + k * (Math.PI / 4);
        const rad = k % 2 === 0 ? s : s * 0.36;
        const px = gx + Math.cos(ang) * rad;
        const py = gy + Math.sin(ang) * rad;
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
    }
  } else if (env === 'fire') {
    envDisc(g, x, y, r, style.tint, 0.16);
    envDisc(g, x, y, r * 0.56, style.core, 0.1);
    const ringAlpha = animate ? envAlpha(0.8 + 0.12 * Math.sin(t * 5 + phase), 0.84) : 0.84;
    fxRing(g, x, y, r, {
      ink,
      color: style.tint,
      inkPx: 7,
      colorPx: 3,
      z: zz,
      alpha: ringAlpha,
      dash: style.outerDash,
      dashOffset: animate ? -t * 22 : 0,
    });
    fxRing(g, x, y, r * 0.72, {
      ink,
      color: style.core,
      inkPx: 4,
      colorPx: 2,
      z: zz,
      alpha: 0.72,
      dash: style.innerDash,
      dashOffset: 0,
    });
    for (let i = 0; i < style.marks; i++) {
      const a = rnd() * TWO_PI;
      const d = r * (0.6 + rnd() * 0.3);
      const ex = x + Math.cos(a) * d;
      const ey = y + Math.sin(a) * d;
      const rad = Math.max(2.2, Math.min(5.5, r * (0.028 + rnd() * 0.022)));
      const flick = animate ? envAlpha(0.45 + 0.35 * Math.sin(t * 6.2 + phase + i * 1.9), 0.68) : 0.68;
      envDisc(g, ex, ey, rad, i % 3 === 0 ? style.core : style.tint, flick);
    }
  } else if (env === 'water') {
    envDisc(g, x, y, r, style.tint, 0.15);
    envDisc(g, x, y, r * 0.54, style.core, 0.06);
    fxRing(g, x, y, r, {
      ink,
      color: style.tint,
      inkPx: 6,
      colorPx: 3,
      z: zz,
      alpha: 0.8,
      dash: style.outerDash,
      dashOffset: animate ? -t * 18 : 0,
    });
    fxRing(g, x, y, r * 0.74, {
      ink,
      color: style.core,
      inkPx: 4,
      colorPx: 2,
      z: zz,
      alpha: 0.66,
      dash: style.innerDash,
      dashOffset: animate ? t * 12 : 0,
    });
    for (let i = 0; i < style.marks; i++) {
      const a = rnd() * TWO_PI;
      const d = rnd() * r * 0.55;
      const rx = x + Math.cos(a) * d;
      const ry = y + Math.sin(a) * d;
      const rr = Math.max(3, r * (0.055 + rnd() * 0.045));
      const ripple = animate ? envAlpha(0.34 + 0.14 * Math.sin(t * 2.4 + phase + i * 1.5), 0.38) : 0.38;
      g.globalAlpha = 1;
      g.strokeStyle = rgbaCss(style.core, ripple);
      g.lineWidth = 2 / zz;
      g.setLineDash([]);
      g.lineDashOffset = 0;
      g.beginPath();
      g.arc(rx, ry, rr, 0, TWO_PI);
      g.stroke();
    }
  } else if (env === 'grass') {
    envDisc(g, x, y, r, style.tint, 0.14);
    envDisc(g, x, y, r * 0.5, style.core, 0.05);
    fxRing(g, x, y, r, {
      ink,
      color: style.tint,
      inkPx: 6,
      colorPx: 3,
      z: zz,
      alpha: 0.8,
      dash: style.outerDash,
      dashOffset: animate ? -t * 12 : 0,
    });
    for (let i = 0; i < style.marks; i++) {
      const a = rnd() * TWO_PI;
      const d = rnd() * r * 0.74;
      const tx = x + Math.cos(a) * d;
      const ty = y + Math.sin(a) * d;
      const h = Math.max(4, Math.min(11, r * (0.055 + rnd() * 0.03)));
      const sway = animate ? Math.sin(t * 1.8 + phase + i * 1.3) * h * 0.14 : 0;
      g.globalAlpha = 1;
      g.strokeStyle = rgbaCss(style.core, 0.72);
      g.lineWidth = 2 / zz;
      g.lineCap = 'round';
      g.setLineDash([]);
      g.lineDashOffset = 0;
      g.beginPath();
      g.moveTo(tx - h * 0.45, ty + h * 0.25);
      g.lineTo(tx - h * 0.2 + sway, ty - h * 0.45);
      g.moveTo(tx, ty + h * 0.3);
      g.lineTo(tx + sway, ty - h * 0.6);
      g.moveTo(tx + h * 0.45, ty + h * 0.25);
      g.lineTo(tx + h * 0.2 + sway, ty - h * 0.45);
      g.stroke();
    }
  }

  g.globalAlpha = 1;
  g.setLineDash([]);
  g.lineDashOffset = 0;
  g.restore();
}

// BR-EXPLORE: clamp a site radius into a sane world range (missing or non-finite falls back to SITE_DEFAULT_R).
export function siteRadius(s) {
  const r = Number.isFinite(s?.r) ? s.r : SITE_DEFAULT_R;
  return Math.max(SITE_MIN_R, Math.min(SITE_MAX_R, r));
}

// BR-EXPLORE: deterministic seed from a site id (finite number kept, non-empty string hashed, otherwise the list index).
export function siteSeed(id, index) {
  if (typeof id === 'number' && Number.isFinite(id)) return id;
  if (typeof id === 'string' && id !== '') {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0;
    return h;
  }
  return Number.isFinite(index) ? index : 0;
}

// BR-EXPLORE: per-frame discovered id set from me.ds, else a disc id list (mine(p).disc is the id array), else the own snapshot row's ds; tolerates Sets and missing data.
export function siteDiscovered(me, snap) {
  const out = new Set();
  const asList = v => (Array.isArray(v) || v instanceof Set ? v : null);
  let list = asList(me?.ds) || asList(me?.disc);
  if (!list && Array.isArray(snap?.p)) {
    const own = snap.p.find(p => p && p.id === me?.id);
    list = asList(own?.ds) || asList(own?.disc);
  }
  if (list) {
    for (const id of list) {
      if (typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))) out.add(id);
    }
  }
  return out;
}

// BR-EXPLORE: raw id membership with string/number tolerance when the id is finite.
export function siteIsDiscovered(set, id) {
  if (!set || set.size === 0) return false;
  if (set.has(id)) return true;
  if (typeof id === 'number' && Number.isFinite(id)) return set.has(String(id));
  if (typeof id === 'string' && id !== '' && Number.isFinite(Number(id))) return set.has(Number(id));
  return false;
}

// BR-STORY-S2: relic discovery set from me.rs (snapshot row ids), me.relics (mine id list) or the own snapshot row's rs.
export function relicDiscovered(me, snap) {
  const out = new Set();
  const asList = v => (Array.isArray(v) || v instanceof Set ? v : null);
  let list = asList(me?.rs) || asList(me?.relics);
  if (!list && Array.isArray(snap?.p)) {
    const own = snap.p.find(p => p && p.id === me?.id);
    list = asList(own?.rs);
  }
  if (list) for (const id of list) if (typeof id === 'number' && Number.isFinite(id)) out.add(id);
  return out;
}

export function relicIsDiscovered(set, id) {
  return !!set && set.size > 0 && set.has(id);
}
