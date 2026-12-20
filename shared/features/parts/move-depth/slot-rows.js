// Move Depth slot rows and snapshot payload.

import { S, moveAt } from './state.js';
import { DEAD_MAX, HUMANS_MAX, asTypes, statusScore, typesOf } from './status-score.js';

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
