// Move Depth: dead-status-aware move scoring for bots and the client.
//
// `shared/world/progression.js` gives every status move with `hl > 0` a flat
// score of 55 and every other inert status move a score of 12. About 131
// status moves are no-ops in this game, so `bestSet` / `setScore` /
// `autoUpgrade` end up picking moves that do nothing (`heal-pulse`,
// `floral-healing`, `purify`, `growl`, ...). This feature wraps the world's
// `moveScore` instance method after `init(world)`:
//
//   - damaging moves keep the original score verbatim;
//   - status moves are scored from the effect the engine actually implements
//     (own-side heals, single-target heals, shields, weather, positive self
//     boosts, ailments and zones), and inert status moves fall to 4;
//   - `snapshot(world)` exposes each living human's active four slot scores
//     and a dead flag so the client can grade movesets.
//
// `progression.js` and the move table are never modified, and scoring is
// deterministic: no `world.rand`, `Math.random`, `Date`, DOM access or
// `world.featureState`.

import { moveKind } from '../rules.js';
import { isOwnType } from '../typedMoves.js';

/** Target ids that make a healing move heal the user's own side of the field. */
export const HEAL_OWN = Object.freeze([
  'user',
  'user-and-allies',
  'all-allies',
  'users-field',
  'entire-field',
  'ally',
]);

/** Target ids that make a healing move heal a single selected target only. */
export const HEAL_SINGLE = Object.freeze(['selected-pokemon']);

export const HEAL_OWN_SCORE = 46;
export const HEAL_SINGLE_SCORE = 6;
export const SHIELD_SCORE = 40;
export const WEATHER_OWN = 45;
export const WEATHER_OTHER = 15;
export const SELF_BASE = 35;
export const SELF_STEP = 8;
export const AIL_STRONG = 40;
export const AIL_OTHER = 30;
export const INERT = 4;

/** Status scores at or below this value are flagged as dead slots. */
export const DEAD_MAX = 6;

/** Maximum number of living humans included in the snapshot payload. */
export const HUMANS_MAX = 4;

/** Grade thresholds used by `gradeOf`. */
export const GRADE_S = 60;
export const GRADE_A = 45;
export const GRADE_B = 30;
export const GRADE_C = 12;
export const GRADE_D = 4;

/** Worlds whose `moveScore` has already been wrapped by `install`. */
const installed = new WeakSet();

/** Per-world wrapper state: `{ orig }`, where `orig` is the original method. */
const S = new WeakMap();

/**
 * Return `value` when it is an array of type names, otherwise null.
 * @param {unknown} value
 * @returns {string[] | null}
 */
function asTypes(value) {
  return Array.isArray(value) ? value : null;
}

/**
 * Resolve a Pokémon's own types from `pk.t` (move scoring view) or
 * `pk.types` (player entity, set by `recalc` in progression.js).
 * @param {any} pk
 * @returns {string[]}
 */
function typesOf(pk) {
  if (!pk || typeof pk !== 'object') return [];
  return asTypes(pk.t) || asTypes(pk.types) || [];
}

/**
 * Read a move record from the world move table without assuming the world
 * shape is complete (smoke worlds may omit `d` or `moves`).
 * @param {any} world
 * @param {string} mv
 * @returns {any | null}
 */
function moveAt(world, mv) {
  const moves = world && world.d && world.d.moves;
  if (!moves || typeof moves !== 'object' || mv == null) return null;
  const m = moves[mv];
  return m && typeof m === 'object' ? m : null;
}

/**
 * True when `sc` contains at least one positive stage change.
 * @param {unknown} sc
 * @returns {boolean}
 */
function hasPositiveBoost(sc) {
  if (!Array.isArray(sc)) return false;
  for (const row of sc) {
    if (!Array.isArray(row)) continue;
    if ((Number(row[1]) || 0) > 0) return true;
  }
  return false;
}

/**
 * Sum the positive stat stages in a move's `sc` list.
 * @param {unknown} sc
 * @returns {number}
 */
function positiveStages(sc) {
  if (!Array.isArray(sc)) return 0;
  let total = 0;
  for (const row of sc) {
    if (!Array.isArray(row)) continue;
    total += Math.max(0, Number(row[1]) || 0);
  }
  return total;
}

/**
 * True when `ail` is one of the two strong ailments (sleep, paralysis).
 * @param {unknown} ail
 * @returns {boolean}
 */
