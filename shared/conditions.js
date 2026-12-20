// Named condition lifecycle registry: immutable definitions plus a deterministic,
// serializable active-condition set. Pure module: no RNG, clock or world coupling.

export const CONDITION_VERSION = 1;

export const HOOK_NAMES = Object.freeze(['onStart', 'onRestart', 'onTick', 'onEnd', 'onModifyStat']);

const STACK_MODES = new Set(['refresh', 'replace', 'stack']);
const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function makeProblem(code, field, message, strict = false) {
  const problem = Object.freeze({ ok: false, code, field, message });
  if (strict) {
    const error = /** @type {Error & { code: string, field: string }} */ (new Error(`${code}: ${message}`));
    error.code = code;
    error.field = field;
    throw error;
  }
  return problem;
}

function cloneJson(value) {
  if (value === null) return null;
  const type = typeof value;
  if (type === 'string' || type === 'boolean') return value;
  if (type === 'number') return Number.isFinite(value) ? value : null;
  if (type === 'bigint') return String(value);
  if (type !== 'object') return null;
  try {
    const text = JSON.stringify(value);
    return text === undefined ? null : JSON.parse(text);
  } catch {
    return null;
  }
}

function parseDuration(value) {
  if (value === undefined || value === null || value === 0) return { ok: true, duration: null };
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return { ok: true, duration: value };
  }
  return { ok: false };
}

export function defineCondition(def, opts = {}, maybeOpts) {
  if (typeof def === 'string') {
    const body = isObject(opts) ? opts : {};
    return defineCondition({ ...body, id: def }, maybeOpts === undefined ? {} : maybeOpts);
  }
  const strict = opts === true || (isObject(opts) && opts.strict === true);
  if (!isObject(def)) {
    return makeProblem('CONDITION_INVALID', 'definition', 'definition must be an object', strict);
  }
  if (typeof def.id !== 'string' || def.id.trim().length === 0) {
    return makeProblem('CONDITION_ID', 'id', 'condition id must be a non-empty string', strict);
  }
  const id = def.id.trim();
  if (def.name !== undefined && typeof def.name !== 'string') {
    return makeProblem('CONDITION_NAME', 'name', 'name must be a string', strict);
  }
  const parsedDuration = parseDuration(def.duration);
  if (!parsedDuration.ok) {
    return makeProblem('CONDITION_DURATION', 'duration', 'duration must be null, 0, or a finite number > 0', strict);
  }
  for (const hook of HOOK_NAMES) {
    const value = def[hook];
    if (value !== undefined && value !== null && typeof value !== 'function') {
      return makeProblem('CONDITION_HOOK', hook, `${hook} must be a function`, strict);
    }
  }
  /** @type {readonly string[]} */
  let flags = Object.freeze([]);
  if (def.flags !== undefined && def.flags !== null) {
    if (!Array.isArray(def.flags) || def.flags.some(flag => typeof flag !== 'string')) {
      return makeProblem('CONDITION_FLAGS', 'flags', 'flags must be an array of strings', strict);
    }
    flags = Object.freeze(def.flags.slice());
  }
  let linkedId = null;
  if (def.linkedId !== undefined && def.linkedId !== null) {
    if (typeof def.linkedId !== 'string' || def.linkedId.trim().length === 0) {
      return makeProblem('CONDITION_LINKED', 'linkedId', 'linkedId must be a condition id or null', strict);
    }
    linkedId = def.linkedId.trim();
  }
  let tickOrder = 0;
  if (def.tickOrder !== undefined) {
    if (!Number.isInteger(def.tickOrder)) {
      return makeProblem('CONDITION_TICK_ORDER', 'tickOrder', 'tickOrder must be a finite integer', strict);
    }
    tickOrder = def.tickOrder;
  }
  const stack = def.stack === undefined ? 'refresh' : def.stack;
  if (!STACK_MODES.has(stack)) {
    return makeProblem('CONDITION_STACK', 'stack', "stack must be 'refresh', 'replace' or 'stack'", strict);
  }
  let maxStacks = 1;
  if (def.maxStacks !== undefined) {
    if (!Number.isInteger(def.maxStacks) || def.maxStacks < 1) {
      return makeProblem('CONDITION_MAX_STACKS', 'maxStacks', 'maxStacks must be an integer >= 1', strict);
    }
    maxStacks = def.maxStacks;
  }
  if (def.fallback !== undefined && typeof def.fallback !== 'boolean') {
    return makeProblem('CONDITION_FALLBACK', 'fallback', 'fallback must be a boolean', strict);
  }
  const record = {
    id,
    duration: parsedDuration.duration,
    flags,
    linkedId,
    tickOrder,
    stack,
    maxStacks,
  };
  if (def.name !== undefined) record.name = def.name;
  for (const hook of HOOK_NAMES) {
    if (typeof def[hook] === 'function') record[hook] = def[hook];
  }
  if (def.fallback === true) record.fallback = true;
  return Object.freeze(record);
}

