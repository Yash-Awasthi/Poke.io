// Sprite treatment tokens and pure helpers for the Field-guide sticker cut mons.
// Pure ESM with no imports and no browser globals: safe to evaluate in Node tests and in the renderer.

/**
 * Recursively freeze an object or array, including every nested object and array.
 * @template T
 * @param {T} value
 * @returns {T}
 */
function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

const LIGHT_AZIMUTH_DEG = -135;
const SQRT1_2 = Math.SQRT1_2;
const LIGHT_TRAVEL_COMPONENT = 0.7071;
const INK = '#2b2338';
const INK_DARK = '#cfc7e8';
const RIM = '#fff3c4';
const RIM_WARM = '#ffe08a';
const CREAM = '#fff8e8';
const SHADOW_HEX = '#181028';
const TRACK = '#241f3d';
const FALLBACK_COLOR = '#aaaaaa';
const TREATMENT_VERSION = 1;
const FEET_Y = 0.85;
const PAD = 2;
const OUTLINE_R = 2;
const BALL_R = 12;
const ALPHA_CUT = 96;
const GLINT_PERIOD_MS = 1800;
const GLINT_WINDOW_MS = 180;
const GLINT_PHASE = 0.37;
const FLASH_MS = 80;
const FLASH_GAP_MS = 334;
const CACHE_MAX = 256;
const CACHE_MAX_BYTES = 24 * 1024 * 1024;
const BUILDS_PER_FRAME = 2;

/** 21 offsets of the 5x5 ring minus its four corners: 2 working px in every direction, chamfered corners. */
const OUTLINE_OFFSETS = [];
for (let dy = -OUTLINE_R; dy <= OUTLINE_R; dy++) {
  for (let dx = -OUTLINE_R; dx <= OUTLINE_R; dx++) {
    if (Math.abs(dx) === OUTLINE_R && Math.abs(dy) === OUTLINE_R) continue;
    OUTLINE_OFFSETS.push([dx, dy]);
  }
}

/**
 * Key light direction: from the upper-left, travelling down-right. Unit vector.
 * @type {Readonly<{ azimuthDeg: number, x: number, y: number, travel: ReadonlyArray<number> }>}
 */
export const LIGHT = deepFreeze({
  azimuthDeg: LIGHT_AZIMUTH_DEG,
  x: -SQRT1_2,
  y: -SQRT1_2,
  travel: [SQRT1_2, SQRT1_2],
});

/** Ceiling for UI pulse rates in hertz (flash stays at or below 3 starts per second). */
export const PULSE_MAX_HZ = 3;

/**
 * Frozen sprite treatment tokens. Master values follow the V1 art direction:
 * ink #2b2338, dark-ground ink #cfc7e8, rim #fff3c4, warm rim #ffe08a, shadow #181028.
 * `SPR_TREATMENT_VERSION` invalidates cached variants whenever a value changes.
 */
