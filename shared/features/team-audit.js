// Team audit: a read-only squad analyzer for every living human trainer.
//
// For each player the team is the active mon plus the benched snapshots held in
// `p.party`. The audit answers three questions:
//   1. Which attacking types do the team's damaging moves cover?
//   2. Which defending types hit at least one team member for extra damage?
//   3. What letter grade do those two numbers earn for the squad?
//
// Everything here is pure and deterministic: no RNG draws, no Date, no DOM and
// no writes to the world, the players or their parties. The only side effects
// are the personal `txt` fx lines produced by the explicit `audit` op and the
// per-world cooldown ledger kept in the module-local WeakMap.

import { typeMul } from '../rules.js';
import { TYPE_NAMES } from '../typedMoves.js';

// ---------------------------------------------------------------------------
// Frozen tables, constants and message strings
// ---------------------------------------------------------------------------

export const ID = 'team-audit';

// Minimum gap, in seconds of world time, between two personal audit lines.
export const AUDIT_CD = 1;

// Canonical display order of the 18 attacking types. Kept as a literal so a
// partial or reordered data file can never change the order shown to clients.
export const COV_ALLOW = Object.freeze([
  'normal',
  'fire',
  'water',
  'electric',
  'grass',
  'ice',
  'fighting',
  'poison',
  'ground',
  'flying',
  'psychic',
  'bug',
  'rock',
  'ghost',
  'dragon',
  'dark',
  'steel',
  'fairy',
]);

// Grade thresholds, highest first. Score is coverage * 2 minus weaknesses.
export const GRADES = Object.freeze([
  Object.freeze([16, 'S']),
  Object.freeze([12, 'A']),
  Object.freeze([8, 'B']),
  Object.freeze([4, 'C']),
]);
export const DEFAULT_GRADE = 'D';

// Card-sized limits for the snapshot rows returned to the client.
export const SNAP_MAX = 6;
export const SNAP_COV = 10;
export const SNAP_WEAK = 4;
export const SNAP_BYTES = 2048;

// Maximum lengths for the internal lists shared between helpers.
export const COV_MAX = 12, WEAK_MAX = 6, TEAM_MAX = 6, MOVES_MAX = 4;

export const MSG = Object.freeze({
  none() {
    return 'Team audit: no partners to audit.';
  },
  busy() {
    return 'Team audit: not now.';
  },
  cool(sec) {
    const left = Number.isFinite(sec) && sec > 0 ? sec : 0.1;
    return `Team audit ready in ${left.toFixed(1)} s.`;
  },
  audit(grade, cov, weak, size, typeList) {
    const who = size === 1 ? 'partner' : 'partners';
    return `Team audit: grade ${grade} — ${cov} attack types, weak to ${weak}, ${size} ${who}: ${typeList}`;
  },
});

// TYPE_NAMES is exported frozen by typedMoves.js. Validate its shape and fall
// back to the canonical literal above if the data file ever ships differently.
const RAW_TYPES = Array.isArray(TYPE_NAMES) ? TYPE_NAMES : [];
const TYPES_OK =
  RAW_TYPES.length === 18 && RAW_TYPES.every(t => typeof t === 'string' && t.length > 0);
export const TYPE_ORDER = Object.freeze(TYPES_OK ? RAW_TYPES.slice() : COV_ALLOW.slice());

// ---------------------------------------------------------------------------
// Per-world state
// ---------------------------------------------------------------------------

// WeakMap so the feature never touches world.featureState and never leaks a
// world reference. Each entry holds only the cooldown ledger for that world.
const A = new WeakMap();

// Return the per-world ledger, creating it lazily on first use.
function stateOf(world) {
  let st = A.get(world);
  if (!st) {
    st = { cd: new Map() };
    A.set(world, st);
  }
  return st;
}

// ---------------------------------------------------------------------------
// Small read-only guards and value helpers
// ---------------------------------------------------------------------------

// A human trainer: not a bot, not a wild creature and not an NPC.
export function isHuman(p) {
  return !!p && !p.bot && !p.wild && !p.npc;
}

// A human who is alive and addressable by id.
export function livingHuman(p) {
  return isHuman(p) && !p.dead && p.id != null;
}

// Collect the player objects from world.players. Accepts the Map used by the
// host as well as any other iterable of players; missing data yields [].
function playersOf(world) {
  const players = world && world.players;
  if (!players) return [];
  if (typeof players.values === 'function') {
    try {
      return Array.from(players.values());
    } catch {
      return [];
    }
  }
  if (typeof players[Symbol.iterator] === 'function') {
    try {
      return Array.from(players);
    } catch {
      return [];
    }
  }
  return [];
}

