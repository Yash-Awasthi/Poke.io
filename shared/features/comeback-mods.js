// P2-A-3a comeback-mods: HP-deficit, flank and distance-band damage modifiers.
// Listens on the P1-F1 `dmg` bus event at early priority and relays a replacement
// payload only when the combined multiplier differs from 1. Pure and deterministic:
// no RNG, clocks, DOM or fx pushes; per-world state lives in this module's WeakMap
// (reset by init) and never becomes an own key on the world.
import { busOn, PRIORITY } from '../event-bus.js';

const ID = 'comeback-mods';

/** Frozen tuning table for the comeback, flank and distance-band modifiers. */
export const COME = Object.freeze({
  hpMax: 0.18,
  hpRef: 0.25,
  flank: 0.08,
  close: 0.05,
  far: -0.08,
  near: 110,
  farR: 320,
  mulMin: 0.75,
  mulMax: 1.3,
  rowCap: 6,
  traceMax: 12,
});

// Per-world record: { on: 0|1, rows: Map<key, { hp, flank, band, mul100, at }>, off }.
const STATE = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isId(v) {
  return (typeof v === 'string' && v.length > 0) || (typeof v === 'number' && Number.isFinite(v));
}

function keyOf(id) {
  return String(id);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function round4(v) {
  const r = Math.round(v * 1e4) / 1e4;
  return r === 0 ? 0 : r;
}

function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isHuman(p) {
  return isObj(p) && !p.bot && !p.wild && !p.npc && !p.dead && !(isNum(p.hp) && p.hp <= 0) && p.id != null;
}

function livingHuman(p) {
  return isHuman(p);
}

function playerList(world) {
  const players = world && world.players;
  if (!players) return [];
  if (typeof players.values === 'function') {
    const out = [];
    for (const p of players.values()) out.push(p);
    return out;
  }
  if (Array.isArray(players)) return players;
  if (typeof players === 'object') return Object.keys(players).map(k => players[k]);
  return [];
}

function cmpId(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  const sa = String(a);
  const sb = String(b);
  if (sa < sb) return -1;
  if (sa > sb) return 1;
  return 0;
}

function getEntity(players, id) {
  const direct = players.get(id);
  if (direct !== undefined) return direct;
  return players.get(keyOf(id));
}

function validAttacker(a) {
  return isObj(a) && !a.dead && isNum(a.hp) && a.hp > 0 && isNum(a.mh) && a.mh > 0 && isNum(a.r) && a.r > 0 && isNum(a.x) && isNum(a.y);
}

function validTarget(q) {
  return isObj(q) && !q.dead && isNum(q.x) && isNum(q.y) && isNum(q.r) && q.r > 0 && !(isNum(q.hp) && q.hp <= 0);
}

// Attacker sits behind the target when the vector target->attacker opposes the facing.
function flankOf(a, q) {
  let facing = q.face;
  if (!isNum(facing)) facing = q.aim;
  if (!isNum(facing)) return 0;
  const ang = Math.atan2(a.y - q.y, a.x - q.x);
  return Math.cos(ang - facing) < -0.2 ? COME.flank : 0;
}

function handlerFor(world) {
  return function onDmg(payload) {
    const rec = STATE.get(world);
    if (!rec) return undefined;
    const on = world.opts?.comebackMods !== false;
    rec.on = on ? 1 : 0;
    if (!on) return undefined;
    if (!isObj(payload)) return undefined;
    const v = payload.v;
    if (!isNum(v) || v <= 0) return undefined;
    if (!isId(payload.a) || !isId(payload.q)) return undefined;
    if (keyOf(payload.a) === keyOf(payload.q)) return undefined;
    const players = world.players;
    if (!isObj(players) || typeof players.get !== 'function') return undefined;
    const a = getEntity(players, payload.a);
    const q = getEntity(players, payload.q);
    if (!a || !q || a === q) return undefined;
    if (!validAttacker(a) || !validTarget(q)) return undefined;

    const deficit = clamp(1 - a.hp / a.mh, 0, 1);
    const hpPct = Math.round(deficit * 100);
    const hpBonus = round4(COME.hpMax * Math.min(1, deficit / (1 - COME.hpRef)));
    const flank = flankOf(a, q);
    const dist = Math.hypot(a.x - q.x, a.y - q.y);
    const band = dist <= COME.near ? COME.close : dist >= COME.farR ? COME.far : 0;
    const mul = round4(clamp(1 + hpBonus + flank + band, COME.mulMin, COME.mulMax));
    if (mul === 1) return undefined;

    const at = isNum(world.time) ? world.time : 0;
    rec.rows.set(keyOf(payload.a), {
      hp: hpPct,
      flank: flank > 0 ? 10 : 0,
      band: band > 0 ? 1 : band < 0 ? -1 : 0,
      mul100: Math.round(mul * 100),
      at,
    });

    const nv = Math.max(1, Math.round(v * mul));
    const prev = Array.isArray(payload.tr) ? payload.tr : [];
    return {
      ...payload,
      v: nv,
      tr: [...prev, ['comeback', +mul.toFixed(2)]].slice(-COME.traceMax),
    };
  };
}

/** Clear any previous state and register the early `dmg` listener for this world. */
export function init(world) {
  if (!isObj(world)) return;
  const prev = STATE.get(world);
  if (prev && typeof prev.off === 'function') {
    try {
      prev.off();
    } catch {
      /* ignore stale unsubscribe */
    }
  }
  const rec = { on: world.opts?.comebackMods !== false ? 1 : 0, rows: new Map(), off: null };
  STATE.set(world, rec);
  rec.off = busOn(world, 'dmg', handlerFor(world), { priority: PRIORITY.early });
}

/** Toggle the feature per world with `{ f: 'comeback-mods', op: 'on' | 'off' }`. */
export function input(world, p, msg) {
  if (!isObj(world) || !isObj(msg) || msg.f !== ID) return;
  if (!isHuman(p)) return;
  if (msg.op !== 'on' && msg.op !== 'off') return;
  if (!isObj(world.opts)) world.opts = {};
  if (msg.op === 'off') world.opts.comebackMods = false;
  else delete world.opts.comebackMods;
  const rec = STATE.get(world);
  if (rec) rec.on = msg.op === 'off' ? 0 : 1;
}

/**
 * Snapshot fragment: `{ on: 1|0, p: { [String(id)]: [hpPct, flank10, band, mul100] } }`
 * for up to COME.rowCap living humans ordered by numeric id. Returns undefined when
 * nothing was recorded for a living human.
 */
export function snapshot(world, _p = null) {
  if (!isObj(world) || !isObj(world.players)) return undefined;
  const rec = STATE.get(world);
  if (!rec || rec.rows.size === 0) return undefined;
  const on = world.opts?.comebackMods !== false ? 1 : 0;
  rec.on = on;
  const humans = [];
  for (const q of playerList(world)) {
    if (livingHuman(q)) humans.push(q);
  }
  if (humans.length === 0) return undefined;
  humans.sort((x, y) => cmpId(x.id, y.id));
  const out = {};
  let count = 0;
  for (const q of humans) {
    if (count >= COME.rowCap) break;
    const row = rec.rows.get(keyOf(q.id));
    if (!row) continue;
    Object.defineProperty(out, keyOf(q.id), {
      value: [row.hp, row.flank, row.band, row.mul100],
      enumerable: true,
      writable: true,
      configurable: true,
    });
    count++;
  }
  return count > 0 ? { on, p: out } : undefined;
}

/** Frozen copy of the last recorded modifiers for an attacker id, or null. */
export function modsFor(world, id) {
  if (!isObj(world) || !isId(id)) return null;
  const rec = STATE.get(world);
  if (!rec) return null;
  const row = rec.rows.get(keyOf(id));
  if (!row) return null;
  return Object.freeze({
    hp: row.hp,
    flank: row.flank,
    band: row.band,
    mul: row.mul100 / 100,
  });
}

export default { id: ID, on: true, init, input, snapshot };
