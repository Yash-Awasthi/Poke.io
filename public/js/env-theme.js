// Pure environment tokens for the V1 "Field-Guide Ink" look.
// Zero imports; no DOM, randomness or clock reads. Node-importable ESM (ES2022 floor).

/** Master colour aliases from the V1 token system (spec §3.1-§3.2). */
export const COLORS = Object.freeze({
  ink: '#2b2338',
  inkSoft: '#4a4159',
  muted: '#6a6078',
  paper: '#fbf6e4',
  surface: '#fffdf6',
  sunken: '#e7dcc0',
  trim: '#b5810c',
  red: '#c4302f',
  blue: '#3060b0',
  blueDeep: '#203878',
  gold: '#f8d030',
  goldTint: '#fdf1b5',
  amber: '#f8b030',
  amberInk: '#8a5200',
  green: '#4fc46a',
  greenInk: '#1f6b38',
  info: '#40c8f8',
  infoInk: '#0b5c78',
  purple: '#7838c8',
  purpleHover: '#8848d8',
  purpleDeep: '#56268a',
  slate: '#565e7a',
  hpHigh: '#4fc46a',
  hpMid: '#f8d030',
  hpLow: '#f0564a',
  xp: '#40c8f8',
  quest: '#f8b030',
  statLow: '#f08a3c',
  track: '#3d3348',
  onDark: '#fffdf6',
  disabledFg: '#5a5168',
  overlayDanger: '#a32240',
  overlayFeed: '#4a3f60',
  focus: '#f8d030',
  stampMid: '#cfc8de',
  stampLow: '#a79fba',
  worldVoid: '#54806c',
  highlight: '#fff3c4',
  rimWarm: '#ffe08a',
  inkOnDark: '#cfc7e8',
});

/** World-layer aliases (ink, shadow, plate, glow) used by buildings, labels and pickups. */
export const ENV = Object.freeze({
  ink: COLORS.ink,
  inkSoft: COLORS.inkSoft,
  shadow: 'rgba(24,16,40,0.30)',
  shadowColor: '#181028',
  shadowRgb: Object.freeze([24, 16, 40]),
  shadowDom: '2px 3px 0 rgba(43,35,56,0.42)',
  shadowLip: COLORS.ink,
  shadowPressed: '1px 1px 0 #2b2338',
  shadowGroundSoft: 'rgba(24,16,40,0.22)',
  apron: 'rgba(24,16,40,0.28)',
  veil: 'rgba(0,0,0,0.20)',
  gloss: 'rgba(255,255,255,0.26)',
  spec: '#fffbe6',
  label: '#f8f8a0',
  plate: 'rgba(24,16,40,0.78)',
  glow: '#f8a0c0',
  worldVoid: COLORS.worldVoid,
  roofFallback: '#888888',
  emblemWhite: '#f8f8f0',
});

/** 13x13 gym and league emblem glyph: 'o' ink, 'E' emblem colour, 'W' emblem white. */
export const EMBLEM = Object.freeze([
  '....ooooo....',
  '...ooEEEoo...',
  '..oEEEEEEEo..',
  '.oEEEEEEEEEo.',
  'ooEEEEEEEEEoo',
  'oEEEEoooEEEEo',
  'ooooooWoooooo',
  'oWWWWoooWWWWo',
  'ooWWWWWWWWWoo',
  '.oWWWWWWWWWo.',
  '..oWWWWWWWo..',
  '...ooWWWoo...',
  '....ooooo....',
]);

/** Pokémon Center 64x64 palette (roof, wall, glass, door, sign, step). */
export const CENTER_PAL = Object.freeze({
  roofHi: '#f87a68',
  roofMid: '#e8483c',
  roofShade: '#b82c24',
  roofDeep: '#7c1c1c',
  wallHi: '#ffffff',
  wall: '#f8f8f0',
  wallShade: '#d0d0d8',
  base: '#c0c0cc',
  glass: '#5890f8',
  glassLo: '#3868c8',
  glassHi: '#c8e8ff',
  door: '#a8d0f8',
  doorLo: '#7c9cd0',
  doorHi: '#e0f4ff',
  doorSeam: '#3868c8',
  signW: '#f8f8f0',
  signR: '#e8483c',
  step: '#e8e8e0',
  stepLo: '#b8b8c0',
});

