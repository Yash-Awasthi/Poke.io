// BR-EGGS-a (user_requirement.md item 16): eggs, incubator and hatching.
// Pure constants + pure pool selection: no DOM, no clocks, no RNG, no stored grids, no mutation.
export const EGG = Object.freeze({
  max: 3, // waiting eggs in p.eggs (plus one active incubator egg)
  daycareTime: 20, // seconds standing in a Poke Center town
  daycareCooldown: 60, // seconds before the Day-Care offers another egg
  bumpChance: 0.03, // tree-bump egg chance
  need: 1200, // world pixels of walked distance to hatch
  hatchLvl: 5,
  jumpMax: 800, // distance jumps above this are ignored and reset the walk tracker
});

export const EGG_RULE = 'Stand in a Pokemon Center for 20 s (60 s cooldown), shake trees (3%) or clear quests and raid bosses for eggs; walk to hatch them at level 5.';

export const EGG_SRC = Object.freeze({ daycare: 'Day-Care', tree: 'tree', quest: 'quest', raid: 'raid' });

// BR-EGGS-S2: egg rarity tiers. Source determines tier; need stays EGG.need, tier raises hatch level and display name.
export const EGG_TIERS = Object.freeze([
  Object.freeze({ id: 'common', n: 'Common', hatchLvl: 5, tier: 0 }),
  Object.freeze({ id: 'uncommon', n: 'Uncommon', hatchLvl: 8, tier: 1 }),
  Object.freeze({ id: 'rare', n: 'Rare', hatchLvl: 10, tier: 2 }),
]);
export const EGG_TIER_BY_SRC = Object.freeze({ daycare: 'common', tree: 'common', quest: 'rare', raid: 'uncommon', wild: 'common' });
export const EGG_TIER_BY_ID = Object.freeze(Object.fromEntries(EGG_TIERS.map(t => [t.id, t])));
/** Rarity tier id for an egg source; unknown sources are common. */
export function eggTierFor(src) {
  return typeof src === 'string' && Object.hasOwn(EGG_TIER_BY_SRC, src) ? EGG_TIER_BY_SRC[src] : 'common';
}
/** Tier metadata for a source (always returns a frozen EGG_TIERS row). */
export function eggTierInfo(src) {
  return EGG_TIER_BY_ID[eggTierFor(src)] || EGG_TIER_BY_ID.common;
}

// BR-EGGS-S3: per-tier rarity tables. Each row is the environment ladder eggPool walks for eggs of that tier:
// common keeps the original ladder (native+biome+climate -> biome -> climate -> native -> any); uncommon and rare
// drop the non-native biome/climate steps (and rare also drops the plain native step), so rarer eggs hatch species
// that truly belong to the local region, biome and climate whenever one exists. Pure and frozen.
export const EGG_RARITY = Object.freeze({
  common: Object.freeze({ id: 'common', ladder: Object.freeze(['both', 'biome', 'climate', 'native', 'any']) }),
  uncommon: Object.freeze({ id: 'uncommon', ladder: Object.freeze(['both', 'nativeBiome', 'nativeClimate', 'native', 'any']) }),
  rare: Object.freeze({ id: 'rare', ladder: Object.freeze(['both', 'nativeBiome', 'nativeClimate', 'any']) }),
});
/** Rarity ladder row for a tier id; unknown tiers fall back to common. */
export function eggRarityFor(tier) {
  return typeof tier === 'string' && Object.hasOwn(EGG_RARITY, tier) ? EGG_RARITY[tier] : EGG_RARITY.common;
}

