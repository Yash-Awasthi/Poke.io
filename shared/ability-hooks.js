// Declarative ability/item lifecycle hooks (P1-F6-1a).
// One pure dispatcher replaces ad-hoc flat flag tables while leaving the table readers untouched.
// P0.5 event catalogue map (relay/veto stay owned by shared/event-bus.js):
//   onStart       -> spawn / ability or item gain (lifecycle start, before any hit)
//   onBeforeHit   -> before `dmg` (immunity/absorb/redirect style reactions)
//   onBasePower   -> before `dmg` (power/type multipliers folded into hit calculation)
//   onDamagingHit -> after `dmg` (contact punish, recoil, consumable reactions)
//   onModifySpeed -> movement stat checks (never inside the hit path)
//   onEnd         -> residual / lifecycle end (weather, poison-heal, leftovers style)
// No Math.random, Date, DOM or world mutation lives in this module.

const HOOK_LIST = ['onStart', 'onBeforeHit', 'onBasePower', 'onDamagingHit', 'onModifySpeed', 'onEnd'];

export const HOOK_NAMES = Object.freeze(HOOK_LIST.slice());

export const HOOK_ORDER = Object.freeze({
  onStart: 0,
  onBeforeHit: 1,
  onBasePower: 2,
  onDamagingHit: 3,
  onModifySpeed: 4,
  onEnd: 5,
});

const HOOK_SET = new Set(HOOK_LIST);
const KINDS = new Set(['ability', 'item']);
const STATES = new Set(['per-instance', 'shared']);
const FLAG_KEYS = ['breakable', 'suppressable', 'unsuppressable'];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function bad(path, message, opts) {
  const problem = { code: 'TRAIT_BAD', path, message };
  const strict = opts === true || Boolean(opts && typeof opts === 'object' && opts.strict === true);
  if (strict) {
    const err = /** @type {any} */ (new Error(`${problem.code} ${path || '<root>'}: ${message}`));
    err.code = problem.code;
    err.path = path;
    throw err;
  }
  return problem;
}

function freezeClone(value, seen = new WeakMap()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  const proto = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && proto !== Object.prototype && proto !== null) return value;
  const out = Array.isArray(value) ? [] : {};
  seen.set(value, out);
  if (Array.isArray(value)) for (const item of value) out.push(freezeClone(item, seen));
  else for (const key of Object.keys(value)) out[key] = freezeClone(value[key], seen);
  return Object.freeze(out);
}

// Validate and freeze one trait record. Invalid definitions return a TRAIT_BAD problem unless
// opts.strict is true, in which case an Error carrying code/path is thrown.
export function defineTrait(def, opts = {}) {
  if (!isPlainObject(def)) return bad('', 'trait definition must be an object', opts);
  const id = def.id;
  if (typeof id !== 'string' || id.trim() === '') return bad('id', 'trait id must be a non-empty string', opts);
  if (!KINDS.has(def.kind)) return bad('kind', 'trait kind must be "ability" or "item"', opts);
  const rawHooks = def.hooks === undefined ? {} : def.hooks;
  if (!isPlainObject(rawHooks)) return bad('hooks', 'hooks must be an object', opts);
  const hooks = {};
  for (const key of Object.keys(rawHooks)) {
    if (!HOOK_SET.has(key)) return bad(`hooks.${key}`, `unknown hook "${key}"`, opts);
    const fn = rawHooks[key];
    if (fn === undefined) continue;
    if (typeof fn !== 'function') return bad(`hooks.${key}`, `hook "${key}" must be a function`, opts);
    hooks[key] = fn;
  }
  const order = def.order === undefined ? 0 : def.order;
  if (!Number.isInteger(order) || !Number.isFinite(order)) return bad('order', 'order must be a finite integer', opts);
  const rawFlags = def.flags === undefined ? {} : def.flags;
  if (!isPlainObject(rawFlags)) return bad('flags', 'flags must be an object', opts);
  const flags = {};
  for (const key of FLAG_KEYS) {
    if (rawFlags[key] !== undefined) flags[key] = Boolean(rawFlags[key]);
  }
  const state = def.state === undefined ? 'per-instance' : def.state;
  if (!STATES.has(state)) return bad('state', 'state must be "per-instance" or "shared"', opts);
  const sourceLegacy = def.legacy !== undefined ? def.legacy : rawFlags.legacy !== undefined ? rawFlags.legacy : undefined;
  let legacy;
  if (sourceLegacy !== undefined) {
    legacy = freezeClone(sourceLegacy);
    flags.legacy = legacy;
  }
  const record = {
    id,
    kind: def.kind,
    hooks: Object.freeze(hooks),
    order,
    flags: Object.freeze(flags),
    state,
  };
  if (legacy !== undefined) record.legacy = legacy;
  return Object.freeze(record);
}