/** Gym 64x64 palette (wall, glass, door, step); the roof comes from the type colour. */
export const GYM_PAL = Object.freeze({
  wallHi: '#d0d0dc',
  wall: '#a8a8b8',
  wallShade: '#888898',
  glass: '#5890f8',
  glassLo: '#3868c8',
  glassHi: '#c8e8ff',
  door: '#d8d8e8',
  doorLo: '#a8a8c0',
  doorSeam: '#8888a0',
  step: '#d0d0dc',
  stepLo: '#9c9cac',
});

/** League building palette. */
export const LEAGUE = Object.freeze({ roof: '#7838c8', emblem: '#f8d030', trim: '#f8d030' });

/** Four cottage roof ramps used by HOUSE tiles and the village hamlet mosaic. */
export const HOUSE_ROOFS = Object.freeze([
  Object.freeze({ name: 'blue', hi: '#7c9ce8', mid: '#4c74cc', shade: '#34549c' }),
  Object.freeze({ name: 'terracotta', hi: '#f08c68', mid: '#cc6444', shade: '#9c442c' }),
  Object.freeze({ name: 'green', hi: '#6cbc80', mid: '#42905a', shade: '#2c6642' }),
  Object.freeze({ name: 'purple', hi: '#cc84d0', mid: '#a658ac', shade: '#7a3c80' }),
]);

/** Shared HOUSE and village palette. */
export const HOUSE_PAL = Object.freeze({
  ink: ENV.ink,
  wallHi: '#ffffff',
  wall: '#f8f8f0',
  wallShade: '#d0d0d8',
  glass: '#88c0f8',
  glassShade: '#5c94d8',
  glint: '#ffffff',
  shadow: ENV.apron,
});

/** Village hamlet layout: 4x3 HOUSE cells painted on a 64x64 canvas. */
export const VILLAGE = Object.freeze({
  cols: 4,
  rows: 3,
  topTransparent: 8,
  cellSize: 16,
  apronTop: 56,
  roofAt: (col, row) => (col + row) & 3,
});

/** Town label, plate, glow, cull and night-light constants. */
export const TOWN = Object.freeze({
  fontSize: 10,
  fallbackFontSize: 8,
  maxWidth: 240,
  maxPad: 8,
  maxChars: 29,
  anchorOffset: -24,
  plateFill: ENV.plate,
  platePad: 4,
  plateHeight: 15,
  plateBottomOffset: 11,
  plateRadius: 3,
  plateStroke: ENV.label,
  plateStrokePx: 1,
  textFill: ENV.label,
  textStroke: ENV.ink,
  textStrokeFactor: 2,
  glowColor: ENV.glow,
  glowRadius: 170,
  glowAlphaBase: 0.12,
  glowAlphaPulse: 0.05,
  cullPadMin: 200,
  cullPadFactor: 132,
  nightLightRadius: 260,
  nightLightAlpha: 0.9,
  villageNightLightRadius: 120,
  villageNightLightAlpha: 0.6,
});

