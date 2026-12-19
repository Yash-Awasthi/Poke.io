// Route graph: deterministic town-to-town links per region, surveyed-leg rewards and snapshot edges.
// Each region links every town to its two nearest same-region towns within range, with a chain fallback.
import { REGIONS } from '../regions.js';

export const K = 2;
export const MAXLINK = 2800;
export const NEAR_EDGES = 5;
export const NEAR_MAX = 4;
export const TOWN_POLL = 0.25;
export const ORB = 'rare-candy';
export const SALT = 'route-graph';

const MAXLINK2 = MAXLINK * MAXLINK;

function clearLine(name, region) {
  return `${name} mapped every route in ${region}!`;
}

export const MSG = Object.freeze({
  leg: (an, bn, n) => `Route surveyed: ${an} -> ${bn} (${n} legs)`,
  clear: clearLine,
  feed: clearLine,
});

// Per-world feature state. Never stored on the world itself and never mixed with world.featureState.
const S = new WeakMap();

/** A human player is any entity that is not wild, an NPC, or a bot. */
export function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

function isLivingHuman(p) {
  return isHuman(p) && !p.dead;
}

function validTown(t) {
  return (
    !!t &&
    typeof t === 'object' &&
    Number.isFinite(t.x) &&
    Number.isFinite(t.y) &&
    Number.isFinite(t.id)
  );
}

function townLabel(t) {
  if (typeof t.n === 'string') return t.n;
  return String(t.n ?? '');
}

function compareId(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareKey(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function txOf(t) {
  return Number.isFinite(t.tx) ? t.tx : 0;
}

function tyOf(t) {
  return Number.isFinite(t.ty) ? t.ty : 0;
}

function compareChain(u, v) {
  const utx = txOf(u);
  const vtx = txOf(v);
  if (utx !== vtx) return utx - vtx;
  const uty = tyOf(u);
  const vty = tyOf(v);
  if (uty !== vty) return uty - vty;
  return compareId(u.id, v.id);
}

function sqDist(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function makeEdge(region, t1, t2, dist) {
  const swap = t2.id < t1.id;
  const A = swap ? t2 : t1;
  const B = swap ? t1 : t2;
  return {
    key: `${A.id}:${B.id}`,
    region,
    a: A.id,
    b: B.id,
    ax: A.x,
    ay: A.y,
    bx: B.x,
    by: B.y,
    an: townLabel(A),
    bn: townLabel(B),
    len: Math.round(dist),
  };
}

function groupTowns(towns) {
  const groups = new Map();
  const townRegion = new Map();
  const townName = new Map();
  const list = Array.isArray(towns) ? towns : [];
  for (let i = 0; i < list.length; i++) {
    const t = list[i];
    if (!validTown(t)) continue;
    const region = t.region | 0;
    townRegion.set(t.id, region);
    townName.set(t.id, townLabel(t));
    let rows = groups.get(region);
    if (!rows) {
      rows = [];
      groups.set(region, rows);
    }
    rows.push(t);
  }
  return { groups, townRegion, townName };
}

function rankNeighbours(t, rows) {
  const around = [];
  for (let i = 0; i < rows.length; i++) {
    const o = rows[i];
    if (o === t) continue;
    around.push({ town: o, d2: sqDist(t.x, t.y, o.x, o.y) });
  }
  around.sort((u, v) => {
    if (u.d2 !== v.d2) return u.d2 - v.d2;
    return compareId(u.town.id, v.town.id);
  });
  return around;
}

function nearestLinks(region, rows) {
  const edges = [];
  const seen = new Set();
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    const around = rankNeighbours(t, rows);
    let chosen = 0;
    for (let j = 0; j < around.length && chosen < K; j++) {
      const c = around[j];
      if (c.d2 > MAXLINK2) break;
      chosen++;
      const edge = makeEdge(region, t, c.town, Math.sqrt(c.d2));
      if (seen.has(edge.key)) continue;
      seen.add(edge.key);
      edges.push(edge);
    }
  }
  return { edges, seen };
}

function addChainLinks(region, rows, edges, seen) {
  if (edges.length > 0 || rows.length < 2) return;
  const chain = rows.slice().sort(compareChain);
  for (let i = 1; i < chain.length; i++) {
    const u = chain[i - 1];
    const v = chain[i];
    const edge = makeEdge(region, u, v, Math.sqrt(sqDist(u.x, u.y, v.x, v.y)));
    if (seen.has(edge.key)) continue;
    seen.add(edge.key);
    edges.push(edge);
  }
}

/**
 * Build the deterministic route graph from town rows and a seed.
 * Pure: never mutates the input, never reads RNG, time, DOM or player state.
 */
export function buildRouteGraph(towns, seed) {
  void seed;
  const { groups, townRegion, townName } = groupTowns(towns);
  const edgesByRegion = new Map();
  const byKey = new Map();

  for (const [region, rows] of groups) {
    const { edges, seen } = nearestLinks(region, rows);
    addChainLinks(region, rows, edges, seen);
    edges.sort((u, v) => compareKey(u.key, v.key));
    edgesByRegion.set(region, edges);
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      if (!byKey.has(e.key)) byKey.set(e.key, e);
    }
  }

  return { edgesByRegion, byKey, townRegion, townName };
}

function freshState() {
  return {
    graph: null,
    done: new Map(),
    lastTown: new Map(),
    poll: new Map(),
    cleared: new Map(),
  };
}

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = freshState();
    S.set(world, st);
  }
  return st;
}

