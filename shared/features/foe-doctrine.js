// Shared feature (id 'foe-doctrine'): data-driven wanderer doctrines for bots, NPC trainers and wild bosses.
// Assigns each eligible living foe one of four deterministic doctrines from world.seed and entity id.
// The ai-behave seam reads world.opts.foeDoctrine (true = scaled, false = baseline numbers and draws).
// State lives in a per-world WeakMap; no main RNG, clocks, DOM or network.

import { DOCTRINE_ORDER, DOCTRINES, DOCTRINE_DEFAULT, doctrineFor, pickDoctrine } from '../aiProfiles.js';

export const ID = 'foe-doctrine';
export const DOC = Object.freeze({ rowCap: 8, on: true });
export const TXT_MAX = 64;
const STATES = new WeakMap();

const TXT = Object.freeze({
  on: 'Foe doctrines on: wanderers follow their doctrine.',
  off: 'Foe doctrines off: baseline AI restored.',
});

function isObject(v) {
  return v !== null && (typeof v === 'object' || typeof v === 'function');
}

function optsOn(world) {
  return !(isObject(world) && isObject(world.opts) && world.opts.foeDoctrine === false);
}

function stateOf(world) {
  if (!isObject(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { on: DOC.on && optsOn(world), rows: new Map() };
    STATES.set(world, st);
  }
  return st;
}

function normId(id) {
  if (typeof id === 'number') return Number.isFinite(id) ? id | 0 : null;
  if (typeof id === 'string' && id.trim() !== '' && Number.isFinite(Number(id))) return Number(id) | 0;
  return null;
}

function isFoe(q) {
  if (!isObject(q) || q.id == null) return false;
  if (q.dead) return false;
  if (typeof q.hp === 'number' && !(q.hp > 0)) return false;
  if (q.wild) return !!q.boss;
  return !!q.bot || !!q.npc;
}

function cmpId(a, b) {
  const na = Number(a),
    nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
  const sa = String(a),
    sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function liveHuman(world, p) {
  if (!isObject(p) || p.id == null) return null;
  const map = world.players;
  if (!isObject(map) || typeof map.get !== 'function') return null;
  const me = map.get(p.id);
  if (!me || typeof me !== 'object') return null;
  if (me.bot || me.wild || me.boss || me.npc) return null;
  if (me.dead) return null;
  if (typeof me.hp === 'number' && !(me.hp > 0)) return null;
  return me;
}

function say(world, me, text) {
  const fx = world.fx;
  if (!fx || typeof fx.push !== 'function') return;
  const s = String(text);
  fx.push({ k: 'txt', id: me.id, s: s.length > TXT_MAX ? s.slice(0, TXT_MAX) : s });
}

function docCopy(id) {
  const base = doctrineFor(id);
  return Object.freeze({ ...base });
}

export function init(world) {
  if (!isObject(world)) return;
  if (!isObject(world.opts)) world.opts = {};
  if (world.opts.foeDoctrine === undefined) world.opts.foeDoctrine = true;
  STATES.set(world, { on: DOC.on && world.opts.foeDoctrine !== false, rows: new Map() });
}

export function playerTick(world, p) {
  if (!isObject(world)) return;
  const st = stateOf(world);
  if (!st || !st.on) return;
  if (!isFoe(p)) return;
  if (st.rows.has(p.id)) return;
  st.rows.set(p.id, { doc: pickDoctrine(world.seed, p.id), at: Number.isFinite(world.time) ? world.time : 0 });
}

export function input(world, p, msg) {
  if (!isObject(world) || !isObject(msg)) return;
  if (msg.f != null && msg.f !== ID) return;
  const op = msg.op;
  if (op !== 'on' && op !== 'off') return;
  const me = liveHuman(world, p);
  if (!me) return;
  const st = stateOf(world);
  if (!st) return;
  if (!isObject(world.opts)) world.opts = {};
  const on = op === 'on';
  st.on = on;
  world.opts.foeDoctrine = on;
  say(world, me, on ? TXT.on : TXT.off);
}

export function snapshot(world, p) {
  if (!isObject(world)) return undefined;
  const st = STATES.get(world);
  const on = st ? st.on : optsOn(world);
  const rows = st ? st.rows : null;
  if (!on && (!rows || rows.size === 0)) return undefined;
  const out = {};
  if (rows && rows.size > 0) {
    const ids = [...rows.keys()].sort(cmpId).slice(0, DOC.rowCap);
    for (const id of ids) {
      const r = rows.get(id);
      const doc = DOCTRINES[r.doc] || DOCTRINES[DOCTRINE_DEFAULT];
      out[String(id)] = [DOCTRINE_ORDER.indexOf(doc.id), Math.round(doc.engage * 100), Math.round(doc.commit * 100)];
    }
  }
  return { on: on ? 1 : 0, p: out };
}

export function doctrineOf(world, id) {
  if (!isObject(world) || id == null) return null;
  const n = normId(id);
  if (n === null) return null;
  const st = STATES.get(world);
  const on = st ? st.on : optsOn(world);
  if (!on) return null;
  if (st) {
    const row = st.rows.get(id) ?? st.rows.get(n);
    if (row) return docCopy(row.doc);
  }
  const seed = world.seed;
  return docCopy(pickDoctrine(seed, n));
}

export default { id: ID, on: true, init, playerTick, input, snapshot, doctrineOf };
