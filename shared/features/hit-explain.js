// P2-A-2a hit-explain: shared Why-This-Hit trace store and frozen read API.
// Consumes the P1-F1 `dmg` bus event only: never mutates the payload, never returns a
// relay/veto value, never touches world.rand/world.fx/Date and never writes an own key
// onto the world. Per-world state lives in this module's WeakMap and is reset by init.
import { busOn, PRIORITY } from '../event-bus.js';

/** Frozen trace schema version for downstream consumers (P3-A odds card). */
export const TRACE_VERSION = 1;

const MAX_ROWS = 12;
const MAX_HUMANS = 6;
const MAX_LABEL = 64;
const SNAP_LABEL = 12;

// Per-world record: { byTarget: Map<key, trace>, byAttacker: Map<key, trace>, off }.
const STATE = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isId(v) {
  return (typeof v === 'string' && v.length > 0) || (typeof v === 'number' && Number.isFinite(v));
}

function round4(v) {
  const r = Math.round(v * 1e4) / 1e4;
  return r === 0 ? 0 : r;
}

function keyOf(id) {
  return String(id);
}

function livingHuman(p) {
  return isObj(p) && !p.wild && !p.npc && !p.bot && !p.dead && p.id != null;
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

// Copies payload rows into frozen [label, number] pairs in payload order.
function copyRows(raw) {
  const rows = [];
  for (let i = 0; i < raw.length && rows.length < MAX_ROWS; i++) {
    const item = raw[i];
    if (!Array.isArray(item) || item.length < 2) continue;
    const label = item[0];
    const val = item[1];
    if (typeof label !== 'string' || label.length === 0) continue;
    if (typeof val !== 'number' || !Number.isFinite(val)) continue;
    rows.push(Object.freeze([label.slice(0, MAX_LABEL), round4(val)]));
  }
  return Object.freeze(rows);
}

function buildTrace(payload, world) {
  if (!isObj(payload)) return null;
  const tr = payload.tr;
  if (!Array.isArray(tr) || tr.length === 0) return null;
  const { a, q, v, e } = payload;
  if (!isId(a) || !isId(q)) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return null;
  if (typeof e !== 'number' || !Number.isFinite(e)) return null;
  const rows = copyRows(tr);
  if (rows.length === 0) return null;
  const c = payload.c ? 1 : 0;
  const at = isObj(world) && typeof world.time === 'number' && Number.isFinite(world.time) ? world.time : 0;
  return Object.freeze({ v: round4(v), e: round4(e), c, a, q, at, rows });
}

function handlerFor(world) {
  // Late listener: reads the current (possibly relayed) payload without mutating it and
  // returns undefined so the bus chain continues unchanged.
  return function onDmg(payload) {
    const rec = STATE.get(world);
    if (!rec) return undefined;
    const trace = buildTrace(payload, world);
    if (!trace) return undefined;
    rec.byTarget.set(keyOf(trace.q), trace);
    rec.byAttacker.set(keyOf(trace.a), trace);
    return undefined;
  };
}

/** Register the late `dmg` listener and clear any previous traces for this world. */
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
  const rec = { byTarget: new Map(), byAttacker: new Map(), off: null };
  STATE.set(world, rec);
  rec.off = busOn(world, 'dmg', handlerFor(world), { priority: PRIORITY.late });
}

/**
 * Frozen trace API for one target id: returns a fresh frozen copy of the last landed
 * hit's trace, or null when the world/id is invalid or no trace exists.
 *
 * @param {object} world
 * @param {string|number} id target id
 * @returns {Readonly<{ v: number, e: number, c: 0|1, a: string|number, q: string|number, at: number, rows: ReadonlyArray<ReadonlyArray<string|number>> }> | null}
 */
export function traceFor(world, id) {
  if (!isObj(world) || !isId(id)) return null;
  const rec = STATE.get(world);
  if (!rec) return null;
  const t = rec.byTarget.get(keyOf(id));
  if (!t) return null;
  const rows = t.rows.map(r => Object.freeze([r[0], r[1]]));
  return Object.freeze({
    v: t.v,
    e: t.e,
    c: t.c,
    a: t.a,
    q: t.q,
    at: t.at,
    rows: Object.freeze(rows),
  });
}

/** Optional alias returning only the ordered rows (frozen copy) or an empty list. */
export function traceRow(world, id) {
  const t = traceFor(world, id);
  return t ? t.rows : [];
}

/**
 * Per-snapshot fragment keyed by living-human attacker id (the viewer reads its own id):
 * `{ p: { [String(id)]: [v, e, c, [[label, value], ...]] } }`. Ordered by numeric id,
 * capped at 6 humans and 12 rows per human; labels are clipped so the fragment stays
 * under 2 KB. Returns undefined when nothing is stored.
 */
export function snapshot(world, _p) {
  if (!isObj(world) || !isObj(world.players)) return undefined;
  const rec = STATE.get(world);
  if (!rec || rec.byAttacker.size === 0) return undefined;
  const humans = [];
  for (const q of playerList(world)) {
    if (livingHuman(q)) humans.push(q);
  }
  if (humans.length === 0) return undefined;
  humans.sort((x, y) => cmpId(x.id, y.id));
  const out = {};
  let count = 0;
  for (const q of humans) {
    if (count >= MAX_HUMANS) break;
    const key = keyOf(q.id);
    const t = rec.byAttacker.get(key);
    if (!t) continue;
    const rows = [];
    const cap = Math.min(t.rows.length, MAX_ROWS);
    for (let i = 0; i < cap; i++) {
      const r = t.rows[i];
      rows.push([r[0].slice(0, SNAP_LABEL), r[1]]);
    }
    if (rows.length === 0) continue;
    Object.defineProperty(out, key, {
      value: [t.v, t.e, t.c, rows],
      enumerable: true,
      writable: true,
      configurable: true,
    });
    count++;
  }
  return count > 0 ? { p: out } : undefined;
}

export default { id: 'hit-explain', on: true, init, snapshot };
