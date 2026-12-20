// Partner passport: per-species first-seen, KO-win and bond stamps per human player.
// Observers only on the world event bus plus catch fx via onEvent; no RNG, no payload
// mutation, no profile writes.
import { busOn, PRIORITY } from '../event-bus.js';

export const PASS = Object.freeze({ stampCap: 24, bondStep: 10, rowCap: 6, speciesCap: 24 });

const STATE = new WeakMap();
const MAX_COUNTER = 999;
const MAX_SNAP = 9999;

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isHuman(p) {
  return isObj(p) && p.id != null && !p.bot && !p.wild && !p.npc;
}

function isLivingHuman(p) {
  return isHuman(p) && !p.dead;
}

function closed(world) {
  return world.mode === 'br' || !!world.over;
}

function timeOf(world) {
  return Number.isFinite(world.time) ? world.time : 0;
}

function snapInt(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_SNAP, Math.trunc(n));
}

function stateOf(world) {
  let st = STATE.get(world);
  if (!st) {
    st = { rows: new Map(), off: [] };
    STATE.set(world, st);
  }
  return st;
}

function rowOf(world, pid) {
  const st = stateOf(world);
  const key = String(pid);
  let row = st.rows.get(key);
  if (!row) {
    row = { id: pid, stamps: new Map(), total: 0, distinct: 0, bond: 0, acc: 0 };
    st.rows.set(key, row);
  }
  return row;
}

function stampOf(world, row, sp) {
  let stamp = row.stamps.get(sp);
  if (stamp) return stamp;
  while (row.stamps.size >= PASS.stampCap || row.stamps.size >= PASS.speciesCap) {
    const oldest = row.stamps.keys().next();
    if (oldest.done) break;
    row.stamps.delete(oldest.value);
    row.distinct = Math.max(0, row.distinct - 1);
  }
  stamp = { seen: 0, wins: 0, bond: 0, lastAt: timeOf(world) };
  row.stamps.set(sp, stamp);
  row.distinct = Math.min(PASS.speciesCap, row.distinct + 1);
  return stamp;
}

function addTotal(row, n) {
  const add = n > 0 ? n : 1;
  row.total = Math.min(MAX_SNAP, row.total + add);
}

function resolveEntity(world, v) {
  if (isObj(v)) return v;
  if (v == null || v === 0 || v === '0' || v === '') return null;
  const players = world && world.players;
  if (!players || typeof players.get !== 'function') return null;
  const direct = players.get(v);
  if (isObj(direct)) return direct;
  const n = Number(v);
  if (Number.isFinite(n)) {
    const byNum = players.get(n);
    if (isObj(byNum)) return byNum;
  }
  return null;
}

function resolveHuman(world, v) {
  const q = resolveEntity(world, v);
  return q && isLivingHuman(q) ? q : null;
}

// Bus observer: credits a KO win stamp to the living human attacker.
function koHandler(world, payload) {
  try {
    if (!isObj(payload) || closed(world)) return undefined;
    const by = resolveHuman(world, payload.by);
    if (!by) return undefined;
    let sp = typeof payload.sp === 'string' ? payload.sp : '';
    if (!sp) {
      const victim = resolveEntity(world, payload.id);
      if (victim && typeof victim.sp === 'string') sp = victim.sp;
    }
    if (!sp) return undefined;
    const row = rowOf(world, by.id);
    const stamp = stampOf(world, row, sp);
    if (stamp.wins < MAX_COUNTER) stamp.wins++;
    stamp.lastAt = timeOf(world);
    addTotal(row, 1);
  } catch {
    return undefined;
  }
  return undefined;
}

// Bus observer: accumulates bond gain and mints one stamp per bondStep.
function bondHandler(world, payload) {
  try {
    if (!isObj(payload) || closed(world)) return undefined;
    const v = payload.v;
    if (!Number.isFinite(v) || v <= 0) return undefined;
    const target = resolveHuman(world, payload.id);
    if (!target) return undefined;
    const row = rowOf(world, target.id);
    const sp = typeof target.sp === 'string' ? target.sp : '';
    let minted = 0;
    if (sp) {
      const stamp = stampOf(world, row, sp);
      row.acc += v;
      while (row.acc >= PASS.bondStep) {
        row.acc -= PASS.bondStep;
        if (stamp.bond < MAX_COUNTER) {
          stamp.bond++;
          minted++;
        }
      }
      if (minted > 0) stamp.lastAt = timeOf(world);
    }
    row.bond = Math.min(MAX_SNAP, row.bond + Math.trunc(v));
    if (minted > 0) addTotal(row, minted);
  } catch {
    return undefined;
  }
  return undefined;
}

export function init(world) {
  if (!isObj(world)) return;
  const prev = STATE.get(world);
  if (prev && Array.isArray(prev.off)) {
    for (let i = 0; i < prev.off.length; i++) {
      try {
        prev.off[i]();
      } catch {
        // ignore stale registration cleanup failures
      }
    }
  }
  const st = { rows: new Map(), off: [] };
  STATE.set(world, st);
  try {
    st.off.push(busOn(world, 'ko', payload => koHandler(world, payload), { priority: PRIORITY.late }));
    st.off.push(busOn(world, 'bondGain', payload => bondHandler(world, payload), { priority: PRIORITY.late }));
  } catch {
    // bus unavailable: observers stay unregistered
  }
}

export function onEvent(world, ev) {
  try {
    if (!isObj(world) || !isObj(ev) || closed(world)) return undefined;
    if (ev.k !== 'catch') return undefined;
    const p = resolveHuman(world, ev.id);
    if (!p) return undefined;
    const sp = typeof ev.sp === 'string' ? ev.sp : '';
    if (!sp) return undefined;
    const row = rowOf(world, p.id);
    const stamp = stampOf(world, row, sp);
    if (stamp.seen < MAX_COUNTER) stamp.seen++;
    stamp.lastAt = timeOf(world);
    addTotal(row, 1);
  } catch {
    return undefined;
  }
  return undefined;
}

function cmpId(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

export function snapshot(world, _p = null) {
  const st = isObj(world) ? STATE.get(world) : null;
  if (!st || st.rows.size === 0) return undefined;
  const rows = [];
  for (const row of st.rows.values()) {
    if (!row) continue;
    if (row.stamps.size === 0 && row.total === 0 && !(row.bond > 0)) continue;
    rows.push(row);
  }
  if (rows.length === 0) return undefined;
  rows.sort((a, b) => cmpId(a.id, b.id));
  const p = {};
  let kept = 0;
  for (let i = 0; i < rows.length && kept < PASS.rowCap; i++) {
    const row = rows[i];
    p[String(row.id)] = [snapInt(row.total), snapInt(row.distinct), snapInt(row.bond)];
    kept++;
  }
  if (kept === 0) return undefined;
  return { p };
}

export function passportOf(world, pid) {
  const st = isObj(world) ? STATE.get(world) : null;
  if (!st) return null;
  const row = st.rows.get(String(pid));
  if (!row) return null;
  const stamps = [];
  for (const [sp, stamp] of row.stamps) {
    stamps.push(Object.freeze([sp, snapInt(stamp.seen), snapInt(stamp.wins), snapInt(stamp.bond)]));
  }
  return Object.freeze({
    total: snapInt(row.total),
    distinct: snapInt(row.distinct),
    bond: snapInt(row.bond),
    stamps: Object.freeze(stamps),
  });
}

export default { id: 'partner-passport', on: true, init, onEvent, snapshot };
