// Contract DAG feature: one deterministic local contract per player, advanced from existing signals only.
import { CONTRACTS, contractFor, stepDone, topoOrder } from '../contracts.js';

export const EXPIRY = 180;
export const STEPS_MAX = 12;

const STATES = new WeakMap();
const ACC = new WeakMap();
const LOC = new Set(['region', 'town']);

function blank() {
  return {
    cid: null,
    status: 'idle',
    done: new Set(),
    startedAt: 0,
    expiresAt: 0,
    counters: { ko: 0, catch: 0 },
    claimed: false,
  };
}

function worldMap(world, create) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let m = STATES.get(world);
  if (!m && create) {
    m = new Map();
    STATES.set(world, m);
  }
  return m || null;
}

// Per-world player state; lazily created on first use for a valid player id.
export function stateOf(world, pid) {
  const m = worldMap(world, true);
  if (!m || pid == null) return null;
  let st = m.get(pid);
  if (!st) {
    st = blank();
    m.set(pid, st);
  }
  return st;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function countOf(v) {
  if (v == null) return 0;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.max(0, v) : 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v !== 'object') return 0;
  if (typeof v.size === 'number') return Math.max(0, v.size);
  if (typeof v.length === 'number') return Math.max(0, v.length);
  let n = 0;
  for (const k of Object.keys(v)) if (v[k]) n++;
  return n;
}

function defOf(cid) {
  return CONTRACTS.find(d => d.id === cid) || null;
}

function findPlayer(world, pid) {
  try {
    const list = world?.players ?? world?.ms?.players;
    if (Array.isArray(list)) {
      for (const q of list) if (q && q.id === pid) return q;
      return null;
    }
    if (list && typeof list.get === 'function') return list.get(pid) || null;
    if (list && typeof list === 'object') return list[pid] || null;
  } catch {}
  return null;
}

function resolvePlayer(world, p) {
  if (!p || typeof p !== 'object' || p.id == null) return null;
  return findPlayer(world, p.id) || p;
}

function signalsFor(p, st) {
  const q = p && typeof p === 'object' ? p : {};
  const ko = num(st?.counters?.ko);
  const katch = num(st?.counters?.catch);
  return {
    region: num(q.region),
    town: num(q.town),
    disc: countOf(q.disc),
    site: Math.max(countOf(q.sites), countOf(q.disc)),
    relic: countOf(q.relics),
    relicTotal: countOf(q.relicTotal),
    ko: Math.max(0, Math.floor(ko)),
    catch: Math.max(0, Math.floor(katch)),
  };
}

function goalOf(step) {
  if (LOC.has(step.kind)) return 1;
  return Math.max(1, Math.floor(num(step.need) || 1), Math.floor(num(step.target)));
}

function pushTxt(world, p, text) {
  try {
    if (Array.isArray(world?.txt)) {
      world.txt.push(text);
      return;
    }
    if (typeof world?.pushTxt === 'function') {
      world.pushTxt(text);
      return;
    }
    if (typeof world?.pushText === 'function') {
      world.pushText(text);
      return;
    }
    if (Array.isArray(p?.txt)) p.txt.push(text);
  } catch {}
}

function evaluate(world, pid, st) {
  const def = defOf(st.cid);
  if (!def) return;
  const order = topoOrder(def);
  if (!order) return;
  const p = findPlayer(world, pid);
  const sig = signalsFor(p, st);
  const byId = new Map(def.steps.map(s => [s.id, s]));
  for (const sid of order) {
    if (st.done.has(sid)) continue;
    const step = byId.get(sid);
    if (!step) continue;
    const after = Array.isArray(step.after) ? step.after : [];
    let ready = true;
    for (const a of after) {
      if (!st.done.has(a)) {
        ready = false;
        break;
      }
    }
    if (!ready) continue;
    if (stepDone(def, step, sig)) st.done.add(sid);
  }
  let complete = true;
  for (const s of def.steps) {
    if (!s.optional && !st.done.has(s.id)) {
      complete = false;
      break;
    }
  }
  if (complete) st.status = 'done';
}

function init(world) {
  worldMap(world, true);
}

