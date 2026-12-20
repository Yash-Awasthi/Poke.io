// delayed-attacks: committed delayed strikes for ground/water/rock/flying moves.
//
// With the opt-in flag on, a living human caster's matching move is held for a short
// telegraphed wind-up, the slot is locked, and the saved original `world.useMove` call is
// released once when `world.time` reaches the strike time. Taking a positive hit during the
// wind-up cancels the pending strike with a short lock. With the flag off (default) the
// wrapper delegates straight to the original method with exact arguments and return value.
// All state lives in module WeakMaps; the only world seam read is `world.opts.delayedAttacks`.
// No clock reads, timers, or extra RNG draws.
import { busOn, PRIORITY } from '../event-bus.js';

export const DELAY = Object.freeze({
  windup: 1.1,
  lock: 1.4,
  hitCancel: 0.6,
  types: Object.freeze(['ground', 'water', 'rock', 'flying']),
  rowCap: 6,
  markerCap: 8,
});

const STATE = new WeakMap();
const WRAPS = new WeakMap();
const WRAPPED = new WeakSet();
const MAX_MV = 40;
const MAX_TY = 16;
const MSG_CANCEL = 'Delayed strike interrupted!';

function isObject(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function');
}

function isLivingHuman(p) {
  return !!p && typeof p === 'object' && !p.dead && !p.bot && !p.wild && !p.npc && Number.isFinite(p.id);
}