function ensureGraph(world, st) {
  if (!st.graph) {
    const towns = Array.isArray(world.towns) ? world.towns : [];
    st.graph = buildRouteGraph(towns, world.seed);
  }
  return st.graph;
}

/** Create per-world state and cache the region route graph. */
export function init(world) {
  if (!world || typeof world !== 'object') return null;
  const st = stateOf(world);
  ensureGraph(world, st);
  return st;
}

function pushFx(world, row) {
  if (world.fx && typeof world.fx.push === 'function') world.fx.push(row);
}

function creditLeg(world, st, p, edge) {
  const id = p.id;
  let set = st.done.get(id);
  if (!set) {
    set = new Set();
    st.done.set(id, set);
  }
  if (set.has(edge.key)) return;
  set.add(edge.key);

  if (typeof world.gain === 'function' && typeof world.lvlChunk === 'function') {
    world.gain(p, Math.max(1, Math.round(world.lvlChunk(p))));
  }

  const px = Math.round(p.x);
  const py = Math.round(p.y);
  const n = set.size;
  pushFx(world, {
    k: 'txt',
    id,
    x: px,
    y: py,
    s: MSG.leg(edge.an, edge.bn, n),
  });

  checkRegionClear(world, st, p, edge, set, px, py);
}

function checkRegionClear(world, st, p, edge, set, px, py) {
  const graph = st.graph;
  if (!graph) return;
  const all = graph.edgesByRegion.get(edge.region) || [];
  if (!all.length) return;
  for (let i = 0; i < all.length; i++) {
    if (!set.has(all[i].key)) return;
  }

  let cleared = st.cleared.get(p.id);
  if (!cleared) {
    cleared = new Set();
    st.cleared.set(p.id, cleared);
  }
  if (cleared.has(edge.region)) return;
  cleared.add(edge.region);

  const regionName = REGIONS[edge.region]?.n || 'Region';
  pushFx(world, {
    k: 'feed',
    s: MSG.feed(p.name || 'Trainer', regionName),
    x: px,
    y: py,
  });
  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb(ORB, px, py - 6);
  }
}

/** Poll town arrival for one living human and credit a newly crossed route leg. */
export function playerTick(world, p, dt) {
  if (!world || typeof world !== 'object') return;
  if (!isLivingHuman(p)) return;
  const id = p.id;
  if (id === undefined || id === null) return;

  const st = stateOf(world);
  const now = Number.isFinite(world.time) ? world.time : 0;
  if ((st.poll.get(id) ?? -1) > now) return;
  st.poll.set(id, now + TOWN_POLL);

  const near = typeof world.nearTown === 'function' ? world.nearTown(p.x, p.y, 170) : null;
  const cur = near ? near.id : null;
  const prev = st.lastTown.has(id) ? st.lastTown.get(id) : undefined;
  st.lastTown.set(id, cur);
  if (prev == null || cur == null || prev === cur) return;

  const graph = ensureGraph(world, st);
  const key = `${Math.min(prev, cur)}:${Math.max(prev, cur)}`;
  const edge = graph.byKey.get(key);
  if (!edge) return;

  creditLeg(world, st, p, edge);
}