export const SPRITE_STYLE = deepFreeze({
  SPR_ALPHA_CUT: ALPHA_CUT,
  SPR_BUCKETS: [32, 64, 96, 128, 160],
  SPR_PAD: PAD,
  SPR_OUTLINE_R: OUTLINE_R,
  SPR_OUTLINE_OFFSETS: OUTLINE_OFFSETS,
  SPR_RIM_SHIFT: [2, 2],
  SPR_LIGHT_AZIMUTH_DEG: LIGHT_AZIMUTH_DEG,
  SPR_LIGHT_TRAVEL: [LIGHT_TRAVEL_COMPONENT, LIGHT_TRAVEL_COMPONENT],
  SPR_INK: INK,
  SPR_INK_DARK: INK_DARK,
  SPR_RIM: RIM,
  SPR_RIM_WARM: RIM_WARM,
  SPR_RIM_ALPHA: { normal: 0.55, dark: 0.85, warm: 0.78, warmDark: 0.85, faint: 0 },
  SPR_DARK_L: 0.15,
  SPR_DARK_TILES: ['CAVE', 'ASH', 'SWAMP', 'DEADGRASS'],
  SPR_DARK_TILE_IDS: [13, 7, 12, 22],
  SPR_SHADOW: SHADOW_HEX,
  SPR_SHADOW_RGB: [24, 16, 40],
  SPR_SHADOW_ALPHA: 0.34,
  SPR_SHADOW_ALPHA_TAIL: 0.3,
  SPR_SHADOW_ALPHA_FAINT: 0.2,
  SPR_SHADOW_ALPHA_ROLL: 0.26,
  SPR_SHADOW_ALPHA_BOSS: 0.38,
  SPR_SHADOW_ANCHOR_Y: 0.8,
  SPR_SHADOW_DX: 0.18,
  SPR_SHADOW_DY: 0.3,
  SPR_SHADOW_RX: 0.9,
  SPR_SHADOW_RY: 0.3,
  SPR_SHADOW_STEP_RX: 0.1,
  SPR_SHADOW_STEP_RY: 0.06,
  SPR_SHADOW_STEP_ALPHA: 0.08,
  SPR_SHADOW_ROLL_SCALE: 0.86,
  SPR_SHADOW_BOSS: { rx: 1.06, ry: 1.05 },
  SPR_BALL_R: BALL_R,
  SPR_BALL_INK: INK,
  SPR_BALL_RED: '#e83030',
  SPR_BALL_WHITE: '#f8f8f8',
  SPR_BALL_BASE_Y: 0.5,
  SPR_FLASH: CREAM,
  SPR_FLASH_ALPHA: 0.82,
  SPR_FLASH_MS: FLASH_MS,
  SPR_FLASH_GAP_MS: FLASH_GAP_MS,
  SPR_GLINT: RIM_WARM,
  SPR_GLINT_PERIOD_MS: GLINT_PERIOD_MS,
  SPR_GLINT_WINDOW_MS: GLINT_WINDOW_MS,
  SPR_GLINT_SIZE: 7,
  SPR_GLINT_ALPHA: 0.9,
  SPR_GLINT_STATIC_ALPHA: 0.85,
  SPR_GLINT_PHASE: GLINT_PHASE,
  SPR_STATUS_RING_RX: 0.98,
  SPR_STATUS_RING_RY: 0.34,
  SPR_STATUS_RING_LINE: 2,
  SPR_STATUS_RING_ALPHA: 0.9,
  SPR_STATUS_COLORS: {
    burn: '#8e5234',
    poison: '#7d3781',
    paralysis: '#79661f',
    sleep: '#5e6376',
    freeze: '#466d87',
    confusion: '#9c4064',
    trap: '#6a6658',
    'leech-seed': '#4e6d43',
  },
  SPR_STATUS_DASH: {
    burn: [],
    poison: [6, 3],
    paralysis: [2, 2],
    sleep: [9, 4],
    freeze: [4, 1.5],
    confusion: [1, 3.5],
    trap: [7, 2, 1.5, 2],
    'leech-seed': [3, 2],
  },
  SPR_STATUS_CODES: {
    burn: 'BRN',
    poison: 'PSN',
    paralysis: 'PAR',
    sleep: 'SLP',
    freeze: 'FRZ',
    confusion: 'CNF',
    trap: 'TRP',
    'leech-seed': 'SED',
  },
  SPR_BADGE_BG: 'rgba(43,35,56,0.92)',
  SPR_BADGE_TEXT: CREAM,
  SPR_BADGE_SWATCH: [3, 6],
  SPR_BADGE_SIZE: [30, 11],
  SPR_BADGE_OFFSET: [2, -2],
  SPR_RING_OWN: { cream: CREAM, ink: INK, creamPx: 2, inkPx: 4, alpha: 0.85, rx: 1.2, ry: 0.48 },
  SPR_PROTECT: { color: CREAM, radius: 1.3, line: 2, base: 0.55, amp: 0.15, rate: 8, static: 0.6 },
  SPR_SHIELD: { color: '#78f8c8', fillAlpha: 0.15, strokeAlpha: 0.85, line: 3, outer: 1.45, inner: 1.3 },
  SPR_AURA: {
    inner: 0.3,
    outer: 1.8,
    megaSat: '100%',
    megaLight: '65%',
    megaAlpha: 0.55,
    megaStaticHue: 285,
    gmax: 'rgba(248,40,90,0.55)',
    boss: 'rgba(168,96,248,0.55)',
    weatherAlpha: 0.3,
  },
  SPR_HP: { border: CREAM, borderPx: 1.5, track: TRACK, heightPx: 5, green: '#58d080', yellow: '#f8d030', red: '#f85838' },
  SPR_NAME_STROKE: { color: INK, widthPx: 3 },
  SPR_NAME_FILLS: {
    own: '#f8f8f8',
    wild: '#f8a0a0',
    bot: '#f8d8a0',
    player: '#c8f0c8',
    npc: '#f8d030',
    boss: '#d8a8ff',
    streak: '#f8a030',
  },
  SPR_CACHE_MAX: CACHE_MAX,
  SPR_CACHE_MAX_BYTES: CACHE_MAX_BYTES,
  SPR_BUILDS_PER_FRAME: BUILDS_PER_FRAME,
  SPR_TREATMENT_VERSION: TREATMENT_VERSION,
  SPR_BACKDROP_L: {
    grass: 0.5152,
    tall: 0.3055,
    water: 0.3094,
    sand: 0.7225,
    path: 0.5917,
    snow: 0.9244,
    ash: 0.0754,
    lava: 0.23,
    cave: 0.0541,
    rock: 0.1658,
    swamp: 0.1207,
    deadgrass: 0.1432,
    ice: 0.7028,
    pave: 0.4828,
    hill: 0.4574,
    mud: 0.1659,
  },
  SPR_FEET_Y: FEET_Y,
  SPR_FALLBACK: { color: FALLBACK_COLOR, line: 2, text: CREAM },
});