// BR-EGGS-S3: incubator boost items. While a boost is active, each walked pixel counts `mult` times until `budget`
// walked pixels have been boosted; the boost then expires. budgets and multipliers are frozen server-side constants.
export const EGG_BOOSTS = Object.freeze([
  Object.freeze({ id: 'warm-incubator', n: 'Warm Incubator', mult: 1.5, budget: 600 }),
  Object.freeze({ id: 'super-incubator', n: 'Super Incubator', mult: 2, budget: 600 }),
]);
export const EGG_BOOST_BY_ID = Object.freeze(Object.fromEntries(EGG_BOOSTS.map(b => [b.id, b])));
export const EGG_BOOST_MAX = 99;
/** Boost metadata by id, or null for unknown/prototype ids. */
export function eggBoostInfo(id) {
  return typeof id === 'string' && Object.hasOwn(EGG_BOOST_BY_ID, id) ? EGG_BOOST_BY_ID[id] : null;
}
/** Deterministic hatch reward: every 5th hatch yields a Super Incubator, every 2nd a Warm Incubator, others none. */
export function eggBoostReward(hatched) {
  const n = Number.isFinite(hatched) ? Math.floor(hatched) : 0;
  if (n <= 0) return null;
  if (n % 5 === 0) return 'super-incubator';
  if (n % 2 === 0) return 'warm-incubator';
  return null;
}

// BR-EGGS-S3: egg gifting through the social flow (gift the first waiting egg, or the incubator egg if none waits).
export const EGG_GIFT = Object.freeze({ range: 220, cd: 15 });

export const EGG_FEED = Object.freeze({
  got: src => `Received a ${eggTierInfo(src).n} Pokemon Egg from ${EGG_SRC[src] || 'the wild'}!`,
  hatch: name => `Your egg hatched into ${name}!`,
  full: 'Your egg pouch is full.',
  daycare: 'A Day-Care egg is ready!',
  restored: 'Welcome back! Your saved eggs are incubating again.',
  noEgg: 'No egg to gift - your pouch is empty.',
  noTrainer: 'No trainer nearby.',
  giftFull: name => `${name}'s egg pouch is full.`,
  giftCool: s => `Egg gift cooldown: ${Math.max(0, Math.ceil(s))}s left.`,
  gifted: (to, tier) => `You gifted your ${tier} egg to ${to}.`,
  received: (from, tier) => `You received a ${tier} egg from ${from}!`,
  gift: (from, to, tier) => `${from} gifted a ${tier} egg to ${to}!`,
  noBoost: name => `No ${name} in your inventory.`,
  noEggForBoost: 'No egg is incubating - boosts need an active incubator egg.',
  boostBusy: (name, left) => `${name} is already active (${Math.max(0, Math.ceil(left))} px left).`,
  boostUse: (name, mult, budget) => `${name} active: walking counts ${mult}x for the next ${budget} px!`,
  boostDone: name => `${name} boost used up.`,
});

/**
 * Choose an egg species pool from base-stage candidates (in order) using the tier's environment ladder in
 * EGG_RARITY: every step lists the candidates that satisfy it, and the first non-empty step wins.
 * Returns a fresh array of species ids (empty only for an empty candidate list). Pure, no RNG.
 * @param {readonly {sp: string, types: readonly string[]}[]} candidates
 * @param {{biomeTypes?: readonly string[], climateTypes?: readonly string[], native?: (sp: string) => boolean}} [env]
 * @param {string} [tier] rarity tier id (common, uncommon, rare); unknown tiers use the common ladder
 */
export function eggPool(candidates, env = {}, tier = 'common') {
  if (!Array.isArray(candidates) || !candidates.length) return [];
  const biomeTypes = Array.isArray(env.biomeTypes) ? env.biomeTypes : [];
  const climateTypes = Array.isArray(env.climateTypes) ? env.climateTypes : [];
  const native = typeof env.native === 'function' ? env.native : () => true;
  const hit = (c, types) => !types.length || (Array.isArray(c.types) && c.types.some(t => types.includes(t)));
  const bm = c => hit(c, biomeTypes),
    cl = c => hit(c, climateTypes),
    nt = c => !!native(c.sp);
  const rules = {
    both: c => nt(c) && bm(c) && cl(c),
    biome: bm,
    climate: cl,
    native: nt,
    nativeBiome: c => nt(c) && bm(c),
    nativeClimate: c => nt(c) && cl(c),
    any: () => true,
  };
  const tiers = eggRarityFor(tier).ladder.map(k => rules[k]);
  for (const ok of tiers) {
    const picked = [];
    const seen = new Set();
    for (const c of candidates) {
      if (!c || typeof c.sp !== 'string' || seen.has(c.sp) || !ok(c)) continue;
      seen.add(c.sp);
      picked.push(c.sp);
    }
    if (picked.length) return picked;
  }
  return [];
}

