// Climate layer (BR-CLIMATE, user_requirement.md item 9).
// Pure data + pure per-tile lookup: no imports, no DOM, no clocks, no shared RNG, no stored grids, no mutation.
// Every tile belongs to a biome (see biomes.js); climateAt() adds a smooth, seed-deterministic temperature,
// humidity and altitude field on top of the biome's baseline and classifies the tile to one of ten climates.
// Climates carry the Pokémon types native to that environment, a representative sky and a small type boost.
import { B } from './biomes.js';
import { REGIONS } from './regions.js';

/**
 * @typedef {{ id: string, n: string, temp: number, hum: number, alt: number, types: readonly string[], sky: string }} Climate
 */

/** @type {readonly Climate[]} */
export const CLIMATES = Object.freeze(
  [
    { id: 'alpine', n: 'Alpine', temp: -6, hum: 0.4, alt: 2200, types: ['ice', 'flying', 'rock'], sky: 'snow' },
    { id: 'highland', n: 'Highland', temp: 9, hum: 0.45, alt: 1100, types: ['rock', 'fighting', 'ground'], sky: 'clear' },
    { id: 'temperate', n: 'Temperate', temp: 16, hum: 0.55, alt: 250, types: ['normal', 'grass', 'bug'], sky: 'clear' },
    { id: 'woodland', n: 'Woodland', temp: 18, hum: 0.75, alt: 350, types: ['grass', 'bug', 'fairy'], sky: 'rain' },
    { id: 'wetland', n: 'Wetland', temp: 22, hum: 0.9, alt: 20, types: ['water', 'poison', 'ground'], sky: 'rain' },
    { id: 'tropical', n: 'Tropical', temp: 28, hum: 0.82, alt: 10, types: ['water', 'fire', 'dragon'], sky: 'rain' },
    { id: 'arid', n: 'Arid', temp: 35, hum: 0.14, alt: 500, types: ['ground', 'fire', 'rock'], sky: 'sand' },
    { id: 'volcanic', n: 'Volcanic', temp: 43, hum: 0.18, alt: 1400, types: ['fire', 'rock', 'dragon'], sky: 'sun' },
    { id: 'cavern', n: 'Cavern', temp: 12, hum: 0.7, alt: 40, types: ['rock', 'dark', 'poison'], sky: 'fog' },
    { id: 'mist', n: 'Mistlands', temp: 10, hum: 0.86, alt: 420, types: ['ghost', 'psychic', 'dark'], sky: 'fog' },
  ].map(c => Object.freeze({ ...c, types: Object.freeze(c.types) })),
);

/** @type {Readonly<Record<string, Climate>>} */
export const CLIMATE_BY_ID = Object.freeze(Object.fromEntries(CLIMATES.map(c => [c.id, c])));

// Biome id (biomes.js B) -> baseline climate. Route/City share Temperate; Islands/Beach share Tropical.
const BY_BIOME = [
  'temperate', // ROUTE
  'woodland', // FOREST
  'volcanic', // VOLCANO
  'alpine', // SNOW
  'wetland', // SWAMP
  'cavern', // CAVE
  'arid', // DESERT
  'tropical', // SEA
  'highland', // HILLS
  'temperate', // CITY
  'mist', // HAUNTED
  'tropical', // BEACH
];

/** Baseline climate for a biome id (unknown/out-of-range falls back to Temperate). @param {unknown} biome */
export function climateForBiome(biome) {
  const i = typeof biome === 'number' && Number.isInteger(biome) && biome >= 0 && biome < BY_BIOME.length ? biome : -1;
  return CLIMATE_BY_ID[i >= 0 ? BY_BIOME[i] : 'temperate'];
}

/** @type {readonly Climate[]} Index-aligned with biomes.js B. */
export const CLIMATE_BY_BIOME = Object.freeze(BY_BIOME.map(id => CLIMATE_BY_ID[id]));

/** Look up a climate by id; null for unknown or prototype names. @param {unknown} id */
export function climateById(id) {
  return typeof id === 'string' && Object.hasOwn(CLIMATE_BY_ID, id) ? CLIMATE_BY_ID[id] : null;
}

