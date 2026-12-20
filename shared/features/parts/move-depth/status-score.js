// Move Depth scoring constants, helpers, statusScore and gradeOf.

import { moveKind } from '../../../rules.js';
import { isOwnType } from '../../../typedMoves.js';

/** Target ids that make a healing move heal the user's own side of the field. */
export const HEAL_OWN = Object.freeze(['user', 'user-and-allies', 'all-allies', 'users-field', 'entire-field', 'ally']);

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

/**
 * Return `value` when it is an array of type names, otherwise null.
 * @param {unknown} value
 * @returns {string[] | null}
 */
export function asTypes(value) {
  return Array.isArray(value) ? value : null;
}

/**
 * Resolve a Pokémon's own types from `pk.t` (move scoring view) or
 * `pk.types` (player entity, set by `recalc` in progression.js).
 * @param {any} pk
 * @returns {string[]}
 */
export function typesOf(pk) {
  if (!pk || typeof pk !== 'object') return [];
  return asTypes(pk.t) || asTypes(pk.types) || [];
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
