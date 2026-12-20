// recast-chain: consecutive casts of the same move build a chain that escalates power up to
// RECAST.max casts, then penalises repeat overuse; switching moves or idling past the TTL resets.
//
// Reads the `cast` fx { id, mv } and scales live hits through a single world.hit wrapper installed
// once per world. The wrapper never mutates the move object, never draws RNG and never changes
// hit options. Per-world chain state lives only in the WeakMap below; no new world keys are added.

const RECAST = Object.freeze({ window: 2.2, ttl: 4, max: 4, step: 0.12, overPenalty: 0.86 });

const STATES = new WeakMap();
const WRAPPED = new WeakSet();
const MAX_ROWS = 6;
const NAME_MAX = 40;
const N_MAX = RECAST.max + 1;
const SLOT_ZERO = 0;

export { RECAST };

function isObject(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function');
}

function isHuman(p) {
  return !!p && !p.bot && !p.wild && !p.boss && !p.npc && Number.isFinite(p.id);
}

function nowOf(world) {
  return Number.isFinite(world?.time) ? world.time : SLOT_ZERO;
}

function stateFor(world) {
  if (!isObject(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { chains: Object.create(null) };
    STATES.set(world, st);
  }
  return st;
}

function multFor(n) {
  if (n > RECAST.max) return RECAST.overPenalty;
  if (n <= 1) return 1;
  return 1 + RECAST.step * (n - 1);
}

/** Live chain record for a player id, or null when absent/expired. */
export function chainFor(world, id) {
  if (!isObject(world) || id == null) return null;
  const st = STATES.get(world);
  if (!st) return null;
  const key = String(id);
  const c = st.chains[key];
  if (!c) return null;
  if (nowOf(world) - c.t > RECAST.ttl) {
    delete st.chains[key];
    return null;
  }
  return c;
}

function chainOf(world, a) {
  return a && a.id != null ? chainFor(world, a.id) : null;
}

function onEvent(world, ev) {
  if (!isObject(world) || !isObject(ev) || ev.k !== 'cast') return;
  if (!Number.isFinite(ev.id) || typeof ev.mv !== 'string' || !ev.mv) return;
  const st = stateFor(world);
  if (!st) return;
  const key = String(ev.id);
  const now = nowOf(world);
  const prev = st.chains[key];
  const mv = ev.mv.slice(0, NAME_MAX);
  const same = !!prev && prev.mv === mv && now - prev.t <= RECAST.window && now - prev.t <= RECAST.ttl;
  const n = same ? Math.min(N_MAX, prev.n + 1) : 1;
  st.chains[key] = { mv, n, t: now, mult: multFor(n) };
}

function init(world) {
  if (!isObject(world)) return;
  stateFor(world);
  if (WRAPPED.has(world)) return;
  const orig = world.hit;
  if (typeof orig !== 'function') return;
  const wrapped = function (a, q, m, o) {
    const c = chainOf(this, a);
    const scale = c && c.n > 1 ? (c.n > RECAST.max ? RECAST.overPenalty : 1 + RECAST.step * (c.n - 1)) : 1;
    const next = scale === 1 ? m : { ...m, p: Math.max(1, Math.round((m?.p || 50) * scale)) };
    return orig.call(this, a, q, next, o);
  };
  world.hit = wrapped;
  WRAPPED.add(world);
}

function snapshot(world, p) {
  if (!isObject(world)) return undefined;
  const st = STATES.get(world);
  if (!st) return undefined;
  const now = nowOf(world);
  const ids = new Set();
  const players = world.players;
  if (players && typeof players.values === 'function') {
    for (const q of players.values()) if (isHuman(q)) ids.add(q.id);
  }
  if (isHuman(p)) ids.add(p.id);
  const live = [];
  for (const id of ids) {
    const c = st.chains[String(id)];
    if (!c) continue;
    if (now - c.t > RECAST.ttl) continue;
    live.push({ id, c });
  }
  if (!live.length) return undefined;
  live.sort((x, y) => x.id - y.id);
  const out = {};
  for (const { id, c } of live.slice(0, MAX_ROWS)) {
    const n = Math.max(1, Math.min(N_MAX, c.n | 0));
    const mult10 = Math.round(c.mult * 10) | 0;
    out[String(id)] = [c.mv, n, mult10];
  }
  return { p: out };
}

export default {
  id: 'recast-chain',
  on: true,
  init,
  snapshot,
  onEvent,
};
