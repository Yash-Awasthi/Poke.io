// Stamped Ink world/label drawing helpers on a caller-supplied 2D context.
// Pure ESM: no DOM access at import, no timers, no random source. Every drawing helper balances
// save/restore so a caller never sees leaked line caps, joins, dash, alpha, font or text alignment.
import {
  FX_TOKENS,
  FX_STROKE,
  FX_TEXT,
  FX_CAPS,
  FX_CLASS,
  fxColors,
  typeCode,
  alphaAt,
  easeOutCubic,
  easeOutQuad,
  textStyle,
  damageKey,
  damageSlots,
  DAMAGE_SLOT_OFFSETS,
  safeRect,
} from '../fx-theme.js';

const TAU = Math.PI * 2;

// Static map of every FX_LIFE kind to how drawFxList renders it: world shapes, label-only, or world + label.
export const FX_KINDS_DRAWN = Object.freeze({
  ball: 'world',
  free: 'world',
  catch: 'world+label',
  raid: 'world+label',
  melee: 'world',
  aoe: 'world',
  quake: 'world',
  self: 'world',
  shield: 'world',
  weather: 'label',
  beam: 'world',
  strike: 'world+code',
  boom: 'world',
  zone: 'world',
  pop: 'world',
  dmg: 'label',
  ko: 'world',
  evo: 'world',
  lvl: 'world+label',
  stat: 'label',
  txt: 'label',
  form: 'world',
});

export const FX_ART = Object.freeze({ version: 1, kinds: Object.freeze(Object.keys(FX_KINDS_DRAWN)) });

const LABEL_ONLY = new Set(['dmg', 'txt', 'stat', 'weather']);
const PRIO_LABEL = new Set(Array.isArray(FX_CLASS.priorityLabel) ? FX_CLASS.priorityLabel : ['catch', 'raid', 'lvl']);

const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const posZ = (z, d = 1) => (Number.isFinite(z) && z > 0 ? z : d);
const clamp01 = v => (!Number.isFinite(v) ? 0 : v <= 0 ? 0 : v >= 1 ? 1 : v);
const baseAlpha = g => (Number.isFinite(g.globalAlpha) ? g.globalAlpha : 1);

// Coerces a numeric or string seed to an unsigned 32-bit integer. Strings hash with FNV-1a unless numeric.
function seedU32(seed) {
  if (typeof seed === 'number' && Number.isFinite(seed)) return seed >>> 0;
  if (typeof seed === 'string' && seed.trim() !== '' && Number.isFinite(Number(seed))) return Number(seed) >>> 0;
  const s = seed === null || seed === undefined ? '' : String(seed);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

// Linear congruential generator identical to the renderer's sequence: s = (s * 1664525 + 1013904223) >>> 0.
function makeRng(seed) {
  let s = seedU32(seed);
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

function strokeLine(g, x1, y1, x2, y2, color, width) {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
}

// Star polygon path: n * 2 alternating vertices, first at angle rot on r1, closed path.
export function star(g, x, y, r1, r2, n, rot = 0) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? r2 : r1;
    const a = rot + (i * Math.PI) / n;
    g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  g.closePath();
}

// Seeded lightning path: open polyline with segs - 1 jittered intermediate vertices.
export function zigzagPath(g, x1, y1, x2, y2, jag, segs = 7, seed = 0) {
  g.beginPath();
  g.moveTo(x1, y1);
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const count = Number.isFinite(segs) && segs >= 1 ? Math.floor(segs) : 7;
  const j = num(jag);
  const rnd = makeRng(seed);
  for (let i = 1; i < count; i++) {
    const k = i / count;
    const o = (rnd() - 0.5) * j * 2;
    g.lineTo(x1 + dx * k + nx * o, y1 + dy * k + ny * o);
  }
  g.lineTo(x2, y2);
}

// Shared multi-pass arc stroke used by ring and the FX branches (butt caps, miter joins, world-unit dash).
function ringPasses(g, x, y, r, passes, { z = 1, alpha = 1, a0 = 0, a1 = TAU, dash = null, dashOffset = 0, anticlockwise = false } = {}) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r < 0) return;
  const zz = posZ(z);
  const base = baseAlpha(g);
  const a = Number.isFinite(alpha) ? alpha : 1;
  g.save();
  g.globalAlpha = base * a;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  if (Array.isArray(dash) && dash.length) {
    g.setLineDash(dash.map(v => num(v)));
    g.lineDashOffset = num(dashOffset);
  } else {
    g.setLineDash([]);
    g.lineDashOffset = 0;
  }
  const s0 = Number.isFinite(a0) ? a0 : 0;
  const s1 = Number.isFinite(a1) ? a1 : TAU;
  for (const pass of passes) {
    if (!pass || !Number.isFinite(pass.px) || pass.px <= 0) continue;
    g.strokeStyle = pass.color;
    g.lineWidth = pass.px / zz;
    g.beginPath();
    g.arc(x, y, r, s0, s1, !!anticlockwise);
    g.stroke();
  }
  g.restore();
}

// Ring with optional ink under-stroke then colour stroke; dash is in world units.
export function ring(
  g,
  x,
  y,
  r,
  {
    ink = FX_TOKENS.ink,
    color = FX_TOKENS.white,
    inkPx = FX_STROKE.std.ink,
    colorPx = FX_STROKE.std.color,
    z = 1,
    a0 = 0,
    a1 = TAU,
    alpha = 1,
    dash = null,
    dashOffset = 0,
    anticlockwise = false,
  } = {},
) {
  ringPasses(
    g,
    x,
    y,
    r,
    [
      { color: ink, px: inkPx },
      { color, px: colorPx },
    ],
    { z, alpha, a0, a1, dash, dashOffset, anticlockwise },
  );
}

// Impact Stamp: outer star with ink keyline (deep types use paper), inner type-fill star, centre dot.
export function stamp(g, x, y, R, fill, core, { n = 6, rot = 0, deep = false, z = 1 } = {}) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(R) || R <= 0) return;
  const zz = posZ(z);
  const pts = Number.isFinite(n) && n >= 2 ? Math.floor(n) : 6;
  const ratio = pts === 4 ? 0.35 : pts === 8 ? 0.45 : 0.42;
  const r0 = num(rot);
  g.save();
  g.lineJoin = 'miter';
  g.lineCap = 'butt';
  g.setLineDash([]);
  g.lineDashOffset = 0;
  star(g, x, y, R, ratio * R, pts, r0);
  g.fillStyle = deep ? FX_TOKENS.paper : core;
  g.fill();
  g.strokeStyle = FX_TOKENS.ink;
  g.lineWidth = 3 / zz;
  g.stroke();
  star(g, x, y, 0.58 * R, 0.42 * 0.58 * R, pts, r0 + 0.3);
  g.fillStyle = fill;
  g.fill();
  g.beginPath();
  g.arc(x, y, 0.16 * R, 0, TAU);
  g.fillStyle = deep ? FX_TOKENS.white : core;
  g.fill();
  g.restore();
}

// Flat fill disc without keyline; alpha multiplies the caller's current alpha.
export function disc(g, x, y, r, fill, alpha = 1) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r < 0) return;
  const base = baseAlpha(g);
  const a = Number.isFinite(alpha) ? alpha : 1;
  g.save();
  g.globalAlpha = base * a;
  g.fillStyle = fill;
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
  g.restore();
}

// Round-capped slash with ink under-stroke, colour stroke and optional core stroke.
export function slash(g, x1, y1, x2, y2, color, { width = 4, core = null, z = 1, ink = true } = {}) {
  if (!g || ![x1, y1, x2, y2].every(Number.isFinite)) return;
  const zz = posZ(z);
  const w = Number.isFinite(width) && width > 0 ? width : 4;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.setLineDash([]);
  g.lineDashOffset = 0;
  if (ink) {
    g.strokeStyle = typeof ink === 'string' ? ink : FX_TOKENS.ink;
    g.lineWidth = (w + FX_STROKE.fine.ink) / zz;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  }
  g.strokeStyle = color;
  g.lineWidth = w / zz;
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
  if (core) {
    g.strokeStyle = core;
    g.lineWidth = (0.35 * w) / zz;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  }
  g.restore();
}

