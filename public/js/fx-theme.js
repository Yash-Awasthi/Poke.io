// Stamped Ink FX tokens and pure helpers: single source for effect colours, keyline widths,
// cast shadow geometry, lifetimes, caps, type palettes, label styles, particle budgets,
// damage outcome grammar and motion-safe effect tiers.
// Pure ESM with no dependencies and no browser globals, so Node tests can load it directly.

export const FX_TOKENS = Object.freeze({
  ink: '#2b2338',
  paper: '#fbf6e4',
  white: '#ffffff',
  ballRed: '#e83030',
  super: '#f86030',
  resist: '#c8c8c8',
  level: '#f8d030',
  capture: '#f8e030',
  captureRed: '#f85858',
  heal: '#4fc46a',
  healCore: '#d8f8e0',
  buff: '#f8b030',
  debuff: '#6090f8',
  shield: '#78f8c8',
  shieldFill: 'rgba(120,248,200,0.15)',
  danger: '#c4302f',
  dangerHot: '#f83838',
  br: '#c060ff',
  brFill: 'rgba(110,30,160,0.30)',
  brInner: 'rgba(255,255,255,0.70)',
  focus: '#5890f8',
  magic: '#d8a8ff',
  orbExp: '#f8f0a0',
  orbXp: '#c0e8ff',
  orbMega: '#e060e8',
  orbDmax: '#f84060',
  reticle: 'rgba(255,253,246,0.85)',
  orbExpHalo: 'rgba(248,232,120,0.35)',
  orbXpHalo: 'rgba(120,200,248,0.40)',
  orbItemHalo: 'rgba(255,255,255,0.40)',
  playerRing: 'rgba(255,255,255,0.70)',
  ground: '#181028',
  shadow: 'rgba(24,16,40,0.30)',
  ballShadow: 'rgba(24,16,40,0.18)',
  brDot: '#806040',
  crack: '#584020',
});

// Screen-pixel keyline widths; world-space widths divide by zoom.
export const FX_STROKE = Object.freeze({
  fine: Object.freeze({ ink: 4, color: 2, rim: 1 }),
  std: Object.freeze({ ink: 7, color: 3, rim: 2 }),
  bold: Object.freeze({ ink: 10, color: 6, rim: 2 }),
  text16: Object.freeze({ paper: 6, ink: 4, rim: 1 }),
  text8: Object.freeze({ paper: 4, ink: 2, rim: 1 }),
});

// One top-left light: every cast shadow falls down-right (dx > 0, dy > 0).
export const FX_SHADOW = Object.freeze({
  dx: 0.18,
  dy: 1.1,
  color: '#181028',
  rgb: Object.freeze([24, 16, 40]),
  alpha: 0.3,
  softAlpha: 0.22,
  ballAlpha: 0.18,
  rx: 0.9,
  ry: 0.3,
  tailRx: 0.8,
  tailRy: 0.3,
});

// Screen-space label typography: T1 16 px primary values, T0 8 px tags and long auxiliary text.
export const FX_TEXT = Object.freeze({
  font: '"Press Start 2P", monospace',
  t1: 16,
  t0: 8,
  rise: 28,
  riseReduced: 0,
  baseT1: 24,
  baseT0: 16,
  hold: 0.55,
  holdReduced: 0.65,
  longTxt: 20,
  gap: 4,
  fast: 0.45,
  maxSlots: 6,
  ellipsis: '...',
});

// Localized hit flash timing and paint values (never full-screen).
export const FX_FLASH = Object.freeze({
  ms: 80,
  rearmMs: 340,
  rearm: 0.34,
  alpha: 0.82,
  color: '#fff8e8',
});

// Client-side hard caps; the server snapshot budget is separate and unchanged.
export const FX_CAPS = Object.freeze({
  shapes: 48,
  priorityShapes: 16,
  labels: 32,
  priorityLabels: 8,
  labelSlots: 6,
  partsHigh: 1000,
  partsLow: 400,
  perEvent: 24,
  emitPerFrame: 240,
  trails: 6,
  trailReduced: 3,
  detailedProj: 24,
  drawnProj: 96,
  detailedZones: 12,
  drawnZones: 64,
  fullOrbs: 48,
  drawnOrbs: 96,
  entities: 48,
  weatherHigh: 160,
  weatherLow: 50,
  nightLights: 20,
  mapEntries: 256,
  backlog: 96,
  dialogQ: 12,
});

