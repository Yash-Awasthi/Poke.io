// Friendship and bond rules (BR-FRIENDSHIP, user_requirement.md item 15).
// Shared by client and server: pure ESM data and lookups with ZERO imports, no DOM or Node APIs, no host
// randomness, no clock and no mutable shared state. Keep this module small and dependency-free.

/**
 * Bond tuning constants. `start` is the bond a starter begins with, `wildStart` the bond a caught wild arrives with
 * and `max` the bond cap. `walkDist` is the distance in world units walked per `walkGain` point; `koGain`, `lvlGain`
 * and `catchGain` are the gains for knocking out a foe, gaining a level and catching a wild. `friendly` and `bonded`
 * are the tier thresholds; `hpBonus`, `dmgBonus`, `critBonus` and `assistCdMul` are the perk values for those tiers.
 * Frozen; never mutate.
 * @type {Readonly<{ start: number, wildStart: number, max: number, walkDist: number, walkGain: number, koGain: number, lvlGain: number, catchGain: number, friendly: number, bonded: number, hpBonus: number, dmgBonus: number, critBonus: number, assistCdMul: number }>}
 */
export const BOND = Object.freeze({
  start: 50,
  wildStart: 25,
  max: 255,
  walkDist: 400,
  walkGain: 1,
  koGain: 3,
  lvlGain: 2,
  catchGain: 5,
  friendly: 100,
  bonded: 180,
  hpBonus: 1.08,
  dmgBonus: 1.05,
  critBonus: 1,
  assistCdMul: 0.8,
});

/**
 * One bond tier entry. `min` is the inclusive bond threshold, `id` the stable key, `n` the display name and `d`
 * the effect summary. Entries in {@link BOND_TIERS} are frozen.
 * @typedef {Readonly<{ min: number, id: string, n: string, d: string }>} BondTier
 */

/**
 * Bond tiers in ascending `min` order. The array and every nested entry are frozen; never mutate. {@link bondTier}
 * returns the shared frozen entry, while {@link bondInfo} copies its fields into a fresh caller-owned object.
 * @type {readonly BondTier[]}
 */
export const BOND_TIERS = Object.freeze([
  Object.freeze({ min: 0, id: 'new', n: 'New Friend', d: 'Walking and battling together builds your bond.' }),
  Object.freeze({ min: 100, id: 'friendly', n: 'Friendly', d: '+8% max HP and +5% damage; partner assist cooldown -20%.' }),
  Object.freeze({ min: 180, id: 'bonded', n: 'Bonded', d: 'Also gains +1 crit stage.' }),
]);

/**
 * Active bond perks. Multipliers are 1 and `critStage` is 0 when the matching tier is not reached.
 * @typedef {{ hpMul: number, dmgMul: number, critStage: number, assistCdMul: number }} BondPerks
 */

/**
 * Caller-owned bond snapshot returned by {@link bondInfo}: clamped bond value, current tier text, the next tier
 * threshold (or null at the top tier) and the active perks.
 * @typedef {{ bd: number, id: string, n: string, d: string, next: number | null, perks: BondPerks }} BondInfo
 */

/**
 * Clamp a raw bond value to an integer in [0, BOND.max].
 *
 * Only primitive numbers and strings are coerced; any other input (null, undefined, booleans, objects, arrays,
 * Symbols, BigInts) becomes 0 without touching user-defined coercion hooks. Strings pass through `Number(v)` inside
 * a try/catch, so numeric strings work and non-numeric strings become 0; a coercion that throws also becomes 0.
 * NaN becomes 0. Finite values are rounded with `Math.round` before clamping, so halves round toward positive
 * infinity (`99.5` -> `100`, `-0.5` -> `0`). +Infinity saturates to BOND.max (255) and -Infinity to 0. The result
 * is always a plain integer in [0, 255] (never -0, NaN or a fraction). Pure: never mutates any export or input.
 *
 * @param {any} v - Raw bond value to normalise.
 * @returns {number} Integer bond value in [0, BOND.max].
 * @example
 * clampBond(100); // 100
 * clampBond('100'); // 100
 * clampBond(254.6); // 255
 * clampBond(-5); // 0
 * clampBond(NaN); // 0
 * clampBond(Infinity); // 255
 */
export function clampBond(v) {
  if (typeof v !== 'number' && typeof v !== 'string') return 0;
  let n = 0;
  try {
    n = Number(v);
  } catch {
    return 0;
  }
  if (Number.isNaN(n)) return 0;
  return Math.min(BOND.max, Math.max(0, Math.round(n)));
}

