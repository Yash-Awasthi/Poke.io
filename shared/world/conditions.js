// World mixin for the named condition lifecycle registry. One deterministic
// ConditionSet per world is created lazily and stored non-enumerably on the
// world as `conditionSet`, so world own-key parity and snapshots stay unchanged.
// No RNG, clocks, bus events or new world keys are introduced here.
import { BUILTIN_CONDITIONS, CONDITION_VERSION, conditionOrder, createConditionSet, restoreConditions as restoreSet, serializeConditions } from '../conditions.js';

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);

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

function defineSet(world, set) {
  Object.defineProperty(world, 'conditionSet', {
    value: set,
    enumerable: false,
    writable: true,
    configurable: true,
  });
  return set;
}

function peekSet(world) {
  const set = world && typeof world === 'object' ? world.conditionSet : null;
  return set && typeof set.add === 'function' ? set : null;
}

function ensureSet(world) {
  const current = peekSet(world);
  if (current) return current;
  return defineSet(world, createConditionSet({ table: BUILTIN_CONDITIONS }));
}

export function WorldConditions(Base) {
  return class extends Base {
    // Create or replace the per-world set with an explicit registry table.
    ensureConditionSet(table) {
      const hasTable = !!table && typeof table === 'object';
      const current = peekSet(this);
      if (current && !hasTable) return current;
      if (current && hasTable) {
        const saved = current.list().length > 0 ? serializeConditions(current) : null;
        const next = createConditionSet({ table });
        defineSet(this, next);
        if (saved) restoreSet(next, saved);
        return next;
      }
      return defineSet(this, createConditionSet({ table: hasTable ? table : BUILTIN_CONDITIONS }));
    }

    addCondition(target, id, opts = {}) {
      const targetKey = targetId(target);
      if (targetKey === null) return { ok: false, c: 'bad-target' };
      if (typeof id !== 'string' || id.length === 0) return { ok: false, c: 'unknown-condition' };
      const current = peekSet(this);
      if (!current && !hasOwn(BUILTIN_CONDITIONS, id)) return { ok: false, c: 'unknown-condition' };
      const set = current || ensureSet(this);
      const result = set.add(targetKey, id, opts && typeof opts === 'object' ? opts : {});
      if (!result || result.ok === false) {
        const code = result && result.code;
        if (code === 'CONDITION_UNKNOWN') return { ok: false, c: 'unknown-condition' };
        if (code === 'CONDITION_TARGET') return { ok: false, c: 'bad-target' };
        return { ok: false, c: 'bad-option' };
      }
      return { ok: true, started: result.started, instance: result.instance };
    }

    removeCondition(target, id, reason = 'removed') {
      const set = peekSet(this);
      if (!set || typeof id !== 'string') return false;
      const targetKey = targetId(target);
      if (targetKey === null) return false;
      return set.remove(targetKey, id, reason === undefined ? 'removed' : reason);
    }

    hasCondition(target, id) {
      const set = peekSet(this);
      if (!set || typeof id !== 'string') return false;
      const targetKey = targetId(target);
      return targetKey === null ? false : set.has(targetKey, id);
    }

    getCondition(target, id) {
      const set = peekSet(this);
      if (!set || typeof id !== 'string') return null;
      const targetKey = targetId(target);
      if (targetKey === null) return null;
      return set.get(targetKey, id) ?? null;
    }

    listConditions(target) {
      const set = peekSet(this);
      if (!set) return [];
      let instances;
      if (target === undefined) {
        instances = set.list();
      } else {
        const targetKey = targetId(target);
        if (targetKey === null) return [];
        instances = set.list(targetKey);
      }
      return instances.map(copyInstance).sort(conditionOrder);
    }

    tickConditions(dt) {
      const set = peekSet(this);
      if (!set) return 0;
      if (typeof dt !== 'number' || !Number.isFinite(dt) || dt <= 0) return 0;
      const active = set.list();
      if (active.length === 0) return 0;
      set.tick(dt);
      return active.length;
    }

    modifyStatByConditions(target, stat, value) {
      const set = peekSet(this);
      if (!set) return value;
      const targetKey = targetId(target);
      if (targetKey === null || typeof stat !== 'string') return value;
      return set.modifyStat(targetKey, stat, value);
    }

    conditionState() {
      const set = peekSet(this);
      return set ? serializeConditions(set) : null;
    }

    restoreConditions(state) {
      if (!state || typeof state !== 'object' || state.v !== CONDITION_VERSION || !Array.isArray(state.items)) {
        return false;
      }
      const current = peekSet(this);
      if (state.items.length === 0 && !current) return true;
      const set = current || ensureSet(this);
      return restoreSet(set, state);
    }
  };
}
