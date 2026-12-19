// BR-EGGS-b (user_requirement.md item 16): species candy and starting-level bonuses.
// Pure constants + sanitizers + ledger mutators: no DOM, no clocks, no RNG, no imports.
export const CANDY = Object.freeze({
  catch: 2, // candy for catching a species line
  hatch: 3, // candy for hatching a species line
  quest: 5, // candy for the active species when a quest completes
  cost: 10, // candy spent per starting-level bonus
  maxBonus: 5, // maximum +starting levels per species line
  startLevel: 5, // base starting level before bonuses
  cap: 999999, // ledger safety cap
});

export const CANDY_RULE = 'Catching a line gives 2 candy, hatching gives 3 and completing a quest gives 5. Spend 10 candy on a species to raise its starting level by 1, up to +5.';

export const CANDY_FEED = Object.freeze({
  gain: (name, n) => `+${n} ${name} candy!`,
  spend: (name, lvl) => `${name} will start at Lv${lvl}!`,
  low: 'Not enough candy.',
  max: 'Starting level bonus is already maxed.',
});

// Species-line keys are lowercase ids with optional hyphens; prototype names and junk are dropped.
const isKey = k => typeof k === 'string' && k.length > 0 && k.length <= 48 && /^[a-z][a-z0-9-]*$/.test(k) && !['__proto__', 'constructor', 'prototype'].includes(k);
const isInt = v => typeof v === 'number' && Number.isFinite(v) && Number.isInteger(v);

/** Sanitize a saved candy count map into a fresh plain object of non-negative integers. */
export function candyDefaults(saved) {
  const out = {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return out;
  for (const k of Object.keys(saved)) {
    if (!isKey(k) || !Object.hasOwn(saved, k)) continue;
    const v = saved[k];
    if (isInt(v) && v > 0) out[k] = Math.min(CANDY.cap, v);
  }
  return out;
}

/** Sanitize a saved starting-level bonus map into a fresh plain object of integers 0..maxBonus. */
export function candyLevelDefaults(saved) {
  const out = {};
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return out;
  for (const k of Object.keys(saved)) {
    if (!isKey(k) || !Object.hasOwn(saved, k)) continue;
    const v = saved[k];
    if (isInt(v) && v > 0) out[k] = Math.min(CANDY.maxBonus, v);
  }
  return out;
}

/** Candy count for a species-line root (own integer keys only). */
export function candyCount(candy, root) {
  if (!candy || typeof candy !== 'object' || !isKey(root) || !Object.hasOwn(candy, root)) return 0;
  const v = candy[root];
  return isInt(v) && v > 0 ? Math.min(CANDY.cap, v) : 0;
}

/** Starting-level bonus (0..maxBonus) for a species-line root. */
export function candyBonus(levels, root) {
  if (!levels || typeof levels !== 'object' || !isKey(root) || !Object.hasOwn(levels, root)) return 0;
  const v = levels[root];
  return isInt(v) && v > 0 ? Math.min(CANDY.maxBonus, v) : 0;
}

/** Starting level for a species line: base 5 plus candy bonus (max 10). */
export function candyStartLevel(levels, root) {
  return CANDY.startLevel + candyBonus(levels, root);
}

/**
 * Add candy for a species-line root. Mutates `candy` and returns the amount actually added (0 for invalid input or cap).
 * The caller owns dirtiness/persistence.
 */
export function candyAdd(candy, root, n = 1) {
  if (!candy || typeof candy !== 'object' || !isKey(root) || !isInt(n) || n <= 0) return 0;
  const before = candyCount(candy, root),
    after = Math.min(CANDY.cap, before + n),
    added = after - before;
  if (added > 0) candy[root] = after;
  return added;
}

/**
 * Spend CANDY.cost candy for +1 starting level on a species-line root (max CANDY.maxBonus).
 * Mutates both ledgers only on success and returns { ok, reason?, level?, startLevel? }.
 */
export function candyBuy(candy, levels, root) {
  if (!candy || typeof candy !== 'object' || !levels || typeof levels !== 'object' || !isKey(root)) return { ok: false, reason: 'invalid' };
  const lv = candyBonus(levels, root);
  if (lv >= CANDY.maxBonus) return { ok: false, reason: 'max', level: lv };
  const have = candyCount(candy, root);
  if (have < CANDY.cost) return { ok: false, reason: 'candy', have };
  const left = have - CANDY.cost;
  if (left > 0) candy[root] = left;
  else delete candy[root];
  levels[root] = lv + 1;
  return { ok: true, level: lv + 1, startLevel: CANDY.startLevel + lv + 1, left };
}