// Straight or electric beam: ink under-stroke, body, core. Electric uses a seeded zigzag (10 segs, jag 0.8w).
export function beam(g, x1, y1, x2, y2, w, fill, core, { z = 1, electric = false, seed = 0, now = 0, jag = null, segs = 10, alpha = 1, ink = FX_TOKENS.ink } = {}) {
  if (!g || ![x1, y1, x2, y2].every(Number.isFinite)) return;
  const zz = posZ(z);
  const ww = Number.isFinite(w) && w > 0 ? w : 0;
  const base = baseAlpha(g);
  g.save();
  g.globalAlpha = base * (Number.isFinite(alpha) ? alpha : 1);
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;
  const inkCol = typeof ink === 'string' ? ink : FX_TOKENS.ink;
  if (electric) {
    const jv = Number.isFinite(jag) ? jag : 0.8 * ww;
    const count = Number.isFinite(segs) && segs >= 1 ? Math.floor(segs) : 10;
    zigzagPath(g, x1, y1, x2, y2, jv, count, seed);
    const passes = [
      [inkCol, 0.8 * ww + 4 / zz],
      [fill, 0.8 * ww],
      [core, 0.3 * ww],
    ];
    for (const [color, lineWidth] of passes) {
      if (!color || !(lineWidth > 0)) continue;
      g.strokeStyle = color;
      g.lineWidth = lineWidth;
      g.stroke();
    }
  } else {
    const passes = [
      [inkCol, ww + 4 / zz],
      [fill, ww],
      [core, 0.35 * ww],
    ];
    for (const [color, lineWidth] of passes) {
      if (!color || !(lineWidth > 0)) continue;
      g.strokeStyle = color;
      g.lineWidth = lineWidth;
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
  }
  g.restore();
}

// Screen-space label plate: paper rim, ink rim, fill; T0 gold tags right of main; clamped into rect.
export function labelPlate(g, x, y, style, { alpha = 1, rect = null, measure = null, align = 'center' } = {}) {
  if (!g || !style) return null;
  const rawMain = style.main !== undefined ? style.main : style.text;
  let main = rawMain === undefined || rawMain === null ? '' : String(rawMain);
  const tags = [];
  if (Array.isArray(style.tags)) {
    for (const t of style.tags) {
      if (t === null || t === undefined) continue;
      const text = typeof t === 'string' ? t : String(t.text ?? '');
      if (!text) continue;
      tags.push({ text, fill: (t && t.fill) || FX_TOKENS.level });
    }
  }
  if (!main && !tags.length) return null;
  const px = style.px === 16 || style.px === 8 ? style.px : style.tier === 8 ? FX_TEXT.t0 : FX_TEXT.t1;
  const tierPx = px === 16 ? 16 : 8;
  const paperPx = tierPx === 16 ? FX_STROKE.text16.paper : FX_STROKE.text8.paper;
  const inkPx = tierPx === 16 ? FX_STROKE.text16.ink : FX_STROKE.text8.ink;
  const tpx = FX_TEXT.t0;
  const tagPaperPx = FX_STROKE.text8.paper;
  const tagInkPx = FX_STROKE.text8.ink;
  const gap = Number.isFinite(FX_TEXT.gap) ? FX_TEXT.gap : 4;
  const ell = FX_TEXT.ellipsis || '...';
  const base = baseAlpha(g);
  const a = Number.isFinite(alpha) ? alpha : 1;

  g.save();
  g.globalAlpha = base * a;
  g.lineJoin = 'round';
  g.textBaseline = 'alphabetic';
  g.textAlign = 'center';

  const mw = (text, p) => {
    if (typeof measure === 'function') {
      const m = measure(text, p);
      return Number.isFinite(m) ? m : 0;
    }
    g.font = `${p}px ${FX_TEXT.font}`;
    const m = g.measureText(text);
    return m && Number.isFinite(m.width) ? m.width : 0;
  };

  const tagWidths = tags.map(t => mw(t.text, tpx));
  const gapBefore = i => (main.length > 0 || i > 0 ? gap : 0);
  const tagsWidth = () => tagWidths.reduce((s, w, i) => s + gapBefore(i) + w, 0);

  let mainW = mw(main, px);
  let boxW = mainW + tagsWidth();
  let cx = Number.isFinite(x) ? x : 0;
  let cy = Number.isFinite(y) ? y : 0;

  if (Array.isArray(rect) && rect.length >= 4 && rect.slice(0, 4).every(Number.isFinite)) {
    const x0 = rect[0];
    const y0 = rect[1];
    const x1 = rect[2];
    const y1 = rect[3];
    const rectW = Math.max(0, x1 - x0);
    if (boxW > rectW && main.length > 0) {
      const target = rectW - tagsWidth();
      let cut = main.length;
      while (cut > 0 && mw(main.slice(0, cut) + ell, px) > target) cut--;
      main = cut > 0 ? main.slice(0, cut) + ell : ell;
      mainW = mw(main, px);
      boxW = mainW + tagsWidth();
    }
    if (boxW <= rectW) {
      const minX = x0 + boxW / 2;
      const maxX = x1 - boxW / 2;
      cx = Math.min(Math.max(cx, minX), maxX);
      cx = Math.round(cx);
      const half = boxW / 2;
      if (cx + half > x1) cx = Math.floor(x1 - half);
      if (cx - half < x0) cx = Math.ceil(x0 + half);
    } else {
      cx = x0;
    }
    const yLo = y0 + px;
    const yHi = y1;
    if (yLo <= yHi) {
      cy = Math.round(cy);
      cy = Math.max(yLo, Math.min(yHi, cy));
      if (cy - px < y0) cy = Math.ceil(yLo);
      if (cy > y1) cy = Math.floor(yHi);
    } else {
      cy = Math.floor(yHi);
    }
  } else {
    cx = Math.round(cx);
    cy = Math.round(cy);
  }

  const left = cx - boxW / 2;
  const mainCenter = tags.length ? Math.round(left + mainW / 2) : cx;
  if (main.length > 0) {
    g.font = `${px}px ${FX_TEXT.font}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    g.strokeStyle = FX_TOKENS.paper;
    g.lineWidth = paperPx;
    g.strokeText(main, mainCenter, cy);
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = inkPx;
    g.strokeText(main, mainCenter, cy);
    g.fillStyle = style.fill || FX_TOKENS.white;
    g.fillText(main, mainCenter, cy);
  }
  let cursor = left + mainW;
  for (let i = 0; i < tags.length; i++) {
    const w = tagWidths[i];
    cursor += gapBefore(i);
    const tx = Math.round(cursor + w / 2);
    cursor += w;
    g.font = `${tpx}px ${FX_TEXT.font}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    g.strokeStyle = FX_TOKENS.paper;
    g.lineWidth = tagPaperPx;
    g.strokeText(tags[i].text, tx, cy);
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = tagInkPx;
    g.strokeText(tags[i].text, tx, cy);
    g.fillStyle = tags[i].fill;
    g.fillText(tags[i].text, tx, cy);
  }
  g.restore();
  void align;
  return { x: cx, y: cy, width: boxW, text: main };
}

// Type-code plate: normalised to at most 3 characters; T1 16 px or T0 8 px.
export function codePlate(g, x, y, code, { fill = FX_TOKENS.white, tier = 16, alpha = 0.9, rect = null, measure = null } = {}) {
  let s = String(code || '?');
  if (s.length > 3) s = s.slice(0, 3);
  const px = tier === 8 ? FX_TEXT.t0 : FX_TEXT.t1;
  return labelPlate(g, x, y, { kind: 'code', text: s, main: s, tags: [], tier: px, px, fill, hold: 0.9, align: 'center' }, { alpha, rect, measure });
}

// World-space Poké Ball: top half red, bottom half paper, ink keyline and seam, paper button.
export function drawBall(g, x, y, r, rot = 0, z = 1) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r < 0) return;
  void posZ(z);
  g.save();
  g.translate(x, y);
  g.rotate(num(rot));
  g.fillStyle = FX_TOKENS.ballRed;
  g.beginPath();
  g.arc(0, 0, r, Math.PI, 0);
  g.fill();
  g.fillStyle = FX_TOKENS.paper;
  g.beginPath();
  g.arc(0, 0, r, 0, Math.PI);
  g.fill();
  g.strokeStyle = FX_TOKENS.ink;
  g.lineWidth = r * 0.22;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.beginPath();
  g.arc(0, 0, r, 0, TAU);
  g.stroke();
  g.beginPath();
  g.moveTo(-r, 0);
  g.lineTo(r, 0);
  g.stroke();
  g.fillStyle = FX_TOKENS.paper;
  g.beginPath();
  g.arc(0, 0, r * 0.3, 0, TAU);
  g.fill();
  g.stroke();
  g.restore();
}

