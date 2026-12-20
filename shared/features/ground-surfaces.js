// ground-surfaces: elemental ground patches (water, fire, ice, electric) with sliding and conduction.
// Deterministic, per-world state in a WeakMap; no RNG, clocks or DOM, no world key writes.

export const SURF = Object.freeze({
  cell: 48,
  max: 16,
  r: 54,
  wall: 7,
  slide: 1.6,
  conductR: 90,
  conductEvery: 1.1,
  conduction: Object.freeze({ dmgFrac: 0.08, ail: 'paralysis' }),
  rowCap: 16,
});

const TYPES = ['water', 'fire', 'ice', 'electric'];
const WATER = 0,
  FIRE = 1,
  ICE = 2,
  ELECTRIC = 3;
const TTL = [6, 5, 7, 4];
const CAST_KINDS = new Set(['cast', 'melee', 'aoe', 'quake', 'beam', 'zone', 'shield']);
const SLIDE_MAX = SURF.cell * 0.5;
const NONE_TICK = -1e9;
const states = new WeakMap();

function keyOf(x, y) {
  return Math.floor(x / SURF.cell) + ',' + Math.floor(y / SURF.cell);
}

function stateOf(world, create) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let st = states.get(world);
  if (!st && create) {
    st = { cells: new Map(), n: 0 };
    states.set(world, st);
  }
  return st || null;
}