// Registry keeps first registration per id and exposes a cached sorted view (order asc, id asc).
export function createHookRegistry(initial = []) {
  const map = new Map();
  let sorted = null;
  const invalidate = () => {
    sorted = null;
  };
  function list() {
    if (!sorted) {
      const rows = Array.from(map.values()).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      sorted = Object.freeze(rows);
    }
    return sorted;
  }
  function add(def) {
    const trait = /** @type {any} */ (defineTrait(def));
    if (!trait || trait.code === 'TRAIT_BAD') return trait;
    if (map.has(trait.id)) return map.get(trait.id);
    map.set(trait.id, trait);
    invalidate();
    return trait;
  }
  function remove(id) {
    const removed = map.delete(id);
    if (removed) invalidate();
    return removed;
  }
  function get(id) {
    const trait = map.get(id);
    return trait === undefined ? null : trait;
  }
  function has(id) {
    return map.has(id);
  }
  function clear() {
    if (map.size > 0) {
      map.clear();
      invalidate();
    }
  }
  if (Array.isArray(initial)) for (const def of initial) add(def);
  return { add, remove, get, list, has, clear };
}

export function traitFor(registry, id) {
  if (typeof id !== 'string' || !id) return null;
  if (Array.isArray(registry)) return registry.find(t => t && t.id === id) || null;
  if (!registry || typeof registry.get !== 'function') return null;
  return registry.get(id) || null;
}

// Dispatch one lifecycle hook in registry order.
// No matching handler returns ctx unchanged (same reference, no copy, no RNG).
// Handlers receive (workingCtx, event, trait). undefined/null = no change;
// {veto:true, reason?} stops with {veto, reason, ctx, errors, consume};
// other plain object keys merge shallowly into the working copy (reserved control keys skipped).
// A throwing trait is skipped for this call and recorded in errors; later traits still run.
export function runHook(registry, hook, ctx, event = null) {
  if (!registry || typeof registry.list !== 'function' || typeof hook !== 'string') return ctx;
  const traits = registry.list();
  if (!Array.isArray(traits) || traits.length === 0) return ctx;
  let hasHandler = false;
  for (const trait of traits) {
    if (trait && trait.hooks && typeof trait.hooks[hook] === 'function') {
      hasHandler = true;
      break;
    }
  }
  if (!hasHandler) return ctx;
  let working = ctx !== null && typeof ctx === 'object' ? { ...ctx } : ctx;
  const errors = [];
  let consume = false;
  for (const trait of traits) {
    const fn = trait && trait.hooks ? trait.hooks[hook] : null;
    if (typeof fn !== 'function') continue;
    let out;
    try {
      out = fn(working, event, trait);
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err);
      errors.push({ id: trait.id, hook, error: err, message });
      continue;
    }
    if (out === undefined || out === null) continue;
    if (typeof out !== 'object' || Array.isArray(out)) continue;
    if (out.veto === true) {
      return { veto: true, reason: out.reason === undefined ? null : out.reason, ctx: working, errors, consume };
    }
    if (out.consume === true) consume = true;
    for (const key of Object.keys(out)) {
      if (key === 'veto' || key === 'reason' || key === 'consume') continue;
      if (working === null || typeof working !== 'object') working = {};
      working[key] = out[key];
    }
  }
  return { veto: false, reason: null, ctx: working, consume, errors };
}

const OWNER_STATE = new WeakMap();
const SHARED_STATE = new Map();

function idOfTrait(trait) {
  if (typeof trait === 'string') return trait || null;
  if (trait && typeof trait === 'object' && typeof trait.id === 'string' && trait.id) return trait.id;
  return null;
}

function resetRequested(reset) {
  return reset === true || Boolean(reset && typeof reset === 'object' && reset.reset === true);
}

// Lazy per-owner state: WeakMap<owner, Map<traitId, plain object>>. Shared traits use one Map entry
// keyed by trait id. The owner object is never written to. Third arg true/{reset:true} replaces state.
export function stateOfTrait(owner, trait, reset = false) {
  const id = idOfTrait(trait);
  if (!id) return null;
  const resetNow = resetRequested(reset);
  const shared = trait && typeof trait === 'object' && trait.state === 'shared';
  if (shared) {
    if (resetNow || !SHARED_STATE.has(id)) SHARED_STATE.set(id, {});
    return SHARED_STATE.get(id);
  }
  if (owner === null || (typeof owner !== 'object' && typeof owner !== 'function')) return null;
  let states = OWNER_STATE.get(owner);
  if (!states) {
    states = new Map();
    OWNER_STATE.set(owner, states);
  }
  if (resetNow || !states.has(id)) states.set(id, {});
  return states.get(id);
}

// Mold Breaker / Gastro Acid suppress suppressable abilities unless flags.unsuppressable is set.
// Held items are not suppressed by ability suppressors. flags.suppressable:false opts out explicitly.
export function isSuppressed(trait, suppressors = {}) {
  if (!trait || typeof trait !== 'object') return false;
  const flags = trait.flags || {};
  if (flags.unsuppressable) return false;
  if (flags.suppressable === false) return false;
  if (trait.kind && trait.kind !== 'ability') return false;
  const s = /** @type {any} */ (suppressors && typeof suppressors === 'object' ? suppressors : {});
  return Boolean(s.moldBreaker || s.gastroAcid);
}

