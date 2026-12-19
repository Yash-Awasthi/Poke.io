import { TYPE_TUTOR } from '../typedMoves.js';

/** Maximum number of living humans reported in one snapshot fragment. */
export const HUMANS_MAX = 4;
/** Number of active move slots per Pokémon. */
export const SLOTS = 4;
/** Maximum length kept for a move type label in the snapshot. */
export const TYPE_MAX = 10;
/** Upper bound for each tutor lookup cache (module-level and per-world). */
export const TUTOR_CACHE_MAX = 32;

const SLOT_INDEX = Object.freeze([0, 1, 2, 3]);
const EMPTY_MOVES = Object.freeze({});
const GLOBAL_TUTOR_CACHE = new Map();
const WORLD_STATE = new WeakMap();

function isObject(value) {
  return !!value && (typeof value === 'object' || typeof value === 'function');
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function copyTypes(types) {
  return Array.isArray(types) ? types.slice() : [];
}

function collectTypeNames(types) {
  if (!Array.isArray(types)) return [];
  const names = [];
  for (const type of types) {
    if (isNonEmptyString(type)) names.push(type);
  }
  return names;
}

function sortTypeNames(names) {
  return names.slice().sort();
}

function typeKey(types) {
  const names = collectTypeNames(types);
  if (!names.length) return '';
  return sortTypeNames(names).join(',');
}

function hasTutorRows(type) {
  if (!isNonEmptyString(type)) return false;
  return Object.hasOwn(TYPE_TUTOR, type);
}

function tutorRowsFor(type) {
  if (!hasTutorRows(type)) return null;
  const rows = TYPE_TUTOR[type];
  return Array.isArray(rows) ? rows : null;
}

function eachTutorRow(type, visit) {
  const rows = tutorRowsFor(type);
  if (!rows) return;
  for (const row of rows) {
    if (!Array.isArray(row)) continue;
    visit(row[1]);
  }
}

function addTypeTutorIds(type, set) {
  eachTutorRow(type, moveId => {
    if (isNonEmptyString(moveId)) set.add(moveId);
  });
  return set;
}

function addTutorIds(types, set) {
  if (!Array.isArray(types)) return set;
  for (const type of types) {
    addTypeTutorIds(type, set);
  }
  return set;
}

function cacheHit(cache, key) {
  if (!cache.has(key)) return null;
  return cache.get(key);
}

function evictOldest(cache) {
  const oldest = cache.keys().next().value;
  if (oldest !== undefined) cache.delete(oldest);
}

function cacheStore(cache, key, set) {
  if (!cache.has(key) && cache.size >= TUTOR_CACHE_MAX) {
    evictOldest(cache);
  }
  cache.set(key, set);
  return set;
}

function buildTutorSetIn(cache, types) {
  const key = typeKey(types);
  const hit = cacheHit(cache, key);
  if (hit) return hit;
  const set = addTutorIds(types, new Set());
  return cacheStore(cache, key, set);
}

/**
 * Build (or reuse) the set of tutor move ids for a Pokémon's own types.
 * Uses a bounded module-level cache keyed by the sorted type list.
 * Unknown type names (including Object.prototype keys) are ignored.
 * @param {unknown} types
 * @returns {Set<string>}
 */
export function buildTutorSet(types) {
  return buildTutorSetIn(GLOBAL_TUTOR_CACHE, types);
}

function worldState(world) {
  if (!isObject(world)) return null;
  let state = WORLD_STATE.get(world);
  if (!state) {
    state = { tutor: new Map() };
    WORLD_STATE.set(world, state);
  }
  return state;
}

function worldTutorSet(world, types) {
  const state = worldState(world);
  if (!state) return buildTutorSet(types);
  return buildTutorSetIn(state.tutor, types);
}

function lookupMove(moves, mv) {
  if (moves === null || moves === undefined) return undefined;
  if (typeof moves !== 'object' && typeof moves !== 'function') return undefined;
  return moves[mv];
}

function moveTypeOf(move) {
  if (!isObject(move)) return undefined;
  return move.t;
}

function formatTypeLabel(rawType) {
  if (rawType === undefined || rawType === null) return '';
  return String(rawType || '').slice(0, TYPE_MAX);
}

function moveTypeIncludes(types, rawType) {
  if (!Array.isArray(types)) return false;
  return types.includes(rawType);
}

function ownTypeFlag(types, rawType, label) {
  if (!label) return 0;
  return moveTypeIncludes(types, rawType) ? 1 : 0;
}

function tutorFlag(tutorSet, mv) {
  if (!tutorSet || typeof tutorSet.has !== 'function') return 0;
  return tutorSet.has(mv) ? 1 : 0;
}

/**
 * @returns {[number, number, string]}
 */
function emptyRow() {
  return [0, 0, ''];
}

/**
 * @param {number} own
 * @param {number} tut
 * @param {string} label
 * @returns {[number, number, string]}
 */
function buildRow(own, tut, label) {
  return [own, tut, label];
}

/**
 * Annotate one move slot for the given Pokémon types.
 * Returns `[own, tutor, type]` where `own` marks a move whose type is among
 * `types`, `tutor` marks a move id present in the own-type tutor table, and
 * `type` is the truncated move type label. Missing moves yield `[0, 0, '']`.
 * @param {unknown} types
 * @param {unknown} mv
 * @param {unknown} moves
 * @param {Set<string> | null | undefined} tutorSet
 * @returns {[number, number, string]}
 */
export function tagMove(types, mv, moves, tutorSet) {
  if (!isNonEmptyString(mv)) return emptyRow();
  const move = lookupMove(moves, mv);
  const rawType = moveTypeOf(move);
  const label = formatTypeLabel(rawType);
  const own = ownTypeFlag(types, rawType, label);
  const tut = tutorFlag(tutorSet, mv);
  return buildRow(own, tut, label);
}

function moveTable(world) {
  if (!isObject(world)) return EMPTY_MOVES;
  const d = world.d;
  if (!isObject(d)) return EMPTY_MOVES;
  const moves = d.moves;
  if (!isObject(moves)) return EMPTY_MOVES;
  return moves;
}

function isPlayerRecord(p) {
  return isObject(p);
}

function isActivePlayer(p) {
  return !p.wild && !p.npc && !p.bot && !p.dead;
}

function isLivingHuman(p) {
  if (!isPlayerRecord(p)) return false;
  if (!isActivePlayer(p)) return false;
  return p.id != null;
}

function numericId(p) {
  const n = Number(p?.id);
  return Number.isFinite(n) ? n : 0;
}

function compareHumans(a, b) {
  return numericId(a) - numericId(b);
}

function sortedByNumericId(list) {
  return list.sort(compareHumans);
}

function capList(list, max) {
  if (list.length > max) list.length = max;
  return list;
}

function collectHumans(players) {
  const list = [];
  for (const p of players.values()) {
    if (isLivingHuman(p)) list.push(p);
  }
  sortedByNumericId(list);
  return capList(list, HUMANS_MAX);
}

function activeMoves(q) {
  if (!Array.isArray(q.moves)) return [];
  return capList(q.moves.slice(), SLOTS);
}

function playerTypeList(q) {
  return copyTypes(q.types);
}

function slotMoveId(list, index) {
  if (index >= list.length) return undefined;
  return list[index];
}

function rowForSlot(types, list, index, moves, tutor) {
  return tagMove(types, slotMoveId(list, index), moves, tutor);
}

function eachSlot(fn) {
  const rows = [];
  for (const i of SLOT_INDEX) rows.push(fn(i));
  return rows;
}

function buildRows(q, moves, world) {
  const types = playerTypeList(q);
  const tutor = worldTutorSet(world, types);
  const list = activeMoves(q);
  return eachSlot(i => rowForSlot(types, list, i, moves, tutor));
}

function emptyFragment() {
  return { p: {} };
}

function playersOf(world) {
  if (!isObject(world)) return null;
  const players = world.players;
  if (!players || typeof players.values !== 'function') return null;
  return players;
}

function putPlayerRows(out, q, rows) {
  out[q.id] = rows;
}

function fragmentFor(world) {
  const players = playersOf(world);
  if (!players) return emptyFragment();
  const humans = collectHumans(players);
  const moves = moveTable(world);
  const out = {};
  for (const q of humans) {
    putPlayerRows(out, q, buildRows(q, moves, world));
  }
  return { p: out };
}

/**
 * Snapshot hook: `snap.f['move-tags'].p[pid]` is a list of four
 * `[own, tutor, type]` rows for each living human, sorted by numeric id.
 * Pure read: never mutates players, move data or the tutor table.
 * @param {unknown} world
 * @param {unknown} [_p]
 * @returns {{ p: Record<string, [number, number, string][]> }}
 */
export function snapshot(world, _p = null) {
  try {
    return fragmentFor(world);
  } catch {
    return emptyFragment();
  }
}

export default { id: 'move-tags', on: true, snapshot };