// Resolve the acting player row. Prefer the live world row looked up by id so
// stale references cannot act on old state; fall back to the passed object so
// a synthetic smoke player still resolves cleanly.
export function actor(world, p) {
  if (!p || typeof p !== 'object') return null;
  const players = world && world.players;
  if (p.id != null && players && typeof players.get === 'function') {
    const hit = players.get(p.id);
    if (hit) return hit;
  }
  return p;
}

// World clock in seconds, defaulting to zero when absent or malformed.
function nowOf(world) {
  const t = world && world.time;
  return Number.isFinite(t) ? t : 0;
}

// True when the power chart actually contains an attacking row for this type.
function chartHas(chart, type) {
  return !!chart && typeof chart === 'object' && !!chart[type];
}

// ---------------------------------------------------------------------------
// Team assembly
// ---------------------------------------------------------------------------

// Normalise one mon-like object into the four fields the audit reads.
function monEntry(m) {
  return {
    sp: m.sp,
    form: m.form,
    lvl: m.lvl,
    moves: Array.isArray(m.moves) ? m.moves : [],
  };
}

// Build the active-plus-bench team for a player, capped at six members.
// The active entry only counts when the player actually has a species or form;
// an empty trainer therefore yields a zero-length team.
export function members(p) {
  const out = [];
  if (!p || typeof p !== 'object') return out;
  if (p.sp || p.form) out.push(monEntry(p));
  const party = Array.isArray(p.party) ? p.party : [];
  for (const m of party) {
    if (out.length >= TEAM_MAX) break;
    if (!m || typeof m !== 'object' || !m.sp) continue;
    out.push(monEntry(m));
  }
  return out.slice(0, TEAM_MAX);
}

// Defending types for one member: form-specific Pokemon entry first, then the
// base species entry. Never throws on missing data.
export function typesOf(world, m) {
  if (!m) return [];
  const pk = world?.d?.pokemon?.[m.form] || world?.d?.pokemon?.[m.sp];
  return Array.isArray(pk?.t) ? pk.t : [];
}

// Attacking type of a single move id, or null for missing and status moves.
function moveType(world, mv) {
  const md = world?.d?.moves?.[mv];
  if (!md || md.c === 'status' || !md.t) return null;
  return String(md.t);
}

// ---------------------------------------------------------------------------
// Coverage, weakness and grading
// ---------------------------------------------------------------------------

// Order a set of move types by the frozen canonical list, then any unknown
// leftover types lexicographically so output stays deterministic.
function orderTypes(set) {
  const out = [];
  for (const t of COV_ALLOW) {
    if (set.has(t)) out.push(t);
  }
  const rest = [];
  for (const t of set) {
    if (!COV_ALLOW.includes(t)) rest.push(t);
  }
  rest.sort();
  for (const t of rest) out.push(t);
  return out;
}

// Distinct attacking types covered by damaging moves across the whole team.
// Only the first four moves of each member are considered. Result is ordered
// by COV_ALLOW, with unknown types after, and capped at twelve entries.
export function coverage(world, team) {
  const set = new Set();
  const list = Array.isArray(team) ? team : [];
  for (const member of list) {
    if (!member) continue;
    const moves = Array.isArray(member.moves) ? member.moves.slice(0, MOVES_MAX) : [];
    for (const mv of moves) {
      const t = moveType(world, mv);
      if (t) set.add(t);
    }
  }
  return orderTypes(set).slice(0, COV_MAX);
}

// Attacking types that hit at least one member for extra damage. The scan
// walks TYPE_ORDER intersected with the chart rows and COV_ALLOW, stopping
// once the weakness cap is reached.
export function weaknesses(world, team) {
  const chart = world?.d?.types;
  const out = [];
  if (!chart || typeof chart !== 'object') return out;
  const list = Array.isArray(team) ? team : [];
  for (const atk of TYPE_ORDER) {
    if (!COV_ALLOW.includes(atk) || !chartHas(chart, atk)) continue;
    if (takesExtraFrom(world, chart, atk, list)) out.push(atk);
    if (out.length >= WEAK_MAX) break;
  }
  return out;
}

// True when any member's defending types take more than neutral damage from
// the given attacking type.
function takesExtraFrom(world, chart, atk, team) {
  for (const member of team) {
    if (!member) continue;
    const def = typesOf(world, member);
    if (!def.length) continue;
    if (typeMul(chart, atk, def) > 1) return true;
  }
  return false;
}

// Letter grade from score = coverage count * 2 - weakness count.
export function gradeFor(covN, weakN) {
  const hits = Number.isFinite(covN) ? covN : 0;
  const gaps = Number.isFinite(weakN) ? weakN : 0;
  const score = hits * 2 - gaps;
  for (const [need, letter] of GRADES) {
    if (score >= /** @type {number} */ (need)) return letter;
  }
  return DEFAULT_GRADE;
}

