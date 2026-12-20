// Ranch hand-off: leave a bench partner at the ranch and take it back later, with queued
// pending moves applied in strict FIFO order. Reads/writes only existing player/mon fields;
// no RNG, no wall clock, no profile writes.
import { PARTY_MAX } from '../world/util.js';

export const RANCH = Object.freeze({ boxMax: 6, minParty: 1, moveMax: 4, queueMax: 8, rowCap: 6 });

const STATE = new WeakMap();

const TXT = Object.freeze({
  closed: 'The ranch is closed right now.',
  badOp: 'Unknown ranch action.',
  last: 'Your last partner stays with you.',
  active: 'The active partner must stay in your party.',
  noBench: 'Choose a bench partner to leave at the ranch.',
  missing: 'That partner cannot stay at the ranch.',
  full: 'The ranch box is full.',
  noEntry: 'No partner is waiting at that ranch spot.',
  partyFull: 'Your party is full.',
});

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isHuman(p) {
  return isObj(p) && p.id != null && !p.bot && !p.wild && !p.npc && !p.dead;
}

function closed(world) {
  return world.mode === 'br' || !!world.over;
}

function stateOf(world) {
  let st = STATE.get(world);
  if (!st) {
    st = { rows: new Map() };
    STATE.set(world, st);
  }
  return st;
}

function keyOf(id) {
  return String(id);
}

function rowOf(st, p) {
  const key = keyOf(p.id);
  let row = st.rows.get(key);
  if (!row) {
    row = { id: p.id, box: [] };
    st.rows.set(key, row);
  }
  return row;
}

function monName(mon) {
  return isObj(mon) && typeof mon.sp === 'string' && mon.sp ? mon.sp : 'Partner';
}

function timeOf(world) {
  return Number.isFinite(world.time) ? world.time : 0;
}

function pushTxt(world, p, s, max) {
  const fx = world && world.fx;
  if (!Array.isArray(fx)) return;
  fx.push({ k: 'txt', id: p.id, s: String(s).slice(0, max) });
}

function refuse(world, p, s) {
  pushTxt(world, p, s, 80);
  return undefined;
}

function queueFrom(mon) {
  if (!isObj(mon) || !Array.isArray(mon.pending)) return [];
  const out = [];
  for (let i = 0; i < mon.pending.length && out.length < RANCH.queueMax; i++) {
    const mv = mon.pending[i];
    if (typeof mv === 'string' && mv.length > 0) out.push(mv);
  }
  return out;
}

function knownMove(world, mv) {
  return typeof mv === 'string' && !!world && isObj(world.d) && isObj(world.d.moves) && !!world.d.moves[mv];
}

function applyQueue(world, mon, queue) {
  if (!isObj(mon) || !Array.isArray(queue)) return 0;
  if (!Array.isArray(mon.moves)) mon.moves = [];
  const moves = mon.moves;
  let learned = 0;
  for (let i = 0; i < queue.length; i++) {
    const mv = queue[i];
    if (!knownMove(world, mv)) continue;
    if (moves.indexOf(mv) !== -1) continue;
    if (moves.length < RANCH.moveMax) moves.push(mv);
    else {
      moves.shift();
      moves.push(mv);
    }
    learned++;
  }
  return learned;
}

function deposit(world, p, st, msg) {
  const party = p.party;
  if (!Array.isArray(party)) return refuse(world, p, TXT.noBench);
  if (party.length <= RANCH.minParty) return refuse(world, p, TXT.last);
  const idx = msg.idx;
  if (!Number.isInteger(idx)) return refuse(world, p, TXT.noBench);
  if (idx === 0) return refuse(world, p, TXT.active);
  if (idx < 1 || idx >= party.length) return refuse(world, p, TXT.noBench);
  const mon = party[idx];
  if (!isObj(mon)) return refuse(world, p, TXT.missing);
  const row = rowOf(st, p);
  if (row.box.length >= RANCH.boxMax) return refuse(world, p, TXT.full);
  party.splice(idx, 1);
  row.box.push({ mon, at: timeOf(world), queue: queueFrom(mon) });
  pushTxt(world, p, `${monName(mon)} is staying at the ranch.`, 80);
  return undefined;
}

function take(world, p, st, msg) {
  const key = keyOf(p.id);
  const row = st.rows.get(key);
  const idx = msg.idx;
  if (!Number.isInteger(idx)) return refuse(world, p, TXT.noEntry);
  if (!row || idx < 0 || idx >= row.box.length) return refuse(world, p, TXT.noEntry);
  if (!Array.isArray(p.party)) p.party = [];
  if (p.party.length >= PARTY_MAX) return refuse(world, p, TXT.partyFull);
  const entry = row.box[idx];
  if (!isObj(entry) || !isObj(entry.mon)) return refuse(world, p, TXT.noEntry);
  const mon = entry.mon;
  const queue = Array.isArray(entry.queue) ? entry.queue : [];
  const learned = applyQueue(world, mon, queue);
  row.box.splice(idx, 1);
  if (row.box.length === 0) st.rows.delete(key);
  p.party.push(mon);
  pushTxt(world, p, `${monName(mon)} returned from the ranch and learned ${learned} move(s).`, 100);
  return undefined;
}

export function init(world) {
  if (isObj(world)) STATE.set(world, { rows: new Map() });
}

export function input(world, p, msg) {
  if (!isObj(world) || !isHuman(p)) return undefined;
  if (!isObj(msg)) return undefined;
  if (closed(world)) return refuse(world, p, TXT.closed);
  const st = stateOf(world);
  if (msg.op === 'deposit') return deposit(world, p, st, msg);
  if (msg.op === 'take') return take(world, p, st, msg);
  return refuse(world, p, TXT.badOp);
}

function cmpId(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function intOf(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

export function snapshot(world, _p = null) {
  const st = isObj(world) ? STATE.get(world) : null;
  if (!st || st.rows.size === 0) return undefined;
  const all = [];
  for (const row of st.rows.values()) {
    if (!row || !row.box.length) continue;
    const pid = intOf(row.id);
    for (let i = 0; i < row.box.length; i++) {
      const entry = row.box[i];
      const mon = entry && isObj(entry.mon) ? entry.mon : {};
      const sp = typeof mon.sp === 'string' ? mon.sp : '';
      const lvl = Math.max(0, intOf(mon.lvl));
      const qLen = Array.isArray(entry && entry.queue) ? Math.min(RANCH.queueMax, entry.queue.length) : 0;
      all.push({ pid, i, out: [pid, sp, lvl, qLen] });
    }
  }
  if (all.length === 0) return undefined;
  all.sort((a, b) => cmpId(a.pid, b.pid) || a.i - b.i);
  const b = all.slice(0, RANCH.rowCap).map(e => e.out);
  if (b.length === 0) return undefined;
  return { b };
}

export function ranchOf(world, pid) {
  const st = isObj(world) ? STATE.get(world) : null;
  if (!st) return null;
  const row = st.rows.get(keyOf(pid));
  if (!row || !row.box.length) return null;
  const rows = row.box.map(entry => {
    const mon = entry && isObj(entry.mon) ? entry.mon : {};
    const sp = typeof mon.sp === 'string' ? mon.sp : '';
    const lvl = Math.max(0, intOf(mon.lvl));
    const qLen = Array.isArray(entry && entry.queue) ? Math.min(RANCH.queueMax, entry.queue.length) : 0;
    return Object.freeze([sp, lvl, qLen]);
  });
  return Object.freeze(rows);
}

export default { id: 'ranch-handoff', on: true, init, input, snapshot };