// Small per-climate type boost (12%, less than a native biome's 30% or a matching sky's 30%).
export const CLIMATE_BOOST_MUL = 1.12;
/** @type {Readonly<Record<string, Readonly<Record<string, number>>>>} */
export const CLIMATE_BOOST = Object.freeze(Object.fromEntries(CLIMATES.map(c => [c.id, Object.freeze(Object.fromEntries(c.types.map(t => [t, CLIMATE_BOOST_MUL])))])));

export const CLIMATE_RULE = 'Every area has a climate (temperature, humidity and altitude) that shapes which Pokémon appear and gives its native types a small boost.';

const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const clampN = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// 32-bit integer avalanche over integer parts; pure and platform-stable.
function mix32(seed, x, y, salt) {
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (salt | 0), 0x85ebca6b);
  h = Math.imul(h ^ Math.imul(x | 0, 0xc2b2ae35), 0x27d4eb2f);
  h = Math.imul(h ^ Math.imul(y | 0, 0x165667b1), 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function lattice(seed, ix, iy, salt) {
  return mix32(seed, ix, iy, salt) / 4294967296;
}

// Bilinear smooth value noise in [0, 1] from integer lattice hashes; non-finite coordinates return 0.5.
function valueNoise(seed, x, y, salt) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 0.5;
  const ix = Math.floor(x),
    iy = Math.floor(y),
    fx = x - ix,
    fy = y - iy,
    sx = fx * fx * (3 - 2 * fx),
    sy = fy * fy * (3 - 2 * fy),
    a = lattice(seed, ix, iy, salt),
    b = lattice(seed, ix + 1, iy, salt),
    c = lattice(seed, ix, iy + 1, salt),
    d = lattice(seed, ix + 1, iy + 1, salt);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Continuous climate fields for a tile (pure, no RNG). @param {number} seed @param {number} tx @param {number} ty @param {unknown} biome */
export function climateFieldsAt(seed, tx, ty, biome, season = null) {
  const base = climateForBiome(biome);
  const s = Number.isFinite(seed) ? seed | 0 : 0;
  const t = Number.isFinite(tx) ? tx : 0,
    u = Number.isFinite(ty) ? ty : 0;
  const dt = valueNoise(s, t / 80, u / 80, 101) - 0.5;
  const dh = valueNoise(s, t / 55, u / 55, 211) - 0.5;
  const da = valueNoise(s, t / 130, u / 130, 307) - 0.5;
  const alt = clampN(base.alt + da * 900, 0, 3200);
  const off = season == null ? { temp: 0, hum: 0 } : seasonOffsets(season);
  const temp = base.temp + dt * 10 - (alt - base.alt) * 0.004 + off.temp;
  const hum = clamp01(base.hum + dh * 0.3 + off.hum);
  return { temp, hum, alt };
}

/**
 * Pure per-tile climate: smooth noise fields on top of the biome baseline, classified to the nearest of CLIMATES
 * with a small hysteresis bias toward the biome's baseline climate so a biome keeps its own climate most of the time.
 * @param {number} seed @param {number} tx @param {number} ty @param {unknown} biome
 * @returns {Climate}
 */
export function climateAt(seed, tx, ty, biome, season = null) {
  const base = climateForBiome(biome);
  const { temp, hum, alt } = climateFieldsAt(seed, tx, ty, biome, season);
  let best = base,
    bestD = Infinity;
  for (const c of CLIMATES) {
    const d = ((temp - c.temp) / 16) ** 2 + ((hum - c.hum) / 0.28) ** 2 + ((alt - c.alt) / 1100) ** 2 - (c === base ? 0.06 : 0);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** Climate histogram for a region biome mix: Map climate id -> biome count, in first-seen mix order. @param {readonly number[]} mix */
export function regionClimateCounts(mix) {
  const counts = new Map();
  if (!Array.isArray(mix)) return counts;
  for (const b of mix) {
    const c = climateForBiome(b);
    counts.set(c.id, (counts.get(c.id) || 0) + 1);
  }
  return counts;
}

/** Distinct climates represented in a region biome mix, most common first then climate order. @param {readonly number[]} mix */
export function regionClimates(mix) {
  const counts = regionClimateCounts(mix);
  const order = new Map(CLIMATES.map((c, i) => [c.id, i]));
  return [...counts.keys()].map(id => CLIMATE_BY_ID[id]).sort((a, b) => counts.get(b.id) - counts.get(a.id) || order.get(a.id) - order.get(b.id));
}

/**
 * Sky roll pool for a region: the base SKIES plus one entry per biome in the mix using that biome climate's sky
 * (a cheap climate histogram). Callers pick exactly once from the pool with this.pick(pool).
 * @param {readonly number[]} mix @param {readonly string[]} skies
 */
export function regionSkyPool(mix, skies) {
  const pool = Array.isArray(skies) ? skies.slice() : [];
  if (Array.isArray(mix)) for (const b of mix) pool.push(climateForBiome(b).sky);
  return pool;
}

// Exported biome ids for callers that build their own tables (avoids importing biomes.js twice).
export const CLIMATE_BIOME_COUNT = B.BEACH + 1;

// ---- BR-CLIMATE-S2: seasons, ambient/codex data, climate treats and wild level/aggro tables ----
export const SEASON = Object.freeze({
  period: 360, // world seconds per full year (matches DAY in world/util.js)
  tempShift: 4, // +/- C at the winter/summer peaks
  humShift: 0.05, // +/- humidity at the winter/summer peaks
  names: Object.freeze(['Winter', 'Spring', 'Summer', 'Autumn']),
});

/** Normalized year phase in [0, 1) for a world time; non-finite time/period reads as 0. Pure. */
export function seasonPhase(time, period = SEASON.period) {
  if (!Number.isFinite(time) || !Number.isFinite(period) || period <= 0) return 0;
  return (((time / period) % 1) + 1) % 1;
}

/** Season name for a world time or phase: Winter 0-.25, Spring .25-.5, Summer .5-.75, Autumn .75-1. */
export function seasonName(timeOrPhase, period = SEASON.period, isPhase = false) {
  const p = isPhase ? (Number.isFinite(timeOrPhase) ? ((timeOrPhase % 1) + 1) % 1 : 0) : seasonPhase(timeOrPhase, period);
  return SEASON.names[Math.floor(p * 4) % 4];
}

/** Seasonal field offsets: phase 0 is Winter (cold/wet), 0.5 is Summer (hot/dry), 0.25/0.75 are mild transitions. */
export function seasonOffsets(phase) {
  const s = Number.isFinite(phase) ? ((phase % 1) + 1) % 1 : 0;
  const c = Math.cos(s * Math.PI * 2);
  return { season: s, temp: -c * SEASON.tempShift, hum: c * SEASON.humShift };
}

/** Short ambient/codex description for each climate. */
export const CLIMATE_AMBIENT = Object.freeze({
  alpine: 'thin cold air, drifting snow and steady footing',
  highland: 'brisk ridge wind and scattered updrafts',
  temperate: 'mild breeze, clear walking weather',
  woodland: 'dappled shade and damp leaf-fall',
  wetland: 'warm mist, croaking water and slow mud',
  tropical: 'heavy warm rain and bright storms',
  arid: 'dry heat shimmer and blowing sand',
  volcanic: 'hot ash wind and drifting embers',
  cavern: 'cool still air and echoing drips',
  mist: 'dense fog and faint whispers',
});

// Climate-favoured treat cutoffs (cumulative roll cutoffs for oran/sitrus/lum; above lum is rare-candy).
export const CLIMATE_TREATS = Object.freeze(
  Object.fromEntries(
    [
      ['alpine', 0.52, 0.78, 0.93],
      ['highland', 0.5, 0.76, 0.9],
      ['temperate', 0.5, 0.75, 0.87],
      ['woodland', 0.55, 0.8, 0.92],
      ['wetland', 0.54, 0.8, 0.92],
      ['tropical', 0.5, 0.78, 0.92],
      ['arid', 0.42, 0.66, 0.8],
      ['volcanic', 0.38, 0.62, 0.76],
      ['cavern', 0.48, 0.72, 0.86],
      ['mist', 0.46, 0.7, 0.84],
    ].map(([id, a, b, c]) => [id, Object.freeze({ oran: a, sitrus: b, lum: c })]),
  ),
);

/** Pure treat roll: pick a berry/rare-candy kind from the climate cutoffs and a roll in [0, 1). */
export function climateTreat(climateId, r) {
  const raw = climateId && Object.hasOwn(CLIMATE_TREATS, climateId) ? CLIMATE_TREATS[climateId] : CLIMATE_TREATS.temperate;
  const t = /** @type {{oran:number, sitrus:number, lum:number}} */ (raw);
  const x = Number.isFinite(r) ? Math.max(0, Math.min(0.999999, r)) : 0.5;
  return x < t.oran ? 'oran-berry' : x < t.sitrus ? 'sitrus-berry' : x < t.lum ? 'lum-berry' : 'rare-candy';
}

// Wild level shift by climate (+1 only for harsh climates; others 0) and ambush aggression bonus seconds.
export const CLIMATE_LEVEL = Object.freeze({ alpine: 1, highland: 1, arid: 1, volcanic: 1, mist: 1 });
export const CLIMATE_AGGRO = Object.freeze({ alpine: 1, highland: 1, arid: 2, volcanic: 2, mist: 1 });

/** Wild level shift for a climate id (0 for unknown/mild climates). */
export function climateLevelShift(climateId) {
  return climateId && Object.hasOwn(CLIMATE_LEVEL, climateId) ? CLIMATE_LEVEL[climateId] : 0;
}

/** Extra ambush aggro seconds for a climate id (0 for unknown/mild climates). */
export function climateAggroBonus(climateId) {
  return climateId && Object.hasOwn(CLIMATE_AGGRO, climateId) ? CLIMATE_AGGRO[climateId] : 0;
}

/** Climate codex rows for UI/docs: id, name, types, sky, ambient, treat, level shift. */
export const CLIMATE_CODEX = Object.freeze(
  CLIMATES.map(c =>
    Object.freeze({
      id: c.id,
      n: c.n,
      types: c.types,
      sky: c.sky,
      ambient: CLIMATE_AMBIENT[c.id] || '',
      boost: CLIMATE_BOOST[c.id],
      levelShift: climateLevelShift(c.id),
      aggro: climateAggroBonus(c.id),
      treat: CLIMATE_TREATS[c.id],
    }),
  ),
);

// ---- BR-CLIMATE-S3: minimap tint, ambient hooks, climate story/codex persistence and regional surveys ----

// Frozen RGB tint per climate for minimap overlays; blended over the terrain minimap colour.
export const CLIMATE_TINT = Object.freeze({
  alpine: Object.freeze([214, 234, 255]),
  highland: Object.freeze([190, 176, 148]),
  temperate: Object.freeze([196, 226, 160]),
  woodland: Object.freeze([150, 196, 128]),
  wetland: Object.freeze([146, 190, 178]),
  tropical: Object.freeze([120, 198, 168]),
  arid: Object.freeze([232, 204, 132]),
  volcanic: Object.freeze([232, 136, 104]),
  cavern: Object.freeze([140, 132, 160]),
  mist: Object.freeze([186, 180, 214]),
});

// How strongly the climate tint is blended over a minimap terrain colour.
export const CLIMATE_TINT_MUL = 0.34;

/** Blend a packed 0xRRGGBB minimap colour toward a climate's tint; unknown climates return the base colour. Pure. */
export function climateTintRgb(rgb, climateId, strength = CLIMATE_TINT_MUL) {
  const base = Number.isFinite(rgb) ? rgb & 0xffffff : 0;
  const tint = typeof climateId === 'string' && Object.hasOwn(CLIMATE_TINT, climateId) ? CLIMATE_TINT[climateId] : null;
  if (!tint) return base;
  const t = Number.isFinite(strength) ? Math.max(0, Math.min(1, strength)) : CLIMATE_TINT_MUL;
  const mix = (c, i) => Math.max(0, Math.min(255, Math.round(c * (1 - t) + tint[i] * t)));
  return (mix((base >> 16) & 255, 0) << 16) | (mix((base >> 8) & 255, 1) << 8) | mix(base & 255, 2);
}

// Ambient particle kind, audio cue (an existing sound.js CUE_NAMES member) and drift rate per climate.
export const CLIMATE_AMBIENT_FX = Object.freeze({
  alpine: Object.freeze({ p: 'snow', cue: 'roll', rate: 0.22 }),
  highland: Object.freeze({ p: 'wind', cue: 'roll', rate: 0.5 }),
  temperate: Object.freeze({ p: 'pollen', cue: 'orb', rate: 0.12 }),
  woodland: Object.freeze({ p: 'leaf', cue: 'roll', rate: 0.2 }),
  wetland: Object.freeze({ p: 'mist', cue: 'resist', rate: 0.08 }),
  tropical: Object.freeze({ p: 'rain', cue: 'roll', rate: 1.4 }),
  arid: Object.freeze({ p: 'sand', cue: 'roll', rate: 1.0 }),
  volcanic: Object.freeze({ p: 'ember', cue: 'resist', rate: 0.3 }),
  cavern: Object.freeze({ p: 'drip', cue: 'orb', rate: 0.9 }),
  mist: Object.freeze({ p: 'wisp', cue: 'orb', rate: 0.1 }),
});

// Particle count cap for the climate ambient layer (further bounded by the motion budget).
export const CLIMATE_AMBIENT_CAP = 96;

/** Frozen ambient hook for a climate id; unknown/prototype ids fall back to the Temperate hook. */
export function climateAmbientFx(climateId) {
  return typeof climateId === 'string' && Object.hasOwn(CLIMATE_AMBIENT_FX, climateId) ? CLIMATE_AMBIENT_FX[climateId] : CLIMATE_AMBIENT_FX.temperate;
}

/** Audio cue name for a climate's ambient hook (always a cue from sound.js CUE_NAMES). */
export function climateAmbientCue(climateId) {
  return climateAmbientFx(climateId).cue;
}

/** Short original field-note story step shown once a climate is recorded in the codex. */
export const CLIMATE_STORY = Object.freeze({
  alpine: 'Field note: the pass wind carries snow even under a clear sky.',
  highland: 'Field note: ridges funnel gusts along the trail markers.',
  temperate: 'Field note: mild air and level roads suit long walks.',
  woodland: 'Field note: damp leaves muffle every footstep.',
  wetland: 'Field note: warm mist rises off the standing water.',
  tropical: 'Field note: warm rain arrives and leaves without warning.',
  arid: 'Field note: heat shimmers and sand grains tick against stone.',
  volcanic: 'Field note: ash drifts down like grey snow and embers wink in the cracks.',
  cavern: 'Field note: every drip echoes twice before it fades.',
  mist: 'Field note: the fog thickens until sound seems to come from everywhere.',
});

export const CLIMATE_CODEX_RULE =
  'Walk through a climate in any season to record it in the Climate codex; each climate keeps its own seasonal checklist and contributes to your regional climate survey.';

export const CLIMATE_FEED = Object.freeze({
  first(climateName, seasonName, note) {
    const tail = note ? ` ${note}` : '';
    return `Climate recorded: ${climateName} (${seasonName}).${tail}`;
  },
  season(climateName, seasonName) {
    return `Climate codex: ${climateName} in ${seasonName}.`;
  },
  survey(regionName) {
    return `Climate survey complete in ${regionName}!`;
  },
});

const CLIMATE_INDEX = Object.freeze(Object.fromEntries(CLIMATES.map((c, i) => [c.id, i])));
const SEASON_INDEX_LO = Object.freeze(Object.fromEntries(SEASON.names.map((n, i) => [n.toLowerCase(), i])));
const CLIMATE_MASK_ALL = (1 << CLIMATES.length) - 1;
const SEASON_MASK_ALL = (1 << SEASON.names.length) - 1;
const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const validRegionIdx = r => Number.isInteger(r) && r >= 0 && r < REGIONS.length;

/** Season index 0..3 for a season name (case-insensitive) or integer, or -1 when invalid. Pure. */
export function seasonIndex(season) {
  if (typeof season === 'number' && Number.isInteger(season) && season >= 0 && season < SEASON.names.length) return season;
  if (typeof season === 'string') {
    const k = season.trim().toLowerCase();
    return Object.hasOwn(SEASON_INDEX_LO, k) ? SEASON_INDEX_LO[k] : -1;
  }
  return -1;
}

/**
 * Sanitize a saved climate codex ledger into own climate season masks and own integer region climate masks.
 * Malformed values, unknown ids, prototype keys and zero masks are dropped; returned objects keep Object.prototype.
 */
export function climateCodexDefaults(saved) {
  const out = { climates: {}, regions: {} };
  if (!isPlain(saved)) return out;
  if (Object.hasOwn(saved, 'climates') && isPlain(saved.climates)) {
    const cm = saved.climates;
    for (const c of CLIMATES) {
      if (!Object.hasOwn(cm, c.id)) continue;
      const v = cm[c.id];
      const m = typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) & SEASON_MASK_ALL : 0;
      if (m) out.climates[c.id] = m;
    }
  }
  if (Object.hasOwn(saved, 'regions') && isPlain(saved.regions)) {
    const rg = saved.regions;
    for (const key of Object.keys(rg)) {
      if (!/^(0|[1-9]\d*)$/.test(key)) continue;
      const r = Number(key);
      if (!validRegionIdx(r)) continue;
      const v = rg[key];
      const m = typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) & CLIMATE_MASK_ALL : 0;
      if (m) out.regions[r] = m;
    }
  }
  return out;
}

/**
 * Record observing a climate in a season (and optionally a region) into the codex ledger.
 * Mutates only sanitized masks when something new is recorded; invalid input fails closed without mutation.
 */
export function climateCodexSee(state, climateId, season, region = null) {
  const denied = { added: false, first: false, seasonNew: false, regionNew: false, climate: null, season: -1, seasonName: null, region: -1 };
  if (!isPlain(state) || typeof climateId !== 'string' || !Object.hasOwn(CLIMATE_BY_ID, climateId)) return denied;
  const si = seasonIndex(season);
  if (si < 0) return denied;
  const ci = CLIMATE_INDEX[climateId],
    bit = 1 << si,
    cbit = 1 << ci,
    r = validRegionIdx(region) ? region : -1;
  const cur = Object.hasOwn(state, 'climates') && isPlain(state.climates) ? state.climates : null;
  const curR = Object.hasOwn(state, 'regions') && isPlain(state.regions) ? state.regions : null;
  const oldMask = cur && Object.hasOwn(cur, climateId) && typeof cur[climateId] === 'number' && Number.isFinite(cur[climateId]) ? Math.trunc(cur[climateId]) & SEASON_MASK_ALL : 0;
  const oldReg = r >= 0 && curR && Object.hasOwn(curR, r) && typeof curR[r] === 'number' && Number.isFinite(curR[r]) ? Math.trunc(curR[r]) & CLIMATE_MASK_ALL : 0;
  const first = oldMask === 0,
    seasonNew = !(oldMask & bit),
    regionNew = r >= 0 && !(oldReg & cbit);
  if (seasonNew || regionNew) {
    if (!cur) state.climates = {};
    if (seasonNew) state.climates[climateId] = oldMask | bit;
    if (regionNew) {
      if (!curR) state.regions = {};
      state.regions[r] = oldReg | cbit;
    }
  }
  return { added: seasonNew || regionNew, first, seasonNew, regionNew, climate: climateId, season: si, seasonName: SEASON.names[si], region: r };
}

/** Regional climate survey definition: the distinct climates in a region's biome mix (null for invalid regions). */
export function climateSurveyFor(region) {
  if (!validRegionIdx(region)) return null;
  const climates = regionClimates(REGIONS[region].mix).map(c => Object.freeze({ id: c.id, n: c.n }));
  return Object.freeze({ region, name: REGIONS[region].n, climates: Object.freeze(climates) });
}

/** Read-only climate survey progress for a region from a codex ledger (null for invalid regions). */
export function climateSurveyProgress(state, region) {
  const row = climateSurveyFor(region);
  if (!row) return null;
  const regs = isPlain(state) && Object.hasOwn(state, 'regions') && isPlain(state.regions) ? state.regions : {};
  const raw = Object.hasOwn(regs, region) && typeof regs[region] === 'number' && Number.isFinite(regs[region]) ? Math.trunc(regs[region]) & CLIMATE_MASK_ALL : 0;
  const steps = row.climates.map(c => Object.freeze({ id: c.id, n: c.n, seen: !!(raw & (1 << CLIMATE_INDEX[c.id])) }));
  const have = steps.filter(s => s.seen).length;
  return { region, name: row.name, steps: Object.freeze(steps), have, need: steps.length, complete: have >= steps.length };
}

/** Number of regions whose every survey climate has been recorded in the codex ledger. */
export function climateRegionsSurveyed(state) {
  let n = 0;
  for (let r = 0; r < REGIONS.length; r++) {
    const sv = climateSurveyProgress(state, r);
    if (sv && sv.complete) n++;
  }
  return n;
}

// Global climate story step targets (observe climates, one climate across seasons, finish one regional survey).
export const CLIMATE_STORY_GOALS = Object.freeze({ observe: 3, seasons: 2, surveys: 1 });

/** Read-only climate story and codex progress from a codex ledger: rows, counts and three ordered story steps. */
export function climateStoryProgress(state) {
  const clean = climateCodexDefaults(state);
  const rows = CLIMATES.map(c => {
    const mask = clean.climates[c.id] || 0;
    const seasons = SEASON.names.map((_, i) => !!(mask & (1 << i)));
    return Object.freeze({ id: c.id, n: c.n, seasons: Object.freeze(seasons), count: seasons.filter(Boolean).length, note: CLIMATE_STORY[c.id] || '' });
  });
  const climates = rows.filter(r => r.count > 0).length;
  const seasonEntries = rows.reduce((a, r) => a + r.count, 0);
  const maxSeasons = rows.reduce((a, r) => Math.max(a, r.count), 0);
  const surveys = climateRegionsSurveyed(clean);
  const steps = [
    {
      k: 'observe',
      have: Math.min(climates, CLIMATE_STORY_GOALS.observe),
      need: CLIMATE_STORY_GOALS.observe,
      done: climates >= CLIMATE_STORY_GOALS.observe,
      text: `Observe ${CLIMATE_STORY_GOALS.observe} different climates`,
    },
    {
      k: 'season',
      have: Math.min(maxSeasons, CLIMATE_STORY_GOALS.seasons),
      need: CLIMATE_STORY_GOALS.seasons,
      done: maxSeasons >= CLIMATE_STORY_GOALS.seasons,
      text: `Observe one climate in ${CLIMATE_STORY_GOALS.seasons} seasons`,
    },
    { k: 'survey', have: Math.min(surveys, CLIMATE_STORY_GOALS.surveys), need: CLIMATE_STORY_GOALS.surveys, done: surveys >= CLIMATE_STORY_GOALS.surveys, text: 'Complete a regional climate survey' },
  ].map(s => Object.freeze(s));
  const done = steps.filter(s => s.done).length;
  return {
    rows: Object.freeze(rows),
    climates,
    seasonEntries,
    maxSeasons,
    surveys,
    steps: Object.freeze(steps),
    done,
    total: steps.length,
    complete: done >= steps.length,
    max: Object.freeze({ climates: CLIMATES.length, seasons: CLIMATES.length * SEASON.names.length }),
  };
}