/** Named aliases of every token in `SPRITE_STYLE` (same frozen objects, no duplicated literals). */
export const {
  SPR_ALPHA_CUT,
  SPR_BUCKETS,
  SPR_PAD,
  SPR_OUTLINE_R,
  SPR_OUTLINE_OFFSETS,
  SPR_RIM_SHIFT,
  SPR_LIGHT_AZIMUTH_DEG,
  SPR_LIGHT_TRAVEL,
  SPR_INK,
  SPR_INK_DARK,
  SPR_RIM,
  SPR_RIM_WARM,
  SPR_RIM_ALPHA,
  SPR_DARK_L,
  SPR_DARK_TILES,
  SPR_DARK_TILE_IDS,
  SPR_SHADOW,
  SPR_SHADOW_RGB,
  SPR_SHADOW_ALPHA,
  SPR_SHADOW_ALPHA_TAIL,
  SPR_SHADOW_ALPHA_FAINT,
  SPR_SHADOW_ALPHA_ROLL,
  SPR_SHADOW_ALPHA_BOSS,
  SPR_SHADOW_ANCHOR_Y,
  SPR_SHADOW_DX,
  SPR_SHADOW_DY,
  SPR_SHADOW_RX,
  SPR_SHADOW_RY,
  SPR_SHADOW_STEP_RX,
  SPR_SHADOW_STEP_RY,
  SPR_SHADOW_STEP_ALPHA,
  SPR_SHADOW_ROLL_SCALE,
  SPR_SHADOW_BOSS,
  SPR_BALL_R,
  SPR_BALL_INK,
  SPR_BALL_RED,
  SPR_BALL_WHITE,
  SPR_BALL_BASE_Y,
  SPR_FLASH,
  SPR_FLASH_ALPHA,
  SPR_FLASH_MS,
  SPR_FLASH_GAP_MS,
  SPR_GLINT,
  SPR_GLINT_PERIOD_MS,
  SPR_GLINT_WINDOW_MS,
  SPR_GLINT_SIZE,
  SPR_GLINT_ALPHA,
  SPR_GLINT_STATIC_ALPHA,
  SPR_GLINT_PHASE,
  SPR_STATUS_RING_RX,
  SPR_STATUS_RING_RY,
  SPR_STATUS_RING_LINE,
  SPR_STATUS_RING_ALPHA,
  SPR_STATUS_COLORS,
  SPR_STATUS_DASH,
  SPR_STATUS_CODES,
  SPR_BADGE_BG,
  SPR_BADGE_TEXT,
  SPR_BADGE_SWATCH,
  SPR_BADGE_SIZE,
  SPR_BADGE_OFFSET,
  SPR_RING_OWN,
  SPR_PROTECT,
  SPR_SHIELD,
  SPR_AURA,
  SPR_HP,
  SPR_NAME_STROKE,
  SPR_NAME_FILLS,
  SPR_FALLBACK,
  SPR_CACHE_MAX,
  SPR_CACHE_MAX_BYTES,
  SPR_BUILDS_PER_FRAME,
  SPR_TREATMENT_VERSION,
  SPR_BACKDROP_L,
  SPR_FEET_Y,
} = SPRITE_STYLE;