/** Static pickup orb palette and geometry constants. */
export const ORB = Object.freeze({
  ink: ENV.ink,
  e: Object.freeze({
    kind: 'e',
    shape: 'disc',
    r: 4,
    haloR: 7.6,
    halo: 'rgba(248,232,120,0.38)',
    ringR: 6,
    coreR: 4,
    core: '#f8d848',
    hiR: 3.2,
    hiDx: -0.5,
    hiDy: -0.5,
    hi: '#f8e878',
    specR: 1.2,
    specDx: -1.5,
    specDy: -1.5,
    spec: '#ffffff',
  }),
  x: Object.freeze({
    kind: 'x',
    shape: 'rhombus',
    haloFactor: 1.9,
    halo: 'rgba(120,200,248,0.42)',
    ringPad: 2,
    core: '#4c9cf0',
    hiFactor: 0.6,
    hiDx: -0.18,
    hiDy: -0.18,
    hi: '#9cdcff',
    specFactor: 0.28,
    specDx: -0.35,
    specDy: -0.35,
    spec: '#ffffff',
    rMin: 4,
    rMax: 12,
    logK: 1.6,
    logBase: 4,
  }),
  badge: Object.freeze({
    item: Object.freeze({ haloR: 18, halo: 'rgba(255,255,255,0.40)', accentR: 0, accent: null, ringR: 15.5, plateR: 14, plate: '#f8f8f0' }),
    mega: Object.freeze({ haloR: 19, halo: 'rgba(224,96,232,0.45)', accentR: 17.5, accent: '#e060e8', ringR: 15.5, plateR: 14, plate: '#f8f8f0' }),
    dmax: Object.freeze({ haloR: 19, halo: 'rgba(248,64,96,0.45)', accentR: 17.5, accent: '#f84060', ringR: 15.5, plateR: 14, plate: '#f8f8f0' }),
  }),
  icon: Object.freeze({ size: 28, off: 14 }),
  fallback: Object.freeze({ size: 9, block: ENV.ink, dotSize: 3, dot: ENV.spec }),
  cap: Object.freeze({ full: 48, drawn: 96 }),
});

/** Minimap and world-map marker styles (1 px ink keyline on every marker). */
export const MARKER = Object.freeze({
  keyline: ENV.ink,
  keylineWidth: 1,
  me: Object.freeze({ fill: '#ffffff', shape: 'diamond', size: 6 }),
  boss: Object.freeze({ fill: '#c060ff', shape: 'disc', size: 7 }),
  npc: Object.freeze({ fill: '#f8d030', shape: 'disc', size: 4 }),
  battle: Object.freeze({ fill: '#f8a030', shape: 'disc', size: 4 }),
  wild: Object.freeze({ fill: '#f83838', shape: 'disc', size: 4 }),
  league: Object.freeze({ fill: '#f8d030', shape: 'disc', size: 5 }),
  gym: Object.freeze({ fill: '#e84038', shape: 'disc', size: 4 }),
  town: Object.freeze({ fill: '#ffffff', shape: 'disc', size: 4 }),
  village: Object.freeze({ fill: '#ffffff', shape: 'dot', size: 2 }),
  visited: Object.freeze({ stroke: '#58f8a8' }),
});

/** Procedural egg sprite palettes per rarity tier (BR-EGGS-S3); `pattern` selects the drawing in art/eggs.js. */
export const EGG_ART = Object.freeze({
  common: Object.freeze({ tier: 'common', pattern: 'spots', ink: ENV.ink, shell: '#f6ecd2', shade: '#d9c69c', hi: '#fffbe8', spot: '#6fbf62', accent: '#c9ec94', glow: 'rgba(180,230,150,0.45)' }),
  uncommon: Object.freeze({ tier: 'uncommon', pattern: 'bands', ink: ENV.ink, shell: '#7fc4ee', shade: '#4a8fc8', hi: '#e6f6ff', spot: '#ffd857', accent: '#fff4b8', glow: 'rgba(120,200,248,0.5)' }),
  rare: Object.freeze({ tier: 'rare', pattern: 'stars', ink: ENV.ink, shell: '#b48cf2', shade: '#7346c0', hi: '#f1e4ff', spot: '#ffd857', accent: '#fff2a8', glow: 'rgba(206,150,255,0.55)' }),
});