function tick(world, dt) {
  const m = worldMap(world, false);
  if (!m || m.size === 0) return;
  const now = num(world?.time);
  const d = Number(dt);
  let due = true;
  if (Number.isFinite(d) && d > 0) {
    const acc = (ACC.get(world) || 0) + d;
    due = acc >= 0.25;
    ACC.set(world, due ? 0 : acc);
  }
  for (const [pid, st] of m) {
    if (st.status !== 'active') continue;
    if (now >= st.expiresAt) {
      st.status = 'expired';
      continue;
    }
    if (!due) continue;
    evaluate(world, pid, st);
  }
}

function input(world, p, msg) {
  try {
    if (!msg || typeof msg !== 'object') return;
    const op = msg.op;
    if (op !== 'accept' && op !== 'abandon' && op !== 'claim') return;
    const real = resolvePlayer(world, p);
    if (!real || real.id == null) return;
    const st = stateOf(world, real.id);
    if (!st) return;
    if (op === 'accept') {
      const def = contractFor(world?.seed ?? 0, real.region ?? 0, msg.idx ?? 0);
      st.cid = def.id;
      st.status = 'active';
      st.startedAt = num(world?.time);
      st.expiresAt = st.startedAt + EXPIRY;
      st.done = new Set();
      st.counters = { ko: 0, catch: 0 };
      st.claimed = false;
      pushTxt(world, real, 'Contract accepted: ' + def.title);
      return;
    }
    if (op === 'abandon') {
      st.cid = null;
      st.status = 'idle';
      st.done = new Set();
      st.startedAt = 0;
      st.expiresAt = 0;
      st.counters = { ko: 0, catch: 0 };
      st.claimed = false;
      return;
    }
    // claim: requires a completed or completable active contract; pays once.
    if (st.claimed) return;
    if (st.status !== 'done' && st.status !== 'active') return;
    const def = defOf(st.cid);
    if (!def) return;
    for (const s of def.steps) if (!s.optional && !st.done.has(s.id)) return;
    st.status = 'done';
    if (typeof world?.gain === 'function' && typeof world?.lvlChunk === 'function') {
      world.gain(real, world.lvlChunk(real));
    }
    if (typeof world?.gainBond === 'function') world.gainBond(real, 1);
    st.claimed = true;
    pushTxt(world, real, 'Contract complete: ' + def.title);
  } catch {}
}

function onEvent(world, ev) {
  try {
    if (!ev || typeof ev !== 'object') return;
    let pid;
    if (ev.k === 'ko') pid = ev.by;
    else if (ev.k === 'catch') pid = ev.id;
    else return;
    const m = worldMap(world, false);
    const st = m && m.get(pid);
    if (!st || st.status !== 'active') return;
    if (ev.k === 'ko') st.counters.ko = num(st.counters.ko) + 1;
    else st.counters.catch = num(st.counters.catch) + 1;
  } catch {}
}

function snapshot(world, p) {
  try {
    if (!p || typeof p !== 'object' || p.id == null) return undefined;
    const m = worldMap(world, false);
    const st = m && m.get(p.id);
    if (!st || st.status === 'idle' || !st.cid) return undefined;
    const def = defOf(st.cid);
    if (!def) return undefined;
    const code = st.status === 'active' ? 1 : st.status === 'done' ? 2 : st.status === 'expired' ? 3 : 0;
    const now = num(world?.time);
    const left = st.status === 'active' ? Math.max(0, Math.ceil(st.expiresAt - now)) : 0;
    const sig = signalsFor(findPlayer(world, p.id) || p, st);
    const order = topoOrder(def) || def.steps.map(s => s.id);
    const byId = new Map(def.steps.map(s => [s.id, s]));
    const rows = [];
    for (const sid of order) {
      if (rows.length >= STEPS_MAX) break;
      const step = byId.get(sid);
      if (!step) continue;
      const need = goalOf(step);
      let cur;
      if (LOC.has(step.kind)) cur = sig[step.kind] != null && num(sig[step.kind]) === num(step.target) ? 1 : 0;
      else cur = Math.min(need, Math.max(0, Math.floor(num(sig[step.kind]))));
      rows.push([sid, st.done.has(sid) ? 1 : 0, step.optional ? 0 : 1, step.optional ? 1 : 0, cur, need]);
    }
    return { id: st.cid, st: code, left, rows };
  } catch {
    return undefined;
  }
}

export default { id: 'contract-dag', on: true, init, tick, input, onEvent, snapshot };
