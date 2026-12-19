// Trail signs: carved route signposts beside selected route edges, with compass hints and a one-time EXP reward.
// Pure feature: sign placement derives from world.towns and world.seed; no RNG, clocks, or DOM.
import { buildRouteGraph } from './route-graph.js';
import { hash32 } from '../worldevents.js';
import { REGIONS } from '../regions.js';

export const PER_REGION = 3;
export const HASH_CUT = 250;
export const OFF_MAX = 24;
export const RADIUS = 70;
export const NEAR_RANGE = 600;
export const NEAR_MAX = 4;
export const NAME_MAX = 20;
export const SALT = 'trail-signs';

export const DIRS = Object.freeze(['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']);

export const MSG = Object.freeze({
  far: () => 'Move closer to a signpost.',
  bad: () => 'There is no signpost there.',
  busy: () => 'Not now: the signpost can wait until the round ends.',
  hint: (an, bn, dir, paces) => `Signpost: ${an} -> ${bn} - ${paces} paces ${dir} (route mapped)`,
  again: (an, bn, dir, paces) => `Signpost: ${an} -> ${bn} - ${paces} paces ${dir}`,
  pay: () => 'Route mapped: EXP earned.',
});

// Per-world feature state. Never stored on the world itself and never mixed with world.featureState.
const S = new WeakMap();

/** A human player is any entity that is not wild, an NPC, or a bot. */
export function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

/** A living human has an id and is not marked dead. */
function isLivingHuman(p) {
  return isHuman(p) && !p.dead && p.id != null;
}

