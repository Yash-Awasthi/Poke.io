// Combat tape: per-world ordered ring of catalogued combat events. Listeners record
// compact numeric rows on the event bus without mutating payloads, relaying, vetoing or
// drawing RNG; the last few rows are exposed read-only to the client panel.

import { busOn, PRIORITY } from '../event-bus.js';
import { ledgerOf, ROLL_LABELS } from './roll-ledger.js';

export const TAPE = Object.freeze({
  cap: 32,
  snapCap: 16,
  maxFrames: 4,
  kinds: Object.freeze(['dmg', 'ko', 'heal', 'status', 'duelStart', 'duelEnd', 'levelUp', 'break', 'catch', 'trade', 'bondGain', 'spawn', 'siteFound']),
});

const KIND_IDX = Object.create(null);
for (let i = 0; i < TAPE.kinds.length; i++) KIND_IDX[TAPE.kinds[i]] = i;
const S = new WeakMap();
const ID_MAX = 999999;
const VAL_MAX = 999999;
const TICK_MAX = 999999;
const LBL_MAX = 12;
const AIL_CODES = Object.freeze({ burn: 1, poison: 2, paralysis: 3, sleep: 4, freeze: 5, confusion: 6, trap: 7, 'leech-seed': 8 });
const HEAL_CODES = Object.freeze({ absorb: 1, useMove: 2, item: 3, drain: 4, regen: 5 });
const BOND_CODES = Object.freeze({ ko: 1, catch: 2, trade: 3, duel: 4, feed: 5, walk: 6, battle: 7 });

function intIn(v, lo, hi) {
  let n;
  if (typeof v === 'number') n = v;
  else if (typeof v === 'string' && v.trim() !== '') n = Number(v);
  else return 0;
  if (!Number.isFinite(n)) return 0;
  n = Math.round(n);
  if (n < lo) n = lo;
  if (n > hi) n = hi;
  return n === 0 ? 0 : n;
}
const idOf = v => intIn(v, 0, ID_MAX);
const valOf = v => intIn(v, 0, VAL_MAX);

function tickOf(world) {
  const t = world && typeof world.time === 'number' && Number.isFinite(world.time) ? world.time : 0;
  return intIn(Math.round(t * 10), 0, TICK_MAX);
}

function smallCode(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return intIn(Math.abs(v), 0, 9);
  if (typeof v === 'string' && v) {
    let h = 0;
    for (let i = 0; i < v.length; i++) h = (h * 31 + v.charCodeAt(i)) % 9;
    return h + 1;
  }
  return 0;
}

function codeOf(v, table) {
  if (typeof v === 'string' && Object.prototype.hasOwnProperty.call(table, v)) return table[v];
  return smallCode(v);
}

// Map one payload to [a, q, v, e, c]: finite ints only, strings become small codes.
function extract(kind, o) {
  if (!o) return [0, 0, 0, 0, 0];
  if (kind === 'dmg') return [idOf(o.a), idOf(o.q), valOf(o.v), intIn(o.e, 0, 9), o.c ? 1 : 0];
  if (kind === 'ko') return [idOf(o.by), idOf(o.id), o.boss ? 2 : o.wild ? 1 : 0, smallCode(o.sp), 0];
  if (kind === 'heal') return [idOf(o.by), idOf(o.id), valOf(o.v), codeOf(o.kind, HEAL_CODES), 0];
  if (kind === 'status') return [idOf(o.by), idOf(o.id), 0, codeOf(o.ail, AIL_CODES), 0];
  if (kind === 'bondGain') return [idOf(o.id), idOf(o.by), valOf(o.v), codeOf(o.reason, BOND_CODES), 0];
  if (kind === 'spawn') return [idOf(o.id), 0, valOf(o.round), o.bot ? 1 : 0, 0];
  const a = idOf(o.a != null ? o.a : o.id);
  const q = idOf(o.q != null ? o.q : o.by != null ? o.by : o.b);
  return [a, q, 0, 0, 0];
}

