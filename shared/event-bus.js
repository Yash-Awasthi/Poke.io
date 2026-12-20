// Shared priority event bus and event catalogue for running worlds.
//
// Contract (frozen by P1-F1):
// - One ordered, deterministic bus per world, stored in a module WeakMap. Nothing is ever
//   written onto the world object, so snapshots, replays and hashes are unchanged.
// - Listeners register with a numeric priority (lower runs first) and a registration
//   sequence number (ties break by registration order). `once` listeners are removed
//   before they run.
// - A listener receives `(payload, world)` and may:
//     * return `false` to veto: the chain stops and the result is `{ vetoed: true }`;
//     * return any other non-undefined value (except `true`) to relay a replacement
//       payload to later listeners and to the result;
//     * return `undefined` or `true` to continue with the current payload unchanged.
//   Listeners must not mutate the payload in place; relay returns a replacement.
// - A throwing listener is removed and skipped; the chain continues and emit never throws.
// - Re-entrant emits are allowed: a nested emit sees the live listener list while the
//   outer emit keeps iterating its snapshot.
// - With zero listeners every call is a strict no-op: no allocations beyond the result
//   object, no sorting, no world writes, no fx pushes, no RNG draws. Unknown event names
//   and non-object worlds are likewise no-ops.
// - This module never touches `world.rand`, `Math.random`, clocks, timers, the DOM or
//   `world.fx`; it neither imports `shared/world/**` nor `shared/features/**`.
//
// Event catalogue (order follows EVENT_NAMES):
//   dmg       direct  combat-hit hit (pre-effect)              relay v, veto
//   ko        direct  combat-reward ko (pre-effect)             veto
//   duelEnd   fx      fx kind 'duelEnd'
//   spawn     direct  combat-cast newRound                      veto
//   catch     fx      fx kind 'catch'
//   trade     fx      fx kind 'trade'
//   bondGain  direct  combat-reward ko (gainBond)               relay v, veto
//   status    direct  combat-hit applyStatus (pre-effect)       relay ail, veto
//   levelUp   fx      fx kind 'lvl'
//   break     fx      fx kind 'break'
//   heal      direct  combat-hit absorb / combat-cast useMove   relay v, veto
//   duelStart fx      fx kind 'duel'
//   siteFound fx      fx kind 'disc'
//
// Each event has exactly one authoritative emitter so it fires once per occurrence.
// `dmg` and `ko` are never mapped from fx kinds; fx-mapped events carry the fx object
// itself as their payload.

/** Priority presets for listener ordering (ascending: lower runs earlier). */
export const PRIORITY = Object.freeze({
  first: -100,
  early: -10,
  normal: 0,
  late: 10,
  last: 100,
});

/** Canonical event names in catalogue order. */
export const EVENT_NAMES = Object.freeze(['dmg', 'ko', 'duelEnd', 'spawn', 'catch', 'trade', 'bondGain', 'status', 'levelUp', 'break', 'heal', 'duelStart', 'siteFound']);

function makeEntry(name, source, relay, veto, order, fields) {
  return Object.freeze({
    name,
    source,
    relay,
    veto,
    order,
    fields: Object.freeze(fields),
  });
}

/**
 * Frozen catalogue metadata for every event name: source (`direct` or `fx`), relay and
 * veto capabilities, catalogue order and payload field list. Fx-mapped events carry the
 * fx object itself as payload, so their `fields` list is empty.
 */