/** Shadow centre offset from `(p.x, p.y)` on the y axis: anchor row + cast offset. */
const SHADOW_DY_TOTAL = SPR_SHADOW_ANCHOR_Y + SPR_SHADOW_DY;
const SHADOW_KINDS = new Set(['mon', 'tail', 'faint', 'boss', 'roll']);

/**
 * @param {number} v
 * @param {number} lo
 * @param {number} hi
 * @returns {number}
 */
function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * @param {unknown} v
 * @param {number} fallback
 * @returns {number}
 */
function finiteOr(v, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

/**
 * @param {object} obj
 * @param {string} key
 * @returns {boolean}
 */
function haveOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Camera zoom for a mon of radius `r` in a `W`x`H` CSS-pixel viewport (matches the legacy draw formula).
 * Non-finite `r` reads as 18; non-finite `W` or `H` reads as 800.
 * @param {number} r body radius in world px
 * @param {number} W viewport width in CSS px
 * @param {number} H viewport height in CSS px
 * @returns {number} zoom factor
 */
export function zFor(r, W, H) {
  const rr = finiteOr(r, 18);
  const w = finiteOr(W, 800);
  const h = finiteOr(H, 800);
  return clamp(1.35 - (rr - 18) / 80, 0.42, 1.3) * clamp(Math.min(w, h) / 800, 0.65, 1.2);
}

/**
 * Working pixel bucket for a target sprite size in CSS px: one of 32, 64, 96, 128, 160.
 * Non-finite or non-positive input yields the smallest bucket (32).
 * @param {number} S0 target sprite size in CSS px
 * @returns {number} bucket size in working px
 */
export function bucketFor(S0) {
  if (typeof S0 !== 'number' || !Number.isFinite(S0) || S0 <= 0) return SPR_BUCKETS[0];
  return clamp(Math.ceil(S0 / 32) * 32, 32, 160);
}

/**
 * World units per clean-bbox pixel for a sprite of radius `r`.
 * Returns 0 when any argument is non-finite or non-positive.
 * @param {number} r body radius in world px
 * @param {number} boxW clean source bbox width
 * @param {number} boxH clean source bbox height
 * @param {number} [factor=2.7] long-side multiplier (2.7 body, 2.6 tail)
 * @param {number} [sc=1] extra scale (attack pulse)
 * @returns {number} scale factor
 */
export function spriteScale(r, boxW, boxH, factor = 2.7, sc = 1) {
  if (!Number.isFinite(r) || !Number.isFinite(boxW) || !Number.isFinite(boxH) || !Number.isFinite(factor) || !Number.isFinite(sc)) return 0;
  if (r <= 0 || boxW <= 0 || boxH <= 0 || factor <= 0 || sc <= 0) return 0;
  const out = (r * factor * sc) / Math.max(boxW, boxH);
  return Number.isFinite(out) && out > 0 ? out : 0;
}

/**
 * Snap a world-space anchor so its device-pixel position is an integer.
 * Device position is `dpr * (z * (x - cx) + W / 2 + sx)` on x and the matching form on y.
 * Any non-finite field, `z === 0` or `dpr === 0` yields `{ x: 0, y: 0 }`.
 * @param {number} ax world x anchor
 * @param {number} ay world y anchor
 * @param {{ cx?: number, cy?: number, z?: number, W?: number, H?: number, dpr?: number, sx?: number, sy?: number } | null} [opts]
 * @returns {{ x: number, y: number }}
 */
export function snapAnchor(ax, ay, opts) {
  const { cx, cy, z, W, H, dpr, sx = 0, sy = 0 } = opts ?? {};
  if (
    !Number.isFinite(ax) ||
    !Number.isFinite(ay) ||
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(z) ||
    !Number.isFinite(W) ||
    !Number.isFinite(H) ||
    !Number.isFinite(dpr) ||
    !Number.isFinite(sx) ||
    !Number.isFinite(sy) ||
    z === 0 ||
    dpr === 0
  ) {
    return { x: 0, y: 0 };
  }
  const devX = dpr * (z * (ax - cx) + W / 2 + sx);
  const devY = dpr * (z * (ay - cy) + H / 2 + sy);
  const x = cx + (Math.round(devX) / dpr - W / 2 - sx) / z;
  const y = cy + (Math.round(devY) / dpr - H / 2 - sy) / z;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: 0, y: 0 };
  return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y };
}