/**
 * Return the highest bond tier whose `min` is at or below the clamped bond value.
 *
 * The input is normalised with {@link clampBond} first, so missing, non-numeric, negative and above-cap values
 * follow the same rules there (for example `undefined` becomes 0 and `999` becomes 255). Tier thresholds are
 * inclusive: 0-99 selects `new`, 100-179 selects `friendly` and 180-255 selects `bonded`. Returns the shared frozen
 * entry from {@link BOND_TIERS}, never a copy; callers must not mutate it. Use {@link bondInfo} for a fresh
 * caller-owned copy plus the next threshold and active perks.
 *
 * @param {any} bd - Raw bond value.
 * @returns {BondTier} Frozen tier entry from {@link BOND_TIERS}.
 * @example
 * bondTier(0).id; // 'new'
 * bondTier(undefined).id; // 'new'
 * bondTier(99).id; // 'new'
 * bondTier(100).id; // 'friendly'
 * bondTier(179).id; // 'friendly'
 * bondTier(180).id; // 'bonded'
 * bondTier(999).id; // 'bonded'
 */
export function bondTier(bd) {
  const value = clampBond(bd);
  let tier = BOND_TIERS[0];
  for (const t of BOND_TIERS) {
    if (t.min <= value) tier = t;
  }
  return tier;
}

/**
 * Describe a bond value: clamped integer, current tier text, next tier threshold and active perks.
 *
 * Every call returns a fresh plain object with a fresh `perks` object; no shared tier, perk or constants object is
 * returned or mutated. `next` is the next tier's `min` (100 for `new`, 180 for `friendly`) or `null` at the top
 * tier. `perks` has exactly four keys, computed from the clamped value:
 *
 * - `hpMul`: `BOND.hpBonus` (1.08) when `bd >= BOND.friendly` (100), else 1.
 * - `dmgMul`: `BOND.dmgBonus` (1.05) when `bd >= BOND.friendly` (100), else 1.
 * - `critStage`: `BOND.critBonus` (1) when `bd >= BOND.bonded` (180), else 0.
 * - `assistCdMul`: `BOND.assistCdMul` (0.8) when `bd >= BOND.friendly` (100), else 1.
 *
 * Truth table for the clamped `bd`:
 *
 * | bd      | id       | next | hpMul | dmgMul | critStage | assistCdMul |
 * | ------- | -------- | ---- | ----- | ------ | --------- | ----------- |
 * | 0-99    | new      | 100  | 1     | 1      | 0         | 1           |
 * | 100-179 | friendly | 180  | 1.08  | 1.05   | 0         | 0.8         |
 * | 180-255 | bonded   | null | 1.08  | 1.05   | 1         | 0.8         |
 *
 * @param {any} bd - Raw bond value.
 * @returns {BondInfo} Fresh caller-owned bond snapshot.
 * @example
 * const info = bondInfo(100);
 * info.bd; // 100
 * info.id; // 'friendly'
 * info.next; // 180
 * info.perks; // { hpMul: 1.08, dmgMul: 1.05, critStage: 0, assistCdMul: 0.8 }
 * bondInfo(180).perks.critStage; // 1
 * bondInfo(180).next; // null
 * bondInfo(999).bd; // 255
 */
export function bondInfo(bd) {
  const value = clampBond(bd);
  const tier = bondTier(value);
  const idx = BOND_TIERS.indexOf(tier);
  const next = idx + 1 < BOND_TIERS.length ? BOND_TIERS[idx + 1].min : null;
  const friendly = value >= BOND.friendly;
  const bonded = value >= BOND.bonded;
  return {
    bd: value,
    id: tier.id,
    n: tier.n,
    d: tier.d,
    next,
    perks: {
      hpMul: friendly ? BOND.hpBonus : 1,
      dmgMul: friendly ? BOND.dmgBonus : 1,
      critStage: bonded ? BOND.critBonus : 0,
      assistCdMul: friendly ? BOND.assistCdMul : 1,
    },
  };
}

/**
 * Player-facing one-line summary of the bond rules for help and HUD text. Keep wording in sync with {@link BOND}
 * and {@link BOND_TIERS}.
 * @type {string}
 */
export const BOND_RULE =
  'Friendship: walking, levelling up, catching and knocking out foes builds a bond; Friendly (100) gives +8% max HP, +5% damage and partner assist cooldown -20%, Bonded (180) adds +1 crit stage.';