// Effect lifetimes in seconds. `txt` stores the maximum; use lifeFor(f) for the length formula.
export const FX_LIFE = Object.freeze({
  ball: 0.4,
  free: 0.55,
  catch: 1.6,
  raid: 1.6,
  melee: 0.28,
  aoe: 0.45,
  quake: 0.7,
  self: 0.6,
  shield: 0.4,
  weather: 1.2,
  beam: 0.32,
  strike: 0.5,
  boom: 0.6,
  zone: 0.3,
  pop: 0.3,
  dmg: 0.9,
  ko: 0.9,
  evo: 1.4,
  lvl: 1.2,
  stat: 0.8,
  txt: 1.7,
  form: 1.4,
});

// Core highlight colours per type (same keys as TYPE_COLORS).
export const FX_LIGHT = Object.freeze({
  normal: '#ffffff',
  fire: '#f8f8a0',
  water: '#c8e8ff',
  electric: '#ffffff',
  grass: '#c8f8a0',
  ice: '#ffffff',
  fighting: '#f8c0a0',
  poison: '#e0a0e0',
  ground: '#f8e8b0',
  flying: '#ffffff',
  psychic: '#ffd0e8',
  bug: '#e0f080',
  rock: '#e8d8a0',
  ghost: '#c8a8f8',
  dragon: '#c8b0ff',
  dark: '#a89888',
  steel: '#ffffff',
  fairy: '#fff0f8',
});

// Status chip entries: 3-letter code, dot colour, paper chip background and ink foreground.
// The badge text is the primary cue; dot colour and dash pattern are never colour-only.
export const FX_STATUS = Object.freeze({
  burn: Object.freeze({ code: 'BRN', dot: '#8e5234', bg: '#fbdabf', fg: '#2b2338' }),
  poison: Object.freeze({ code: 'PSN', dot: '#7d3781', bg: '#e4c8de', fg: '#2b2338' }),
  paralysis: Object.freeze({ code: 'PAR', dot: '#79661f', bg: '#f4eab1', fg: '#2b2338' }),
  sleep: Object.freeze({ code: 'SLP', dot: '#5e6376', bg: '#dee1e0', fg: '#2b2338' }),
  freeze: Object.freeze({ code: 'FRZ', dot: '#466d87', bg: '#d5eef2', fg: '#2b2338' }),
  confusion: Object.freeze({ code: 'CNF', dot: '#9c4064', bg: '#fdcfd7', fg: '#2b2338' }),
  trap: Object.freeze({ code: 'TRP', dot: '#6a6658', bg: '#e7e5d3', fg: '#2b2338' }),
  'leech-seed': Object.freeze({ code: 'SED', dot: '#4e6d43', bg: '#d9eec8', fg: '#2b2338' }),
});