// Flat flag -> declarative hook map used by compileFlatTraits.
// Unknown flags are intentionally absent: those traits still compile with hooks:{} and legacy data.
const FLAG_HOOKS = Object.freeze({
  // lifecycle start
  weather: ['onStart'],
  intimidate: ['onStart'],
  // before-hit reactions (immunity / absorb / pre-damage guards)
  immune: ['onBeforeHit'],
  absorb: ['onBeforeHit'],
  drySkin: ['onBeforeHit', 'onEnd'],
  protean: ['onBeforeHit'],
  sturdy: ['onBeforeHit'],
  wonderGuard: ['onBeforeHit'],
  noStatus: ['onBeforeHit'],
  resist: ['onBeforeHit'],
  multiscale: ['onBeforeHit'],
  filter: ['onBeforeHit'],
  furCoat: ['onBeforeHit'],
  iceScales: ['onBeforeHit'],
  fluffy: ['onBeforeHit'],
  noCrit: ['onBeforeHit'],
  superLuck: ['onBeforeHit'],
  marvel: ['onBeforeHit'],
  crit: ['onBeforeHit'],
  evio: ['onBeforeHit'],
  spd: ['onBeforeHit'],
  // base power / damage modifiers
  expert: ['onBasePower'],
  power: ['onBasePower'],
  atk: ['onBasePower'],
  spa: ['onBasePower'],
  pinch: ['onBasePower'],
  pinchAll: ['onBasePower'],
  adaptability: ['onBasePower'],
  guts: ['onBasePower'],
  technician: ['onBasePower'],
  sheerForce: ['onBasePower'],
  ironFist: ['onBasePower'],
  strongJaw: ['onBasePower'],
  toughClaws: ['onBasePower'],
  megaLauncher: ['onBasePower'],
  sharpness: ['onBasePower'],
  reckless: ['onBasePower'],
  sniper: ['onBasePower'],
  tintedLens: ['onBasePower'],
  boost: ['onBasePower'],
  // post-damage / contact reactions
  contact: ['onDamagingHit'],
  spiky: ['onDamagingHit'],
  helmet: ['onDamagingHit'],
  gooey: ['onDamagingHit'],
  poisonTouch: ['onDamagingHit'],
  aftermath: ['onDamagingHit'],
  sash: ['onDamagingHit'],
  'focus-sash': ['onDamagingHit'],
  bell: ['onDamagingHit'],
  recoil: ['onDamagingHit'],
  rockHead: ['onDamagingHit'],
  // speed / movement checks
  speed: ['onModifySpeed'],
  speedBoost: ['onModifySpeed'],
  wSpeed: ['onModifySpeed'],
  quickFeet: ['onModifySpeed'],
  cd: ['onModifySpeed'],
  // residual / lifecycle end
  regen: ['onEnd'],
  rainDish: ['onEnd'],
  iceBody: ['onEnd'],
  poisonHeal: ['onEnd'],
  solar: ['onEnd'],
  exp: ['onEnd'],
  magicGuard: ['onEnd'],
});

function compiledLegacyHook(hook) {
  return function legacyHook(_ctx, _event, trait) {
    const legacy = trait && trait.flags ? trait.flags.legacy : null;
    if (!legacy || typeof legacy !== 'object') return undefined;
    const modifier = {};
    let count = 0;
    for (const flag of Object.keys(legacy)) {
      const mapped = FLAG_HOOKS[flag];
      if (mapped && mapped.includes(hook)) {
        modifier[flag] = legacy[flag];
        count++;
      }
    }
    return count ? modifier : undefined;
  };
}

const COMPILED_HOOKS = Object.freeze(Object.fromEntries(HOOK_LIST.map(hook => [hook, compiledLegacyHook(hook)])));

// Compile ABIL/HELD tables into declarative trait records without touching the inputs.
// Original flat values are preserved under trait.flags.legacy (and trait.legacy). Mapped flags get
// pure bridge handlers that republish their legacy value onto the working ctx; unknown flags get
// hooks:{} with legacy data only. No RNG is drawn and no behavior is inferred for unknown flags.
export function compileFlatTraits(abilTable = {}, heldTable = {}) {
  const out = [];
  const compile = (table, kind) => {
    if (!table || typeof table !== 'object') return;
    for (const id of Object.keys(table)) {
      if (typeof id !== 'string' || !id.trim()) continue;
      const source = isPlainObject(table[id]) ? table[id] : {};
      const legacy = freezeClone({ ...source });
      const hooks = {};
      for (const flag of Object.keys(legacy)) {
        const mapped = FLAG_HOOKS[flag];
        if (!mapped) continue;
        for (const hook of mapped) hooks[hook] = COMPILED_HOOKS[hook];
      }
      const flags = { legacy };
      if (kind === 'item' && (id === 'focus-sash' || legacy.sash !== undefined)) flags.breakable = true;
      const trait = /** @type {any} */ (defineTrait({ id, kind, hooks, flags, legacy }));
      if (trait && trait.code !== 'TRAIT_BAD') out.push(trait);
    }
  };
  compile(abilTable, 'ability');
  compile(heldTable, 'item');
  return out;
}