/**
 * Whether a sprite stands on a dark-ground tile and needs pale ink and the stronger rim.
 * True for `biome === 'Cave'` or tile CAVE, ASH, SWAMP, DEADGRASS (by name or raw tile id).
 * @param {{ biome?: string, tile?: string | number } | null} [ground]
 * @returns {boolean}
 */
export function darkGroundFor(ground = {}) {
  const { biome, tile } = ground ?? {};
  if (biome === 'Cave') return true;
  if (typeof tile === 'string') return SPR_DARK_TILES.includes(tile);
  if (typeof tile === 'number') return SPR_DARK_TILE_IDS.includes(tile);
  return false;
}

/**
 * Rim-light alpha for the given ground and state flags.
 * Faint always wins (0); dark ground is 0.85 for normal and warm rim alike; warm 0.78; normal 0.55.
 * @param {{ warm?: boolean, dark?: boolean, faint?: boolean } | null} [flags]
 * @returns {number} alpha in [0, 1]
 */
export function rimAlphaFor(flags = {}) {
  const { warm = false, dark = false, faint = false } = flags ?? {};
  if (faint) return SPR_RIM_ALPHA.faint;
  if (dark) return warm ? SPR_RIM_ALPHA.warmDark : SPR_RIM_ALPHA.dark;
  if (warm) return SPR_RIM_ALPHA.warm;
  return SPR_RIM_ALPHA.normal;
}

/**
 * Ground-shadow geometry in world units relative to `(p.x, p.y)` (for balls: relative to the ball base point).
 * `step` is clamped to [0, 1] and non-finite steps read as 0; unknown kinds read as `'mon'`.
 * The ball kind always uses radius 12 independently of `r`.
 * @param {number} r body radius in world px
 * @param {{ step?: number, kind?: string } | null} [opts]
 * @returns {{ dx: number, dy: number, rx: number, ry: number, alpha: number }}
 */