function rhombusFill(g, cx, cy, d, fill) {
  g.beginPath();
  g.moveTo(cx, cy - d);
  g.lineTo(cx + d, cy);
  g.lineTo(cx, cy + d);
  g.lineTo(cx - d, cy);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
}

// Static V1 pickup: energy disc, value rhombus (radius from log10 v), or item badge with optional icon.
export function drawOrb(g, o, img = null, now = 0, z = 1) {
  if (!g || !o || !Number.isFinite(o.x) || !Number.isFinite(o.y)) return;
  void now;
  void z;
  const x = o.x;
  const y = o.y;
  g.save();
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;
  if (o.k === 'e') {
    disc(g, x, y, 7.6, 'rgba(248,232,120,0.38)', 1);
    disc(g, x, y, 6.0, FX_TOKENS.ink, 1);
    disc(g, x, y, 4.0, '#f8d848', 1);
    disc(g, x - 0.5, y - 0.5, 3.2, '#f8e878', 1);
    disc(g, x - 1.5, y - 1.5, 1.2, '#ffffff', 1);
  } else if (o.k === 'x') {
    const v = Number.isFinite(o.v) && o.v >= 0 ? o.v : 0;
    const r = Math.min(12, 4 + Math.log10(v + 1) * 1.6);
    rhombusFill(g, x, y, 1.9 * r, 'rgba(120,200,248,0.42)');
    rhombusFill(g, x, y, r + 2.0, FX_TOKENS.ink);
    rhombusFill(g, x, y, r, '#4c9cf0');
    rhombusFill(g, x - 0.18 * r, y - 0.18 * r, 0.6 * r, '#9cdcff');
    rhombusFill(g, x - 0.35 * r, y - 0.35 * r, 0.28 * r, '#ffffff');
  } else {
    const mega = o.k === 'mega';
    const dmax = o.k === 'dmax';
    disc(g, x, y, 18, mega ? 'rgba(224,96,232,0.45)' : dmax ? 'rgba(248,64,96,0.45)' : 'rgba(255,255,255,0.40)', 1);
    if (mega || dmax) {
      g.strokeStyle = mega ? '#e060e8' : '#f84060';
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(x, y, 17.5, 0, TAU);
      g.stroke();
    }
    disc(g, x, y, 15.5, FX_TOKENS.ink, 1);
    disc(g, x, y, 14, '#f8f8f0', 1);
    if (img && img.complete && img.naturalWidth) {
      g.drawImage(img, x - 14, y - 14, 28, 28);
    } else {
      g.fillStyle = FX_TOKENS.ink;
      g.fillRect(x - 4.5, y - 4.5, 9, 9);
      g.fillStyle = '#fffbe6';
      g.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
  }
  g.restore();
}

// Persistent hazard zone floor decal: translucent fill, dashed inked ring, 9 seeded decor marks.
// Returns the T0 code-plate descriptor anchored at the zone's lower rim.
export function drawZoneRing(g, zn, now, z = 1, motion = false) {
  const out = {
    code: typeCode(zn && zn.t),
    fill: fxColors(zn && zn.t).core,
    x: num(zn && zn.x),
    y: num(zn && zn.y) + num(zn && zn.r) - 14,
  };
  if (!g || !zn || !Number.isFinite(zn.x) || !Number.isFinite(zn.y) || !Number.isFinite(zn.r) || zn.r < 0) return out;
  const zz = posZ(z);
  const c = fxColors(zn.t);
  const t = num(now);
  g.save();
  g.globalAlpha = 1;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;
  disc(g, zn.x, zn.y, zn.r, c.fill, 0.2);
  ring(g, zn.x, zn.y, zn.r, {
    ink: FX_TOKENS.ink,
    color: c.fill,
    inkPx: FX_STROKE.std.ink,
    colorPx: FX_STROKE.std.color,
    z: zz,
    alpha: 0.7,
    dash: [10, 8],
    dashOffset: motion ? 0 : -t * 30,
  });
  const rnd = makeRng(zn.id);
  const shards = /spikes|stealth|debris/.test(zn.mv || '');
  for (let i = 0; i < 9; i++) {
    const a = rnd() * 7;
    const d = rnd() * zn.r * 0.85;
    const x = zn.x + Math.cos(a) * d;
    const y = zn.y + Math.sin(a) * d;
    if (shards) {
      const rot = rnd() * 7;
      g.globalAlpha = 1;
      star(g, x, y, 7, 3, 3, rot);
      g.fillStyle = c.fill;
      g.fill();
      g.strokeStyle = FX_TOKENS.ink;
      g.lineWidth = 2 / zz;
      g.stroke();
    } else {
      const rise = motion ? 0 : (t * 30 + i * 10) % 20;
      const alpha = motion ? 0.65 : 0.5 + 0.3 * Math.sin(t * 5 + i);
      disc(g, x, y - rise, 4, c.core, alpha);
    }
  }
  g.restore();
  return out;
}

// Zone decal plus its T0 code plate: screen-mapped via opts.screen, else a world-space T0 plate.
export function drawZone(g, zn, now, z = 1, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const desc = drawZoneRing(g, zn, now, z, !!o.motion);
  if (o.code === false) return desc;
  const rect = Array.isArray(o.rect) ? o.rect : null;
  const measure = typeof o.measure === 'function' ? o.measure : null;
  if (typeof o.screen === 'function') {
    const p = o.screen(desc.x, desc.y);
    const sx = p && Number.isFinite(p[0]) ? p[0] : desc.x;
    const sy = p && Number.isFinite(p[1]) ? p[1] : desc.y;
    codePlate(g, sx, sy, desc.code, { fill: desc.fill, tier: 8, alpha: 0.85, rect, measure });
    return { ...desc, sx, sy };
  }
  if (g) {
    const zz = posZ(z);
    const base = baseAlpha(g);
    g.save();
    g.globalAlpha = base * 0.85;
    g.font = `${FX_TEXT.t0 / zz}px ${FX_TEXT.font}`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    g.strokeStyle = FX_TOKENS.paper;
    g.lineWidth = FX_STROKE.text8.paper / zz;
    g.strokeText(desc.code, desc.x, desc.y);
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = FX_STROKE.text8.ink / zz;
    g.strokeText(desc.code, desc.x, desc.y);
    g.fillStyle = desc.fill;
    g.fillText(desc.code, desc.x, desc.y);
    g.restore();
  }
  return desc;
}

// World projectile: trail of newest samples, halo disc, type-coloured silhouette with ink keyline and core highlight.
export function drawProj(g, b, tr, now, z = 1, opts = {}) {
  if (!g || !b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return;
  const o = opts && typeof opts === 'object' ? opts : {};
  const motion = !!o.motion;
  const zz = posZ(z);
  if (b.ball) {
    drawBall(g, b.x, b.y, 9, motion ? 0 : num(now) * 15, zz);
    return;
  }
  const c = fxColors(b.t);
  const fill = c.fill;
  const core = c.core;
  const deep = !!c.deep;
  const shape = c.shape || 'star6';
  const r = Number.isFinite(b.r) && b.r > 0 ? b.r : 8;
  const idn = Math.trunc(num(b.id));
  const absId = Math.abs(idn);
  const tNow = num(now);
  const ang = num(b.a);

  const maxTrail = motion ? FX_CAPS.trailReduced : FX_CAPS.trails;
  const want = Number.isFinite(o.trailLen) ? o.trailLen : maxTrail;
  const trailLen = Math.max(0, Math.min(Math.floor(want), maxTrail));
  if (Array.isArray(tr) && trailLen > 0) {
    const start = Math.max(0, tr.length - trailLen);
    const n = tr.length - start;
    for (let i = 0; i < n; i++) {
      const pt = tr[start + i];
      if (!Array.isArray(pt)) continue;
      const px = pt[0];
      const py = pt[1];
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      const frac = i / Math.max(1, n - 1);
      disc(g, px, py, r * (0.35 + 0.5 * frac), fill, 0.1 + 0.3 * frac);
    }
  }
  disc(g, b.x, b.y, r * 1.6, core, 0.25);

  let spin = motion ? 0 : tNow * 1.6 + idn;
  if (shape === 'leaf') spin = motion ? 0 : tNow * 10 + idn;
  else if (shape === 'beads') spin = motion ? 0 : -(tNow * 6) + idn;
  else if (shape === 'star8') spin = motion ? 0 : tNow * 3 + idn;
  else if (shape === 'pebble' || shape === 'hex') spin = motion ? 0 : tNow * 3.6 + idn;
  else if (shape === 'halves') spin = motion ? 0 : tNow * 6 + idn;
  else if (shape === 'star5') spin = motion ? 0 : tNow * 5 + idn;

  const keyFillPath = (fillCol, drawPath, lwPx = 4) => {
    drawPath();
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = lwPx / zz;
    g.lineJoin = 'miter';
    g.lineCap = 'butt';
    g.stroke();
    g.fillStyle = fillCol;
    g.fill();
  };
  const discPath = (cx, cy, rad) => {
    g.beginPath();
    g.arc(cx, cy, rad, 0, TAU);
  };
  const fillDisc = (cx, cy, rad, col) => {
    if (!(rad > 0)) return;
    discPath(cx, cy, rad);
    g.fillStyle = col;
    g.fill();
  };
  const keyDisc = (cx, cy, rad, col) => keyFillPath(col, () => discPath(cx, cy, rad));
  const highlight = () => fillDisc(-0.3 * r, -0.3 * r, 0.26 * r, core);
  const whiteCore = () => fillDisc(-0.12 * r, -0.12 * r, 0.4 * r, FX_TOKENS.white);
  const paperCore = () => fillDisc(-0.18 * r, -0.18 * r, 0.36 * r, FX_TOKENS.paper);

  g.save();
  g.translate(b.x, b.y);
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;

  if (shape === 'comet') {
    g.rotate(ang);
    keyDisc(-1.45 * r, 0, 0.34 * r, core);
    keyDisc(-0.95 * r, 0, 0.5 * r, FX_TOKENS.super);
    keyDisc(-0.4 * r, 0, 0.68 * r, fill);
    keyFillPath(fill, () => {
      g.beginPath();
      g.moveTo(1.45 * r, 0);
      g.lineTo(-0.05 * r, -0.72 * r);
      g.lineTo(-0.05 * r, 0.72 * r);
      g.closePath();
    });
    highlight();
  } else if (shape === 'disc') {
    keyDisc(0, 0, r, fill);
    fillDisc(-0.3 * r, -0.3 * r, 0.3 * r, core);
    fillDisc(-0.36 * r, -0.36 * r, 0.14 * r, FX_TOKENS.white);
  } else if (shape === 'bolt') {
    keyDisc(0, 0, 0.85 * r, FX_TOKENS.paper);
    const brng = makeRng((absId * 131 + 17) >>> 0);
    for (let i = 0; i < 3; i++) {
      const ba = ang + i * (TAU / 3) + brng() * 0.5;
      const len = r * (1.45 + brng() * 0.3);
      zigzagPath(g, 0, 0, Math.cos(ba) * len, Math.sin(ba) * len, r * 0.35, 3, (absId + i * 29) >>> 0);
      g.strokeStyle = FX_TOKENS.ink;
      g.lineWidth = 4 / zz;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.stroke();
      g.strokeStyle = fill;
      g.lineWidth = 2.2 / zz;
      g.stroke();
    }
    fillDisc(-0.25 * r, -0.25 * r, 0.22 * r, core);
  } else if (shape === 'leaf') {
    g.rotate(spin);
    keyFillPath(fill, () => {
      g.beginPath();
      g.ellipse(0, 0, r * 1.3, r * 0.6, 0, 0, TAU);
    });
    g.beginPath();
    g.moveTo(-r * 1.2, 0);
    g.lineTo(r * 1.2, 0);
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 2 / zz;
    g.lineCap = 'round';
    g.stroke();
    highlight();
  } else if (shape === 'star4') {
    g.rotate(ang);
    keyFillPath(fill, () => star(g, 0, 0, r * 1.4, r * 0.5, 4, 0));
    highlight();
  } else if (shape === 'star8') {
    const steel = b.t === 'steel';
    g.rotate(steel ? spin : ang);
    keyFillPath(fill, () => star(g, 0, 0, r * 1.35, r * 0.6, 8, 0));
    if (steel) {
      fillDisc(-0.18 * r, -0.18 * r, 0.42 * r, FX_TOKENS.paper);
      fillDisc(-0.32 * r, -0.32 * r, 0.2 * r, core);
    } else if (deep) {
      whiteCore();
      highlight();
    } else {
      highlight();
    }
  } else if (shape === 'blob') {
    const wob = motion ? 0 : tNow;
    keyFillPath(fill, () => {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = i * (TAU / 10);
        const kk = r * (1 + Math.sin(wob * 12 + i * 2) * 0.15);
        const px = Math.cos(a) * kk;
        const py = Math.sin(a) * kk;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
    });
    whiteCore();
    highlight();
  } else if (shape === 'pebble') {
    g.rotate(spin);
    keyFillPath(fill, () => {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = i * (TAU / 8);
        const kk = r * (0.8 + ((i * 37 + absId) % 5) / 12);
        g.lineTo(Math.cos(a) * kk, Math.sin(a) * kk);
      }
      g.closePath();
    });
    highlight();
  } else if (shape === 'arcs') {
    g.rotate(ang);
    for (let i = 0; i < 2; i++) {
      const rad = r * (0.65 + i * 0.4);
      g.beginPath();
      g.arc(0, 0, rad, -1.05, 1.05);
      g.strokeStyle = FX_TOKENS.ink;
      g.lineWidth = (3.5 + 4) / zz;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.stroke();
      g.strokeStyle = fill;
      g.lineWidth = 3.5 / zz;
      g.stroke();
    }
    fillDisc(-0.3 * r, -0.3 * r, 0.24 * r, core);
  } else if (shape === 'rings') {
    for (let i = 0; i < 3; i++) {
      const rad = motion ? r * (0.55 + i * 0.3) : r * (0.5 + ((tNow * 3 + i / 3) % 1) * 0.9);
      g.save();
      g.globalAlpha = baseAlpha(g) * (1 - i * 0.25);
      g.beginPath();
      g.arc(0, 0, rad, 0, TAU);
      g.strokeStyle = FX_TOKENS.ink;
      g.lineWidth = 4 / zz;
      g.lineCap = 'butt';
      g.stroke();
      g.strokeStyle = fill;
      g.lineWidth = 2 / zz;
      g.stroke();
      g.restore();
    }
  } else if (shape === 'beads') {
    g.rotate(spin);
    keyDisc(-0.75 * r, 0, 0.5 * r, fill);
    keyDisc(0, 0, 0.65 * r, fill);
    keyDisc(0.75 * r, 0, 0.5 * r, fill);
    highlight();
  } else if (shape === 'hex') {
    g.rotate(spin);
    keyFillPath(fill, () => {
      g.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = i * (TAU / 6);
        const kk = r * (0.75 + ((i * 37 + absId) % 5) / 10);
        g.lineTo(Math.cos(a) * kk, Math.sin(a) * kk);
      }
      g.closePath();
    });
    highlight();
  } else if (shape === 'wisp') {
    keyDisc(0, 0, r, fill);
    fillDisc(0.5 * r, 0.45 * r, 0.3 * r, core);
    whiteCore();
    highlight();
  } else if (shape === 'halves') {
    g.rotate(spin);
    for (let i = 0; i < 2; i++) {
      g.beginPath();
      g.arc(0, 0, r * 0.9, i * Math.PI, i * Math.PI + 2.0);
      g.strokeStyle = FX_TOKENS.ink;
      g.lineWidth = 8 / zz;
      g.lineCap = 'butt';
      g.lineJoin = 'miter';
      g.stroke();
      g.strokeStyle = fill;
      g.lineWidth = 4 / zz;
      g.stroke();
    }
    keyDisc(-0.1 * r, -0.1 * r, 0.45 * r, FX_TOKENS.white);
    fillDisc(-0.25 * r, -0.25 * r, 0.2 * r, core);
  } else if (shape === 'crescent') {
    g.rotate(ang);
    keyDisc(0, 0, r, fill);
    fillDisc(-0.12 * r, -0.12 * r, 0.38 * r, FX_TOKENS.paper);
    g.beginPath();
    g.arc(-0.2 * r, 0, r * 0.85, -1.15, 1.15);
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 0.34 * r + 4 / zz;
    g.lineCap = 'round';
    g.stroke();
    g.strokeStyle = FX_TOKENS.paper;
    g.lineWidth = 0.34 * r;
    g.stroke();
    fillDisc(-0.35 * r, -0.35 * r, 0.2 * r, core);
  } else if (shape === 'star5') {
    g.rotate(spin);
    keyFillPath(fill, () => star(g, 0, 0, r * 1.3, r * 0.55, 5, 0));
    paperCore();
    highlight();
  } else {
    // star6 (normal) and fallback for any unknown shape family
    g.rotate(shape === 'star6' ? spin : motion ? 0 : tNow * 1.6 + idn);
    keyFillPath(fill, () => star(g, 0, 0, r * 1.25, r * 0.6, 6, 0));
    if (deep) whiteCore();
    else paperCore();
    highlight();
  }
  g.restore();
}