function nowOf(world, dt) {
  if (Number.isFinite(world.time)) return world.time;
  return Number.isFinite(dt) ? dt : 0;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function nonNeg(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

function pushFx(world, fx) {
  if (isObject(world) && Array.isArray(world.fx)) world.fx.push(fx);
}

function rowFor(st, p, mv, ty) {
  let row = st.rows.get(p.id);
  if (!row) {
    row = { mv, ty, left: DELAY.windup, total: DELAY.windup, casts: 0, canceled: 0 };
    st.rows.set(p.id, row);
  }
  row.mv = mv;
  row.ty = ty;
  row.left = DELAY.windup;
  row.total = DELAY.windup;
  row.casts++;
  return row;
}

function trySchedule(world, self, args, st, entry) {
  if (!st.on) return entry.orig.apply(self, args);
  const p = args[0];
  const slot = args[1];
  if (!isLivingHuman(p) || p.temp || !Number.isInteger(slot) || slot < 0) return entry.orig.apply(self, args);
  if (st.pending.has(p.id)) return entry.orig.apply(self, args);
  if (!p.cd || typeof p.cd !== 'object' || !(p.cd[slot] <= 0)) return entry.orig.apply(self, args);
  const name = p.moves ? p.moves[slot] : undefined;
  const m = world.d && world.d.moves ? world.d.moves[name] : undefined;
  if (!m || m.c === 'status') return entry.orig.apply(self, args);
  let ty;
  try {
    ty = typeof world.moveType === 'function' ? world.moveType(p, m) : m.t;
  } catch {
    return entry.orig.apply(self, args);
  }
  if (typeof ty !== 'string' || !DELAY.types.includes(ty)) return entry.orig.apply(self, args);
  const mv = String(name || '').slice(0, MAX_MV);
  const shortTy = ty.slice(0, MAX_TY);
  const now = nowOf(world);
  const x = Number.isFinite(p.x) ? Math.round(p.x) : 0;
  const y = Number.isFinite(p.y) ? Math.round(p.y) : 0;
  const a = Number.isFinite(p.aim) ? +p.aim.toFixed(2) : 0;
  const at = now + DELAY.windup;
  rowFor(st, p, mv, shortTy);
  st.pending.set(p.id, { p, args: args.slice(), slot, mv, ty: shortTy, x, y, a, at, started: now, orig: entry.orig, self });
  p.cd[slot] = Math.max(nonNeg(p.cd[slot]), DELAY.lock);
  return undefined;
}

function castWrapper(world, self, args) {
  const st = STATE.get(world);
  const entry = WRAPS.get(world);
  if (!st || !entry || !st.on) return entry ? entry.orig.apply(self, args) : undefined;
  return trySchedule(world, self, args, st, entry);
}

function install(world, st) {
  const prev = WRAPS.get(world);
  if (prev && world.useMove === prev.wrapper) world.useMove = prev.orig;
  const orig = world.useMove;
  if (typeof orig !== 'function') return;
  if (prev && orig === prev.orig) {
    st.orig = prev.orig;
    st.wrapper = prev.wrapper;
    world.useMove = prev.wrapper;
    return;
  }
  if (WRAPPED.has(orig)) return;
  const wrapper = function (...args) {
    return castWrapper(world, this, args);
  };
  WRAPPED.add(wrapper);
  const entry = { orig, wrapper };
  WRAPS.set(world, entry);
  st.orig = orig;
  st.wrapper = wrapper;
  world.useMove = wrapper;
}

function dropWithoutRelease(st, id, e) {
  st.pending.delete(id);
  const p = e.p;
  if (p && p.cd && typeof p.cd === 'object') p.cd[e.slot] = 0;
  const row = st.rows.get(id);
  if (row) row.left = 0;
}

function release(world, st, id, e) {
  st.pending.delete(id);
  const row = st.rows.get(id);
  if (row) row.left = 0;
  const p = e.p;
  if (p && p.cd && typeof p.cd === 'object') p.cd[e.slot] = 0;
  try {
    e.orig.apply(e.self, e.args);
  } catch {
    // A throwing original still drops the pending strike without crashing the tick.
  }
  pushFx(world, { k: 'delayed', id, mv: e.mv, ty: e.ty, x: e.x, y: e.y, a: e.a });
}

function cancelByHit(world, st, id, e) {
  st.pending.delete(id);
  const p = e.p;
  const row = st.rows.get(id);
  if (row) {
    row.left = 0;
    row.canceled++;
  }
  if (p && p.cd && typeof p.cd === 'object') p.cd[e.slot] = Math.max(0, Math.min(nonNeg(p.cd[e.slot]), DELAY.hitCancel));
  pushFx(world, { k: 'txt', id, s: MSG_CANCEL });
}

function onDmg(payload, world) {
  if (!payload || typeof payload !== 'object') return undefined;
  const st = STATE.get(world);
  if (!st || !st.on) return undefined;
  const v = payload.v;
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return undefined;
  const id = payload.q;
  const e = st.pending.get(id);
  if (!e || e.p.id !== id) return undefined;
  cancelByHit(world, st, id, e);
  return undefined;
}

export function init(world) {
  if (!isObject(world)) return;
  const prev = STATE.get(world);
  if (prev) {
    if (typeof prev.off === 'function') prev.off();
    if (prev.wrapper && world.useMove === prev.wrapper && typeof prev.orig === 'function') world.useMove = prev.orig;
  }
  const st = {
    on: isObject(world.opts) && world.opts.delayedAttacks === true,
    pending: new Map(),
    rows: new Map(),
    orig: null,
    wrapper: null,
    off: null,
  };
  STATE.set(world, st);
  install(world, st);
  st.off = busOn(world, 'dmg', (payload, w) => onDmg(payload, w), { priority: PRIORITY.late });
}

export function tick(world, dt) {
  if (!isObject(world)) return;
  const st = STATE.get(world);
  if (!st) return;
  const now = nowOf(world, dt);
  const ids = [...st.pending.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const e = st.pending.get(id);
    if (!e) continue;
    const cur = world.players && typeof world.players.get === 'function' ? world.players.get(id) : null;
    if (!cur || cur !== e.p || cur.dead) {
      dropWithoutRelease(st, id, e);
      continue;
    }
    if (now >= e.at) {
      release(world, st, id, e);
    } else {
      const row = st.rows.get(id);
      if (row) row.left = Math.max(0, e.at - now);
    }
  }
}

export function input(world, p, msg) {
  if (!isObject(world) || !isObject(msg)) return;
  const st = STATE.get(world);
  if (!st || !isLivingHuman(p)) return;
  if (msg.op === 'on') {
    st.on = true;
  } else if (msg.op === 'off') {
    st.on = false;
    for (const id of [...st.pending.keys()].sort((a, b) => a - b)) {
      const e = st.pending.get(id);
      if (e) dropWithoutRelease(st, id, e);
    }
  }
}

export function pendingFor(world, id) {
  if (!isObject(world)) return null;
  const st = STATE.get(world);
  if (!st) return null;
  const e = st.pending.get(id);
  if (!e) return null;
  const now = nowOf(world);
  const left = Math.max(0, e.at - now);
  const row = st.rows.get(id);
  const total = row && row.total > 0 ? row.total : DELAY.windup;
  return Object.freeze({ mv: e.mv, ty: e.ty, left, total });
}

export function snapshot(world) {
  if (!isObject(world)) return undefined;
  const st = STATE.get(world);
  if (!st) return undefined;
  if (!st.on && st.rows.size === 0 && st.pending.size === 0) return undefined;
  const now = nowOf(world);
  for (const [id, e] of st.pending) {
    const row = st.rows.get(id);
    if (row) row.left = Math.max(0, e.at - now);
  }
  const pOut = {};
  const ids = [...st.rows.keys()].sort((a, b) => a - b).slice(0, DELAY.rowCap);
  for (const id of ids) {
    const row = st.rows.get(id);
    const left = nonNeg(row.left);
    const left10 = clamp(Math.round(left * 10), 0, 11);
    const pct = row.total > 0 ? clamp(Math.round((left / row.total) * 100), 0, 100) : 0;
    pOut[String(id)] = [row.mv, row.ty, left10, pct, row.canceled];
  }
  const marks = [...st.pending.values()]
    .sort((a, b) => a.p.id - b.p.id || a.x - b.x || a.y - b.y)
    .slice(0, DELAY.markerCap)
    .map(e => {
      const left = Math.max(0, e.at - now);
      const row = st.rows.get(e.p.id);
      const total = row && row.total > 0 ? row.total : DELAY.windup;
      const left10 = clamp(Math.round(left * 10), 0, 11);
      const pct = clamp(Math.round((left / total) * 100), 0, 100);
      return [e.x, e.y, DELAY.types.indexOf(e.ty), left10, pct];
    });
  return { on: st.on ? 1 : 0, p: pOut, m: marks };
}

export default { id: 'delayed-attacks', on: true, init, tick, input, snapshot };