/** Continuous day tint constants: night falls as day drops below 0.55, dusk peaks at 0.35. */
export const DAY_TINT = Object.freeze({
  nightMax: 0.55,
  nightEnd: 0.55,
  nightSpan: 0.45,
  nightRgb: Object.freeze([18, 16, 44]),
  warmMax: 0.16,
  warmStart: 0.1,
  warmEnd: 0.6,
  warmSpan: 0.5,
  warmRgb: Object.freeze([248, 140, 60]),
});

/** Seed-7 town tier totals: 25 league, 114 gym, 44 town, 550 village. */
export const SEED7_TOWN_COUNTS = Object.freeze({ league: 25, gym: 114, town: 44, village: 550 });

// Tile ids follow shared/map.js T: GRASS 0, TALL 1, TREE 2, SAND 4, FLOWER 5, ROCK 9, SNOW 10,
// SNOWTREE 11, CAVE 13, CACTUS 14, PAVE 19, HOUSE 20, GRAVE 21, DEADGRASS 22, DEADTREE 23, PALM 24.
const UNDERLAY = Object.freeze({
  1: 'biome',
  2: 0,
  5: 'biome',
  9: 13,
  11: 10,
  14: 4,
  20: 19,
  21: 22,
  23: 22,
  24: 4,
});

const roundAlpha = n => Math.round(n * 1e6) / 1e6;
const clamp01 = n => (n < 0 ? 0 : n > 1 ? 1 : n);

/**
 * Experience orb radius: 4 + log10(v + 1) * 1.6, capped at 12.
 * Non-finite or negative values fall back to v = 0.
 * @param {number} v
 * @returns {number}
 */
export function xRadius(v) {
  const n = Number.isFinite(v) && v > 0 ? v : 0;
  return Math.min(ORB.x.rMax, ORB.x.rMin + Math.log10(n + 1) * ORB.x.logK);
}

/**
 * Static geometry for a pickup orb centred at (x, y).
 * Unknown kinds resolve to the item badge so drawing never throws.
 * @param {number} x
 * @param {number} y
 * @param {number} v
 * @param {string} kind 'e', 'x', 'mega', 'dmax', or any item id
 * @returns {object}
 */
export function orbShape(x, y, v, kind) {
  if (kind === 'e') {
    const s = ORB.e;
    return {
      kind: 'e',
      shape: 'disc',
      x,
      y,
      r: s.r,
      haloR: s.haloR,
      ringR: s.ringR,
      coreR: s.coreR,
      core: s.core,
      hiR: s.hiR,
      hiX: x + s.hiDx,
      hiY: y + s.hiDy,
      hi: s.hi,
      specR: s.specR,
      specX: x + s.specDx,
      specY: y + s.specDy,
      spec: s.spec,
    };
  }
  if (kind === 'x') {
    const s = ORB.x;
    const r = xRadius(v);
    return {
      kind: 'x',
      shape: 'rhombus',
      x,
      y,
      r,
      haloR: r * s.haloFactor,
      ringR: r + s.ringPad,
      coreR: r,
      core: s.core,
      hiR: r * s.hiFactor,
      hiX: x + s.hiDx * r,
      hiY: y + s.hiDy * r,
      hi: s.hi,
      specR: r * s.specFactor,
      specX: x + s.specDx * r,
      specY: y + s.specDy * r,
      spec: s.spec,
    };
  }
  const badgeKind = kind === 'mega' ? 'mega' : kind === 'dmax' ? 'dmax' : 'item';
  const b = ORB.badge[badgeKind];
  return {
    kind: badgeKind,
    shape: 'disc',
    x,
    y,
    r: b.plateR,
    haloR: b.haloR,
    ringR: b.ringR,
    accentR: b.accentR,
    accent: b.accent,
    plateR: b.plateR,
    plate: b.plate,
    iconX: x - ORB.icon.off,
    iconY: y - ORB.icon.off,
    iconSize: ORB.icon.size,
  };
}

/** V1 pickups are static: phase is always 0. V4 swaps the body for `now * 4 + o.id`. */
export function orbPulse(now, o) {
  return 0;
}

