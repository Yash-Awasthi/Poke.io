// P3-A-1a odds-card: deterministic exact-odds table from move/type/level data and the
// frozen hit-explain trace API. Never draws RNG, never mutates combat state, never writes
// an own key onto the world. Per-world pin/row state lives in this module's WeakMap.
import { traceFor } from './hit-explain.js';
import { moveOf, kindOf, powerOf, effectiveness, targetTypes, SLOTS, STATUS_KIND, nearestTarget, hostile, isHuman, alive } from './parts/damage-preview/model.js';

/** Frozen tunables for the shared odds engine. */
export const ODDS = Object.freeze({
  slots: 4,
  rowMax: 8,
  cap: 6,
  rollMin: 0.85,
  rollMax: 1.0,
  critMul: 1.5,
  minDamage: 1,
});

// Per-world record: { pins: Map<playerId, { targetId, slot }>, rows: Map<playerId, { targetId, row }>, t }.
const S = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return v < lo ? lo : v > hi ? hi : v;
}

function r2(v) {
  if (!Number.isFinite(v)) return 0;
  const x = Math.round(v * 100) / 100;
  return x === 0 ? 0 : x;
}

function playersOf(world) {
  const ps = world && world.players;
  return ps && typeof ps.get === 'function' ? ps : null;
}

function gone(e) {
  if (!e) return true;
  if (e.dead) return true;
  if (typeof e.hp === 'number' && e.hp <= 0) return true;
  return false;
}

function slotOk(s) {
  return Number.isInteger(s) && s >= 0 && s < ODDS.slots;
}

function currentSlot(p) {
  const u = p && p.use;
  return Number.isInteger(u) && u >= 0 && u < ODDS.slots ? u : 0;
}

function recOf(world) {
  if (!isObj(world)) return null;
  let rec = S.get(world);
  if (!rec) {
    rec = {
      pins: new Map(),
      rows: new Map(),
      t: Number.isFinite(world.time) ? world.time : 0,
    };
    S.set(world, rec);
  }
  return rec;
}

function stabFor(world, a, m) {
  const mt = m && m.t;
  if (typeof mt !== 'string' || mt.length === 0) return 1;
  const list = [];
  const push = v => {
    if (typeof v === 'string' && v.length > 0) list.push(v);
    else if (Array.isArray(v)) {
      for (const x of v) if (typeof x === 'string' && x.length > 0) list.push(x);
    }
  };
  if (a) {
    push(a.ty);
    push(a.types);
  }
  const dex = world && world.d;
  if (dex && a && a.sp != null) {
    const entry = (dex.species && dex.species[a.sp]) || (dex.pokemon && dex.pokemon[a.sp]);
    if (entry) push(entry.t || entry.types);
  }
  return list.includes(mt) ? 1.5 : 1;
}

// Read-only factor from the frozen trace when it belongs to this attacker/target pair.
function traceFactor(world, attackerId, targetId) {
  if (targetId == null) return 1;
  const tr = traceFor(world, targetId);
  if (!tr || tr.a !== attackerId || !Array.isArray(tr.rows)) return 1;
  for (const row of tr.rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const label = row[0];
    const val = row[1];
    if (label !== 'roll' && label !== 'random' && label !== 'damage') continue;
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) return val;
  }
  return 1;
}

function freezeRows(list) {
  const out = [];
  const cap = Math.min(list.length, ODDS.rowMax);
  for (let i = 0; i < cap; i++) {
    const row = list[i];
    out.push(Object.freeze([row[0], row[1]]));
  }
  return Object.freeze(out);
}

/**
 * Pure deterministic exact-odds record for one attacker/target/slot, or null when the
 * world, entities, slot or move cannot be resolved.
 */
