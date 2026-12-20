// Stride ailments: statuses tick on distance walked and poise absorbs the next ailment.
// Pure module: positions and timers only, no RNG, clocks, DOM or writes onto the world.
import { busOn, PRIORITY } from '../event-bus.js';

export const STRIDE = Object.freeze({
  stepPx: 180,
  poisePx: 220,
  poiseMax: 2,
  stepFrac: 0.02,
  tickSec: 0.6,
  teleportClamp: 64,
  rowCap: 6,
  statusMax: 7,
});

const ID = 'stride-ailments';
const DAMAGING = Object.freeze(['burn', 'poison']);
const STATES = new WeakMap();
const MAX_LOOP = 4;

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clampInt(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

function isHuman(p) {
  return !!p && typeof p === 'object' && p.id != null && !p.dead && !p.wild && !p.npc && !p.bot;
}

function stateOf(world, create) {
  if (!world || typeof world !== 'object') return undefined;
  let st = STATES.get(world);
  if (!st && create) {
    st = { rows: new Map(), offs: [] };
    STATES.set(world, st);
  }
  return st;
}

function entityOf(world, id, extra) {
  const pl = world && world.players;
  if (pl) {
    if (typeof pl.get === 'function') {
      let hit = pl.get(id);
      if (hit) return hit;
      hit = pl.get(String(id));
      if (hit) return hit;
      const num = Number(id);
      if (String(id).trim() !== '' && Number.isFinite(num)) {
        hit = pl.get(num);
        if (hit) return hit;
      }
    } else if (Array.isArray(pl)) {
      for (const q of pl) if (q && q.id === id) return q;
    } else if (typeof pl === 'object') {
      for (const q of Object.values(pl)) if (q && q.id === id) return q;
    }
  }
  if (extra && typeof extra === 'object' && extra.id === id) return extra;
  return null;
}

function rowOf(st, id) {
  if (!st || !st.rows || id == null) return null;
  let row = st.rows.get(id);
  if (row) return row;
  row = st.rows.get(String(id));
  if (row) return row;
  const num = Number(id);
  if (String(id).trim() !== '' && Number.isFinite(num)) row = st.rows.get(num);
  return row || null;
}

function onStatus(world, payload) {
  try {
    const st = stateOf(world, false);
    if (!st || !payload || typeof payload !== 'object') return undefined;
    const id = payload.id;
    if (id == null) return undefined;
    const row = rowOf(st, id);
    if (!row) return undefined;
    if (row.poise > 0) {
      row.poise = Math.max(0, row.poise - 1);
      row.braced = Math.min(999, (finite(row.braced) ? row.braced : 0) + 1);
      const target = entityOf(world, id);
      const name = target && typeof target.name === 'string' && target.name ? target.name : String(id);
      const ail = typeof payload.ail === 'string' && payload.ail ? payload.ail : 'ailment';
      let s = `${name} braces against ${ail}!`;
      if (s.length > 80) s = s.slice(0, 80);
      const fx = world && world.fx;
      if (Array.isArray(fx)) fx.push({ k: 'txt', id, s });
      return false;
    }
    const target = entityOf(world, id);
    if (target && isHuman(target)) {
      row.poise = 0;
      row.poiseAcc = 0;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function onKo(world, payload) {
  try {
    const st = stateOf(world, false);
    if (!st || !payload || typeof payload !== 'object') return undefined;
    const row = rowOf(st, payload.id);
    if (row) {
      row.poise = 0;
      row.poiseAcc = 0;
    }
  } catch {
    // observer only
  }
  return undefined;
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  const prev = STATES.get(world);
  if (prev && Array.isArray(prev.offs)) {
    for (const off of prev.offs) {
      try {
        if (typeof off === 'function') off();
      } catch {
        // ignore stale unsubscribe
      }
    }
  }
  const st = { rows: new Map(), offs: [] };
  STATES.set(world, st);
  try {
    st.offs.push(busOn(world, 'status', payload => onStatus(world, payload), { priority: PRIORITY.early }));
    st.offs.push(busOn(world, 'ko', payload => onKo(world, payload), { priority: PRIORITY.late }));
  } catch {
    // Bus unavailable: stride ticks still work without status vetoes.
  }
}

function strideStep(world, p, st) {
  if (!p.status || !finite(p.mh) || !(p.mh > 0)) return;
  if (!p.dead && DAMAGING.includes(p.status) && typeof world.damage === 'function') {
    const amt = Math.max(1, Math.round(p.mh * STRIDE.stepFrac));
    try {
      world.damage(p, amt, p.lastHit || 0);
    } catch {
      // A failing damage seam never breaks the tick.
    }
  }
  if (finite(p.statusT) && p.statusT > 0) p.statusT = Math.max(0, p.statusT - STRIDE.tickSec);
  if (p.dead) st.rows.delete(p.id);
}

export function playerTick(world, p, _dt) {
  if (!world || typeof world !== 'object' || !p || typeof p !== 'object' || p.id == null) return;
  const st = stateOf(world, true);
  if (!st) return;
  if (p.dead) {
    st.rows.delete(p.id);
    return;
  }
  const x = p.x;
  const y = p.y;
  if (!finite(x) || !finite(y)) return;
  let row = st.rows.get(p.id);
  if (!row) {
    st.rows.set(p.id, {
      x,
      y,
      dist: 0,
      strideAcc: 0,
      poiseAcc: 0,
      poise: 0,
      braced: 0,
      step: 0,
      at: finite(world.time) ? world.time : 0,
    });
    return;
  }
  let d = Math.hypot(x - row.x, y - row.y);
  if (!Number.isFinite(d)) d = 0;
  if (d > STRIDE.teleportClamp) d = 0;
  row.x = x;
  row.y = y;
  row.at = finite(world.time) ? world.time : 0;
  if (d > 0) {
    row.dist = Math.min(9999, (finite(row.dist) ? row.dist : 0) + d);
    row.strideAcc += d;
  }
  if (p.status) row.poiseAcc = 0;
  else if (d > 0) row.poiseAcc += d;

  let guard = 0;
  while (row.strideAcc >= STRIDE.stepPx && guard < MAX_LOOP) {
    row.strideAcc -= STRIDE.stepPx;
    row.step = Math.min(999, row.step + 1);
    guard++;
    const wasDead = p.dead;
    strideStep(world, p, st);
    if (p.dead && !wasDead) return;
  }

  if (!p.status) {
    let pg = 0;
    while (row.poiseAcc >= STRIDE.poisePx && pg < MAX_LOOP) {
      row.poiseAcc -= STRIDE.poisePx;
      row.poise = Math.min(STRIDE.poiseMax, row.poise + 1);
      pg++;
    }
  }
}

export function tick(world, _dt) {
  const st = stateOf(world, false);
  if (!st || st.rows.size === 0) return;
  const pl = world && world.players;
  if (!pl) return;
  const alive = id => {
    if (typeof pl.get === 'function') {
      if (pl.get(id)) return true;
      if (pl.get(String(id))) return true;
      const num = Number(id);
      if (String(id).trim() !== '' && Number.isFinite(num) && pl.get(num)) return true;
      return false;
    }
    if (Array.isArray(pl)) return pl.some(q => q && q.id === id);
    if (typeof pl === 'object') return Object.values(pl).some(q => q && q.id === id);
    return true;
  };
  for (const id of Array.from(st.rows.keys())) {
    if (!alive(id)) st.rows.delete(id);
  }
}

function idNumber(id) {
  const num = Number(id);
  return Number.isFinite(num) ? num : Infinity;
}

export function snapshot(world, p) {
  try {
    const st = stateOf(world, false);
    if (!st || st.rows.size === 0) return undefined;
    const entries = [];
    for (const [id, row] of st.rows) {
      if (!row || typeof row !== 'object') continue;
      const live = entityOf(world, id, p);
      if (!live || !isHuman(live)) continue;
      const dist = finite(row.dist) ? row.dist : 0;
      const dist10 = Math.max(0, Math.min(9999, Math.round(dist / 10)));
      entries.push({
        id,
        row: [dist10, clampInt(row.poise, 0, STRIDE.poiseMax), clampInt(row.braced, 0, 999), clampInt(row.step, 0, 999)],
      });
    }
    if (entries.length === 0) return undefined;
    entries.sort((a, b) => {
      const na = idNumber(a.id);
      const nb = idNumber(b.id);
      if (na !== nb) return na - nb;
      const sa = String(a.id);
      const sb = String(b.id);
      return sa < sb ? -1 : sa > sb ? 1 : 0;
    });
    const out = {};
    const cap = Math.min(entries.length, STRIDE.rowCap);
    for (let i = 0; i < cap; i++) out[String(entries[i].id)] = entries[i].row;
    return { p: out };
  } catch {
    return undefined;
  }
}

export function strideOf(world, id) {
  const st = stateOf(world, false);
  if (!st || id == null) return null;
  const row = rowOf(st, id);
  if (!row) return null;
  return Object.freeze({
    dist: finite(row.dist) ? row.dist : 0,
    poise: clampInt(row.poise, 0, STRIDE.poiseMax),
    braced: clampInt(row.braced, 0, 999),
    step: clampInt(row.step, 0, 999),
  });
}

export default { id: ID, on: true, init, tick, playerTick, snapshot };
