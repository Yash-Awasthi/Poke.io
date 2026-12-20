// Contact item snatch: a human attacker with empty hands who lands a close hit on an
// item holder may take the item, heal a slice of the hit, and leave the victim immune
// to further snatches for a short window. Observer-only bus listeners: the damage
// payload is never mutated and no extra RNG stream draw is made.
import { busOn, PRIORITY } from '../event-bus.js';
import { hash32 } from '../chunkgen.js';

export const SNATCH = Object.freeze({
  rate: 0.25,
  drain: 0.12,
  contactPad: 14,
  immune: 8,
  minDmg: 1,
  rowCap: 6,
  triesMax: 99,
});

const TRIES_CAP = 64;
const FEED_MAX = 120;
const states = new WeakMap();

function stateOf(world, make = false) {
  if (!world || typeof world !== 'object') return null;
  let st = states.get(world);
  if (!st && make) {
    st = { rows: new Map(), immune: new Map(), tries: new Map(), last: null };
    states.set(world, st);
  }
  return st || null;
}

function nowOf(world) {
  return Number.isFinite(world.time) ? world.time : 0;
}

function rowOf(st, id) {
  let row = st.rows.get(id);
  if (!row) {
    row = { stole: 0, denied: 0, healed: 0 };
    st.rows.set(id, row);
  }
  return row;
}

function rollPasses(world, a, q, n) {
  const roll = hash32(world.seed, 'snatch', a.id, q.id, n) / 4294967296;
  return roll < SNATCH.rate;
}

// Optional read-only ability/condition hook query. Absent by default; only consulted when
// the world exposes one of the known hook entry points.
function hookRefuses(world, a, q) {
  const hooks = world.abilityHooks;
  const query = (fn, self) => {
    try {
      if (fn.call(self, q, 'itemSnatch', a) === true) return true;
      if (fn.call(self, q.id, 'itemSnatch', a) === true) return true;
    } catch {
      // A broken hook must never break damage handling.
    }
    return false;
  };
  if (typeof hooks === 'function') return query(hooks, world);
  if (hooks && typeof hooks === 'object') {
    if (typeof hooks.hasHook === 'function') {
      if (query(hooks.hasHook, hooks)) return true;
    } else if (typeof hooks.has === 'function') {
      if (query(hooks.has, hooks)) return true;
    } else if (typeof hooks.itemSnatch === 'function') {
      if (query(hooks.itemSnatch, hooks)) return true;
    }
  }
  if (typeof world.hasHook === 'function' && query(world.hasHook, world)) return true;
  return false;
}

function bumpTries(st, key) {
  const prev = st.tries.get(key) || 0;
  const n = Math.min(prev + 1, SNATCH.triesMax);
  if (st.tries.has(key)) st.tries.delete(key);
  st.tries.set(key, n);
  while (st.tries.size > TRIES_CAP) {
    const oldest = st.tries.keys().next().value;
    st.tries.delete(oldest);
  }
  return n;
}

function feedLine(a, q) {
  const an = String(a.name != null ? a.name : a.id);
  const qn = String(q.name != null ? q.name : q.id);
  const line = `${an} snatched ${qn}'s item!`;
  return line.length > FEED_MAX ? line.slice(0, FEED_MAX) : line;
}

function onDmg(payload, world) {
  if (!payload || typeof payload !== 'object') return;
  if (!world || typeof world !== 'object') return;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return;
  const a = players.get(payload.a);
  const q = players.get(payload.q);
  if (!a || !q || typeof a !== 'object' || typeof q !== 'object') return;
  if (a === q || a.id == null || q.id == null || a.id === q.id) return;
  if (a.dead === true) return;
  if (a.bot !== false || a.wild || a.npc) return;
  if (a.team && a.team === q.team) return;
  if (a.item != null || q.item == null) return;

  const v = payload.v;
  if (!Number.isFinite(v) || v < SNATCH.minDmg) return;
  if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.r)) return;
  if (!Number.isFinite(q.x) || !Number.isFinite(q.y) || !Number.isFinite(q.r)) return;
  if (a.r < 0 || q.r < 0) return;
  if (Math.hypot(a.x - q.x, a.y - q.y) > a.r + q.r + SNATCH.contactPad) return;

  const st = stateOf(world, true);
  if (!st) return;
  const now = nowOf(world);
  const until = st.immune.get(q.id);
  if (until !== undefined && Number.isFinite(until) && now < until) {
    rowOf(st, a.id).denied += 1;
    return;
  }
  if (hookRefuses(world, a, q)) {
    rowOf(st, a.id).denied += 1;
    return;
  }

  const key = `${String(a.id)}:${String(q.id)}`;
  const n = bumpTries(st, key);
  const row = rowOf(st, a.id);
  if (!rollPasses(world, a, q, n)) {
    row.denied += 1;
    return;
  }

  st.tries.delete(key);
  const item = q.item;
  q.item = null;
  a.item = item;

  let healedNow = 0;
  if (Number.isFinite(a.mh) && a.mh > 0 && Number.isFinite(a.hp)) {
    const amount = Math.max(1, Math.round(v * SNATCH.drain));
    const next = Math.min(a.mh, a.hp + amount);
    healedNow = Math.max(0, next - a.hp);
    a.hp = next;
  }
  row.stole += 1;
  row.healed += healedNow;

  st.immune.set(q.id, now + SNATCH.immune);
  st.last = { q: q.id, item };
  if (world.fx && typeof world.fx.push === 'function') {
    world.fx.push({ k: 'feed', s: feedLine(a, q) });
  }
}

function onKo(payload, world) {
  const st = stateOf(world, false);
  if (!st || !payload || typeof payload !== 'object') return;
  const id = payload.id;
  if (id == null) return;
  st.immune.delete(id);
  st.rows.delete(id);
  const sid = String(id);
  for (const key of Array.from(st.tries.keys())) {
    if (key === sid || key.startsWith(`${sid}:`) || key.endsWith(`:${sid}`)) st.tries.delete(key);
  }
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  states.set(world, { rows: new Map(), immune: new Map(), tries: new Map(), last: null });
  busOn(world, 'dmg', onDmg, { priority: PRIORITY.late });
  busOn(world, 'ko', onKo, { priority: PRIORITY.late });
}

export function snatchFor(world, id) {
  const st = stateOf(world, false);
  if (!st) return null;
  const row = st.rows.get(id);
  if (!row) return null;
  return Object.freeze({ stole: row.stole, denied: row.denied, healed: row.healed });
}

function cmpId(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function snapshot(world) {
  const st = stateOf(world, false);
  if (!st) return undefined;
  const entries = Array.from(st.rows.entries())
    .map(([id, row]) => [String(id), row])
    .sort((a, b) => cmpId(a[0], b[0]))
    .slice(0, SNATCH.rowCap);
  const last = st.last ? { q: st.last.q, item: st.last.item } : null;
  if (entries.length === 0 && !last) return undefined;
  const p = {};
  for (const [id, row] of entries) {
    Object.defineProperty(p, id, {
      value: [row.stole, row.denied, row.healed],
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return { p, l: last };
}

export default { id: 'item-snatch', on: true, init, snapshot };