function isStrongAilment(ail) {
  return ail === 'sleep' || ail === 'paralysis';
}

/**
 * True when `ail` names any real ailment other than `'none'`.
 * @param {unknown} ail
 * @returns {boolean}
 */
function hasAilment(ail) {
  return typeof ail === 'string' && ail.length > 0 && ail !== 'none';
}

/**
 * Score an implemented heal move by its target scope.
 * @param {any} m
 * @returns {number}
 */
function healScore(m) {
  return HEAL_OWN.includes(m.tg) ? HEAL_OWN_SCORE : HEAL_SINGLE_SCORE;
}

/**
 * Score a weather move: full value when its type matches the user's type.
 * @param {string[]} types
 * @param {any} m
 * @returns {number}
 */
function weatherScore(types, m) {
  return isOwnType(types, m.t) ? WEATHER_OWN : WEATHER_OTHER;
}

/**
 * Score a positive self stat boost: base plus a step per positive stage.
 * @param {unknown} sc
 * @returns {number}
 */
function selfBoostScore(sc) {
  return SELF_BASE + SELF_STEP * positiveStages(sc);
}

/**
 * Score a status move from the effect the game actually implements.
 *
 * Pure: reads only the types on `pk` and fields of `m`. `mv` is the move id
 * and is used solely as the fallback for `moveKind` when `m.k` is absent.
 *
 * @param {any} pk Pokémon or player entity (`.t` or `.types` type array)
 * @param {any} m Move record from `world.d.moves`
 * @param {string} [mv] Move id
 * @returns {number}
 */
export function statusScore(pk, m, mv) {
  if (!m || typeof m !== 'object') return INERT;
  const k = m.k || moveKind(m, mv);
  const types = typesOf(pk);
  if ((Number(m.hl) || 0) > 0 && k === 'heal') return healScore(m);
  if (k === 'shield') return SHIELD_SCORE;
  if (k === 'weather') return weatherScore(types, m);
  if (k === 'self' && hasPositiveBoost(m.sc)) return selfBoostScore(m.sc);
  if (isStrongAilment(m.ail)) return AIL_STRONG;
  if (hasAilment(m.ail) || k === 'zone') return AIL_OTHER;
  return INERT;
}

/**
 * Convert a numeric move score into a letter grade.
 * `>= 60 S`, `>= 45 A`, `>= 30 B`, `>= 12 C`, `> 4 D`, otherwise `F`.
 * @param {number} score
 * @returns {'S'|'A'|'B'|'C'|'D'|'F'}
 */
export function gradeOf(score) {
  const s = Number(score);
  if (s >= GRADE_S) return 'S';
  if (s >= GRADE_A) return 'A';
  if (s >= GRADE_B) return 'B';
  if (s >= GRADE_C) return 'C';
  if (s > GRADE_D) return 'D';
  return 'F';
}

/**
 * Find the species record backing a player entity so damaging moves can be
 * scored against its stat spread when the entity itself carries no `.s`.
 * @param {any} world
 * @param {any} pk
 * @returns {any | null}
 */
function speciesOf(world, pk) {
  const d = world && world.d;
  if (!d || !pk || typeof pk !== 'object') return null;
  if (pk.form != null && d.pokemon && d.pokemon[pk.form]) return d.pokemon[pk.form];
  const sp = pk.sp != null && d.species ? d.species[pk.sp] : null;
  if (sp && sp.base != null && d.pokemon && d.pokemon[sp.base]) return d.pokemon[sp.base];
  return null;
}

/**
 * Build the Pokémon-shaped view the original scorer expects: `t` must be an
 * array of own types and `s` a stat array. Player entities carry `types`
 * instead of `t` (progression.js:345) and their stats on the species record.
 * @param {any} world
 * @param {any} pk
 * @returns {any}
 */
function viewOf(world, pk) {
  if (!pk || typeof pk !== 'object') return pk;
  const ownT = asTypes(pk.t);
  const types = ownT || typesOf(pk);
  let stats = pk.s;
  if (!Array.isArray(stats)) {
    const mon = speciesOf(world, pk);
    if (mon && Array.isArray(mon.s)) stats = mon.s;
  }
  if (ownT && Array.isArray(pk.s)) return pk;
  return { ...pk, t: types, s: stats };
}

/**
 * Score a non-status move with the original `moveScore` (never called for
 * status moves). Missing original or malformed move data yields 0.
 * @param {any} world
 * @param {string} mv
 * @param {any} view
 * @returns {number}
 */
