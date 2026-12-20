import { HUMANS_MAX, SLOTS, SLOT_INDEX, EMPTY_MOVES, WORLD_STATE, isObject, copyTypes, buildTutorSet, buildTutorSetIn, tagMove } from './tutor.js';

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

export function emptyFragment() {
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

export function fragmentFor(world) {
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
