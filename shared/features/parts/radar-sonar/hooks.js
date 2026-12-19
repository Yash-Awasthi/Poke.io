// Radar sonar (shared): an active directional ping that names the nearest
// living non-boss wilds around the requesting player.
//
// Trigger: the field client (Numpad5) sends { f: 'radar-sonar', op: 'ping' }.
// The server scans every wild in world.players within RADAR_R pixels, keeps
// the BLIP_MAX nearest (ties broken by ascending entity id) and records each
// blip as [display name, rounded distance in px, bearing in degrees].
//
// Bearing convention: 0 degrees is east, 90 is south, 180 is west and 270 is
// north, because world y grows downward.  Bearings are rounded to whole
// degrees in [0, 360).
//
// Cooldown: a successful ping sets p.radar = { until: worldTime + RADAR_CD,
// pings: n } and starts a RADAR_CD second window.  Pressing ping again inside
// that window only narrates the remaining seconds.  The snapshot fragment
// carries each living human's ping count, remaining cooldown and the blips
// from the last ping; blips are shown only while the cooldown window is open
// and are cleared from the fragment once it closes.
//
// Determinism: selection is pure geometry over current positions, there is no
// RNG, no clock read, no DOM or Node API use, and world entities, orbs and
// world data are never mutated.  Per-world state lives in a WeakMap keyed by
// the world object so worlds can be collected independently.

import {
  RADAR_CD,
  TXT,
  finite,
  human,
  livingHuman,
  nowOf,
  pushTxt,
  formatBlips,
  scan,
  HUMANS_MAX,
} from './scan.js';

/// WeakMap<world, { rows: Map<playerId, { pings, blips }> }>.
const states = new WeakMap();

// ---------------------------------------------------------------------------
// State helpers
// ---------------------------------------------------------------------------

/**
 * Return the per-world state, creating it for object worlds when missing.
 *
 * @param {*} world world object
 * @returns {{ rows: Map }|null} world state
 */
function ensureState(world) {
  if (!world || typeof world !== 'object') return null;
  let st = states.get(world);
  if (!st) {
    st = { rows: new Map() };
    states.set(world, st);
  }
  return st;
}

/**
 * Read the per-world state without creating it.
 *
 * @param {*} world world object
 * @returns {{ rows: Map }|null} world state or null
 */
function readState(world) {
  if (!world || typeof world !== 'object') return null;
  return states.get(world) || null;
}

/**
 * Return the radar row for a player id, creating an empty row when needed.
 *
 * @param {{ rows: Map }|null} st world state
 * @param {*} id player id
 * @returns {{ pings: number, blips: Array }|null} row
 */
function rowOf(st, id) {
  if (!st || !st.rows || id == null) return null;
  let row = st.rows.get(id);
  if (!row) {
    row = { pings: 0, blips: [] };
    st.rows.set(id, row);
  }
  return row;
}

/**
 * Feature init: allocate the per-world radar state for object worlds.
 *
 * @param {*} world world object
 * @returns {void}
 */
export function init(world) {
  ensureState(world);
}

// ---------------------------------------------------------------------------
// Input hook
// ---------------------------------------------------------------------------

/**
 * Handle a radar ping message.  Ignores non-ping ops, non-humans, ended
 * worlds and battle-royale mode.  Enforces the RADAR_CD cooldown stored on
 * p.radar.until, then scans, updates the counter/row and narrates the result.
 *
 * @param {*} world world object
 * @param {*} p requesting player
 * @param {*} msg client message, expected { op: 'ping' }
 * @returns {void}
 */
export function input(world, p, msg) {
  if (!human(p)) return;
  if (!world || world.over || world.mode === 'br') return;
  if (!msg || msg.op !== 'ping') return;
  const now = nowOf(world);
  const prev = p.radar && typeof p.radar === 'object' ? p.radar : null;
  const until = finite(prev && prev.until);
  if (now < until) {
    pushTxt(world, p, TXT.cooldown(Math.ceil(until - now)));
    return;
  }
  const px = finite(p.x);
  const py = finite(p.y);
  const blips = scan(world, p, px, py);
  const prevPings = prev ? finite(prev.pings) : 0;
  const pings = Math.max(0, Math.floor(prevPings)) + 1;
  p.radar = { until: now + RADAR_CD, pings };
  const row = rowOf(ensureState(world), p.id);
  if (row) {
    row.pings = pings;
    row.blips = blips;
  }
  if (!blips.length) {
    pushTxt(world, p, TXT.quiet);
  } else {
    pushTxt(world, p, TXT.ping(formatBlips(blips)));
  }
}

// ---------------------------------------------------------------------------
// Snapshot hook
// ---------------------------------------------------------------------------

/**
 * Snapshot fragment: { r: rows } where each row is
 * [playerId, pings, cooldownSec, blips].  Covers up to HUMANS_MAX living
 * humans sorted by ascending id.  Blips are only included while the ping's
 * cooldown window is still open.  Returns undefined when the world has no
 * radar state, no player collection or no living humans.
 *
 * @param {*} world world object
 * @returns {{ r: Array }|undefined} compact fragment
 */
export function snapshot(world) {
  const st = readState(world);
  const players = world && world.players;
  if (!st || !players || typeof players.values !== 'function') return undefined;
  const now = nowOf(world);
  const humans = [];
  for (const q of players.values()) {
    if (!livingHuman(q)) continue;
    humans.push(q);
  }
  humans.sort((a, b) => finite(a.id) - finite(b.id));
  const cap = humans.length < HUMANS_MAX ? humans.length : HUMANS_MAX;
  const rows = [];
  for (let i = 0; i < cap; i++) {
    const q = humans[i];
    const row = st.rows ? st.rows.get(q.id) || null : null;
    const r = q.radar && typeof q.radar === 'object' ? q.radar : null;
    const pings = row ? row.pings : 0;
    const cd = r ? Math.max(0, Math.ceil(finite(r.until) - now)) : 0;
    const held = row && Array.isArray(row.blips) ? row.blips : null;
    const blips = held && held.length && cd > 0 ? held : [];
    rows.push([q.id, pings, cd, blips]);
  }
  if (!rows.length) return undefined;
  return { r: rows };
}
