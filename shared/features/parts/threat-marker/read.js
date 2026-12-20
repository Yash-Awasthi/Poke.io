import { typeMul, sameTeam } from '../../../rules.js';

export const ID = 'threat-marker';
export const RANGE = 600;
export const SCAN_CD = 1;
export const MAX_ROWS = 8;
export const DEFAULT_TYPE = 'normal';
export const TYPE_MAX = 10;
export const LOCK_MAX = 99;
export const ROW_EXTRA = 2;

export function extraTenths(v) {
  const n = typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0;
  return Math.max(0, Math.min(LOCK_MAX, n));
}

function fmtEff(v) {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 1;
  if (Number.isInteger(n)) return String(n);
  return String(+n.toFixed(2));
}

export function fmtSec(v) {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : 0;
  const rounded = Math.max(0.1, Math.round(n * 10) / 10);
  return String(rounded);
}

export const MSG = Object.freeze({
  none: () => `No hostile target within ${RANGE} px.`,
  cool: sec => `Threat scan recharging (${sec}s).`,
  scan: (name, lvl, type, eff) => `Threat: ${name} Lv${lvl} ${type} — best multiplier x${fmtEff(eff)}.`,
  busy: () => 'Threat scan is unavailable while busy.',
});

export const H = new WeakMap();

export function isObject(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

export function stateOf(world) {
  if (!isObject(world)) return null;
  let st = H.get(world);
  if (!st) {
    st = { scan: new Map() };
    H.set(world, st);
  }
  return st;
}

export function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function finiteCoord(p) {
  return !!p && finite(p.x) && finite(p.y);
}

export function roundCoord(v) {
  return finite(v) ? Math.round(v) : 0;
}

export function idOrder(v) {
  return finite(v) ? v : Number.MAX_SAFE_INTEGER;
}

function idLess(a, b) {
  return idOrder(a) < idOrder(b);
}

export function isHuman(p) {
  if (!p || typeof p !== 'object') return false;
  return !p.bot && !p.wild && !p.boss && !p.npc;
}

export function alive(p) {
  if (!p || typeof p !== 'object') return false;
  if (!finite(p.x) || !finite(p.y)) return false;
  if (p.dead) return false;
  return p.hp > 0;
}

export function actor(world, p) {
  if (!p || typeof p !== 'object') return null;
  if (p.id == null) return p;
  const map = world?.players;
  if (!map || typeof map.get !== 'function') return p;
  const found = map.get(p.id);
  return found || p;
}

export function distanceBetween(a, b) {
  if (!finiteCoord(a) || !finiteCoord(b)) return Infinity;
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  return Number.isFinite(d) ? d : Infinity;
}

function sameTeamSafe(p, q) {
  if (typeof sameTeam !== 'function') return false;
  try {
    return !!sameTeam(p, q);
  } catch {
    return false;
  }
}

function hostileKind(q) {
  return !!(q && (q.wild || q.boss || q.npc));
}

function enemyTeam(p, q) {
  if (!q) return false;
  if (q.team == null) return false;
  return q.team !== p?.team;
}

export function hostile(world, p, q) {
  if (!q || q === p) return false;
  if (!finiteCoord(p)) return false;
  if (!alive(q)) return false;
  const d = distanceBetween(p, q);
  if (!(d <= RANGE)) return false;
  if (!hostileKind(q) && !enemyTeam(p, q)) return false;
  if (sameTeamSafe(p, q)) return false;
  return true;
}

export function mapPlayers(world) {
  const map = world?.players;
  if (!map || typeof map.values !== 'function') return null;
  return map;
}

export function nearest(world, p) {
  const map = mapPlayers(world);
  if (!map) return null;
  let best = null;
  let bestDist = Infinity;
  for (const q of map.values()) {
    if (!hostile(world, p, q)) continue;
    const d = distanceBetween(p, q);
    if (!(d <= RANGE)) continue;
    if (d < bestDist) {
      best = q;
      bestDist = d;
      continue;
    }
    if (d === bestDist && best && idLess(q.id, best.id)) {
      best = q;
    }
  }
  return best;
}

export function typesOf(world, q) {
  if (!q) return [];
  const mons = world?.d?.pokemon;
  if (!mons) return [];
  const key = q.form || q.sp;
  const pk = mons[key] || mons[q.sp];
  return Array.isArray(pk?.t) ? pk.t : [];
}

export function primaryType(world, q) {
  const list = typesOf(world, q);
  const first = list.length ? list[0] : null;
  const raw = first || DEFAULT_TYPE;
  return String(raw).slice(0, TYPE_MAX);
}

function moveEffect(chart, move, def) {
  if (!move || move.c === 'status') return null;
  const atkType = move.t || DEFAULT_TYPE;
  let e;
  try {
    e = typeMul(chart, atkType, def);
  } catch {
    return null;
  }
  return Number.isFinite(e) ? e : null;
}

export function bestEff(world, p, q) {
  const chart = world?.d?.types || {};
  const def = typesOf(world, q);
  if (!def.length) return 1;
  const moves = Array.isArray(p?.moves) ? p.moves : [];
  const table = world?.d?.moves;
  if (!table) return 1;
  let best = null;
  for (const mv of moves) {
    if (mv == null) continue;
    const move = table[mv];
    const e = moveEffect(chart, move, def);
    if (e === null) continue;
    if (best === null || e > best) best = e;
  }
  return best === null ? 1 : +best.toFixed(2);
}

export function targetName(q) {
  const n = q?.name;
  if (n == null || n === '') return 'Target';
  return String(n);
}

export function targetLevel(q) {
  return q?.lvl | 0;
}