function baseScore(world, mv, view) {
  const st = S.get(world);
  if (!st || typeof st.orig !== 'function') return 0;
  try {
    const raw = st.orig.call(world, view, mv);
    return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0;
  } catch {
    return 0;
  }
}

/**
 * Score one active slot as `[score, deadFlag]`.
 * Missing move records and slots past the move list are `[0, 1]`; status
 * moves at or below `DEAD_MAX` are flagged dead; damaging moves are scored
 * by the original `moveScore` through `baseScore` and never flagged dead.
 * @param {any} world
 * @param {any} view Pokémon-shaped scoring view
 * @param {string | null | undefined} mv Move id
 * @returns {[number, number]}
 */
function slotRow(world, view, mv) {
  const m = moveAt(world, mv);
  if (!m) return [0, 1];
  if (m.c === 'status') {
    const sc = statusScore(view, m, mv);
    const score = Number.isFinite(sc) ? Math.round(sc) : 0;
    return [score, sc <= DEAD_MAX ? 1 : 0];
  }
  return [Math.round(baseScore(world, mv, view)), 0];
}

/**
 * Read the first four active move ids from a Pokémon or player entity,
 * padding missing slots with null so callers always see four entries.
 * @param {any} pk
 * @returns {(string | null)[]}
 */
function activeMoves(pk) {
  const raw = pk && Array.isArray(pk.moves) ? pk.moves.slice(0, 4) : [];
  const out = [null, null, null, null];
  for (let i = 0; i < raw.length; i++) out[i] = raw[i];
  return out;
}

/**
 * Compute the four active slot rows for one living human / Pokémon.
 * Each row is `[score, deadFlag]`: `score` is rounded, `deadFlag` is 1 when
 * the slot is a status move scored at or below `DEAD_MAX` or the move is
 * missing, else 0. Always returns exactly four rows.
 * @param {any} world
 * @param {any} pk
 * @returns {[number, number][]}
 */
export function slotScores(world, pk) {
  const moves = activeMoves(pk);
  const view = viewOf(world, pk);
  const rows = [];
  for (let i = 0; i < 4; i++) {
    rows.push(slotRow(world, view, moves[i]));
  }
  return rows;
}

/**
 * True when `q` is a living human player that belongs in the snapshot:
 * not wild, not an npc, not a bot, not dead, and carrying an id.
 * @param {any} q
 * @returns {boolean}
 */
function isLivingHuman(q) {
  if (!q || typeof q !== 'object') return false;
  if (q.wild || q.npc || q.bot || q.dead) return false;
  return q.id != null;
}

/**
 * Snapshot payload merged at `snap.f['move-depth']`.
 * `{ p: { [playerId]: [[score, dead], ...4] } }` for up to `HUMANS_MAX`
 * living humans, sorted by numeric id. Bounded well under 2048 bytes.
 * @param {any} world
 * @returns {{ p: Record<string, [number, number][]> }}
 */
export function snapshot(world) {
  const out = {};
  const list = [];
  const players = world && world.players;
  if (players && typeof players.values === 'function') {
    for (const q of players.values()) {
      if (isLivingHuman(q)) list.push(q);
    }
  }
  list.sort((a, b) => Number(a.id) - Number(b.id));
  const limit = Math.min(list.length, HUMANS_MAX);
  for (let i = 0; i < limit; i++) {
    const q = list[i];
    out[q.id] = slotScores(world, q);
  }
  return { p: out };
}

/**
 * Wrap `world.moveScore` once per world. Does nothing when the world is
 * missing, has no callable `moveScore`, or was already wrapped.
 * @param {any} world
 * @returns {boolean} true when the wrapper was installed
 */
export function install(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return false;
  if (typeof world.moveScore !== 'function' || installed.has(world)) return false;
  const orig = world.moveScore;
  const wrapper = function moveScore(pk, mv) {
    const self = this && this.d ? this : world;
    const m = moveAt(self, mv);
    if (!m) return 0;
    if (m.c !== 'status') return orig.call(self, pk, mv);
    return statusScore(pk, m, mv);
  };
  world.moveScore = wrapper;
  installed.add(world);
  S.set(world, { orig });
  return true;
}

/**
 * Feature init hook: install the move scorer on the world instance.
 * @param {any} world
 */
export function init(world) {
  install(world);
}

export default { id: 'move-depth', on: true, init, snapshot };
