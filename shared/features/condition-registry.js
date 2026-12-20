// Condition registry feature (#21): wires the named condition lifecycle table
// into a world and its event bus. Default behaviour is a strict no-op: with no
// active condition no snapshot fragment is emitted and no RNG or clock is used.
import { BUILTIN_CONDITIONS, conditionOrder, createConditionSet, defineCondition, registerCondition } from '../conditions.js';
import { busOn, PRIORITY } from '../event-bus.js';
import { WorldConditions } from '../world/conditions.js';

export const MAX_DEFS = 32;
export const MAX_ROWS = 8;
export const DUR_MIN = 0.5;
export const DUR_MAX = 30;
const TXT_UNKNOWN = 'Condition: unknown';
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

// Borrow the mixin methods for the pre-glue fallback: when shared/sim.js has not
// yet composed WorldConditions, init installs non-enumerable own wrappers that
// delegate to the same per-world ConditionSet.
const MIXIN = WorldConditions(class {}).prototype;
const METHOD_NAMES = [
  'ensureConditionSet',
  'addCondition',
  'removeCondition',
  'hasCondition',
  'getCondition',
  'listConditions',
  'tickConditions',
  'modifyStatByConditions',
  'conditionState',
  'restoreConditions',
];

// Per-world feature state { table, set, unsubs }; never exposed on world.
const STATES = new WeakMap();

function liveState(world) {
  return world && typeof world === 'object' ? STATES.get(world) || null : null;
}

function setOf(world) {
  if (!world || typeof world !== 'object') return null;
  const direct = world.conditionSet;
  if (direct && typeof direct.add === 'function') return direct;
  const st = liveState(world);
  return st && st.set && typeof st.set.add === 'function' ? st.set : null;
}

function tableOf(world) {
  const st = liveState(world);
  return st ? st.table : BUILTIN_CONDITIONS;
}

function targetId(value) {
  if (value && typeof value === 'object') {
    const id = value.id;
    if (typeof id === 'number' && Number.isFinite(id)) return id;
    if (typeof id === 'string' && id.length > 0) return id;
    return null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.length > 0) return value;
  return null;
}