// World melee FX: style strokes (claw, bite, horn, tail, kick) plus the Impact Stamp and tackle speed lines.
export function drawMelee(g, f, k, { z = 1, motion = false } = {}) {
  if (!g || !f) return;
  const zz = posZ(z);
  const t = clamp01(k);
  const x = num(f.x);
  const y = num(f.y);
  const a = num(f.a);
  const r = Number.isFinite(f.r) && f.r > 0 ? f.r : 20;
  const c = fxColors(f.t);
  const fill = c.fill;
  const core = c.core;
  const deep = !!c.deep;
  let st = f.st;
  if (st !== 'claw' && st !== 'bite' && st !== 'horn' && st !== 'tail' && st !== 'kick' && st !== 'tackle' && st !== 'punch') st = 'punch';
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const base = baseAlpha(g);
  const alpha = alphaAt(t, 0.6);
  g.save();
  g.globalAlpha = base * (Number.isFinite(alpha) ? alpha : 1);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.setLineDash([]);
  g.lineDashOffset = 0;
  if (st === 'claw') {
    for (let i = -1; i <= 1; i++) {
      const nx = -sa * i * r * 0.35;
      const ny = ca * i * r * 0.35;
      const p0 = -0.7;
      const p1 = p0 + Math.min(1, t * 3) * 1.4;
      const x1 = x + nx + (ca * p0 - sa * 0.7) * r * 0.8;
      const y1 = y + ny + (sa * p0 + ca * 0.7) * r * 0.8;
      const x2 = x + nx + (ca * p1 - sa * (0.7 - (p1 - p0))) * r * 0.8;
      const y2 = y + ny + (sa * p1 + ca * (0.7 - (p1 - p0))) * r * 0.8;
      strokeLine(g, x1, y1, x2, y2, FX_TOKENS.ink, 8 / zz);
      strokeLine(g, x1, y1, x2, y2, fill, 4 / zz);
      strokeLine(g, x1, y1, x2, y2, FX_TOKENS.paper, 1.5 / zz);
    }
  } else if (st === 'bite') {
    const gap = r * 0.7 * (1 - Math.min(1, t * 2.5));
    g.save();
    g.translate(x, y);
    g.rotate(a + Math.PI / 2);
    for (const dir of [-1, 1]) {
      g.beginPath();
      g.arc(0, dir * gap, r * 0.7, dir < 0 ? Math.PI : 0, dir < 0 ? 0 : Math.PI, false);
      g.strokeStyle = FX_TOKENS.ink;
      g.lineWidth = 5 / zz;
      g.stroke();
      g.strokeStyle = FX_TOKENS.paper;
      g.lineWidth = 3 / zz;
      g.stroke();
      for (let i = -2; i <= 2; i++) {
        g.beginPath();
        g.moveTo(i * r * 0.22 - r * 0.09, dir * gap);
        g.lineTo(i * r * 0.22, dir * (gap - r * 0.28));
        g.lineTo(i * r * 0.22 + r * 0.09, dir * gap);
        g.closePath();
        g.fillStyle = FX_TOKENS.paper;
        g.fill();
        g.strokeStyle = FX_TOKENS.ink;
        g.lineWidth = 2 / zz;
        g.stroke();
      }
    }
    g.restore();
  } else if (st === 'horn') {
    const L = r * (0.4 + t * 1.2);
    const hx1 = x - ca * r;
    const hy1 = y - sa * r;
    const hx2 = x + ca * (L - r);
    const hy2 = y + sa * (L - r);
    strokeLine(g, hx1, hy1, hx2, hy2, FX_TOKENS.ink, 11 / zz);
    strokeLine(g, hx1, hy1, hx2, hy2, fill, 7 / zz);
    strokeLine(g, hx1, hy1, hx2, hy2, core, 2.5 / zz);
  } else if (st === 'tail' || st === 'kick') {
    const lw = 8 * (1 - t) + 2;
    const cx = x - ca * 0.4 * r;
    const cy = y - sa * 0.4 * r;
    const a0 = a - 1.6 + 0.6 * t;
    const a1 = a - 1.6 + 3.4 * t;
    g.beginPath();
    g.arc(cx, cy, r * 0.9, a0, a1);
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = (lw + 4) / zz;
    g.stroke();
    g.strokeStyle = fill;
    g.lineWidth = lw / zz;
    g.stroke();
    g.strokeStyle = core;
    g.lineWidth = (0.3 * lw) / zz;
    g.stroke();
  }
  const always = st === 'punch' || st === 'kick' || st === 'tackle';
  if (always || t > 0.5) {
    const s = r * (0.4 + 0.7 * (motion ? 1 : easeOutQuad(t)));
    stamp(g, x, y, s, fill, core, { n: st === 'punch' ? 8 : 6, rot: a, deep, z: zz });
    if (st === 'tackle') {
      g.strokeStyle = FX_TOKENS.paper;
      g.lineWidth = 2 / zz;
      g.lineCap = 'round';
      for (let i = 0; i < 5; i++) {
        const b = a + (i - 2) * 0.4;
        g.beginPath();
        g.moveTo(x + Math.cos(b) * s, y + Math.sin(b) * s);
        g.lineTo(x + Math.cos(b) * s * 1.6, y + Math.sin(b) * s * 1.6);
        g.stroke();
      }
    }
  }
  g.restore();
}