/** Finite numeric coordinate check. */
function finiteCoord(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Display name for a region row, used for diagnostics and fallbacks. */
export function regionName(region) {
  const row = REGIONS[region];
  return row && typeof row.n === 'string' ? row.n : 'Region';
}

/** Fresh state container for one world. */
function blankState() {
  return {
    signs: null,
    byId: null,
    seen: new Map(),
  };
}

/** Return the feature state for a world, creating it lazily when missing. */
export function stateOf(world) {
  if (!world || typeof world !== 'object') return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

/** An edge row is usable when its key and both endpoints are valid. */
function validEdge(edge) {
  if (!edge || typeof edge !== 'object') return false;
  if (typeof edge.key !== 'string' || edge.key.length === 0) return false;
  if (!finiteCoord(edge.ax) || !finiteCoord(edge.ay)) return false;
  if (!finiteCoord(edge.bx) || !finiteCoord(edge.by)) return false;
  return true;
}

/** Sanitized town label for a sign face. */
function townLabel(value, fallback) {
  const text = value == null ? '' : String(value);
  return (text || fallback).slice(0, NAME_MAX);
}

/** Stable selection hash for an edge. */
function edgeHash(seed, edge) {
  return hash32(seed, SALT, edge.key) >>> 0;
}

/** True when an edge is one of the carved signpost routes. */
export function selectedEdge(seed, edge) {
  if (!validEdge(edge)) return false;
  return edgeHash(seed, edge) % 1000 < HASH_CUT;
}

/** Hashed perpendicular offset for an edge, within -OFF_MAX..OFF_MAX. */
function edgeOffset(seed, edge) {
  const span = OFF_MAX * 2 + 1;
  const h = hash32(seed, SALT, edge.key, 'off') >>> 0;
  return (h % span) - OFF_MAX;
}

/** Midpoint and unit normal of an edge. */
function edgeFrame(edge) {
  const mx = (edge.ax + edge.bx) / 2;
  const my = (edge.ay + edge.by) / 2;
  const dx = edge.bx - edge.ax;
  const dy = edge.by - edge.ay;
  const len = Math.hypot(dx, dy) || 1;
  return {
    mx,
    my,
    px: -dy / len,
    py: dx / len,
  };
}

/** Build one sign row for an edge. */
function placeSign(seed, edge, id) {
  const frame = edgeFrame(edge);
  const off = edgeOffset(seed, edge);
  return {
    id,
    region: edge.region | 0,
    key: edge.key,
    x: Math.round(frame.mx + frame.px * off),
    y: Math.round(frame.my + frame.py * off),
    a: edge.a,
    b: edge.b,
    an: townLabel(edge.an, 'Town'),
    bn: townLabel(edge.bn, 'Town'),
    tx: edge.bx,
    ty: edge.by,
  };
}

/** Deterministically pick and place signs from the route graph. */
function collectSigns(world) {
  const seed = world.seed;
  const towns = Array.isArray(world.towns) ? world.towns : [];
  const graph = buildRouteGraph(towns, seed);
  const signs = [];
  const byId = new Map();
  const grouped = graph && graph.edgesByRegion;
  if (!grouped || typeof grouped[Symbol.iterator] !== 'function') {
    return { signs, byId };
  }
  for (const entry of grouped) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const edges = entry[1];
    if (!Array.isArray(edges)) continue;
    let picked = 0;
    for (const edge of edges) {
      if (picked >= PER_REGION) break;
      if (!validEdge(edge)) continue;
      if (edgeHash(seed, edge) % 1000 >= HASH_CUT) continue;
      const sign = placeSign(seed, edge, signs.length);
      signs.push(sign);
      byId.set(sign.id, sign);
      picked++;
    }
  }
  return { signs, byId };
}

/** Build the sign table for a world once and cache it on its state. */
export function ensureSigns(world, st) {
  if (!st) return st;
  if (st.signs && st.byId) return st;
  if (!world || typeof world !== 'object') {
    st.signs = [];
    st.byId = new Map();
    return st;
  }
  const built = collectSigns(world);
  st.signs = built.signs;
  st.byId = built.byId;
  return st;
}

/** Resolve the authoritative player row for an incoming message. */
function findMe(world, p) {
  const players = world.players;
  if (players && typeof players.get === 'function' && p && p.id != null) {
    const row = players.get(p.id);
    if (row) return row;
  }
  return p;
}

/** Push a personal text line at the player's position. Non-finite entities are ignored. */
function pushLine(world, me, text) {
  if (!world || typeof world !== 'object') return;
  const fx = world.fx;
  if (!Array.isArray(fx)) return;
  if (!finiteCoord(me.x) || !finiteCoord(me.y)) return;
  fx.push({
    k: 'txt',
    id: me.id,
    x: Math.round(me.x),
    y: Math.round(me.y),
    s: String(text),
  });
}

/** Rounds where signposts cannot be read: match over, battle royale, or a duel. */
function roundBusy(world, me) {
  return !!world.over || world.mode === 'br' || !!me.duel;
}

/** 8-way compass direction and paced distance from the player to a point. */
export function compassTo(me, tx, ty) {
  const ang = Math.atan2(ty - me.y, tx - me.x);
  const idx = (Math.round(ang / (Math.PI / 4)) + 8) % 8;
  const dir = DIRS[idx];
  const paces = Math.max(1, Math.round(Math.hypot(tx - me.x, ty - me.y) / 4));
  return { dir, paces };
}

/** Remember that a player inspected a sign; returns true only the first time. */
function markSeen(st, pid, id) {
  let set = st.seen.get(pid);
  if (!set) {
    set = new Set();
    st.seen.set(pid, set);
  }
  if (set.has(id)) return false;
  set.add(id);
  return true;
}

/** Pay one level chunk of EXP for a first inspection when the world supports it. */
function rewardChunk(world, me) {
  if (typeof world.gain !== 'function' || typeof world.lvlChunk !== 'function') return 0;
  let raw;
  try {
    raw = Number(world.lvlChunk(me));
  } catch {
    raw = 0;
  }
  const amt = Math.max(1, Math.round(Number.isFinite(raw) ? raw : 1));
  world.gain(me, amt);
  return amt;
}

/** Whether a player is standing close enough to read a sign. */
export function inReach(me, sign) {
  if (!sign || !finiteCoord(me.x) || !finiteCoord(me.y)) return false;
  const d = Math.hypot(me.x - sign.x, me.y - sign.y);
  return d <= RADIUS;
}

/** Handle a single inspect request for a living human. */
function inspect(world, me, msg) {
  if (roundBusy(world, me)) {
    pushLine(world, me, MSG.busy());
    return;
  }
  const st = stateOf(world);
  ensureSigns(world, st);
  const id = Number.isFinite(msg.id) ? msg.id | 0 : -1;
  const sign = st.byId.get(id);
  if (!sign) {
    pushLine(world, me, MSG.bad());
    return;
  }
  if (!finiteCoord(me.x) || !finiteCoord(me.y)) return;
  if (!inReach(me, sign)) {
    pushLine(world, me, MSG.far());
    return;
  }
  const bearing = compassTo(me, sign.tx, sign.ty);
  const first = markSeen(st, me.id, sign.id);
  if (first) rewardChunk(world, me);
  const line = first
    ? MSG.hint(sign.an, sign.bn, bearing.dir, bearing.paces)
    : MSG.again(sign.an, sign.bn, bearing.dir, bearing.paces);
  pushLine(world, me, line);
}

/** Feature input hook: runs for messages tagged `trail-signs`. */
export function input(world, p, msg) {
  if (!world || typeof world !== 'object') return;
  if (!msg || typeof msg !== 'object' || msg.op !== 'inspect') return;
  const me = findMe(world, p);
  if (!isLivingHuman(me)) return;
  inspect(world, me, msg);
}

/** Compare two player ids for stable snapshot ordering. */
function compareId(a, b) {
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

/** Living humans with finite coordinates, sorted by id and capped for snapshots. */
function snapshotHumans(world) {
  const list = [];
  const players = world.players;
  if (!players || typeof players.values !== 'function') return list;
  for (const q of players.values()) {
    if (!isLivingHuman(q)) continue;
    if (!finiteCoord(q.x) || !finiteCoord(q.y)) continue;
    list.push(q);
  }
  list.sort(compareId);
  return list.slice(0, NEAR_MAX);
}

/** Nearest sign within NEAR_RANGE of a point; ties go to the lower sign id. */
function nearestSign(signs, x, y) {
  if (!Array.isArray(signs) || signs.length === 0) return null;
  let best = null;
  let bestD = Infinity;
  for (const sign of signs) {
    if (!sign) continue;
    const d = Math.hypot(x - sign.x, y - sign.y);
    if (!(d <= NEAR_RANGE)) continue;
    if (d < bestD || (d === bestD && best && sign.id < best.id)) {
      best = sign;
      bestD = d;
    }
  }
  return best ? { sign: best, d: bestD } : null;
}

/** Build one compact snapshot row for a player and its nearest sign. */
function signRow(st, q, near) {
  const sign = near.sign;
  const seen = st.seen.get(q.id);
  return [
    sign.id | 0,
    sign.x | 0,
    sign.y | 0,
    sign.an,
    sign.bn,
    seen && seen.has(sign.id) ? 1 : 0,
    Math.round(near.d / 4),
  ];
}

/** Feature init hook: allocate per-world state; the sign table builds lazily. */
export function init(world) {
  if (!world || typeof world !== 'object') return;
  S.set(world, blankState());
}

/** Feature tick hook: prune inspection memory for departed players. */
export function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  const st = S.get(world);
  if (!st || !st.seen || st.seen.size === 0) return;
  const players = world.players;
  if (!players || typeof players.has !== 'function') return;
  for (const pid of Array.from(st.seen.keys())) {
    if (!players.has(pid)) {
      st.seen.delete(pid);
    }
  }
}

/** Feature snapshot hook: nearest sign per living human, plus total sign count. */
export function snapshot(world, p) {
  const out = {};
  if (!world || typeof world !== 'object') return { p: out, n: 0 };
  const st = stateOf(world);
  ensureSigns(world, st);
  const signs = Array.isArray(st.signs) ? st.signs : [];
  if (signs.length > 0) {
    const humans = snapshotHumans(world);
    for (const q of humans) {
      const near = nearestSign(signs, q.x, q.y);
      if (!near) continue;
      out[q.id] = signRow(st, q, near);
    }
  }
  return { p: out, n: signs.length };
}

export default {
  id: 'trail-signs',
  on: true,
  init,
  tick,
  input,
  snapshot,
};
