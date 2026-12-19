// Rare seeded world events (user_requirement.md item 19 / BR-WORLDEVENTS).
// Pure module: no DOM, no clocks, no RNG. The schedule and every choice are FNV-1a hashes of
// the world seed and cycle, so a seed always produces the same event sequence.
import { REGIONS } from './regions.js';
import { BIOMES } from './biomes.js';

export const EVENT = Object.freeze({ cycle: 120, chance: 0.35, first: 130, telegraph: 8, maxActive: 1, orbCap: 24, hashSalt: 0x51ed270b });

// Rows with ready:false stay in the table so the picker/schedule code is final; eventFor weights ready rows only.
export const EVENT_TABLE = Object.freeze({
  meteor: Object.freeze({ k: 'meteor', w: 30, ready: true, dur: 40, every: 4, warn: 0.8, rareEvery: 4, rareChance: 15, mul: 1.5, capLvl: 50, r0: 240, r1: 520 }),
  legend: Object.freeze({ k: 'legend', w: 25, ready: true, dur: 120, lvl: 60, r0: 520, r1: 900 }),
  weather: Object.freeze({ k: 'weather', w: 35, ready: true, dur: 90 }),
  aurora: Object.freeze({ k: 'aurora', w: 12, ready: false, dur: 60, sky: 'fog' }),
  duststorm: Object.freeze({ k: 'duststorm', w: 12, ready: false, dur: 60, sky: 'sand' }),
  geyser: Object.freeze({ k: 'geyser', w: 14, ready: false, dur: 40, every: 5, warn: 1, r: 90, r1: 400, wet: 4 }),
});

export const EVENT_RULE = 'World events follow the seed: at most one at a time, announced 8 s ahead, and each ends cleanly with no lasting world change.';

const SKIES = ['rain', 'sun', 'sand', 'snow', 'fog'];

export const SKY_START = Object.freeze({
  rain: 'Out-of-season rain starts falling',
  sun: 'A harsh glare breaks out overhead',
  sand: 'A sudden sandstorm sweeps through',
  snow: 'Snow begins to fall out of season',
  fog: 'A thick unseasonal fog rolls in',
});

export const EVENT_FEED = Object.freeze({
  telegraph(k, rn) {
    if (k === 'meteor') return `${rn}: meteors are about to streak down!`;
    if (k === 'legend') return `${rn}: a legendary is on the move!`;
    return `${rn}: unusual weather is brewing!`;
  },
  skyStart(sky, rn) {
    return `${rn}: ${SKY_START[sky] || 'the weather shifts'}!`;
  },
  passed(rn) {
    return `${rn}: the unusual weather has passed.`;
  },
  legendSpawn(name, town, rn) {
    return `Legendary ${name} has appeared near ${town} in ${rn}!`;
  },
  legendGone(name) {
    return `The legendary ${name} vanished into the wilds.`;
  },
});

/** FNV-1a 32-bit hash over the string parts joined by '|'; deterministic and prototype-safe. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** Deterministic slot for one cycle: null or { k, region, cycle, salt }. Pure; zero RNG. */
export function eventFor(seed, cycle) {
  const h = hash32(seed, cycle, EVENT.hashSalt);
  if (h % 1000 >= Math.round(EVENT.chance * 1000)) return null;
  const rows = Object.values(EVENT_TABLE).filter(r => r.ready);
  const total = rows.reduce((a, r) => a + r.w, 0);
  let x = hash32(seed, cycle, EVENT.hashSalt, 'k') % total;
  let k = rows[rows.length - 1].k;
  for (const row of rows) {
    x -= row.w;
    if (x < 0) {
      k = row.k;
      break;
    }
  }
  const region = hash32(seed, cycle, EVENT.hashSalt, 'r') % REGIONS.length;
  return { k, region, cycle, salt: h };
}

/** Event duration in seconds (salt reserved for future per-event tuning). */
export function eventDuration(k, salt) {
  void salt;
  return EVENT_TABLE[k]?.dur || 0;
}

/** Unusual sky for a region: a kind outside the region own-climate bonuses (fog has no region bonus, so the pool is never empty). */
export function unusualSky(region, salt) {
  const mix = (REGIONS[region]?.mix || []).map(b => BIOMES[b]?.n || '');
  const own = [];
  if (mix.includes('Snowfield')) own.push('snow');
  if (mix.includes('Desert')) own.push('sand');
  if (mix.filter(n => n === 'Islands' || n === 'Beach').length) own.push('rain');
  if (mix.includes('Volcano')) own.push('sun');
  const pool = SKIES.filter(k => !own.includes(k));
  return pool[(salt >>> 0) % pool.length];
}