function makeLabel(f, prog) {
  const d = { kind: f.k, k: f.k, x: f.x, y: f.y, t0: f.t0, life: f.life, prog, f };
  if (f.id !== undefined) d.id = f.id;
  return d;
}

// Highest `cap` priority labels (newest last) plus up to `cap - priorityLabels` newest dynamic labels, in order.
function selectLabelDescriptors(produced, prioLabelSet) {
  const prio = [];
  const dyn = [];
  for (const d of produced) (prioLabelSet.has(d.kind) ? prio : dyn).push(d);
  const pKeep = prio.slice(Math.max(0, prio.length - FX_CAPS.priorityLabels));
  const used = pKeep.length ? pKeep : [];
  const dRoom = Math.max(0, Math.min(FX_CAPS.labels - used.length, FX_CAPS.labels - FX_CAPS.priorityLabels));
  const dKeep = dyn.slice(Math.max(0, dyn.length - dRoom));
  const keep = new Set(pKeep);
  for (const d of dKeep) keep.add(d);
  const out = [];
  for (const d of produced) if (keep.has(d)) out.push(d);
  return out;
}

// World FX pass: draws every live effect shape under the caps and queues screen-space label descriptors.
export function drawFxList(g, list, now, z = 1, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const labels = Array.isArray(o.labels) ? o.labels : [];
  const result = { shapes: 0, labels };
  if (!g || !Array.isArray(list) || !list.length) return result;
  const motion = !!o.motion;
  const zz = posZ(z);
  const screen = typeof o.screen === 'function' ? o.screen : null;
  const drawCodes = o.drawCodes !== false;
  const rect = Array.isArray(o.rect) ? o.rect : null;
  const measure = typeof o.measure === 'function' ? o.measure : null;
  const prioSet = new Set(Array.isArray(FX_CLASS.priority) ? FX_CLASS.priority : []);
  const tNow = Number.isFinite(now) ? now : 0;

  const live = [];
  for (const f of list) {
    if (!f || typeof f !== 'object') continue;
    if (!Number.isFinite(f.t0) || !Number.isFinite(f.life) || f.life <= 0) continue;
    const age = tNow - f.t0;
    if (!Number.isFinite(age) || age >= f.life) continue;
    live.push({ f, prog: clamp01(age / f.life) });
  }
  if (!live.length) return result;

  const prio = [];
  const reg = [];
  for (const e of live) {
    const kind = e.f.k;
    if (LABEL_ONLY.has(kind)) continue;
    if (!Object.prototype.hasOwnProperty.call(FX_KINDS_DRAWN, kind)) continue;
    if (prioSet.has(kind)) prio.push(e);
    else reg.push(e);
  }
  const pKeep = prio.slice(Math.max(0, prio.length - FX_CAPS.priorityShapes));
  const rRoom = Math.max(0, FX_CAPS.shapes - pKeep.length);
  const rKeep = reg.slice(Math.max(0, reg.length - rRoom));
  const selected = new Set(pKeep);
  for (const e of rKeep) selected.add(e);

  const produced = [];
  let shapes = 0;
  const baseA = () => baseAlpha(g);

  for (const e of live) {
    const f = e.f;
    const prog = e.prog;
    const kind = f.k;
    if (LABEL_ONLY.has(kind)) {
      produced.push(makeLabel(f, prog));
      continue;
    }
    if (!selected.has(e)) continue;
    const c = fxColors(f.t);
    const fill = c.fill;
    const core = c.core;
    const deep = !!c.deep;
    const x = num(f.x);
    const y = num(f.y);
    const r = Number.isFinite(f.r) && f.r > 0 ? f.r : 30;
    const ang = num(f.a);

    if (kind === 'melee') {
      drawMelee(g, f, prog, { z: zz, motion });
      shapes++;
    } else if (kind === 'beam') {
      const w0 = Number.isFinite(f.w) && f.w > 0 ? f.w : 20;
      const len = num(f.l);
      const ex = x + Math.cos(ang) * len;
      const ey = y + Math.sin(ang) * len;
      const w = w0 * (1 - 0.6 * prog);
      const electric = f.t === 'electric';
      const baseSeed = seedU32(num(f.x) * 31 + num(f.y) * 17 + num(f.id));
      const seed = motion ? baseSeed : seedU32(baseSeed + Math.floor(tNow * 12) * 1013904223);
      const a = alphaAt(prog, 0.3);
      beam(g, x, y, ex, ey, w, fill, core, { z: zz, electric, seed, now: tNow, alpha: a, ink: FX_TOKENS.ink });
      if (prog < 0.35) {
        const t = clamp01(prog / 0.35);
        const R = w * (0.6 + 0.3 * t);
        const keep = baseAlpha(g);
        g.save();
        g.globalAlpha = keep * a;
        stamp(g, x, y, R, fill, core, { n: 6, rot: ang, deep, z: zz });
        g.restore();
      }
      shapes++;
    } else if (kind === 'strike') {
      disc(g, x, y, r * prog, fill, 0.2);
      const ringAlpha = motion ? 0.8 : 0.72 + 0.18 * Math.sin(tNow * 4 * Math.PI);
      ring(g, x, y, r, {
        ink: FX_TOKENS.ink,
        color: FX_TOKENS.danger,
        inkPx: FX_STROKE.std.ink,
        colorPx: FX_STROKE.std.color,
        z: zz,
        alpha: ringAlpha,
        dash: [12, 8],
        dashOffset: motion ? 0 : -tNow * 30,
      });
      const code = typeCode(f.t);
      const codeFill = deep ? FX_TOKENS.white : core;
      if (screen && drawCodes) {
        const p = screen(x, y);
        const sx = p && Number.isFinite(p[0]) ? p[0] : x;
        const sy = p && Number.isFinite(p[1]) ? p[1] : y;
        codePlate(g, sx, sy, code, { fill: codeFill, tier: 16, alpha: 0.9, rect, measure });
      } else if (drawCodes) {
        produced.push({ kind: 'code', k: 'code', code, fill: codeFill, tier: 16, alpha: 0.9, x, y, rect });
      }
      shapes++;
    } else if (kind === 'boom') {
      const thunder = f.t === 'electric' || /thunder|bolt/.test(f.mv || '');
      const rocks = f.t === 'rock' || /meteor|stone|blades/.test(f.mv || '');
      const a = alphaAt(prog, 0.4);
      if (thunder && prog < 0.5) {
        const bucket = motion ? 0 : Math.floor(tNow * 12) * 1013904223;
        const h = seedU32(num(f.x) * 31 + num(f.y) * 17 + num(f.id) + bucket);
        const off = ((h % 2001) / 1000 - 1) * 20;
        const boltA = Math.max(0, 1 - prog / 0.5);
        g.save();
        g.globalAlpha = baseA() * boltA;
        g.lineCap = 'butt';
        g.lineJoin = 'miter';
        g.setLineDash([]);
        g.lineDashOffset = 0;
        zigzagPath(g, x + off, y - 700, x, y, 30, 12, h);
        g.strokeStyle = FX_TOKENS.ink;
        g.lineWidth = 14 / zz;
        g.stroke();
        g.strokeStyle = fill;
        g.lineWidth = 10 / zz;
        g.stroke();
        g.strokeStyle = core;
        g.lineWidth = 4 / zz;
        g.stroke();
        g.restore();
      }
      if (rocks && prog < 0.6) {
        const rr = r * 0.22;
        g.save();
        g.globalAlpha = baseA();
        for (let i = 0; i < 5; i++) {
          const rx = x + (i - 2) * r * 0.35;
          const ky = motion ? 1 : Math.min(1, prog * 2.5 + i * 0.08);
          const ry = y - 300 * (1 - ky);
          g.beginPath();
          g.arc(rx, ry, rr, 0, TAU);
          g.strokeStyle = FX_TOKENS.ink;
          g.lineWidth = 2 / zz;
          g.lineJoin = 'miter';
          g.stroke();
          g.fillStyle = fill;
          g.fill();
          g.beginPath();
          g.arc(rx - rr * 0.25, ry - rr * 0.25, rr * 0.35, 0, TAU);
          g.fillStyle = core;
          g.fill();
        }
        g.restore();
      }
      const coreR = r * (0.4 + 0.5 * (motion ? 1 : easeOutCubic(prog)));
      disc(g, x, y, coreR, FX_TOKENS.paper, 0.65 * alphaAt(prog, 0.3));
      const shockR = motion ? r : r * easeOutCubic(prog);
      ringPasses(
        g,
        x,
        y,
        shockR,
        [
          { color: FX_TOKENS.ink, px: FX_STROKE.bold.ink },
          { color: fill, px: FX_STROKE.bold.color },
          { color: core, px: 2 },
        ],
        { z: zz, alpha: a },
      );
      shapes++;
    } else if (kind === 'aoe') {
      const mainR = motion ? r : r * easeOutCubic(prog);
      const a = alphaAt(prog, 0.4);
      ringPasses(
        g,
        x,
        y,
        mainR,
        [
          { color: FX_TOKENS.ink, px: FX_STROKE.bold.ink },
          { color: fill, px: FX_STROKE.bold.color },
          { color: core, px: 2 },
        ],
        { z: zz, alpha: a },
      );
      ringPasses(
        g,
        x,
        y,
        0.7 * mainR,
        [
          { color: FX_TOKENS.ink, px: FX_STROKE.std.ink },
          { color: fill, px: FX_STROKE.std.color },
        ],
        { z: zz, alpha: 0.55 * a },
      );
      shapes++;
    } else if (kind === 'quake') {
      const rr = motion ? r : r * easeOutCubic(prog);
      ringPasses(
        g,
        x,
        y,
        rr,
        [
          { color: FX_TOKENS.ink, px: 12 },
          { color: fill, px: 6 },
          { color: core, px: 2 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.45) },
      );
      g.save();
      g.globalAlpha = baseA() * 0.5;
      g.strokeStyle = FX_TOKENS.crack;
      g.lineWidth = 3 / zz;
      g.lineCap = 'butt';
      g.lineJoin = 'miter';
      g.setLineDash([]);
      g.lineDashOffset = 0;
      for (let i = 0; i < 8; i++) {
        const ca = i * 0.785 + x;
        g.beginPath();
        g.moveTo(x + Math.cos(ca) * 20, y + Math.sin(ca) * 20);
        g.lineTo(x + Math.cos(ca + 0.2) * rr * 0.5, y + Math.sin(ca + 0.2) * rr * 0.5);
        g.lineTo(x + Math.cos(ca) * rr, y + Math.sin(ca) * rr);
        g.stroke();
      }
      g.restore();
      shapes++;
    } else if (kind === 'evo') {
      const rad = motion ? 160 : 30 + 130 * easeOutCubic(prog);
      ringPasses(
        g,
        x,
        y,
        rad,
        [
          { color: FX_TOKENS.ink, px: 14 },
          { color: FX_TOKENS.level, px: 8 },
          { color: FX_TOKENS.paper, px: 3 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.35) },
      );
      shapes++;
    } else if (kind === 'form') {
      const rad = motion ? 160 : 30 + 130 * easeOutCubic(prog);
      const hue = motion ? 'hsl(280,100%,65%)' : `hsl(${prog * 720},100%,65%)`;
      ringPasses(
        g,
        x,
        y,
        rad,
        [
          { color: FX_TOKENS.ink, px: 14 },
          { color: hue, px: 8 },
          { color: FX_TOKENS.paper, px: 2 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.35) },
      );
      shapes++;
    } else if (kind === 'zone') {
      const rad = motion ? r * 0.85 : r * (1 - 0.3 * prog);
      ringPasses(
        g,
        x,
        y,
        rad,
        [
          { color: FX_TOKENS.ink, px: FX_STROKE.bold.ink },
          { color: fill, px: FX_STROKE.bold.color },
          { color: core, px: 2 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.25) },
      );
      shapes++;
    } else if (kind === 'ball') {
      const a = alphaAt(prog, 0.5);
      g.save();
      g.globalAlpha = baseA() * a;
      drawBall(g, x, y, 12 + 6 * prog, motion ? 0 : 8 * prog, zz);
      g.restore();
      shapes++;
    } else if (kind === 'self') {
      const isHeal = typeof o.isHeal === 'function' ? !!o.isHeal(f) : !!f.heal;
      const col = isHeal ? FX_TOKENS.heal : fill;
      const rad = motion ? r * 2.1 : r * (1.1 + 1.0 * easeOutQuad(prog));
      ringPasses(
        g,
        x,
        y,
        rad,
        [
          { color: FX_TOKENS.ink, px: 9 },
          { color: col, px: 4 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.45) },
      );
      shapes++;
    } else if (kind === 'shield') {
      const rad = motion ? r * 1.8 : r * (1.4 + 0.5 * easeOutQuad(prog));
      ringPasses(
        g,
        x,
        y,
        rad,
        [
          { color: FX_TOKENS.ink, px: 9 },
          { color: FX_TOKENS.shield, px: 5 },
          { color: FX_TOKENS.paper, px: 1.5 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.35) },
      );
      shapes++;
    } else if (kind === 'pop') {
      const R = motion ? 18 : 18 * (0.5 + 0.5 * easeOutQuad(prog));
      g.save();
      g.globalAlpha = baseA() * alphaAt(prog, 0.5);
      stamp(g, x, y, R, fill, core, { n: 6, rot: 0, deep, z: zz });
      g.restore();
      shapes++;
    } else if (kind === 'ko') {
      const R = motion ? 32 : 40 * (0.5 + 0.5 * easeOutCubic(prog));
      const ratio = 0.42;
      g.save();
      g.globalAlpha = baseA();
      g.lineJoin = 'miter';
      g.lineCap = 'butt';
      g.setLineDash([]);
      g.lineDashOffset = 0;
      star(g, x, y, R, ratio * R, 6, 0);
      g.fillStyle = FX_TOKENS.paper;
      g.fill();
      g.strokeStyle = FX_TOKENS.ink;
      g.lineWidth = 4 / zz;
      g.stroke();
      star(g, x, y, 0.6 * R, 0.6 * ratio * R, 6, 0.3);
      g.fillStyle = '#a8a8b8';
      g.fill();
      g.restore();
      const rad = motion ? 64 : 20 + 44 * easeOutCubic(prog);
      ringPasses(
        g,
        x,
        y,
        rad,
        [
          { color: FX_TOKENS.ink, px: FX_STROKE.bold.ink },
          { color: FX_TOKENS.paper, px: 5 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.4) },
      );
      shapes++;
    } else if (kind === 'catch' || kind === 'raid') {
      const isRaid = kind === 'raid';
      const gold = isRaid ? FX_TOKENS.level : FX_TOKENS.capture;
      const baseR = isRaid ? 48 : 40;
      const grow = isRaid ? 44 : 36;
      const rad = motion ? baseR + grow : baseR + grow * easeOutCubic(prog);
      ringPasses(
        g,
        x,
        y,
        rad,
        [
          { color: FX_TOKENS.ink, px: 12 },
          { color: gold, px: 6 },
          { color: FX_TOKENS.paper, px: 2 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.45) },
      );
      const maxR = isRaid ? 36 : 28;
      const stR = motion ? maxR * 0.6 : maxR * easeOutCubic(Math.min(1, prog / 0.25));
      if (stR > 0) {
        g.save();
        g.globalAlpha = baseA() * 0.5;
        stamp(g, x, y - 12, stR, FX_TOKENS.paper, gold, { n: 6, rot: 0, deep: false, z: zz });
        g.restore();
      }
      produced.push(makeLabel(f, prog));
      shapes++;
    } else if (kind === 'free') {
      const rad = motion ? 54 : 34 + 26 * easeOutCubic(prog);
      ringPasses(
        g,
        x,
        y,
        rad,
        [
          { color: FX_TOKENS.ink, px: FX_STROKE.bold.ink },
          { color: FX_TOKENS.ballRed, px: 5 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.3) },
      );
      const dist = motion ? 54 : 24 + 30 * easeOutCubic(prog);
      g.save();
      g.globalAlpha = baseA() * 0.5;
      g.lineJoin = 'miter';
      g.lineCap = 'butt';
      g.setLineDash([]);
      g.lineDashOffset = 0;
      for (let i = 0; i < 4; i++) {
        const a = Math.PI / 4 + i * (Math.PI / 2);
        const sx = x + Math.cos(a) * dist;
        const sy = y - 8 + Math.sin(a) * dist;
        const cs = Math.cos(a);
        const sn = Math.sin(a);
        g.beginPath();
        g.moveTo(sx + cs * 9, sy + sn * 9);
        g.lineTo(sx - sn * 4.5, sy + cs * 4.5);
        g.lineTo(sx - cs * 4.5, sy - sn * 4.5);
        g.lineTo(sx + sn * 4.5, sy - cs * 4.5);
        g.closePath();
        g.strokeStyle = FX_TOKENS.ink;
        g.lineWidth = 2 / zz;
        g.stroke();
        g.fillStyle = FX_TOKENS.paper;
        g.fill();
      }
      g.restore();
      shapes++;
    } else if (kind === 'lvl') {
      const baseR = Number.isFinite(f.r) && f.r > 0 ? f.r : 30;
      const rad = motion ? baseR * 2.4 : baseR * (1.2 + 1.2 * easeOutCubic(prog));
      ringPasses(
        g,
        x,
        y,
        rad,
        [
          { color: FX_TOKENS.ink, px: FX_STROKE.bold.ink },
          { color: FX_TOKENS.level, px: 5 },
        ],
        { z: zz, alpha: alphaAt(prog, 0.4) },
      );
      produced.push(makeLabel(f, prog));
      shapes++;
    }
  }

  const kept = selectLabelDescriptors(produced, PRIO_LABEL);
  for (const d of kept) labels.push(d);
  result.shapes = shapes;
  return result;
}

