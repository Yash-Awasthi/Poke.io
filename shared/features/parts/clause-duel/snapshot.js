import { isObjectLike, livingHuman, legality, ROW_CAP, stateOf, stOf } from './model.js';

function pruneState(st, players) {
  const canCheck = !!(players && typeof players.has === 'function');
  for (const pid of st.on.keys()) {
    if (!canCheck || !players.has(pid)) st.on.delete(pid);
  }
}

export function tick(world, dt) {
  if (!isObjectLike(world)) return;
  const st = stOf(world);
  if (!st) return;
  pruneState(st, world.players);
}

// Snapshot rows: [playerId, clausesOn, teamLegal, code], numeric only.
function compareId(a, b) {
  const ai = Number(a.id);
  const bi = Number(b.id);
  if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
  const as = String(a.id);
  const bs = String(b.id);
  if (as < bs) return -1;
  if (as > bs) return 1;
  return 0;
}

function finiteId(id) {
  if (id == null || id === '') return null;
  const n = Number(id);
  return Number.isFinite(n) ? n : null;
}

function collectHumans(players) {
  const humans = [];
  for (const q of players.values()) {
    if (!livingHuman(q) || q.id == null) continue;
    if (finiteId(q.id) == null) continue;
    humans.push(q);
  }
  humans.sort(compareId);
  return humans;
}

function playersOf(world) {
  if (!isObjectLike(world)) return null;
  const players = world.players;
  if (!players || typeof players.values !== 'function') return null;
  return players;
}

function rowOf(st, p) {
  const r = legality(p);
  return [finiteId(p.id), st.on.get(p.id) ? 1 : 0, r.ok ? 1 : 0, r.code];
}

export function snapshot(world, p) {
  const players = playersOf(world);
  if (!players) return { p: [] };
  const st = stateOf(world);
  const humans = collectHumans(players);
  const rows = [];
  const count = Math.min(humans.length, ROW_CAP);
  for (let i = 0; i < count; i++) {
    rows.push(rowOf(st, humans[i]));
  }
  return { p: rows };
}