export function shadowFor(r, opts = {}) {
  const { step: rawStep = 0, kind: rawKind = 'mon' } = opts ?? {};
  const step = clamp(finiteOr(rawStep, 0), 0, 1);
  const requested = typeof rawKind === 'string' ? rawKind : 'mon';
  if (requested === 'ball') {
    const br = SPR_BALL_R;
    return {
      dx: SPR_SHADOW_DX * br,
      dy: SHADOW_DY_TOTAL * br,
      rx: SPR_SHADOW_RX * br * (1 - SPR_SHADOW_STEP_RX * step),
      ry: SPR_SHADOW_RY * br * (1 - SPR_SHADOW_STEP_RY * step),
      alpha: SPR_SHADOW_ALPHA * (1 - SPR_SHADOW_STEP_ALPHA * step),
    };
  }
  const kind = SHADOW_KINDS.has(requested) ? requested : 'mon';
  if (!Number.isFinite(r) || r <= 0) return { dx: 0, dy: 0, rx: 0, ry: 0, alpha: 0 };
  let rx = SPR_SHADOW_RX * r * (1 - SPR_SHADOW_STEP_RX * step);
  let ry = SPR_SHADOW_RY * r * (1 - SPR_SHADOW_STEP_RY * step);
  let alpha;
  if (kind === 'tail') alpha = SPR_SHADOW_ALPHA_TAIL * (1 - SPR_SHADOW_STEP_ALPHA * step);
  else if (kind === 'faint') alpha = SPR_SHADOW_ALPHA_FAINT;
  else if (kind === 'boss') {
    alpha = SPR_SHADOW_ALPHA_BOSS;
    rx *= SPR_SHADOW_BOSS.rx;
    ry *= SPR_SHADOW_BOSS.ry;
  } else if (kind === 'roll') {
    alpha = SPR_SHADOW_ALPHA_ROLL;
    rx *= SPR_SHADOW_ROLL_SCALE;
    ry *= SPR_SHADOW_ROLL_SCALE;
  } else alpha = SPR_SHADOW_ALPHA * (1 - SPR_SHADOW_STEP_ALPHA * step);
  return { dx: SPR_SHADOW_DX * r, dy: SHADOW_DY_TOTAL * r, rx, ry, alpha };
}

/**
 * Status under-ring descriptor for a known status key, or null for anything unknown.
 * The returned `dash` array is a fresh copy so callers cannot mutate the frozen table.
 * @param {string | null | undefined} status
 * @returns {{ code: string, color: string, dash: number[] } | null}
 */
export function statusRingFor(status) {
  if (typeof status !== 'string' || !haveOwn(SPR_STATUS_COLORS, status)) return null;
  return { code: SPR_STATUS_CODES[status], color: SPR_STATUS_COLORS[status], dash: SPR_STATUS_DASH[status].slice() };
}

/**
 * Pure hit-flash decision: edge-triggered on `fl` or within 80 ms of a hurt, rearmed after 334 ms.
 * The renderer owns the 80 ms pulse timer and passes `sinceStart = now - flashStart`.
 * Suppressed entirely under reduced motion.
 * @param {{ motion?: boolean, fl?: boolean, prevFl?: boolean, hurtAge?: number, sinceStart?: number } | null} [state]
 * @returns {{ start: boolean, active: boolean }}
 */
export function flashGate(state = {}) {
  const { motion = false, fl = false, prevFl = false, hurtAge = Infinity, sinceStart = Infinity } = state ?? {};
  const trigger = (!!fl && !prevFl) || hurtAge < 0.08;
  const ready = sinceStart >= SPR_FLASH_GAP_MS / 1000 - 1e-9;
  const start = !motion && trigger && ready;
  return { start, active: start };
}

/**
 * Shiny glint alpha: one 180 ms sine window every 1.8 s, phase-shifted by `id * 0.37`.
 * Motion yields the static alpha 0.85; a hit flash suppresses the glint; non-finite inputs yield 0.
 * @param {number} now time in seconds
 * @param {number} [id=0] entity id (phase offset in seconds)
 * @param {{ motion?: boolean, flash?: boolean } | null} [opts]
 * @returns {number} alpha in [0, 0.90]
 */
export function glintAlpha(now, id = 0, opts = {}) {
  if (!Number.isFinite(now) || !Number.isFinite(id)) return 0;
  const { motion = false, flash = false } = opts ?? {};
  if (motion) return SPR_GLINT_STATIC_ALPHA;
  if (flash) return 0;
  const period = SPR_GLINT_PERIOD_MS / 1000;
  const span = SPR_GLINT_WINDOW_MS / 1000;
  let t = (now + id * SPR_GLINT_PHASE) % period;
  if (t < 0) t += period;
  if (t >= span) return 0;
  const a = SPR_GLINT_ALPHA * Math.sin((Math.PI * t) / span);
  return a > 0 ? a : 0;
}

