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

/// Cooldown window in seconds between two accepted pings.
export const RADAR_CD = 10;
/// Inclusive scan radius in world pixels.
export const RADAR_R = 650;
/// Squared scan radius, precomputed to avoid square roots per candidate.
export const RADAR_R2 = RADAR_R * RADAR_R;
/// Maximum number of blips kept and reported per ping.
export const BLIP_MAX = 3;
/// Maximum number of living humans carried in the snapshot fragment.
export const HUMANS_MAX = 4;
/// Maximum length of a species display name inside a blip.
export const NAME_MAX = 14;

/// Player-facing narration lines.  Frozen so accidental writes fail.
export const TXT = Object.freeze({
  cooldown: (sec) => `Sonar cooling down: ${sec}s.`,
  quiet: 'Sonar quiet — no wild within 650 px.',
  ping: (body) => `Sonar ping: ${body}.`,
});

/// WeakMap<world, { rows: Map<playerId, { pings, blips }> }>.
const states = new WeakMap();

// ---------------------------------------------------------------------------
// Small value guards
// ---------------------------------------------------------------------------

/**
 * Coerce a value to a finite number, defaulting to 0.
 *
 * @param {*} v candidate value
 * @returns {number} v when finite, otherwise 0
 */
export function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * True when p is a real human trainer (not missing, not a wild, not an NPC,
 * not a bot).  Requires an explicit non-null id so unnamed entities cannot
 * share a radar row.
 *
 * @param {*} p player entity
 * @returns {boolean} whether p is a human player
 */
export function human(p) {
  return !!p && p.id != null && !p.wild && !p.npc && !p.bot;
}

/**
 * True when p is a human player that is still alive.
 *
 * @param {*} p player entity
 * @returns {boolean} whether p is a living human
 */
export function livingHuman(p) {
  return human(p) && !p.dead;
}

/**
 * World time in seconds, clamped to a finite number (0 on malformed worlds).
 *
 * @param {*} world world object
 * @returns {number} current world time
 */
export function nowOf(world) {
  return finite(world && world.time);
}

/**
 * Display species name for a species id, capped to NAME_MAX characters and
 * falling back to the raw species id or "Wild" when data is missing.
 *
 * @param {*} world world object providing world.d.species
 * @param {*} sp species id
 * @returns {string} safe display name
 */
export function spName(world, sp) {
  const species = world && world.d && world.d.species;
  const row = species ? species[sp] : null;
  const raw = row && row.n ? row.n : '';
  return String(raw || sp || 'Wild').slice(0, NAME_MAX);
}

/**
 * Push a private narration line to the requesting player through the world
 * fx queue when the queue is present.
 *
 * @param {*} world world object
 * @param {object} p receiving player
 * @param {string} s line text
 * @returns {void}
 */
export function pushTxt(world, p, s) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

/**
 * Squared distance between two points without early rounding.
 *
 * @param {number} ax first x
 * @param {number} ay first y
 * @param {number} bx second x
 * @param {number} by second y
 * @returns {number} squared distance
 */
export function distance2(ax, ay, bx, by) {
  const dx = finite(ax) - finite(bx);
  const dy = finite(ay) - finite(by);
  return dx * dx + dy * dy;
}

/**
 * Bearing in whole degrees from a displacement vector.  0 is east and 90 is
 * south (world y grows down); the result is always in [0, 360).
 *
 * @param {number} dx delta on x
 * @param {number} dy delta on y
 * @returns {number} integer bearing in degrees
 */
export function bearingDeg(dx, dy) {
  const raw = (Math.atan2(finite(dy), finite(dx)) * 180) / Math.PI;
  const turns = (raw + 360) % 360;
  return Math.round(turns) % 360;
}

/**
 * Build one snapshot blip triple for a candidate wild.
 *
 * @param {*} world world object
 * @param {object} q candidate wild entity
 * @param {number} dx relative x displacement
 * @param {number} dy relative y displacement
 * @param {number} d2 squared distance
 * @returns {[string, number, number]} [name, distancePx, bearingDeg]
 */
export function blipFor(world, q, dx, dy, d2) {
  return [
    spName(world, q.sp),
    Math.round(Math.sqrt(finite(d2))),
    bearingDeg(dx, dy),
  ];
}

/**
 * Format blip triples for the personal narration line.
 *
 * @param {Array<[string, number, number]>} blips selected blips
 * @returns {string} "; "-joined summary
 */
export function formatBlips(blips) {
  const parts = [];
  for (let i = 0; i < blips.length; i++) {
    const b = blips[i];
    parts.push(`${b[0]} ${b[1]}px ${b[2]}deg`);
  }
  return parts.join('; ');
}

/**
 * Order two scan candidates: nearest first, then ascending entity id so equal
 * distances resolve deterministically.
 *
 * @param {{ d2: number, q: object }} a first candidate
 * @param {{ d2: number, q: object }} b second candidate
 * @returns {number} comparator value
 */
export function compareFound(a, b) {
  if (a.d2 !== b.d2) return a.d2 - b.d2;
  const ia = finite(a.q.id);
  const ib = finite(b.q.id);
  return ia - ib;
}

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
// Scanning
// ---------------------------------------------------------------------------

/**
 * Scan world.players for living non-boss wilds within RADAR_R of (px, py).
 * Returns up to BLIP_MAX triples: [name, rounded distance px, bearing deg].
 * Never throws on minimal or malformed worlds.
 *
 * @param {*} world world object
 * @param {object} p requesting player (excluded from results)
 * @param {number} px scan origin x
 * @param {number} py scan origin y
 * @returns {Array<[string, number, number]>} nearest blips
 */
export function scan(world, p, px, py) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return [];
  const found = [];
  for (const q of players.values()) {
    if (!q || q === p) continue;
    if (!q.wild || q.dead || q.boss || q.id == null) continue;
    const dx = finite(q.x) - px;
    const dy = finite(q.y) - py;
    const d2 = dx * dx + dy * dy;
    if (d2 > RADAR_R2) continue;
    found.push({ q, dx, dy, d2 });
  }
  found.sort(compareFound);
  const out = [];
  const take = found.length < BLIP_MAX ? found.length : BLIP_MAX;
  for (let i = 0; i < take; i++) {
    const f = found[i];
    out.push(blipFor(world, f.q, f.dx, f.dy, f.d2));
  }
  return out;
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
 * @param {object} p requesting player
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

export default { id: 'radar-sonar', on: true, init, input, snapshot };
