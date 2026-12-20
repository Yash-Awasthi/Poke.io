// Trait forge (P1-F6-2a): per-world hook registry compiling ability/item flat flags into
// declarative hook traits, plus optional content traits from world.opts.traits.
// Identity default: no matching trait/handler returns the input ctx unchanged with no RNG draws.
import { compileFlatTraits, createHookRegistry, defineTrait, runHook } from '../ability-hooks.js';
import { ABIL, ABIL_HOOKS } from '../abilities.js';
import { HELD, HELD_HOOKS } from '../items.js';

const TRAIT_STATE = new WeakMap();
const TRAIT_CAP = 64;
const EMPTY = Object.freeze([]);
const SINGLES = new WeakMap();

function singleRegistry(trait) {
  let reg = SINGLES.get(trait);
  if (!reg) {
    const rows = Object.freeze([trait]);
    reg = { list: () => rows };
    SINGLES.set(trait, reg);
  }
  return reg;
}

// Compile sparse {hook:{flag:value}} maps into trait records whose hook bridge republishes the
// legacy flag values on the working dispatch ctx. Unknown/unmapped flags are not included.
function sparseTraits(map, kind) {
  const out = [];
  for (const id of Object.keys(map)) {
    const groups = map[id];
    const hooks = {};
    const legacy = {};
    for (const hook of Object.keys(groups)) {
      const flags = Object.freeze({ ...groups[hook] });
      for (const key of Object.keys(flags)) legacy[key] = flags[key];
      hooks[hook] = () => flags;
    }
    const trait = /** @type {any} */ (defineTrait({ id, kind, hooks, flags: { legacy }, legacy }));
    if (trait && trait.code !== 'TRAIT_BAD') out.push(trait);
  }
  return out;
}

function addCustom(st, defs) {
  const list = Array.isArray(defs) ? defs : defs === undefined || defs === null ? [] : [defs];
  const added = [];
  for (const def of list) {
    if (st.custom >= TRAIT_CAP) break;
    const trait = /** @type {any} */ (defineTrait(def));
    if (!trait || trait.code === 'TRAIT_BAD') continue;
    if (st.registry.has(trait.id)) {
      added.push(st.registry.get(trait.id));
      continue;
    }
    st.registry.add(trait);
    st.custom++;
    added.push(trait);
  }
  return added;
}

// Build the per-world registry once. world.opts.traitHooks === false leaves the pure legacy path.
export function init(world) {
  if (!world || typeof world !== 'object') return;
  const st = { enabled: false, custom: 0, registry: createHookRegistry() };
  TRAIT_STATE.set(world, st);
  if (world.opts && world.opts.traitHooks === false) return;
  st.enabled = true;
  const custom = world.opts && world.opts.traits;
  if (custom !== undefined) addCustom(st, custom);
  for (const t of sparseTraits(ABIL_HOOKS, 'ability')) st.registry.add(t);
  for (const t of sparseTraits(HELD_HOOKS, 'item')) st.registry.add(t);
  for (const t of compileFlatTraits(ABIL, HELD)) st.registry.add(t);
  Object.defineProperty(world, 'traitRegistry', { value: st.registry, enumerable: false, configurable: true });
  Object.defineProperty(world, 'runTrait', {
    value: (hook, ctx, ev) => runTrait(world, hook, ctx, ev),
    enumerable: false,
    configurable: true,
  });
}

function candidateRefs(ctx) {
  const out = [];
  const kind = ctx.kind;
  const owner = ctx.owner;
  if (owner && typeof owner === 'object') {
    if (kind !== 'item' && typeof owner.ab === 'string' && owner.ab) out.push({ id: owner.ab, kind: 'ability' });
    if (kind !== 'ability' && typeof owner.item === 'string' && owner.item) out.push({ id: owner.item, kind: 'item' });
  }
  if (typeof owner === 'string' && owner) out.push({ id: owner, kind: null });
  if (typeof ctx.item === 'string' && ctx.item && kind !== 'ability') out.push({ id: ctx.item, kind: 'item' });
  if (Array.isArray(ctx.traits)) {
    for (const id of ctx.traits) if (typeof id === 'string' && id) out.push({ id, kind: null });
  }
  return out;
}

// Dispatch one hook for the owner(s) described by ctx. No matching trait or handler returns ctx
// unchanged; otherwise the shallow-merged working copy is returned (veto flagged as ctx.veto).
export function runTrait(world, hook, ctx, ev = null) {
  const st = world && TRAIT_STATE.get(world);
  if (!st || !st.enabled || typeof hook !== 'string' || !ctx || typeof ctx !== 'object') return ctx;
  const refs = candidateRefs(ctx);
  if (!refs.length) return ctx;
  let cur = ctx;
  let handled = false;
  for (const ref of refs) {
    const trait = st.registry.get(ref.id);
    if (!trait) continue;
    if (ref.kind && trait.kind !== ref.kind) continue;
    if (trait.kind === 'ability' && ctx.moldBreaker) continue;
    if (!trait.hooks || typeof trait.hooks[hook] !== 'function') continue;
    const res = runHook(singleRegistry(trait), hook, cur, ev);
    if (res === cur) continue;
    handled = true;
    if (res.veto === true) cur = { ...res.ctx, veto: true, reason: res.reason === undefined ? null : res.reason };
    else cur = res.ctx;
  }
  return handled ? cur : ctx;
}

// Runtime registration of declarative traits (validated via defineTrait, capped at 64 custom).
export function registerTraits(world, defs) {
  const st = world && TRAIT_STATE.get(world);
  if (!st || !st.enabled) return [];
  return addCustom(st, defs);
}

export function traitsOf(world, who) {
  const st = world && TRAIT_STATE.get(world);
  if (!st || !st.enabled) return EMPTY;
  if (who === undefined || who === null) return traitList(world);
  const ids = [];
  if (typeof who === 'string') ids.push(who);
  else if (typeof who === 'object') {
    if (typeof who.ab === 'string' && who.ab) ids.push(who.ab);
    if (typeof who.item === 'string' && who.item) ids.push(who.item);
  }
  const out = [];
  for (const id of ids) {
    const trait = st.registry.get(id);
    if (trait) out.push(trait);
  }
  return out.length ? out : EMPTY;
}

export function traitList(world) {
  const st = world && TRAIT_STATE.get(world);
  if (!st || !st.enabled) return EMPTY;
  return st.registry.list();
}

export default {
  id: 'trait-forge',
  on: true,
  init,
  input(world, p, msg) {
    if (!msg || msg.f !== 'trait-forge' || msg.op !== 'list') return;
    const st = world && TRAIT_STATE.get(world);
    const n = st && st.enabled ? st.registry.list().length : 0;
    if (world && Array.isArray(world.fx)) world.fx.push({ k: 'txt', id: p && p.id !== undefined ? p.id : 0, s: `Traits: ${n}` });
    return true;
  },
  snapshot(world, p) {
    if (!world || !world.opts || world.opts.traitForge !== true) return undefined;
    const list = traitList(world);
    return { n: list.length, ids: list.slice(0, 12).map(t => t.id) };
  },
};