/** Fraction of an incubator egg's walking need completed in [0, 1]; non-numeric input reads as 0. */
export function eggProgress(inc) {
  if (!inc || typeof inc !== 'object') return 0;
  const need = Number.isFinite(inc.need) && inc.need > 0 ? inc.need : EGG.need;
  const walked = Number.isFinite(inc.walked) ? Math.max(0, inc.walked) : 0;
  return Math.max(0, Math.min(1, walked / need));
}

// BR-EGGS-S3: profile/join egg pouch sanitizer. Accepts the persisted or client-sent pouch and returns a fresh
// { incubator, waiting, hatched, boosts } with only valid species ids, clamped walking, known tiers/boosts and
// prototype-safe keys. Pure, no RNG; malformed input collapses to an empty pouch.
const EGG_SRC_RE = /^[A-Za-z0-9_-]{1,16}$/;
const EGG_SPECIES_RE = /^[a-z0-9-]{1,24}$/;
const EGG_POOL_MAX = 12;
const EGG_HATCH_MAX = 1000000;

function cleanEggPool(pool) {
  const out = [];
  const seen = new Set();
  if (!Array.isArray(pool)) return out;
  for (const sp of pool) {
    if (typeof sp !== 'string' || !EGG_SPECIES_RE.test(sp) || seen.has(sp)) continue;
    seen.add(sp);
    out.push(sp);
    if (out.length >= EGG_POOL_MAX) break;
  }
  return out;
}

function cleanEggRow(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const pool = cleanEggPool(raw.pool);
  if (!pool.length) return null;
  const src = typeof raw.src === 'string' && EGG_SRC_RE.test(raw.src) ? raw.src : 'wild';
  const need = EGG.need;
  const walked = Number.isFinite(raw.walked) ? Math.round(Math.max(0, Math.min(need, raw.walked)) * 10) / 10 : 0;
  const tier = typeof raw.tier === 'string' && Object.hasOwn(EGG_TIER_BY_ID, raw.tier) ? raw.tier : eggTierFor(src);
  return { pool, need, walked, src, tier };
}

/** Sanitize a persisted or join-sent egg pouch; returns a fresh plain object with no aliased arrays. */
export function eggPouchDefaults(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  let incubator = cleanEggRow(r.incubator);
  const waiting = [];
  const list = Array.isArray(r.waiting) ? r.waiting : Array.isArray(r.eggs) ? r.eggs : [];
  for (const e of list) {
    if (waiting.length >= EGG.max + (incubator ? 0 : 1)) break;
    const row = cleanEggRow(e);
    if (row) waiting.push(row);
  }
  if (!incubator && waiting.length) incubator = waiting.shift();
  if (waiting.length > EGG.max) waiting.length = EGG.max;
  const hatched = Number.isFinite(r.hatched) ? Math.max(0, Math.min(EGG_HATCH_MAX, Math.floor(r.hatched))) : 0;
  const boosts = {};
  const b = r.boosts && typeof r.boosts === 'object' && !Array.isArray(r.boosts) ? r.boosts : {};
  for (const row of EGG_BOOSTS) {
    const n = Number.isFinite(b[row.id]) ? Math.max(0, Math.min(EGG_BOOST_MAX, Math.floor(b[row.id]))) : 0;
    if (n > 0) boosts[row.id] = n;
  }
  return { incubator, waiting, hatched, boosts };
}

/** True when a sanitized pouch carries no eggs, hatches or boosts (so join opts can omit it). */
export function eggPouchEmpty(pouch) {
  return !pouch || (!pouch.incubator && !(Array.isArray(pouch.waiting) && pouch.waiting.length) && !(pouch.hatched > 0) && !(pouch.boosts && Object.keys(pouch.boosts).length));
}

/** True when a stored boost row is still active (positive remaining budget). */
export function eggBoostActive(boost) {
  return !!boost && typeof boost === 'object' && Number.isFinite(boost.mult) && boost.mult > 1 && Number.isFinite(boost.left) && boost.left > 0 && eggBoostInfo(boost.id) !== null;
}