// Per-type FX palette: fill copies TYPE_COLORS, core copies FX_LIGHT, deep marks the five
// types whose fill is dark against ink (they carry a light core detail and ink keyline).
export const TYPE_FX = Object.freeze({
  normal: Object.freeze({ fill: '#a8a878', core: '#ffffff', deep: false, code: 'N', shape: 'star6' }),
  fire: Object.freeze({ fill: '#f08030', core: '#f8f8a0', deep: false, code: 'F', shape: 'comet' }),
  water: Object.freeze({ fill: '#6890f0', core: '#c8e8ff', deep: false, code: 'W', shape: 'disc' }),
  electric: Object.freeze({ fill: '#f8d030', core: '#ffffff', deep: false, code: 'E', shape: 'bolt' }),
  grass: Object.freeze({ fill: '#78c850', core: '#c8f8a0', deep: false, code: 'G', shape: 'leaf' }),
  ice: Object.freeze({ fill: '#98d8d8', core: '#ffffff', deep: false, code: 'I', shape: 'star4' }),
  fighting: Object.freeze({ fill: '#c03028', core: '#f8c0a0', deep: true, code: 'FT', shape: 'star8' }),
  poison: Object.freeze({ fill: '#a040a0', core: '#e0a0e0', deep: true, code: 'P', shape: 'blob' }),
  ground: Object.freeze({ fill: '#e0c068', core: '#f8e8b0', deep: false, code: 'GD', shape: 'pebble' }),
  flying: Object.freeze({ fill: '#a890f0', core: '#ffffff', deep: false, code: 'FL', shape: 'arcs' }),
  psychic: Object.freeze({ fill: '#f85888', core: '#ffd0e8', deep: false, code: 'PS', shape: 'rings' }),
  bug: Object.freeze({ fill: '#a8b820', core: '#e0f080', deep: false, code: 'B', shape: 'beads' }),
  rock: Object.freeze({ fill: '#b8a038', core: '#e8d8a0', deep: false, code: 'R', shape: 'hex' }),
  ghost: Object.freeze({ fill: '#705898', core: '#c8a8f8', deep: true, code: 'GH', shape: 'wisp' }),
  dragon: Object.freeze({ fill: '#7038f8', core: '#c8b0ff', deep: true, code: 'D', shape: 'halves' }),
  dark: Object.freeze({ fill: '#705848', core: '#a89888', deep: true, code: 'DK', shape: 'crescent' }),
  steel: Object.freeze({ fill: '#b8b8d0', core: '#ffffff', deep: false, code: 'S', shape: 'star8' }),
  fairy: Object.freeze({ fill: '#ee99ac', core: '#fff0f8', deep: false, code: 'FA', shape: 'star5' }),
});

// Effect class lists used by caps, eviction and the motion-safe tier classifier.
export const FX_CLASS = Object.freeze({
  priority: Object.freeze(['strike', 'zone', 'shield', 'self', 'catch', 'raid', 'lvl', 'evo', 'form', 'ko']),
  label: Object.freeze(['dmg', 'txt', 'stat', 'weather', 'catch', 'raid', 'lvl']),
  priorityLabel: Object.freeze(['catch', 'raid', 'lvl']),
  dynamicLabel: Object.freeze(['dmg', 'txt', 'stat', 'weather']),
  particleOnly: Object.freeze(['roll', 'rustle', 'splash', 'shake', 'pick']),
  decor: Object.freeze(['roll', 'rustle', 'splash', 'shake', 'pick']),
  essential: Object.freeze([
    'ball',
    'free',
    'catch',
    'raid',
    'melee',
    'aoe',
    'quake',
    'self',
    'shield',
    'weather',
    'beam',
    'strike',
    'boom',
    'zone',
    'pop',
    'dmg',
    'ko',
    'evo',
    'lvl',
    'stat',
    'txt',
    'form',
  ]),
  ambient: Object.freeze(['roll', 'rustle', 'splash', 'shake', 'pick']),
});

// Maximum oscillation frequency for periodic pulses (Hz).
export const FX_PULSE_MAX = 2;

// Per-target damage label stack offsets in screen px.
export const DAMAGE_SLOT_OFFSETS = Object.freeze([Object.freeze([0, 0]), Object.freeze([-18, 10]), Object.freeze([18, 10]), Object.freeze([-36, 20]), Object.freeze([36, 20]), Object.freeze([0, 30])]);

// Plain-text resisted marker. feedback.damageLabel keeps its existing strings byte-compatible;
// consumers that want a resisted suffix in plain text use damageMarker(f) instead.
export const RESIST_MARK = '~';

const HEX_SHORT = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const HEX_LONG = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// Parses #rgb or #rrggbb (case-insensitive) into three 0..255 channels; invalid input returns null.
function parseHex(hex) {
  if (typeof hex !== 'string') return null;
  const s = hex.trim();
  let m = HEX_LONG.exec(s);
  if (m) return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
  m = HEX_SHORT.exec(s);
  if (m) return [parseInt(m[1] + m[1], 16), parseInt(m[2] + m[2], 16), parseInt(m[3] + m[3], 16)];
  return null;
}