export const CATALOGUE = Object.freeze({
  dmg: makeEntry('dmg', 'direct', true, true, 0, ['a', 'q', 'v', 'e', 'c']),
  ko: makeEntry('ko', 'direct', false, true, 1, ['id', 'by', 'wild', 'boss', 'sp']),
  duelEnd: makeEntry('duelEnd', 'fx', false, false, 2, []),
  spawn: makeEntry('spawn', 'direct', false, true, 3, ['id', 'round', 'bot']),
  catch: makeEntry('catch', 'fx', false, false, 4, []),
  trade: makeEntry('trade', 'fx', false, false, 5, []),
  bondGain: makeEntry('bondGain', 'direct', true, true, 6, ['id', 'v', 'by', 'reason']),
  status: makeEntry('status', 'direct', true, true, 7, ['id', 'ail', 'by']),
  levelUp: makeEntry('levelUp', 'fx', false, false, 8, []),
  break: makeEntry('break', 'fx', false, false, 9, []),
  heal: makeEntry('heal', 'direct', true, true, 10, ['id', 'v', 'by', 'kind']),
  duelStart: makeEntry('duelStart', 'fx', false, false, 11, []),
  siteFound: makeEntry('siteFound', 'fx', false, false, 12, []),
});

/**
 * Mapping from fx kind to catalogue event name for fx-sourced events. Never maps `dmg`
 * or `ko` (those belong to the direct combat seams and must not double-fire).
 */
export const FX_EVENTS = Object.freeze({
  duel: 'duelStart',
  duelEnd: 'duelEnd',
  catch: 'catch',
  disc: 'siteFound',
  lvl: 'levelUp',
  break: 'break',
  trade: 'trade',
});

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * True when `name` is one of the 13 catalogued event names (own-key check, so
 * `__proto__`, `constructor` and `prototype` are rejected).
 *
 * @param {unknown} name
 * @returns {boolean}
 */
export function isEventName(name) {
  return typeof name === 'string' && hasOwn(CATALOGUE, name);
}

/**
 * Map an fx entry to its catalogue event and payload. Returns `null` without allocating
 * when `fx` is not an object or its `k` is not a mapped fx kind. Mapped events use the
 * fx object itself as payload.
 *
 * @param {any} fx
 * @returns {{ name: string, payload: object } | null}
 */
export function eventFromFx(fx) {
  if (!fx || typeof fx !== 'object') return null;
  const k = fx.k;
  if (typeof k !== 'string' || !hasOwn(FX_EVENTS, k)) return null;
  return { name: FX_EVENTS[k], payload: fx };
}

// Per-world bus records: { seq, byName: Map<name, entry[]> }. WeakMap keeps them off the
// world object and out of snapshots.
const BUSES = new WeakMap();

function isWorld(world) {
  return !!world && typeof world === 'object';
}

function bucketOf(bus, name) {
  let list = bus.byName.get(name);
  if (!list) {
    list = [];
    bus.byName.set(name, list);
  }
  return list;
}

function liveList(world, name) {
  if (!isWorld(world) || !isEventName(name)) return null;
  const bus = BUSES.get(world);
  if (!bus) return null;
  const list = bus.byName.get(name);
  return list && list.length > 0 ? list : null;
}

function removeEntry(bus, name, entry) {
  const list = bus.byName.get(name);
  if (!list) return;
  const idx = list.indexOf(entry);
  if (idx !== -1) list.splice(idx, 1);
}

function noopUnsubscribe() {}

/**
 * Return the per-world bus record, creating it lazily in a module WeakMap. The record is
 * never stored on the world and is never enumerable or serialized. Returns `null` for a
 * non-object world.
 *
 * @param {any} world
 * @returns {{ seq: number, byName: Map<string, object[]> } | null}
 */
export function busOf(world) {
  if (!isWorld(world)) return null;
  let bus = BUSES.get(world);
  if (!bus) {
    bus = { seq: 0, byName: new Map() };
    BUSES.set(world, bus);
  }
  return bus;
}

/**
 * Register a listener for a catalogued event on one world. Unknown names, non-object
 * worlds and non-function listeners register nothing and return a no-op unsubscribe.
 *
 * @param {object} world
 * @param {string} name
 * @param {(payload: any, world: object) => any} fn
 * @param {{ priority?: number, once?: boolean }} [opts]
 * @returns {() => void} idempotent unsubscribe removing exactly this registration
 */