export function oddsFor(world, attackerId, targetId, slot = 0) {
  const ps = playersOf(world);
  if (!ps) return null;
  if (!slotOk(slot)) return null;
  const a = ps.get(attackerId);
  const q = ps.get(targetId);
  if (gone(a) || gone(q)) return null;
  const mv = a.moves && a.moves[slot];
  if (mv == null || mv === '') return null;
  const m = moveOf(world, mv);
  if (!m) return null;

  const kind = kindOf(m);
  const pw = powerOf(m);
  const effRaw = effectiveness(world, m, kind, targetTypes(world, q));
  const eff = Number.isFinite(effRaw) ? effRaw : 1;
  const ty = (typeof m.t === 'string' && m.t) || 'normal';
  const acc = Number.isFinite(m.acc) ? m.acc : 100;
  const hit = r2(clamp(acc, 0, 100));
  const mvId = String(mv).slice(0, 24);
  const tyId = ty.slice(0, 10);

  if (kind === STATUS_KIND || pw <= 0) {
    const rows = freezeRows([
      ['status', 100],
      ['hit', hit],
    ]);
    return Object.freeze({
      slot,
      mv: mvId,
      ty: tyId,
      kind,
      pw: r2(pw),
      eff: r2(eff),
      hit,
      crit: 0,
      min: 0,
      max: 0,
      ko: 0,
      rows,
    });
  }

  const alvl = Number.isFinite(a.lvl) ? a.lvl : 1;
  const qlvl = Number.isFinite(q.lvl) ? q.lvl : 1;
  const lvlMul = 1 + clamp(alvl - qlvl, -20, 20) * 0.004;
  const stab = stabFor(world, a, m);
  let base = pw * eff * lvlMul * stab;
  if (!Number.isFinite(base)) base = 0;

  const tf = traceFactor(world, a.id, q.id);
  const rollMin = ODDS.rollMin * tf;
  const rollMax = ODDS.rollMax * tf;
  const min = Math.max(ODDS.minDamage, Math.round(base * rollMin));
  const max = Math.max(min, Math.round(base * rollMax));

  const critRaw = m.hc ? 25 : (a.crit ?? 0) ? 10 : 6.25;
  const crit = r2(clamp(critRaw, 0, 100));

  let ko;
  if (!Number.isFinite(q.hp)) ko = 0;
  else if (q.hp <= 0) ko = 100;
  else if (max <= 0) ko = 0;
  else if (min >= q.hp) ko = 100;
  else ko = r2(clamp(((max - q.hp + 1) / (max - min + 1)) * 100, 0, 100));

  const rows = freezeRows([
    ['hit', hit],
    ['crit', crit],
    ['eff', r2(eff * 100)],
    ['min', min],
    ['max', max],
    ['ko', ko],
    ['critDmg', r2(max * ODDS.critMul)],
  ]);

  return Object.freeze({
    slot,
    mv: mvId,
    ty: tyId,
    kind,
    pw: r2(pw),
    eff: r2(eff),
    hit,
    crit,
    min,
    max,
    ko,
    rows,
  });
}

function normalizePin(pin) {
  if (!isObj(pin)) {
    if (typeof pin === 'number' || typeof pin === 'string') return { targetId: pin, slot: null };
    return null;
  }
  return {
    targetId: pin.targetId !== undefined ? pin.targetId : pin.target,
    slot: pin.slot,
  };
}

function pinOf(rec, p) {
  const stored = rec && p && p.id != null ? rec.pins.get(p.id) : null;
  if (stored) return stored;
  if (p && p.oddsPin != null) return normalizePin(p.oddsPin);
  return null;
}

function slotForPlayer(p, pin) {
  if (pin && slotOk(pin.slot)) return pin.slot;
  return currentSlot(p);
}

function targetFor(world, ps, p, rec) {
  const pin = rec.pins.get(p.id);
  if (pin && pin.targetId != null) {
    const t = ps.get(pin.targetId);
    if (t && hostile(world, p, t)) return t;
  }
  return nearestTarget(world, p);
}

function refreshRow(world, rec, ps, p) {
  if (!p || p.id == null) return null;
  const target = targetFor(world, ps, p, rec);
  if (!target || target.id == null) {
    rec.rows.delete(p.id);
    return null;
  }
  const pin = rec.pins.get(p.id);
  const slot = slotForPlayer(p, pin);
  const row = oddsFor(world, p.id, target.id, slot);
  if (!row) {
    rec.rows.delete(p.id);
    return null;
  }
  rec.rows.set(p.id, { targetId: target.id, row });
  return row;
}

/** Odds for a player using their pin (or nearest hostile target) and current move slot. */
export function oddsForPlayer(world, p) {
  const ps = playersOf(world);
  if (!ps || !isObj(p)) return null;
  const me = ps.get(p.id) || p;
  if (!isHuman(me) || !alive(me)) return null;
  const rec = recOf(world);
  if (!rec) return null;
  const pin = pinOf(rec, me) || (me !== p ? pinOf(rec, p) : null);
  let target = null;
  if (pin && pin.targetId != null) {
    const t = ps.get(pin.targetId);
    if (t && hostile(world, me, t)) target = t;
  }
  if (!target) target = nearestTarget(world, me);
  if (!target || target.id == null) return null;
  const slot = slotForPlayer(me, pin);
  return oddsFor(world, me.id, target.id, slot);
}