function nowOf(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

export function init(world) {
  if (world && (typeof world === 'object' || typeof world === 'function')) {
    states.set(world, { cells: new Map(), n: 0 });
  }
}

function evictOldest(st) {
  let oldKey = null,
    oldT = Infinity;
  for (const [k, c] of st.cells) {
    if (c.t < oldT || (c.t === oldT && (oldKey === null || k < oldKey))) {
      oldT = c.t;
      oldKey = k;
    }
  }
  if (oldKey !== null) {
    st.cells.delete(oldKey);
    st.n = st.cells.size;
  }
}

function placeCell(st, cx, cy, ty, ownerId) {
  const key = cx + ',' + cy;
  const prev = st.cells.get(key);
  if (ty === ELECTRIC && prev && prev.ty === WATER) return prev;
  if (ty === FIRE && prev && prev.ty === ICE) {
    prev.ty = WATER;
    prev.ttl = TTL[WATER];
    prev.t = TTL[WATER];
    if (ownerId !== null) prev.ownerId = ownerId;
    prev.tick = NONE_TICK;
    return prev;
  }
  if (!prev && st.cells.size >= SURF.max) evictOldest(st);
  const cell = {
    x: (cx + 0.5) * SURF.cell,
    y: (cy + 0.5) * SURF.cell,
    ty,
    t: TTL[ty],
    ttl: TTL[ty],
    ownerId,
    tick: NONE_TICK,
  };
  st.cells.set(key, cell);
  st.n = st.cells.size;
  return cell;
}

function patchPoints(x, y, a) {
  const pts = [[x, y]];
  if (Number.isFinite(a)) {
    const d = SURF.cell * 0.7;
    pts.push([x + Math.cos(a) * d, y + Math.sin(a) * d]);
    pts.push([x - Math.cos(a) * d, y - Math.sin(a) * d]);
  }
  return pts;
}

function livingList(world) {
  const out = [];
  const players = world && world.players;
  if (players && typeof players.values === 'function') {
    for (const q of players.values()) {
      if (q && q.id !== undefined && q.id !== null && !q.dead) out.push(q);
    }
  }
  return out;
}

function conduct(world, cell) {
  const now = nowOf(world);
  if (now - cell.tick < SURF.conductEvery) return;
  cell.tick = now;
  if (typeof world.damage !== 'function') return;
  const owner = cell.ownerId !== null && world.players && typeof world.players.get === 'function' ? world.players.get(cell.ownerId) || null : null;
  const list = livingList(world)
    .filter(q => {
      const dx = (Number.isFinite(q.x) ? q.x : 0) - cell.x;
      const dy = (Number.isFinite(q.y) ? q.y : 0) - cell.y;
      return dx * dx + dy * dy <= SURF.conductR * SURF.conductR;
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, 6);
  const frac = SURF.conduction.dmgFrac;
  for (const q of list) {
    if (q.dead) continue;
    const mh = Number.isFinite(q.mh) && q.mh > 0 ? q.mh : 12;
    const amt = Math.max(1, Math.round(mh * frac));
    try {
      world.damage(q, amt, cell.ownerId);
    } catch {
      continue;
    }
    if (!q.dead && typeof world.applyStatus === 'function') {
      try {
        world.applyStatus(q, SURF.conduction.ail, owner);
      } catch {
        // fakes without status support
      }
    }
  }
}

export function onEvent(world, ev) {
  if (!world || !ev) return;
  if (!CAST_KINDS.has(ev.k)) return;
  if (typeof ev.ty !== 'string') return;
  const ty = TYPES.indexOf(ev.ty);
  if (ty < 0) return;
  if (!Number.isFinite(ev.x) || !Number.isFinite(ev.y)) return;
  const st = stateOf(world, true);
  if (!st) return;
  const ownerId = Number.isFinite(ev.id) ? ev.id : null;
  const pts = patchPoints(ev.x, ev.y, ev.a);
  for (const [px, py] of pts) {
    const cx = Math.floor(px / SURF.cell);
    const cy = Math.floor(py / SURF.cell);
    placeCell(st, cx, cy, ty, ownerId);
  }
  if (ty === ELECTRIC) {
    for (const c of st.cells.values()) {
      if (c.ty !== WATER) continue;
      const dx = c.x - ev.x;
      const dy = c.y - ev.y;
      if (dx * dx + dy * dy <= SURF.r * SURF.r) conduct(world, c);
    }
  }
}

export function playerTick(world, p, dt) {
  if (!world || !p || !Number.isFinite(dt) || dt <= 0) return;
  const st = stateOf(world, false);
  if (!st || st.cells.size === 0) return;
  const cell = st.cells.get(keyOf(p.x, p.y));
  if (!cell) return;
  const human = !p.bot && !p.npc && !p.wild;
  if (cell.ty === ICE && human && !p.dead && !p.duel && Number.isFinite(p.face)) {
    if (typeof world.moveBy === 'function') {
      const k = Math.min(SURF.slide * dt * 60, SLIDE_MAX);
      world.moveBy(p, Math.cos(p.face) * k, Math.sin(p.face) * k);
    }
  } else if (cell.ty === WATER && !p.dead && p.status === SURF.conduction.ail) {
    conduct(world, cell);
  }
}

export function tick(world, dt) {
  if (!world || !Number.isFinite(dt)) return;
  const st = stateOf(world, false);
  if (!st || st.cells.size === 0) return;
  for (const [k, c] of st.cells) {
    c.t -= dt;
    if (c.t <= 0) st.cells.delete(k);
  }
  st.n = st.cells.size;
}

export function snapshot(world, p) {
  const st = world ? stateOf(world, false) : null;
  if (!st || st.cells.size === 0) return undefined;
  const rows = [];
  for (const c of st.cells.values()) {
    const t10 = Math.max(0, Math.min(10, Math.round((c.t / c.ttl) * 10)));
    rows.push([Math.round(c.x), Math.round(c.y), c.ty, t10, SURF.r]);
  }
  rows.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]);
  if (rows.length === 0) return undefined;
  return { s: rows.slice(0, SURF.rowCap) };
}

export function surfaceAt(world, x, y) {
  if (!world || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const st = stateOf(world, false);
  if (!st) return null;
  const c = st.cells.get(keyOf(x, y));
  if (!c) return null;
  return Object.freeze({ ...c });
}

export default {
  id: 'ground-surfaces',
  on: true,
  init,
  tick,
  playerTick,
  snapshot,
  onEvent,
};
