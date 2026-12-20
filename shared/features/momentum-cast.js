// momentum-cast: repeated casts of the same move without taking a hit build a momentum
// ramp that raises outgoing damage on the next hits of that move, up to a cap. Taking a
// hit, switching moves or idling past the window resets the ramp.
//
// Reads the `cast` fx { id, mv, kind, ... } to track ramps and scales live hits through a
// `dmg` bus relay at normal priority. State lives only in the per-world WeakMap below; no
// own key is added to the world, and no RNG or clock is used (world.time only).

import { busOn, PRIORITY } from '../event-bus.js';

export const MOM = Object.freeze({
  step: 0.06,
  max: 3,
  mulMax: 1.2,
  window: 4.5,
  kinds: Object.freeze(['melee', 'beam', 'rush', 'cone']),
  rowCap: 6,
  traceMax: 12,
});

const NAME_MAX = 24;
const TTL_MAX = 45;
const WORLDS = new WeakMap();

function isObject(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function');
}

function isHuman(p) {
  return !!p && !p.bot && !p.wild && !p.boss && !p.npc && Number.isFinite(p.id);
}

function nowOf(world) {
  return Number.isFinite(world?.time) ? world.time : 0;
}

function enabled(world) {
  return !(isObject(world) && isObject(world.opts) && world.opts.momentumCast === false);
}

function lookupPlayer(world, id) {
  if (!isObject(world) || id == null) return null;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  const found = players.get(id);
  return isObject(found) ? found : null;
}

function stateFor(world) {
  if (!isObject(world)) return null;
  let st = WORLDS.get(world);
  if (!st) {
    st = { rows: new Map(), wired: false };
    WORLDS.set(world, st);
  }
  return st;
}

function mulFor(ramp) {
  const r = Math.max(0, Math.min(MOM.max, ramp | 0));
  return Math.min(MOM.mulMax, 1 + r * MOM.step);
}

// Incoming hit on a ramp owner resets that owner's ramp; otherwise an outgoing hit from a
// ramp owner is relayed with scaled damage and one appended trace row.
function onDmg(payload, world) {
  if (!isObject(world) || !isObject(payload)) return undefined;
  if (!enabled(world)) return undefined;
  const st = WORLDS.get(world);
  if (!st || st.rows.size === 0) return undefined;
  const v = payload.v;
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return undefined;
  const a = payload.a;
  const q = payload.q;
  if (a === q) return undefined;
  const hitRow = st.rows.get(q);
  if (hitRow && hitRow.pid === q) {
    hitRow.ramp = 0;
    return undefined;
  }
  const row = st.rows.get(a);
  if (!row || row.pid !== a || row.ramp <= 0) return undefined;
  const attacker = lookupPlayer(world, a);
  if (!attacker || attacker.dead) return undefined;
  if (nowOf(world) - row.t > MOM.window) {
    row.ramp = 0;
    return undefined;
  }
  const mul = mulFor(row.ramp);
  const nv = Math.max(1, Math.round(v * mul));
  const baseTr = Array.isArray(payload.tr) ? payload.tr : [];
  const tr = [...baseTr, ['momentum', +mul.toFixed(2)]].slice(-MOM.traceMax);
  return { ...payload, v: nv, tr };
}

function init(world) {
  if (!isObject(world)) return;
  const st = stateFor(world);
  if (!st || st.wired) return;
  st.wired = true;
  busOn(world, 'dmg', (payload, w) => onDmg(payload, w || world), { priority: PRIORITY.normal });
}

function onEvent(world, ev) {
  if (!isObject(world) || !isObject(ev) || ev.k !== 'cast') return;
  if (!enabled(world)) return;
  if (!Number.isFinite(ev.id) || typeof ev.mv !== 'string' || !ev.mv) return;
  if (typeof ev.kind !== 'string' || MOM.kinds.indexOf(ev.kind) === -1) return;
  const p = lookupPlayer(world, ev.id);
  if (!isHuman(p) || p.dead) return;
  const st = stateFor(world);
  if (!st) return;
  const now = nowOf(world);
  const prev = st.rows.get(p.id);
  const mv = ev.mv.slice(0, NAME_MAX);
  const same = !!prev && prev.mv === mv && now - prev.t <= MOM.window;
  const ramp = same ? Math.min(MOM.max, prev.ramp + 1) : 0;
  const casts = prev ? prev.casts + 1 : 1;
  st.rows.set(p.id, { pid: p.id, mv, ramp, t: now, casts, at: prev ? prev.at : now });
}

function tick(world, dt) {
  if (!isObject(world)) return;
  const st = WORLDS.get(world);
  if (!st || st.rows.size === 0) return;
  if (!enabled(world)) return;
  const now = nowOf(world);
  for (const [id, row] of st.rows) {
    const pl = lookupPlayer(world, id);
    if (!isHuman(pl)) {
      st.rows.delete(id);
      continue;
    }
    if (now - row.t > MOM.window) row.ramp = 0;
  }
}

function input(world, p, msg) {
  if (!isObject(world) || !isObject(msg)) return;
  const op = msg.op;
  if (op !== 'on' && op !== 'off') return;
  if (!isObject(world.opts)) world.opts = {};
  world.opts.momentumCast = op === 'on';
}

function snapshot(world, p) {
  if (!isObject(world)) return undefined;
  const st = WORLDS.get(world);
  if (!st || st.rows.size === 0) return undefined;
  const on = enabled(world);
  const now = nowOf(world);
  const live = [];
  for (const [id, row] of st.rows) {
    const pl = lookupPlayer(world, id);
    if (!isHuman(pl)) continue;
    const age = now - row.t;
    if (on && row.ramp <= 0 && age > MOM.window) continue;
    live.push({ id, row, age });
  }
  if (!live.length) return undefined;
  live.sort((x, y) => x.id - y.id);
  const out = {};
  for (const { id, row, age } of live.slice(0, MOM.rowCap)) {
    const ramp = Math.max(0, Math.min(MOM.max, row.ramp | 0));
    const mul100 = Math.max(100, Math.min(120, Math.round(mulFor(ramp) * 100)));
    const ttl10 = Math.max(0, Math.min(TTL_MAX, Math.round((MOM.window - age) * 10)));
    out[String(id)] = [row.mv, ramp, mul100, ttl10];
  }
  return { on: on ? 1 : 0, p: out };
}

/** Frozen copy of a player's momentum row, or null when absent. */
export function momentumFor(world, id) {
  if (!isObject(world) || id == null) return null;
  const st = WORLDS.get(world);
  if (!st) return null;
  const row = st.rows.get(id);
  if (!row) return null;
  return Object.freeze({ ...row });
}

export default {
  id: 'momentum-cast',
  on: true,
  init,
  tick,
  input,
  snapshot,
  onEvent,
};