/** Reset per-world pins and cached rows. */
export function init(world) {
  if (!isObj(world)) return;
  S.set(world, {
    pins: new Map(),
    rows: new Map(),
    t: Number.isFinite(world.time) ? world.time : 0,
  });
}

/** Cache one row per living human for the current tick. */
export function playerTick(world, p, _dt) {
  if (!isObj(world) || !isObj(p) || p.id == null) return;
  if (!isHuman(p) || !alive(p)) return;
  const ps = playersOf(world);
  if (!ps) return;
  const rec = recOf(world);
  if (!rec) return;
  refreshRow(world, rec, ps, p);
  if (Number.isFinite(world.time)) rec.t = world.time;
}

/** Validate a pin/clear request; invalid input is ignored silently. */
export function input(world, p, msg) {
  if (!isObj(world) || !isObj(p) || p.id == null || !isObj(msg)) return;
  if (!isHuman(p) || !alive(p)) return;
  const ps = playersOf(world);
  if (!ps) return;
  const rec = recOf(world);
  if (!rec) return;

  if (msg.op === 'clear') {
    rec.pins.delete(p.id);
    refreshRow(world, rec, ps, p);
    return;
  }
  if (msg.op !== 'pin') return;

  let slot;
  if (msg.slot === undefined || msg.slot === null) {
    slot = currentSlot(p);
  } else {
    if (!slotOk(msg.slot)) return;
    slot = msg.slot;
  }

  let targetId;
  if (msg.target !== undefined && msg.target !== null) {
    const t = ps.get(msg.target);
    if (!t || gone(t)) return;
    targetId = t.id !== undefined ? t.id : msg.target;
  } else {
    const nt = nearestTarget(world, p);
    if (!nt || nt.id == null) return;
    targetId = nt.id;
  }

  rec.pins.set(p.id, { targetId, slot });
  refreshRow(world, rec, ps, p);
}

/** Prune pins/rows for dead or missing players and targets. */
export function tick(world, _dt) {
  if (!isObj(world)) return;
  const rec = S.get(world);
  const ps = playersOf(world);
  if (!rec || !ps) return;
  for (const [id, pin] of rec.pins) {
    const owner = ps.get(id);
    const target = pin && pin.targetId != null ? ps.get(pin.targetId) : null;
    if (!owner || !isHuman(owner) || gone(owner) || !target || gone(target)) {
      rec.pins.delete(id);
    }
  }
  for (const id of rec.rows.keys()) {
    const owner = ps.get(id);
    if (!owner || !isHuman(owner) || !alive(owner)) rec.rows.delete(id);
  }
  if (Number.isFinite(world.time)) rec.t = world.time;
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

function idOut(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.length > 0) return v.slice(0, 24);
  return 0;
}

/** Snapshot fragment for living humans, sorted numeric id asc and capped at 6. */
export function snapshot(world, _p) {
  if (!isObj(world)) return undefined;
  const ps = playersOf(world);
  const rec = S.get(world);
  if (!ps || !rec || rec.rows.size === 0) return undefined;
  const entries = [];
  for (const [id, item] of rec.rows) {
    if (!item || !item.row) continue;
    const owner = ps.get(id);
    if (!owner || !isHuman(owner) || !alive(owner)) continue;
    entries.push([id, item]);
  }
  if (entries.length === 0) return undefined;
  entries.sort((x, y) => cmpId(x[0], y[0]));
  const out = {};
  let count = 0;
  for (const [id, item] of entries) {
    if (count >= ODDS.cap) break;
    const row = item.row;
    const hitPct = Math.round(clamp(row.hit, 0, 100));
    const critPct = Math.round(clamp(row.crit, 0, 100));
    const koPct = Math.round(clamp(row.ko, 0, 100));
    const mn = Math.max(0, Math.round(row.min));
    const mx = Math.max(mn, Math.round(row.max));
    const tuple = [row.slot, idOut(item.targetId), hitPct, critPct, mn, mx, koPct];
    Object.defineProperty(out, String(id), {
      value: tuple,
      enumerable: true,
      writable: true,
      configurable: true,
    });
    count++;
  }
  return count > 0 ? { p: out } : undefined;
}

export default { id: 'odds-card', on: true, init, tick, playerTick, input, snapshot };