/**
 * Combined sprite modulation for one entity.
 * Precedence: flash > faint > roll > protect > status > shiny > none.
 * Body alpha: faint 0.45, else roll 0.65, else protect pulse (static 0.60 under motion), else 1.
 * @param {{ flash?: boolean, faint?: boolean, roll?: boolean, protect?: boolean, status?: string | null, shiny?: boolean, boss?: boolean } | null} [state]
 * @param {number} [now=0] time in seconds
 * @param {{ motion?: boolean } | null} [opts]
 * @returns {{ kind: string, alpha: number, grayscale: boolean, rimWarm: boolean, protectCircle: { color: string, radius: number, line: number, alpha: number } | null, status: { code: string, color: string, dash: number[] } | null, glint: number | null }}
 */
export function modulationFor(state = {}, now = 0, opts = {}) {
  const { flash = false, faint = false, roll = false, protect = false, status = null, shiny = false, boss = false } = state ?? {};
  const { motion = false } = opts ?? {};
  const ring = statusRingFor(status);
  const effectiveFlash = !!flash && !motion;
  let kind = 'none';
  if (effectiveFlash) kind = 'flash';
  else if (faint) kind = 'faint';
  else if (roll) kind = 'roll';
  else if (protect) kind = 'protect';
  else if (ring) kind = 'status';
  else if (shiny) kind = 'shiny';
  const t = finiteOr(now, 0);
  const protectAlpha = motion ? SPR_PROTECT.static : SPR_PROTECT.base + SPR_PROTECT.amp * Math.sin(t * SPR_PROTECT.rate);
  const alpha = faint ? 0.45 : roll ? 0.65 : protect ? protectAlpha : 1;
  return {
    kind,
    alpha,
    grayscale: !!faint,
    rimWarm: !!(shiny || boss),
    protectCircle: protect ? { color: SPR_PROTECT.color, radius: SPR_PROTECT.radius, line: SPR_PROTECT.line, alpha: protectAlpha } : null,
    status: ring,
    glint: shiny ? glintAlpha(now, 0, { motion, flash: !!flash }) : null,
  };
}

/**
 * Kind tie-break rank: `'tail'` -1, `'body'` 0, `'grass'` 1; finite numeric kinds pass through; anything else 0.
 * @param {unknown} kind
 * @returns {number}
 */
function kindRank(kind) {
  if (typeof kind === 'number') return Number.isFinite(kind) ? kind : 0;
  if (kind === 'tail') return -1;
  if (kind === 'grass') return 1;
  return 0;
}

/**
 * Feet-keyed depth comparator: feet y (`y + 0.85r`), then x, then id, then kind rank.
 * Missing or non-finite fields read as 0; returns -1, 0 or 1 and never NaN.
 * @param {{ x?: number, y?: number, r?: number, id?: number, kind?: string | number } | null} [a]
 * @param {{ x?: number, y?: number, r?: number, id?: number, kind?: string | number } | null} [b]
 * @returns {number}
 */
export function depthOrder(a, b) {
  const A = a ?? {};
  const B = b ?? {};
  const fa = finiteOr(A.y, 0) + SPR_FEET_Y * finiteOr(A.r, 0);
  const fb = finiteOr(B.y, 0) + SPR_FEET_Y * finiteOr(B.r, 0);
  if (fa !== fb) return fa < fb ? -1 : 1;
  const xa = finiteOr(A.x, 0);
  const xb = finiteOr(B.x, 0);
  if (xa !== xb) return xa < xb ? -1 : 1;
  const ia = finiteOr(A.id, 0);
  const ib = finiteOr(B.id, 0);
  if (ia !== ib) return ia < ib ? -1 : 1;
  const ka = kindRank(A.kind);
  const kb = kindRank(B.kind);
  if (ka !== kb) return ka < kb ? -1 : 1;
  return 0;
}