function builtin(def) {
  return defineCondition(def, { strict: true });
}

export const BUILTIN_CONDITIONS = Object.freeze({
  burn: builtin({ id: 'burn', name: 'Burn', flags: ['ailment'], fallback: true }),
  poison: builtin({ id: 'poison', name: 'Poison', flags: ['ailment'], fallback: true }),
  paralysis: builtin({ id: 'paralysis', name: 'Paralysis', flags: ['ailment'], fallback: true }),
  freeze: builtin({ id: 'freeze', name: 'Freeze', flags: ['ailment'], fallback: true }),
  sleep: builtin({ id: 'sleep', name: 'Sleep', flags: ['ailment'], fallback: true }),
  tether: builtin({ id: 'tether', name: 'Tether', flags: ['control', 'linked'], linkedId: 'tether' }),
  mark: builtin({ id: 'mark', name: 'Mark', flags: ['mark'] }),
  'zone-aura': builtin({ id: 'zone-aura', name: 'Zone Aura', flags: ['zone', 'aura'] }),
});

export function registerCondition(table, def) {
  if (!isObject(table)) {
    return makeProblem('CONDITION_TABLE', 'table', 'condition table must be an object');
  }
  const defined = /** @type {any} */ (defineCondition(def));
  if (defined.ok === false) return defined;
  const next = {};
  for (const key of Object.keys(table)) {
    Object.defineProperty(next, key, {
      value: table[key],
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  Object.defineProperty(next, defined.id, {
    value: defined,
    enumerable: true,
    configurable: true,
    writable: true,
  });
  return Object.freeze(next);
}

export function getCondition(tableOrId, id) {
  if (typeof tableOrId === 'string' && id === undefined) {
    return hasOwn(BUILTIN_CONDITIONS, tableOrId) ? BUILTIN_CONDITIONS[tableOrId] : null;
  }
  if (!isObject(tableOrId) || typeof id !== 'string') return null;
  return hasOwn(tableOrId, id) ? tableOrId[id] : null;
}

export function conditionOrder(a, b) {
  if (Array.isArray(a)) return a.slice().sort((x, y) => conditionOrder(x, y));
  if (!a || !b) return 0;
  const tick = (a.tickOrder ?? 0) - (b.tickOrder ?? 0);
  if (tick !== 0) return tick < 0 ? -1 : 1;
  const byId = compare(String(a.id), String(b.id));
  if (byId !== 0) return byId;
  if (typeof a.target === 'number' && typeof b.target === 'number') {
    const numeric = a.target - b.target;
    if (numeric !== 0) return numeric < 0 ? -1 : 1;
  }
  const byTarget = compare(String(a.target), String(b.target));
  if (byTarget !== 0) return byTarget;
  return compare(typeof a.target, typeof b.target);
}

export function createConditionSet(options = {}) {
  const opts = isObject(options) ? options : {};
  const table = opts.table === undefined ? BUILTIN_CONDITIONS : opts.table;
  const emit = typeof opts.emit === 'function' ? opts.emit : null;
  const defs = new Map();
  if (isObject(table)) {
    for (const key of Object.keys(table)) {
      const raw = table[key];
      if (!isObject(raw)) continue;
      const candidate = hasOwn(raw, 'id') ? raw : { ...raw, id: key };
      const def = /** @type {any} */ (defineCondition(candidate));
      if (def.ok !== false) defs.set(def.id, def);
    }
  }
  const store = new Map();
  const links = new Map();

  function targetKey(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return `n:${value}`;
    if (typeof value === 'string' && value.length > 0) return `s:${value}`;
    return null;
  }

  function findInstance(targetId, id) {
    const key = targetKey(targetId);
    if (key === null || typeof id !== 'string') return null;
    const bucket = store.get(key);
    return bucket ? (bucket.get(id) ?? null) : null;
  }

  function isActive(instance) {
    const key = targetKey(instance.target);
    const bucket = key === null ? null : store.get(key);
    return !!bucket && bucket.get(instance.id) === instance;
  }

  function detach(instance) {
    const key = targetKey(instance.target);
    if (key === null) return;
    const bucket = store.get(key);
    if (!bucket) return;
    if (bucket.get(instance.id) === instance) bucket.delete(instance.id);
    if (bucket.size === 0) store.delete(key);
  }

  function emitRecord(kind, instance) {
    if (!emit) return;
    try {
      emit({ kind, target: instance.target, id: instance.id });
    } catch {
      // An emit observer cannot break condition lifecycle.
    }
  }

  function invoke(def, hook, args) {
    const fn = def[hook];
    if (typeof fn !== 'function') return { ok: true };
    try {
      fn(...args);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  function endInstance(instance, reason, ctx) {
    const peer = links.get(instance) ?? null;
    const ended = [instance];
    if (peer && peer !== instance && isActive(peer)) ended.push(peer);
    for (const item of ended) {
      links.delete(item);
      detach(item);
    }
    if (peer) links.delete(peer);
    ended.sort(conditionOrder);
    for (const item of ended) {
      const def = defs.get(item.id);
      if (def && typeof def.onEnd === 'function') {
        try {
          def.onEnd(item, reason, ctx);
        } catch {
          // A failing end handler is contained per instance.
        }
      }
      emitRecord('end', item);
    }
    return ended;
  }

  function resolveDuration(def, o) {
    if (!hasOwn(o, 'duration') || o.duration === undefined) return { ok: true, duration: def.duration };
    const parsed = parseDuration(o.duration);
    if (!parsed.ok) {
      return makeProblem('CONDITION_DURATION', 'duration', 'duration must be null, 0, or a finite number > 0');
    }
    return parsed;
  }

  function durationOf(instance, def) {
    return typeof instance._duration === 'number' ? instance._duration : def.duration;
  }

  function setDuration(instance, value) {
    Object.defineProperty(instance, '_duration', {
      value,
      writable: true,
      enumerable: false,
      configurable: true,
    });
  }

  function initialStacks(raw, def) {
    if (Number.isInteger(raw) && raw >= 1) return Math.min(def.maxStacks, raw);
    return 1;
  }

  function linkPair(a, b) {
    if (!a || !b || a === b) return;
    if (links.has(a) || links.has(b)) return;
    a.linked = true;
    b.linked = true;
    links.set(a, b);
    links.set(b, a);
  }

  function allInstances(targetId) {
    const out = [];
    if (targetId === undefined) {
      for (const bucket of store.values()) for (const instance of bucket.values()) out.push(instance);
    } else {
      const key = targetKey(targetId);
      const bucket = key === null ? null : store.get(key);
      if (bucket) for (const instance of bucket.values()) out.push(instance);
    }
    out.sort(conditionOrder);
    return out;
  }

  function syncPair(instance, def, o, ctx) {
    if (!def.linkedId) return;
    if (targetKey(o.linkedTarget) === null) return;
    if (o.linkedTarget === instance.target && def.linkedId === instance.id) return;
    const pairOpts = { ...o, source: instance.target, linkedTarget: null, ctx };
    const linkedPeer = links.get(instance) ?? null;
    if (linkedPeer && isActive(linkedPeer)) {
      addInternal(linkedPeer.target, linkedPeer.id, pairOpts, true);
      return;
    }
    const pairRes = addInternal(o.linkedTarget, def.linkedId, pairOpts, true);
    if (pairRes && pairRes.ok && isActive(instance) && isActive(pairRes.instance)) {
      linkPair(instance, pairRes.instance);
    }
  }

  function addInternal(targetId, id, rawOpts, fromLink) {
    const o = isObject(rawOpts) ? rawOpts : {};
    if (targetKey(targetId) === null) {
      return makeProblem('CONDITION_TARGET', 'target', 'targetId must be a non-empty string or finite number');
    }
    const def = typeof id === 'string' ? defs.get(id) : undefined;
    if (!def) return makeProblem('CONDITION_UNKNOWN', 'id', `unknown condition id: ${String(id)}`);
    const ctx = hasOwn(o, 'ctx') ? o.ctx : o;
    const existing = findInstance(targetId, id);
    if (existing) {
      const dur = !hasOwn(o, 'duration') || o.duration === undefined ? { ok: true, duration: durationOf(existing, def) } : resolveDuration(def, o);
      if (dur.ok === false) return dur;
      setDuration(existing, dur.duration);
      if (def.stack === 'refresh') {
        existing.elapsed = 0;
        existing.remaining = dur.duration;
      } else if (def.stack === 'replace') {
        existing.remaining = dur.duration;
      } else {
        const increment = Number.isInteger(o.stacks) && o.stacks > 0 ? o.stacks : 1;
        existing.stacks = Math.min(def.maxStacks, existing.stacks + increment);
        existing.remaining = dur.duration;
      }
      if (def.stack !== 'stack' && Number.isInteger(o.stacks) && o.stacks >= 1) {
        existing.stacks = Math.min(def.maxStacks, o.stacks);
      }
      if (o.source !== undefined) existing.source = o.source === null ? null : o.source;
      if (o.data !== undefined) existing.data = cloneJson(o.data);
      existing.tickOrder = def.tickOrder;
      const restarted = invoke(def, 'onRestart', [existing, ctx]);
      if (!restarted.ok) {
        endInstance(existing, 'error', ctx);
        return { ok: false, code: 'CONDITION_HANDLER', started: 'onRestart', instance: existing };
      }
      emitRecord('restart', existing);
      if (!fromLink && def.linkedId && o.linkedTarget !== undefined && o.linkedTarget !== null) {
        syncPair(existing, def, o, ctx);
      }
      return { ok: true, started: 'onRestart', instance: existing };
    }
    const dur = resolveDuration(def, o);
    if (dur.ok === false) return dur;
    const instance = {
      id: def.id,
      target: targetId,
      source: o.source === undefined || o.source === null ? null : o.source,
      elapsed: 0,
      remaining: dur.duration,
      stacks: initialStacks(o.stacks, def),
      data: cloneJson(o.data ?? null),
      tickOrder: def.tickOrder,
    };
    setDuration(instance, dur.duration);
    const key = targetKey(targetId);
    let bucket = store.get(key);
    if (!bucket) {
      bucket = new Map();
      store.set(key, bucket);
    }
    bucket.set(instance.id, instance);
    const started = invoke(def, 'onStart', [instance, ctx]);
    if (!started.ok) {
      endInstance(instance, 'error', ctx);
      return { ok: false, code: 'CONDITION_HANDLER', started: 'onStart', instance };
    }
    emitRecord('start', instance);
    if (!fromLink && def.linkedId && o.linkedTarget !== undefined && o.linkedTarget !== null) {
      syncPair(instance, def, o, ctx);
    }
    return { ok: true, started: 'onStart', instance };
  }

  function remove(targetId, id, reason) {
    const instance = findInstance(targetId, id);
    if (!instance) return false;
    endInstance(instance, reason === undefined ? 'removed' : reason, {});
    return true;
  }

  function clearAll() {
    const instances = allInstances();
    store.clear();
    links.clear();
    for (const instance of instances) {
      const def = defs.get(instance.id);
      if (def && typeof def.onEnd === 'function') {
        try {
          def.onEnd(instance, 'cleared', {});
        } catch {
          // Contained per instance.
        }
      }
      emitRecord('end', instance);
    }
    return instances.length;
  }

  function tick(dt, ctx = {}) {
    if (typeof dt !== 'number' || !Number.isFinite(dt) || dt <= 0) return 0;
    const instances = allInstances();
    for (const instance of instances) {
      if (!isActive(instance)) continue;
      const def = defs.get(instance.id);
      if (!def) {
        endInstance(instance, 'error', ctx);
        continue;
      }
      instance.elapsed += dt;
      if (instance.remaining !== null) instance.remaining -= dt;
      emitRecord('tick', instance);
      const ticked = invoke(def, 'onTick', [instance, dt, ctx]);
      if (!ticked.ok) {
        endInstance(instance, 'error', ctx);
        continue;
      }
      if (isActive(instance) && instance.remaining !== null && instance.remaining <= 0) {
        endInstance(instance, 'expired', ctx);
      }
    }
    let endedCount = 0;
    for (const instance of instances) if (!isActive(instance)) endedCount += 1;
    return endedCount;
  }

  function modifyStat(targetId, stat, value, ctx = {}) {
    const key = targetKey(targetId);
    if (key === null) return value;
    const bucket = store.get(key);
    if (!bucket || bucket.size === 0) return value;
    const instances = Array.from(bucket.values()).sort(conditionOrder);
    let total = value;
    for (const instance of instances) {
      if (!isActive(instance)) continue;
      const def = defs.get(instance.id);
      if (!def || typeof def.onModifyStat !== 'function') continue;
      let effect;
      try {
        effect = def.onModifyStat(instance, stat, value, ctx);
      } catch {
        endInstance(instance, 'error', ctx);
        continue;
      }
      emitRecord('stat', instance);
      if (typeof effect === 'number' && Number.isFinite(effect)) total += effect;
    }
    return total;
  }

  function restoreState(state) {
    if (!isObject(state) || state.v !== CONDITION_VERSION || !Array.isArray(state.items)) return false;
    const pending = [];
    const seen = new Set();
    for (const raw of state.items) {
      if (!isObject(raw)) return false;
      if (typeof raw.id !== 'string' || !defs.has(raw.id)) return false;
      const def = defs.get(raw.id);
      const key = targetKey(raw.target);
      if (key === null) return false;
      if (typeof raw.elapsed !== 'number' || !Number.isFinite(raw.elapsed) || raw.elapsed < 0) return false;
      if (raw.remaining !== null && !(typeof raw.remaining === 'number' && Number.isFinite(raw.remaining) && raw.remaining >= 0)) {
        return false;
      }
      if (!Number.isInteger(raw.stacks) || raw.stacks < 1) return false;
      let tickOrder = def.tickOrder;
      if (raw.tickOrder !== undefined) {
        if (!Number.isInteger(raw.tickOrder)) return false;
        tickOrder = raw.tickOrder;
      }
      const dedupe = `${key}\u0000${raw.id}`;
      if (seen.has(dedupe)) return false;
      seen.add(dedupe);
      const instance = {
        id: raw.id,
        target: raw.target,
        source: cloneJson(raw.source ?? null),
        elapsed: raw.elapsed,
        remaining: raw.remaining,
        stacks: raw.stacks,
        data: cloneJson(raw.data ?? null),
        tickOrder,
      };
      setDuration(instance, raw.remaining !== null ? raw.remaining : def.duration);
      if (raw.linked === true) instance.linked = true;
      pending.push({ instance, key });
    }
    store.clear();
    links.clear();
    for (const { instance, key } of pending) {
      let bucket = store.get(key);
      if (!bucket) {
        bucket = new Map();
        store.set(key, bucket);
      }
      bucket.set(instance.id, instance);
    }
    for (const { instance } of pending) {
      if (!instance.linked || links.has(instance)) continue;
      const def = defs.get(instance.id);
      if (!def || !def.linkedId) continue;
      const match = pending.find(({ instance: other }) => other !== instance && other.linked && !links.has(other) && other.id === def.linkedId && other.source === instance.target);
      if (match) linkPair(instance, match.instance);
    }
    return true;
  }

  const set = {
    add(targetId, id, addOpts = {}) {
      return addInternal(targetId, id, addOpts, false);
    },
    remove,
    has(targetId, id) {
      return findInstance(targetId, id) !== null;
    },
    get: findInstance,
    list(targetId) {
      return allInstances(targetId);
    },
    tick,
    modifyStat,
    serialize() {
      return serializeConditions(set);
    },
    restore(state) {
      return restoreState(state);
    },
    clear: clearAll,
  };
  return set;
}

export function serializeConditions(set) {
  const items = [];
  if (set && typeof set.list === 'function') {
    for (const instance of set.list()) {
      const item = {
        id: instance.id,
        target: instance.target,
        source: cloneJson(instance.source ?? null),
        elapsed: instance.elapsed,
        remaining: instance.remaining === undefined ? null : instance.remaining,
        stacks: instance.stacks,
        data: cloneJson(instance.data ?? null),
        tickOrder: instance.tickOrder,
      };
      if (instance.linked === true) item.linked = true;
      items.push(item);
    }
  }
  items.sort(conditionOrder);
  return { v: CONDITION_VERSION, items };
}

export function restoreConditions(set, state) {
  if (!set || typeof set.restore !== 'function') return false;
  return set.restore(state);
}