// Screen-space label pass: caps to 32 (8 priority + 24 dynamic), stacks damage slots, rises, clamps and draws.
export function drawLabels(g, labels, opts = {}) {
  if (!g || !Array.isArray(labels) || !labels.length) return 0;
  const o = opts && typeof opts === 'object' ? opts : {};
  const W = Number.isFinite(o.W) ? o.W : 1280;
  const H = Number.isFinite(o.H) ? o.H : 800;
  const motion = !!o.motion;
  const coarse = !!o.coarse;
  const chatOpen = !!o.chatOpen;
  const cam = o.cam && Number.isFinite(o.cam.x) && Number.isFinite(o.cam.y) && Number.isFinite(o.cam.z) ? o.cam : { x: 0, y: 0, z: 1 };
  const shakeX = Number.isFinite(o.shakeX) ? o.shakeX : 0;
  const shakeY = Number.isFinite(o.shakeY) ? o.shakeY : 0;
  const measure = typeof o.measure === 'function' ? o.measure : null;
  const screen = typeof o.screen === 'function' ? o.screen : null;
  const now = Number.isFinite(o.now) ? o.now : null;
  const rect = Array.isArray(o.rect) && o.rect.length >= 4 ? o.rect : safeRect(W, H, coarse, chatOpen);

  const entries = [];
  for (const raw of labels) {
    if (!raw || typeof raw !== 'object') continue;
    const f = raw.f && typeof raw.f === 'object' ? raw.f : raw;
    const kind = raw.kind !== undefined ? raw.kind : f.k !== undefined ? f.k : typeof raw.k === 'string' ? raw.k : null;
    if (kind === 'code') {
      entries.push({ raw, f, kind, k: 0 });
      continue;
    }
    if (typeof kind !== 'string') continue;
    const t0 = Number.isFinite(raw.t0) ? raw.t0 : Number.isFinite(f.t0) ? f.t0 : NaN;
    const life = Number.isFinite(raw.life) ? raw.life : Number.isFinite(f.life) ? f.life : NaN;
    let prog;
    if (now !== null && Number.isFinite(t0) && Number.isFinite(life) && life > 0) {
      const age = now - t0;
      if (!Number.isFinite(age) || age >= life) continue;
      prog = clamp01(age / life);
    } else if (Number.isFinite(raw.prog)) {
      if (raw.prog >= 1) continue;
      prog = clamp01(raw.prog);
    } else if (Number.isFinite(raw.k)) {
      if (raw.k >= 1) continue;
      prog = clamp01(raw.k);
    } else {
      prog = 0;
    }
    entries.push({ raw, f, kind, k: prog });
  }
  if (!entries.length) return 0;

  const prio = [];
  const dyn = [];
  for (const e of entries) (PRIO_LABEL.has(e.kind) ? prio : dyn).push(e);
  const pKeep = prio.slice(Math.max(0, prio.length - FX_CAPS.priorityLabels));
  const dRoom = Math.max(0, Math.min(FX_CAPS.labels - pKeep.length, FX_CAPS.labels - FX_CAPS.priorityLabels));
  const dKeep = dyn.slice(Math.max(0, dyn.length - dRoom));
  const pSet = new Set(pKeep);
  const dSet = new Set(dKeep);
  const ordered = [];
  for (const e of entries) if (!PRIO_LABEL.has(e.kind) && dSet.has(e)) ordered.push(e);
  for (const e of entries) if (PRIO_LABEL.has(e.kind) && pSet.has(e)) ordered.push(e);

  let drawn = 0;
  const priorDmg = [];
  for (const e of ordered) {
    const raw = e.raw;
    if (e.kind === 'code') {
      let sx;
      let sy;
      if (Number.isFinite(raw.sx) && Number.isFinite(raw.sy)) {
        sx = raw.sx;
        sy = raw.sy;
      } else if (screen) {
        const p = screen(raw.x, raw.y);
        sx = p && p[0];
        sy = p && p[1];
      } else {
        sx = (num(raw.x) - cam.x) * cam.z + W / 2 + shakeX;
        sy = (num(raw.y) - cam.y) * cam.z + H / 2 + shakeY;
      }
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
      const code = raw.code !== undefined ? raw.code : typeCode(e.f && e.f.t);
      const res = codePlate(g, Math.round(sx), Math.round(sy), code, {
        fill: raw.fill || FX_TOKENS.white,
        tier: raw.tier === 16 ? 16 : 8,
        alpha: Number.isFinite(raw.alpha) ? raw.alpha : 0.85,
        rect,
        measure,
      });
      if (res) drawn++;
      continue;
    }
    const f = e.f;
    let style = null;
    try {
      style = textStyle(f);
    } catch {
      style = null;
    }
    if (!style) continue;
    const px = style.px === 16 || style.px === 8 ? style.px : Number.isFinite(style.px) ? style.px : style.tier === 8 ? FX_TEXT.t0 : FX_TEXT.t1;
    const tier = style.tier === 8 || style.tier === 16 ? style.tier : px === 16 ? 16 : 8;
    let sx;
    let sy;
    if (Number.isFinite(raw.sx) && Number.isFinite(raw.sy)) {
      sx = raw.sx;
      sy = raw.sy;
    } else if (screen) {
      const p = screen(f.x, f.y);
      sx = p && p[0];
      sy = p && p[1];
    } else {
      sx = (num(f.x) - cam.x) * cam.z + W / 2 + shakeX;
      sy = (num(f.y) - cam.y) * cam.z + H / 2 + shakeY;
    }
    if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
    sx = Math.round(sx);
    sy = Math.round(sy);
    if (e.kind === 'dmg') {
      const key = damageKey(f);
      let slot = damageSlots(priorDmg, key, FX_CAPS.labelSlots);
      if (!Number.isFinite(slot)) slot = 0;
      slot = Math.max(0, Math.min(Math.floor(slot), Math.max(0, (DAMAGE_SLOT_OFFSETS.length || 1) - 1), FX_CAPS.labelSlots - 1));
      const off = DAMAGE_SLOT_OFFSETS[slot] || [0, 0];
      sx += num(off[0]);
      sy += num(off[1]);
      priorDmg.push({ k: 'dmg', x: f.x, y: f.y, id: f.id, f });
    }
    const hold = motion
      ? Number.isFinite(style.holdReduced)
        ? style.holdReduced
        : FX_TEXT.holdReduced
      : e.kind === 'catch' || e.kind === 'raid'
        ? 0.65
        : Number.isFinite(style.hold)
          ? style.hold
          : FX_TEXT.hold;
    const base = Number.isFinite(style.base) ? style.base : e.kind === 'weather' ? 54 : e.kind === 'stat' ? -24 : tier === 16 ? FX_TEXT.baseT1 : FX_TEXT.baseT0;
    const riseMax = Number.isFinite(style.rise) ? style.rise : e.kind === 'weather' ? 24 : FX_TEXT.rise;
    const rise = motion ? 0 : riseMax * easeOutCubic(Math.min(1, e.k / 0.45));
    sy -= base + rise;
    const alpha = alphaAt(e.k, hold);
    const res = labelPlate(
      g,
      sx,
      sy,
      {
        text: style.text !== undefined ? style.text : style.main,
        main: style.main !== undefined ? style.main : style.text,
        tags: style.tags || [],
        px,
        tier,
        fill: style.fill || FX_TOKENS.white,
        icon: style.icon,
      },
      { alpha, rect, measure },
    );
    if (res) drawn++;
  }
  return drawn;
}