// Full audit record for one player. Pure; never mutates the player or party.
export function auditOf(world, p) {
  const team = members(p);
  const cov = coverage(world, team);
  const weak = weaknesses(world, team);
  const grade = gradeFor(cov.length, weak.length);
  return { grade, cov, weak, size: team.length };
}

// ---------------------------------------------------------------------------
// Input handling
// ---------------------------------------------------------------------------

// Push one personal txt line to the acting player through world.fx.
function say(world, pid, text) {
  world.fx.push({ k: 'txt', id: pid, s: text });
}

// True when the world or player cannot run an audit right now.
function blocked(world, me) {
  return !!(world.over || world.mode === 'br' || me.duel);
}

// Seconds left on the personal audit cooldown, or 0 when ready.
function cooldownLeft(st, pid, now) {
  if (!st.cd.has(pid)) return 0;
  const last = st.cd.get(pid);
  if (!Number.isFinite(last)) return 0;
  const left = AUDIT_CD - (now - last);
  if (left <= 0) return 0;
  return Math.min(AUDIT_CD, left);
}

// Handle `{ f: 'team-audit', op: 'audit' }` from a client. Unknown ops stay
// silent; ineligible senders are ignored without side effects.
export function input(world, p, msg) {
  if (!msg || msg.op !== 'audit') return;
  if (!world || typeof world !== 'object') return;
  const me = actor(world, p);
  if (!isHuman(me) || me.dead || me.id == null) return;
  if (!world.fx || typeof world.fx.push !== 'function') return;
  if (blocked(world, me)) {
    say(world, me.id, MSG.busy());
    return;
  }
  const st = stateOf(world);
  const now = nowOf(world);
  const left = cooldownLeft(st, me.id, now);
  if (left > 0) {
    say(world, me.id, MSG.cool(left));
    return;
  }
  st.cd.set(me.id, now);
  const a = auditOf(world, me);
  if (a.size === 0) {
    say(world, me.id, MSG.none());
    return;
  }
  const weak = a.weak[0] || 'none';
  const list = a.cov.slice(0, 6).join(', ') || 'none';
  say(world, me.id, MSG.audit(a.grade, a.cov.length, weak, a.size, list));
}

// ---------------------------------------------------------------------------
// Lifecycle: init, tick and snapshot
// ---------------------------------------------------------------------------

// Create a fresh cooldown ledger for a newly built world.
export function init(world) {
  if (world && typeof world === 'object') A.set(world, { cd: new Map() });
}

// True when the players collection still contains the given player id.
function hasPlayerId(players, pid) {
  if (!players) return false;
  if (typeof players.has === 'function') return players.has(pid);
  if (typeof players.values === 'function') {
    for (const q of players.values()) {
      if (q && q.id === pid) return true;
    }
  }
  return false;
}

// Drop cooldown entries for players who have left the world. Runs after the
// host step; no RNG and no other state changes.
export function tick(world, _dt = 0) {
  if (!world || typeof world !== 'object') return;
  const st = A.get(world);
  if (!st || !st.cd.size) return;
  const players = world.players;
  for (const pid of st.cd.keys()) {
    if (!hasPlayerId(players, pid)) st.cd.delete(pid);
  }
}

// Living human rows sorted ascending by id, capped for the snapshot.
export function snapshotHumans(world) {
  const out = [];
  for (const q of playersOf(world)) {
    if (livingHuman(q)) out.push(q);
  }
  out.sort((a, b) => {
    const ai = Number(a.id);
    const bi = Number(b.id);
    if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
    return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
  });
  return out;
}

// Serialised byte estimate of the snapshot payload; Infinity on failure shrinks it.
function payloadBytes(rows) {
  try {
    return JSON.stringify({ a: rows }).length;
  } catch {
    return Infinity;
  }
}

// Fit the snapshot under SNAP_BYTES: trim coverage to eight types, then drop rows.
function fitSnapshot(rows) {
  if (payloadBytes(rows) <= SNAP_BYTES) return rows;
  for (const row of rows) {
    if (row.c.length > 8) row.c = row.c.slice(0, 8);
  }
  if (payloadBytes(rows) <= SNAP_BYTES) return rows;
  while (rows.length && payloadBytes(rows) > SNAP_BYTES) rows.pop();
  return rows;
}

// Publish one compact audit row per living human for the client card.
export function snapshot(world, _p = null) {
  const rows = [];
  const humans = snapshotHumans(world);
  for (const q of humans) {
    if (rows.length >= SNAP_MAX) break;
    if (q.id == null) continue;
    const a = auditOf(world, q);
    rows.push({
      id: q.id,
      g: a.grade,
      c: a.cov.slice(0, SNAP_COV),
      w: a.weak.slice(0, SNAP_WEAK),
      n: a.size,
    });
  }
  return { a: fitSnapshot(rows) };
}

export default { id: ID, on: true, init, tick, input, snapshot };