/** V1 town glow is static: phase is always 0. V4 swaps the body for `Math.sin(now * 2)`. */
export function townPulse(now) {
  return 0;
}

/** V1 halos are flat discs; V2 provides pre-rendered glow sprites through this seam. */
export function orbGlow() {
  return null;
}

/**
 * Single town tier classifier: league, gym, village, or plain town.
 * Null-safe: a missing town resolves to 'town'.
 * @param {object | null | undefined} t
 * @returns {'league' | 'gym' | 'village' | 'town'}
 */
export function townTier(t) {
  if (!t) return 'town';
  if (t.league) return 'league';
  if (t.gyms && t.gyms.length) return 'gym';
  if (t.village) return 'village';
  return 'town';
}

/**
 * Tile id drawn under a prop tile: a ground tile id, 'biome' for walkable cover, or null.
 * @param {number} t
 * @returns {number | 'biome' | null}
 */
export function underlayTile(t) {
  return Object.prototype.hasOwnProperty.call(UNDERLAY, t) ? UNDERLAY[t] : null;
}

/**
 * Town visibility cull padding in world px, wide enough that the label plate never pops at low zoom.
 * @param {number} z
 * @returns {number}
 */
export function cullPad(z) {
  if (!Number.isFinite(z) || z <= 0) return TOWN.cullPadMin;
  return Math.max(TOWN.cullPadMin, TOWN.cullPadFactor / z);
}

/**
 * Continuous time-of-day tint. Night alpha rises to 0.55 at day 0 and clears at 0.55;
 * warm dusk alpha peaks at 0.16 at day 0.35 and is zero outside [0.10, 0.60].
 * Alphas are rounded to 6 decimals so colour strings stay stable and continuous.
 * Non-finite day values are treated as 1 (zero tint).
 * @param {number} day
 * @returns {{day: number, nightA: number, warmA: number, night: string, warm: string}}
 */
export function dayTint(day) {
  const d = Number.isFinite(day) ? day : 1;
  const t = DAY_TINT;
  const nightA = roundAlpha(t.nightMax * clamp01((t.nightEnd - d) / t.nightSpan));
  const wave = d >= t.warmStart && d <= t.warmEnd ? Math.sin((Math.PI * (d - t.warmStart)) / t.warmSpan) : 0;
  const warmA = roundAlpha(t.warmMax * Math.max(0, wave));
  return {
    day: d,
    nightA,
    warmA,
    night: `rgba(${t.nightRgb.join(',')},${nightA})`,
    warm: `rgba(${t.warmRgb.join(',')},${warmA})`,
  };
}

/**
 * Deterministic grid Intersection-over-Union of the x-orb silhouette: ink disc radius R
 * against ink rhombus half-diagonal R, where R = orbShape(0, 0, v, 'x').ringR.
 * Samples n x n cell centres over [-R - 1, R + 1]^2. Default n = 1024 keeps
 * v = 0, 1, 999 and 99999 inside [0.635, 0.640].
 * @param {number} [v]
 * @param {number} [n]
 * @returns {number}
 */
export function silhouetteIoU(v = 0, n = 1024) {
  const R = orbShape(0, 0, v, 'x').ringR;
  const cells = Number.isFinite(n) && n > 0 ? Math.floor(n) : 1024;
  const lo = -R - 1;
  const step = (2 * R + 2) / cells;
  const r2 = R * R;
  let inter = 0;
  let union = 0;
  for (let i = 0; i < cells; i++) {
    const dx = lo + (i + 0.5) * step;
    const adx = Math.abs(dx);
    const dx2 = dx * dx;
    for (let j = 0; j < cells; j++) {
      const dy = lo + (j + 0.5) * step;
      const inDisc = dx2 + dy * dy <= r2;
      const inRhombus = adx + Math.abs(dy) <= R;
      if (inDisc || inRhombus) union++;
      if (inDisc && inRhombus) inter++;
    }
  }
  return union === 0 ? 0 : inter / union;
}