// Particle pass: drop-oldest cap, in-place expiry compaction, velocity integration (frozen under motion), shapes.
export function drawParticles(g, parts, now, dt, { partsCap = null, motion = false, particles = 'high' } = {}) {
  if (!Array.isArray(parts)) return 0;
  const cap = Number.isFinite(partsCap) && partsCap >= 0 ? Math.floor(partsCap) : motion || particles === 'low' ? FX_CAPS.partsLow : FX_CAPS.partsHigh;
  if (parts.length > cap) parts.splice(0, parts.length - cap);
  const tNow = Number.isFinite(now) ? now : 0;
  let w = 0;
  for (let r = 0; r < parts.length; r++) {
    const p = parts[r];
    if (!p || typeof p !== 'object') continue;
    if (!Number.isFinite(p.t0) || !Number.isFinite(p.life) || p.life <= 0) continue;
    const age = tNow - p.t0;
    if (!Number.isFinite(age) || age >= p.life) continue;
    const size = p.size === undefined ? 4 : p.size;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(size)) continue;
    parts[w++] = p;
  }
  parts.length = w;
  if (!w) return 0;
  const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (g) g.save();
  for (let i = 0; i < w; i++) {
    const p = parts[i];
    if (motion) {
      p.vx = 0;
      p.vy = 0;
    } else {
      const vx = Number.isFinite(p.vx) ? p.vx : 0;
      const vy = Number.isFinite(p.vy) ? p.vy : 0;
      const gr = Number.isFinite(p.g) ? p.g : 0;
      p.x += vx * d;
      p.y += vy * d;
      p.vy = (vy + gr * d) * 0.97;
      p.vx = vx * 0.97;
    }
    if (!g) continue;
    const alpha = Math.max(0, 1 - (tNow - p.t0) / p.life);
    g.globalAlpha = alpha;
    g.fillStyle = p.col;
    const size = p.size === undefined ? 4 : p.size;
    if (p.sh === 'plus') {
      g.fillRect(p.x - size, p.y - size / 3, size * 2, size * 0.66);
      g.fillRect(p.x - size / 3, p.y - size, size * 0.66, size * 2);
    } else if (p.sh === 'star') {
      star(g, p.x, p.y, size * 1.4, size * 0.5, 4, tNow * 4);
      g.fill();
    } else {
      g.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    }
  }
  if (g) g.restore();
  return parts.length;
}
