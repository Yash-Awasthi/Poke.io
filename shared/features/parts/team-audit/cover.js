import { typeMul } from '../../../rules.js';
import { TYPE_NAMES } from '../../../typedMoves.js';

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