// sRGB channel 0..255 to linear light.
function linearChannel(c) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

// WCAG 2.1 relative luminance of a hex colour; invalid input returns 0.
export function luminance(hex) {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  return 0.2126 * linearChannel(rgb[0]) + 0.7152 * linearChannel(rgb[1]) + 0.0722 * linearChannel(rgb[2]);
}

// WCAG 2.1 contrast ratio between two hex colours (>= 1 on valid input); invalid input returns 0.
export function contrast(a, b) {
  const ra = parseHex(a);
  const rb = parseHex(b);
  if (!ra || !rb) return 0;
  const la = luminance(a);
  const lb = luminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

// Resolves a type name to its TYPE_FX entry; unknown, missing or non-string names fall back to normal.
export function fxColors(type) {
  if (typeof type !== 'string') return TYPE_FX.normal;
  return hasOwn(TYPE_FX, type) ? TYPE_FX[type] : TYPE_FX.normal;
}

// Single- to two-letter type code used on zones, strikes and fallback discs.
export function typeCode(type) {
  return fxColors(type).code;
}

// Lifetime in seconds for an effect record { k, s? }; unknown or invalid records return 0.
export function lifeFor(f) {
  if (!f || typeof f !== 'object') return 0;
  const k = f.k;
  if (typeof k !== 'string') return 0;
  if (k === 'txt') {
    const len = typeof f.s === 'string' ? f.s.length : 0;
    return Math.min(FX_LIFE.txt, 1 + 0.03 * Math.max(0, len - 12));
  }
  return hasOwn(FX_LIFE, k) ? FX_LIFE[k] : 0;
}

// Hold-then-fade alpha: full until k reaches hold, then linear fade to 0 at k = 1.
export function alphaAt(k, hold = FX_TEXT.hold) {
  if (!Number.isFinite(k)) return 0;
  const x = k < 0 ? 0 : k > 1 ? 1 : k;
  const h = Number.isFinite(hold) ? Math.min(0.999, Math.max(0, hold)) : FX_TEXT.hold;
  return x < h ? 1 : Math.max(0, 1 - (x - h) / (1 - h));
}

// Ease-out cubic over clamped k in [0, 1]; non-finite input returns 0.
export function easeOutCubic(k) {
  const x = Number.isFinite(k) ? (k < 0 ? 0 : k > 1 ? 1 : k) : 0;
  const inv = 1 - x;
  return 1 - inv * inv * inv;
}

// Ease-out quadratic over clamped k in [0, 1]; non-finite input returns 0.
export function easeOutQuad(k) {
  const x = Number.isFinite(k) ? (k < 0 ? 0 : k > 1 ? 1 : k) : 0;
  const inv = 1 - x;
  return 1 - inv * inv;
}

// Sine pulse in [0, 1] capped at FX_PULSE_MAX Hz; non-finite time or frequency returns 0.
export function pulse(t, hz = 1) {
  if (!Number.isFinite(t) || !Number.isFinite(hz)) return 0;
  const f = Math.min(Math.abs(hz), FX_PULSE_MAX);
  return 0.5 + 0.5 * Math.sin(2 * Math.PI * f * t);
}

// Damage outcome text style: main value, fill, tier 16 and separate 8 px gold tags.
// Precedence: heal (v < 0) > immune (e === 0) > resisted (0 < e < 1) > super (e > 1) > neutral.
export function damageStyle(f = {}) {
  const d = f && typeof f === 'object' ? f : {};
  const v = Number.isFinite(d.v) ? d.v : 0;
  const e = Number.isFinite(d.e) ? d.e : 1;
  const c = !!d.c;
  const cb = Number.isFinite(d.cb) ? d.cb : 0;
  const tags = [];
  if (v < 0) {
    const main = `+${Math.abs(v)}`;
    return { outcome: 'heal', tier: FX_TEXT.t1, fill: FX_TOKENS.heal, main, tags, display: main, hold: FX_TEXT.hold };
  }
  if (e === 0) {
    return { outcome: 'immune', tier: FX_TEXT.t1, fill: FX_TOKENS.resist, main: 'No effect', tags, display: 'No effect', hold: FX_TEXT.hold };
  }
  if (c) tags.push({ text: 'CRIT', px: FX_TEXT.t0, fill: FX_TOKENS.level });
  if (cb >= 3) tags.push({ text: 'x' + cb, px: FX_TEXT.t0, fill: FX_TOKENS.level });
  let outcome;
  let main;
  let fill;
  if (e > 0 && e < 1) {
    outcome = 'resisted';
    main = `(${v})`;
    fill = FX_TOKENS.resist;
  } else if (e > 1) {
    outcome = 'super';
    main = `${v}!`;
    fill = FX_TOKENS.super;
  } else {
    outcome = c ? 'crit' : cb >= 3 ? 'combo' : 'normal';
    main = `${v}`;
    fill = FX_TOKENS.white;
  }
  const display = [main, ...tags.map(t => t.text)].join(' ');
  return { outcome, tier: FX_TEXT.t1, fill, main, tags, display, hold: FX_TEXT.hold };
}

// Label tier: 16 px up to FX_TEXT.longTxt characters, else 8 px.
export function labelTier(text) {
  const s = text === null || text === undefined ? '' : String(text);
  return s.length <= FX_TEXT.longTxt ? FX_TEXT.t1 : FX_TEXT.t0;
}

const strokeFor = tier => (tier === FX_TEXT.t1 ? { paper: FX_STROKE.text16.paper, ink: FX_STROKE.text16.ink } : { paper: FX_STROKE.text8.paper, ink: FX_STROKE.text8.ink });

// Screen-space canvas label style for an effect record { k, ... }; null when the kind has no label or no text.
export function textStyle(f = {}) {
  if (!f || typeof f !== 'object') return null;
  const kind = f.k;
  if (typeof kind !== 'string') return null;
  const make = (text, main, tags, tier, fill, hold, rise, base, icon = null) => ({
    kind,
    text,
    main,
    tags,
    tier,
    px: tier,
    fill,
    hold,
    holdReduced: FX_TEXT.holdReduced,
    rise,
    base,
    align: 'center',
    stroke: strokeFor(tier),
    icon,
  });
  if (kind === 'dmg') {
    const ds = damageStyle(f);
    return { ...make(ds.display, ds.main, ds.tags, FX_TEXT.t1, ds.fill, ds.hold, FX_TEXT.rise, FX_TEXT.baseT1), outcome: ds.outcome };
  }
  if (kind === 'lvl') return make('Lv UP!', 'Lv UP!', [], FX_TEXT.t1, FX_TOKENS.level, FX_TEXT.hold, FX_TEXT.rise, FX_TEXT.baseT1);
  if (kind === 'catch') return make('Gotcha!', 'Gotcha!', [], FX_TEXT.t1, FX_TOKENS.capture, FX_TEXT.holdReduced, FX_TEXT.rise, FX_TEXT.baseT1);
  if (kind === 'raid') return make('RAID CLEAR!', 'RAID CLEAR!', [], FX_TEXT.t1, FX_TOKENS.capture, FX_TEXT.holdReduced, FX_TEXT.rise, FX_TEXT.baseT1);
  if (kind === 'stat') {
    const up = !!f.up;
    const text = up ? 'UP' : 'DOWN';
    return make(text, text, [], FX_TEXT.t1, up ? FX_TOKENS.buff : FX_TOKENS.debuff, FX_TEXT.hold, FX_TEXT.rise, -FX_TEXT.baseT1, up ? 'up' : 'down');
  }
  if (kind === 'weather') {
    const raw = typeof f.s === 'string' ? f.s : '';
    if (!raw) return null;
    // Elemental words are small and in their type's colour, apart from white messages and damage numbers.
    if (typeof f.et === 'string') return make(raw, raw, [], FX_TEXT.t0, fxColors(f.et).fill, FX_TEXT.hold, FX_TEXT.rise, FX_TEXT.baseT0);
    const tier = labelTier(raw);
    return make(raw, raw, [], tier, fxColors(f.t).core, FX_TEXT.holdReduced, 24, 54);
  }
  if (kind === 'txt') {
    const raw = typeof f.s === 'string' ? f.s : '';
    if (!raw) return null;
    const tier = labelTier(raw);
    return make(raw, raw, [], tier, FX_TOKENS.white, FX_TEXT.hold, FX_TEXT.rise, tier === FX_TEXT.t1 ? FX_TEXT.baseT1 : FX_TEXT.baseT0);
  }
  return null;
}

// Per-event particle count after clamping to FX_CAPS.perEvent and applying low/reduced-motion rules.
// cls: 'hit' (default) or 'decor'; decor drops to 0 under reduced motion.
export function particleBudget(n, opts = {}, cls = 'hit') {
  if (cls !== 'hit' && cls !== 'decor') return 0;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return 0;
  const base = Math.min(FX_CAPS.perEvent, Math.floor(n));
  if (base <= 0) return 0;
  const o = opts && typeof opts === 'object' ? opts : {};
  const motion = !!o.motion;
  const low = o.particles === 'low';
  if (cls === 'decor') return motion ? 0 : low ? Math.min(8, Math.ceil(base / 3)) : base;
  return motion || low ? Math.min(8, Math.ceil(base / 3)) : base;
}

// Stable per-target key for damage label stacking: entity id when present, else 64 px world cell.
export function damageKey(f = {}) {
  const d = f && typeof f === 'object' ? f : {};
  if (d.id !== undefined && d.id !== null) return 'id:' + d.id;
  const x = Number.isFinite(d.x) ? d.x >> 6 : 0;
  const y = Number.isFinite(d.y) ? d.y >> 6 : 0;
  return 'q:' + x + ',' + y;
}

// Slot index (0..cap-1) for a new damage label on the same target; the 7th replaces the top slot.
export function damageSlots(live, key, cap = FX_CAPS.labelSlots) {
  let n = 0;
  if (Array.isArray(live)) {
    for (const x of live) {
      if (x && x.k === 'dmg' && damageKey(x) === key) n++;
    }
  }
  const c = typeof cap === 'number' && Number.isFinite(cap) ? Math.min(FX_CAPS.labelSlots, Math.max(1, Math.floor(cap))) : FX_CAPS.labelSlots;
  return Math.min(n, c - 1);
}

// HUD-safe screen rect [x0, y0, x1, y1] for labels; always a fresh array.
export function safeRect(W, H, coarse = false, chatOpen = false) {
  if (coarse || !(W > 900)) return [8, 258, 352, 478];
  if (chatOpen) return [320, 486, 1030, 730];
  return [272, 46, 1030, 730];
}

// Motion-safe effect tier: essential kinds always draw; ambient kinds drop to off when low, reduced or far.
export function fxTier(opts) {
  if (!opts || typeof opts !== 'object') return 'off';
  const { kind, near = true, particles = 'high', motion = false } = opts;
  if (typeof kind !== 'string') return 'off';
  if (FX_CLASS.essential.includes(kind)) return 'full';
  if (FX_CLASS.ambient.includes(kind)) return motion || particles === 'low' || near === false ? 'off' : 'full';
  return 'off';
}

// In-place bounded list push: drops oldest over cap, keeps the newest entry, rejects non-finite payloads.
export function pushCapped(list, item, cap) {
  if (!Array.isArray(list)) return list;
  if (item === null || item === undefined) return list;
  if (typeof item === 'number' && !Number.isFinite(item)) return list;
  if (typeof item === 'object') {
    for (const k of Object.keys(item)) {
      const v = item[k];
      if (typeof v === 'number' && !Number.isFinite(v)) return list;
    }
  }
  const c = Math.floor(Number(cap));
  if (!Number.isFinite(c) || c <= 0) {
    list.length = 0;
    return list;
  }
  list.push(item);
  if (list.length > c) list.splice(0, list.length - c);
  return list;
}

// ASCII-safe resisted suffix ('~') for plain-text contexts when 0 < e < 1; otherwise empty.
export function damageMarker(f = {}) {
  const d = f && typeof f === 'object' ? f : {};
  const e = Number.isFinite(d.e) ? d.e : 1;
  return e > 0 && e < 1 ? RESIST_MARK : '';
}