function cloneJson(value) {
  if (value === null || value === undefined) return null;
  try {
    const text = JSON.stringify(value);
    return text === undefined ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

function copyInstance(instance) {
  const copy = {
    id: instance.id,
    target: instance.target,
    source: cloneJson(instance.source ?? null),
    elapsed: instance.elapsed,
    remaining: instance.remaining,
    stacks: instance.stacks,
    data: cloneJson(instance.data ?? null),
    tickOrder: instance.tickOrder,
  };
  if (instance.linked === true) copy.linked = true;
  return copy;
}

function pushTxt(world, id, s) {
  if (world && Array.isArray(world.fx)) world.fx.push({ k: 'txt', id, s });
}

function buildTable(world) {
  let table = BUILTIN_CONDITIONS;
  const custom = world && world.opts && world.opts.conditions;
  let raw = [];
  if (Array.isArray(custom)) raw = custom;
  else if (custom && typeof custom === 'object') {
    raw = typeof custom.id === 'string' ? [custom] : Object.values(custom);
  }
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const count = Object.keys(table).length;
    const def = /** @type {any} */ (defineCondition(item));
    if (!def || def.ok === false) continue;
    if (!hasOwn(table, def.id) && count >= MAX_DEFS) continue;
    if (hasOwn(table, def.id) && count > MAX_DEFS) continue;
    const next = registerCondition(table, def);
    if (next && next.ok !== false && typeof next === 'object') table = next;
  }
  return table;
}

function installOwnMethods(world) {
  for (const name of METHOD_NAMES) {
    if (typeof world[name] === 'function') continue;
    const fn = MIXIN[name];
    if (typeof fn !== 'function') continue;
    Object.defineProperty(world, name, {
      value: function (...args) {
        return fn.apply(world, args);
      },
      enumerable: false,
      writable: true,
      configurable: true,
    });
  }
}

function safeList(world, id) {
  if (typeof world.listConditions === 'function') {
    try {
      const items = world.listConditions(id);
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  }
  const set = setOf(world);
  if (!set) return [];
  try {
    return set.list(id).map(copyInstance).sort(conditionOrder);
  } catch {
    return [];
  }
}

function safeRemove(world, target, id, reason) {
  if (typeof world.removeCondition !== 'function') return false;
  try {
    return !!world.removeCondition(target, id, reason);
  } catch {
    return false;
  }
}

function endAllOn(world, target, reason) {
  for (const item of safeList(world, target)) {
    if (item && typeof item.id === 'string') safeRemove(world, target, item.id, reason);
  }
}

function isVolatileDef(def) {
  if (!def || def.fallback === true) return false;
  const flags = Array.isArray(def.flags) ? def.flags : [];
  return !flags.includes('ailment') && !flags.includes('status');
}

function onDuelEnd(world, payload) {
  if (!payload || typeof payload !== 'object') return;
  let id = targetId(payload.id);
  if (id === null) id = targetId(payload.by);
  if (id !== null) endAllOn(world, id, 'duelEnd');
}

function onKo(world, payload) {
  if (!payload || typeof payload !== 'object') return;
  const id = targetId(payload.id);
  if (id !== null) endAllOn(world, id, 'ko');
}

function onDuelStart(world, payload) {
  if (!payload || typeof payload !== 'object') return;
  const ids = [];
  for (const value of [payload.a, payload.id, payload.by, payload.to, payload.other, payload.w, payload.b]) {
    const id = targetId(value);
    if (id !== null && !ids.includes(id)) ids.push(id);
  }
  if (ids.length === 0) return;
  const table = tableOf(world);
  for (const id of ids) {
    for (const item of safeList(world, id)) {
      if (!item || typeof item.id !== 'string') continue;
      const def = hasOwn(table, item.id) ? table[item.id] : null;
      if (!isVolatileDef(def)) continue;
      safeRemove(world, id, item.id, 'duelStart');
    }
  }
}

export function init(world) {
  if (!world || typeof world !== 'object') return null;
  const prev = liveState(world);
  if (prev) return prev.table;
  const table = buildTable(world);
  let set;
  if (typeof world.ensureConditionSet === 'function') {
    set = world.ensureConditionSet(table);
  } else {
    set = MIXIN.ensureConditionSet.call(world, table);
    if (!set || typeof set.add !== 'function') {
      set = createConditionSet({ table });
      Object.defineProperty(world, 'conditionSet', {
        value: set,
        enumerable: false,
        writable: true,
        configurable: true,
      });
    }
  }
  const st = { table, set, unsubs: [] };
  STATES.set(world, st);
  if (typeof world.addCondition !== 'function') installOwnMethods(world);
  st.unsubs.push(
    busOn(world, 'duelEnd', payload => onDuelEnd(world, payload), { priority: PRIORITY.normal }),
    busOn(world, 'ko', payload => onKo(world, payload), { priority: PRIORITY.normal }),
    busOn(world, 'duelStart', payload => onDuelStart(world, payload), { priority: PRIORITY.normal }),
  );
  return table;
}

export function tick(world, dt) {
  const set = setOf(world);
  if (!set || typeof set.list !== 'function') return 0;
  try {
    if (set.list().length === 0) return 0;
    if (typeof world.tickConditions !== 'function') return 0;
    return world.tickConditions(dt) || 0;
  } catch {
    return 0;
  }
}

export function input(world, p, msg) {
  if (!world || !p || typeof p !== 'object' || !msg || typeof msg !== 'object') return;
  if (msg.f !== undefined && msg.f !== 'condition-registry') return;
  const pid = p.id;
  const table = tableOf(world);
  const op = msg.op;
  if (op === 'apply') {
    const id = typeof msg.id === 'string' && hasOwn(table, msg.id) ? msg.id : null;
    const def = id ? table[id] : null;
    if (!def || def.fallback === true) {
      pushTxt(world, pid, TXT_UNKNOWN);
      return;
    }
    if (msg.target !== undefined && msg.target !== null && msg.target !== pid) {
      pushTxt(world, pid, TXT_UNKNOWN);
      return;
    }
    let duration;
    if (msg.dur !== undefined && msg.dur !== null) {
      if (typeof msg.dur !== 'number' || !Number.isFinite(msg.dur)) {
        pushTxt(world, pid, TXT_UNKNOWN);
        return;
      }
      duration = Math.min(DUR_MAX, Math.max(DUR_MIN, msg.dur));
    }
    if (typeof world.addCondition !== 'function') {
      pushTxt(world, pid, TXT_UNKNOWN);
      return;
    }
    const opts = { source: pid };
    if (duration !== undefined) opts.duration = duration;
    const res = world.addCondition(p, id, opts);
    if (res && res.ok) pushTxt(world, pid, `Condition: ${id} started`);
    else pushTxt(world, pid, TXT_UNKNOWN);
    return;
  }
  if (op === 'clear') {
    if (msg.id !== undefined && msg.id !== null && msg.id !== '') {
      const id = typeof msg.id === 'string' && hasOwn(table, msg.id) ? msg.id : null;
      const def = id ? table[id] : null;
      if (!def || def.fallback === true) {
        pushTxt(world, pid, TXT_UNKNOWN);
        return;
      }
      if (safeRemove(world, p, id, 'cleared')) pushTxt(world, pid, `Condition: ${id} cleared`);
      return;
    }
    for (const item of activeConditions(world, p)) {
      if (safeRemove(world, p, item.id, 'cleared')) pushTxt(world, pid, `Condition: ${item.id} cleared`);
    }
    return;
  }
  pushTxt(world, pid, TXT_UNKNOWN);
}

export function activeConditions(world, p) {
  const set = setOf(world);
  if (!set) return [];
  const id = targetId(p && typeof p === 'object' ? p.id : p);
  if (id === null) return [];
  let items;
  try {
    items = set.list(id);
  } catch {
    return [];
  }
  return items.map(copyInstance).sort(conditionOrder);
}

function roundedRemaining(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value * 10) / 10;
  return rounded === 0 ? 0 : rounded;
}

function compactSource(source) {
  if (typeof source === 'number' && Number.isFinite(source)) return source;
  if (typeof source === 'string') return source.slice(0, 24);
  return null;
}

export function snapshot(world, p) {
  const active = activeConditions(world, p);
  const debug = !!(world && world.opts && world.opts.conditionsDebug === true);
  if (active.length === 0 && !debug) return undefined;
  const rows = active
    .slice(0, MAX_ROWS)
    .map(item => [String(item.id).slice(0, 48), roundedRemaining(item.remaining), Number.isInteger(item.stacks) && item.stacks >= 1 ? item.stacks : 1, compactSource(item.source)]);
  return { rows, n: active.length };
}

export function registryOf(world) {
  const table = tableOf(world);
  const tableIds = Object.keys(table).sort();
  const set = setOf(world);
  let active = 0;
  if (set && typeof set.list === 'function') {
    try {
      active = set.list().length;
    } catch {
      active = 0;
    }
  }
  return { tableIds, active };
}

export function conditionLines(world, p) {
  return activeConditions(world, p)
    .slice(0, MAX_ROWS)
    .map(item => {
      const remaining = roundedRemaining(item.remaining);
      const left = remaining === null ? 'active' : `${remaining}s`;
      const stacks = Number.isInteger(item.stacks) && item.stacks > 1 ? ` x${item.stacks}` : '';
      return `${item.id} ${left}${stacks}`;
    });
}

export default { id: 'condition-registry', on: true, init, tick, input, snapshot };