// Read-only: pick the latest ledger entry for this tick, or the most recent one.
function captionOf(world, tick) {
  try {
    const api = ledgerOf(world);
    if (!api || typeof api !== 'object') return '';
    let list = null;
    try {
      if (typeof api.tail === 'function') list = api.tail(TAPE.snapCap);
    } catch {}
    if (!Array.isArray(list) || list.length === 0) {
      try {
        const s = typeof api.state === 'function' ? api.state() : null;
        if (s && Array.isArray(s.ring)) list = s.ring;
      } catch {}
    }
    if (!Array.isArray(list) || list.length === 0) return '';
    let pick = null;
    for (let i = list.length - 1; i >= 0; i--) {
      const e = list[i];
      if (!e || typeof e !== 'object') continue;
      if (!pick) pick = e;
      if (e.tick === tick || Math.round(e.tick * 10) === tick) {
        pick = e;
        break;
      }
    }
    const raw = pick && typeof pick.label === 'string' ? pick.label.trim() : '';
    if (!raw) return '';
    const label = ROLL_LABELS.indexOf(raw) !== -1 ? raw : raw.replace(/[^a-zA-Z0-9_-]/g, '');
    if (!label) return '';
    return label.length > LBL_MAX ? label.slice(0, LBL_MAX) : label;
  } catch {
    return '';
  }
}

function record(world, kind, payload) {
  const st = S.get(world);
  if (!st) return;
  const obj = payload && (typeof payload === 'object' || typeof payload === 'function') ? payload : null;
  if (obj) {
    if (st.seen.has(obj)) return;
    st.seen.add(obj);
  }
  const tick = tickOf(world);
  const seq = ++st.seq;
  const f = extract(kind, obj);
  const row = [seq, tick, KIND_IDX[kind], f[0], f[1], f[2], f[3], f[4]];
  const lbl = captionOf(world, tick);
  if (lbl) row.push(lbl);
  st.ring.push(row);
  if (st.ring.length > TAPE.cap) st.ring.splice(0, st.ring.length - TAPE.cap);
  st.byKind.set(kind, (st.byKind.get(kind) || 0) + 1);
  st.t = tick;
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  const prev = S.get(world);
  if (prev)
    for (const off of prev.offs)
      try {
        off();
      } catch {}
  const st = { seq: 0, ring: [], byKind: new Map(), seen: new WeakSet(), t: 0, offs: [] };
  S.set(world, st);
  for (const kind of TAPE.kinds) {
    try {
      const off = busOn(
        world,
        kind,
        payload => {
          record(world, kind, payload);
        },
        { priority: PRIORITY.last },
      );
      if (typeof off === 'function') st.offs.push(off);
    } catch {}
  }
}

export function tick(world) {
  const st = world && typeof world === 'object' ? S.get(world) : null;
  if (st && st.ring.length > TAPE.cap) st.ring.splice(0, st.ring.length - TAPE.cap);
}

export function snapshot(world) {
  const st = world && typeof world === 'object' ? S.get(world) : null;
  if (!st || st.ring.length === 0) return undefined;
  const n = Math.min(TAPE.snapCap, st.ring.length);
  return { t: st.ring.slice(st.ring.length - n).map(r => r.slice()) };
}

export function tapeOf(world, limit = 16) {
  const st = world && typeof world === 'object' ? S.get(world) : null;
  if (!st || st.ring.length === 0) return Object.freeze([]);
  let n = Number(limit);
  if (!Number.isFinite(n)) n = 16;
  n = Math.max(0, Math.min(TAPE.cap, Math.floor(n)));
  if (n === 0) return Object.freeze([]);
  return Object.freeze(st.ring.slice(Math.max(0, st.ring.length - n)).map(r => Object.freeze(r.slice())));
}

export default { id: 'combat-tape', on: true, init, tick, snapshot };