function pruneMap(map, players) {
  for (const key of map.keys()) {
    if (!players.has(key)) map.delete(key);
  }
}

/** Drop per-player records for players that have left the world. Never draws RNG. */
export function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  const st = S.get(world);
  if (!st) return;
  const players = world.players;
  if (!(players instanceof Map)) return;
  pruneMap(st.done, players);
  pruneMap(st.lastTown, players);
  pruneMap(st.poll, players);
  if (st.cleared) pruneMap(st.cleared, players);
}

function pickRegion(world, graph, qx, qy) {
  const near = typeof world.nearTown === 'function' ? world.nearTown(qx, qy, 170) : null;
  if (near) {
    const tr = graph.townRegion.get(near.id);
    if (tr !== undefined) return tr;
    if (Number.isFinite(near.region)) return near.region | 0;
  }

  let found = false;
  let bestD = Infinity;
  let bestKey = '';
  let bestRegion = 0;
  for (const e of graph.byKey.values()) {
    const da = sqDist(qx, qy, e.ax, e.ay);
    const db = sqDist(qx, qy, e.bx, e.by);
    const d = da <= db ? da : db;
    if (!found || d < bestD || (d === bestD && e.key < bestKey)) {
      found = true;
      bestD = d;
      bestKey = e.key;
      bestRegion = e.region;
    }
  }
  return found ? bestRegion : 0;
}

function midpointDist2(e, qx, qy) {
  const mx = (e.ax + e.bx) / 2;
  const my = (e.ay + e.by) / 2;
  return sqDist(qx, qy, mx, my);
}

function nearestRegionEdges(graph, region, qx, qy) {
  const all = graph.edgesByRegion.get(region) || [];
  const ranked = all.slice();
  ranked.sort((u, v) => {
    const du = midpointDist2(u, qx, qy);
    const dv = midpointDist2(v, qx, qy);
    if (du !== dv) return du - dv;
    return compareKey(u.key, v.key);
  });
  return ranked.slice(0, NEAR_EDGES);
}

function edgeRow(e, surveyed) {
  return [
    e.ax | 0,
    e.ay | 0,
    e.bx | 0,
    e.by | 0,
    surveyed ? 1 : 0,
    Math.round(e.len / 4),
  ];
}

function livingHumans(players) {
  const humans = [];
  for (const q of players.values()) {
    if (!isLivingHuman(q)) continue;
    if (q.id === undefined || q.id === null) continue;
    humans.push(q);
  }
  humans.sort((u, v) => compareId(u.id, v.id));
  return humans.slice(0, NEAR_MAX);
}

function snapshotRow(world, graph, st, q) {
  const qx = Number.isFinite(q.x) ? q.x : 0;
  const qy = Number.isFinite(q.y) ? q.y : 0;
  const region = pickRegion(world, graph, qx, qy);
  const edges = nearestRegionEdges(graph, region, qx, qy);
  const set = st.done.get(q.id);
  const rows = [];
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    rows.push(edgeRow(e, !!(set && set.has(e.key))));
  }
  const total = (graph.edgesByRegion.get(region) || []).length;
  return {
    r: region | 0,
    e: rows,
    d: set ? set.size : 0,
    n: total,
  };
}

/** Snapshot the local region edges nearest each living human, with surveyed flags. */
export function snapshot(world, p) {
  const out = {};
  if (!world || typeof world !== 'object') return { p: out };
  const players = world.players;
  if (!players || typeof players.values !== 'function') return { p: out };

  const st = stateOf(world);
  const graph = ensureGraph(world, st);
  const humans = livingHumans(players);
  for (let i = 0; i < humans.length; i++) {
    const q = humans[i];
    out[q.id] = snapshotRow(world, graph, st, q);
  }
  return { p: out };
}

export default { id: 'route-graph', on: true, init, tick, playerTick, snapshot };