export function busOn(world, name, fn, opts = {}) {
  if (!isWorld(world) || !isEventName(name) || typeof fn !== 'function') {
    return noopUnsubscribe;
  }
  const bus = busOf(world);
  const o = opts && typeof opts === 'object' ? opts : {};
  const priority = typeof o.priority === 'number' && Number.isFinite(o.priority) ? o.priority : 0;
  const once = o.once === true;
  const entry = { fn, priority, once, seq: ++bus.seq };
  const list = bucketOf(bus, name);
  list.push(entry);
  let active = true;
  return function unsubscribe() {
    if (!active) return;
    active = false;
    removeEntry(bus, name, entry);
  };
}

/**
 * Remove every listener registered with `fn` for a catalogued event on one world.
 * Returns `true` when at least one registration was removed.
 *
 * @param {object} world
 * @param {string} name
 * @param {Function} fn
 * @returns {boolean}
 */
export function busOff(world, name, fn) {
  if (!isWorld(world) || !isEventName(name) || typeof fn !== 'function') return false;
  const bus = BUSES.get(world);
  if (!bus) return false;
  const list = bus.byName.get(name);
  if (!list || list.length === 0) return false;
  let removed = false;
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i].fn === fn) {
      list.splice(i, 1);
      removed = true;
    }
  }
  return removed;
}

/**
 * Remove every listener for every event on one world.
 *
 * @param {object} world
 * @returns {void}
 */
export function busClear(world) {
  if (!isWorld(world)) return;
  const bus = BUSES.get(world);
  if (!bus) return;
  for (const list of bus.byName.values()) list.length = 0;
  bus.byName.clear();
}

/**
 * True when the world has at least one registered listener for the catalogued event.
 *
 * @param {object} world
 * @param {string} name
 * @returns {boolean}
 */
export function busHas(world, name) {
  const list = liveList(world, name);
  return !!(list && list.length > 0);
}

/**
 * Number of listeners registered for the catalogued event on one world (0 when none or
 * when the world/name is invalid).
 *
 * @param {object} world
 * @param {string} name
 * @returns {number}
 */
export function busListenerCount(world, name) {
  if (!isWorld(world) || !isEventName(name)) return 0;
  const bus = BUSES.get(world);
  if (!bus) return 0;
  const list = bus.byName.get(name);
  return list ? list.length : 0;
}

/**
 * Emit a catalogued event on one world. With zero listeners, an unknown name or a
 * non-object world this returns `{ name, vetoed: false, payload }` without side effects.
 * Otherwise listeners run from a snapshot ordered by priority then registration sequence:
 * `false` vetoes and stops the chain; other non-undefined, non-`true` returns relay a new
 * payload; throwing listeners are removed and skipped. Re-entrant emits are supported.
 *
 * @param {object} world
 * @param {string} name
 * @param {any} payload
 * @returns {{ name: string, vetoed: boolean, payload: any }}
 */
export function busEmit(world, name, payload) {
  const list = liveList(world, name);
  if (!list) return { name, vetoed: false, payload };
  const bus = BUSES.get(world);
  const snapshot = list.slice();
  snapshot.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
  let current = payload;
  for (let i = 0; i < snapshot.length; i++) {
    const entry = snapshot[i];
    if (entry.once) removeEntry(bus, name, entry);
    let result;
    try {
      result = entry.fn(current, world);
    } catch {
      removeEntry(bus, name, entry);
      continue;
    }
    if (result === false) return { name, vetoed: true, payload: current };
    if (result !== undefined && result !== true) current = result;
  }
  return { name, vetoed: false, payload: current };
}

/**
 * Map an fx entry through `eventFromFx` and emit it. Returns the `busEmit` result, or
 * `null` when the fx kind is not a mapped catalogue event (no listener work is done).
 *
 * @param {object} world
 * @param {any} fx
 * @returns {{ name: string, vetoed: boolean, payload: any } | null}
 */
export function busEmitFx(world, fx) {
  const ev = eventFromFx(fx);
  if (!ev) return null;
  return busEmit(world, ev.name, ev.payload);
}
