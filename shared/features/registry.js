// Shared feature registry. Gameplay extensions live in shared/features/<id>.js and are listed by the
// generated index. Each world keeps its own initialised/disabled sets so one broken hook only stops that
// module for that world. No world RNG is drawn here.
import FEATURES from './index.js';
import { HELD_BACK, allFeatures } from '../core-features.js';

// Resolve the enabled module list once: non-string/empty ids, `on: false` modules and duplicate ids are
// skipped (the first enabled module with an id wins). Map insertion order matches the index array.
const mods = new Map();
const everything = allFeatures();
if (Array.isArray(FEATURES)) {
  for (const mod of FEATURES) {
    if (!mod || typeof mod !== 'object') continue;
    const id = mod.id;
    if (typeof id !== 'string' || id.length === 0) continue;
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue;
    if (mod.on === false) continue;
    if (mods.has(id)) continue;
    if (!everything && HELD_BACK.has(id)) continue;
    mods.set(id, mod);
  }
}

// One [id, module] list per hook: player ticks run for every entity, so skipping modules without the hook matters.
const withHook = hook => [...mods].filter(([, mod]) => typeof mod[hook] === 'function');
const TICK = withHook('tick');
const PLAYER_TICK = withHook('playerTick');
const SNAPSHOT = withHook('snapshot');
const ON_EVENT = withHook('onEvent');

// Per-world state lives on world.featureState as a plain object with the two Sets.
function stateOf(world) {
  let st = world.featureState;
  if (!st || typeof st !== 'object') st = world.featureState = {};
  if (!(st.inited instanceof Set)) st.inited = new Set();
  if (!(st.off instanceof Set)) st.off = new Set();
  return st;
}

function disable(st, id, e) {
  if (st.off.has(id)) return;
  st.off.add(id);
  let reason;
  try {
    reason = e?.message || e;
  } catch {
    reason = 'error';
  }
  console.warn('[features] ' + id + ' disabled: ' + reason);
}

// Run one optional hook for one module, catching throws and switching the module off for this world.
function invoke(world, st, id, mod, hook, args) {
  if (st.off.has(id)) return undefined;
  const fn = mod[hook];
  if (typeof fn !== 'function') return undefined;
  try {
    return fn.apply(mod, args);
  } catch (e) {
    disable(st, id, e);
    return undefined;
  }
}

// Idempotent: calls init(world) for each enabled module not yet initialised in this world.
export function featureInit(world) {
  const st = stateOf(world);
  if (st.inited.size >= mods.size) return;
  for (const [id, mod] of mods) {
    if (st.inited.has(id) || st.off.has(id)) continue;
    st.inited.add(id);
    invoke(world, st, id, mod, 'init', [world]);
  }
}

export function featureTick(world, dt) {
  const st = stateOf(world);
  for (const [id, mod] of TICK) {
    if (st.off.has(id)) continue;
    invoke(world, st, id, mod, 'tick', [world, dt]);
  }
}

export function featurePlayerTick(world, p, dt) {
  const st = stateOf(world);
  const off = st.off.size > 0;
  for (let i = 0; i < PLAYER_TICK.length; i++) {
    const row = PLAYER_TICK[i];
    if (off && st.off.has(row[0])) continue;
    try {
      row[1].playerTick(world, p, dt);
    } catch (e) {
      disable(st, row[0], e);
    }
  }
}

// Routes an input message whose `f` matches an enabled module with an input hook. Returns true when handled.
export function featureInput(world, p, msg) {
  if (typeof msg?.f !== 'string') return false;
  const id = msg.f;
  const mod = mods.get(id);
  if (!mod || typeof mod.input !== 'function') return false;
  featureInit(world);
  const st = stateOf(world);
  if (st.off.has(id)) return false;
  invoke(world, st, id, mod, 'input', [world, p, msg]);
  return true;
}

// Snapshot fragments keyed by module id in index order. `p` may be null for world-level snapshots.
export function featureSnapshot(world, p) {
  const st = stateOf(world);
  const out = {};
  for (const [id, mod] of SNAPSHOT) {
    if (st.off.has(id) || typeof mod.snapshot !== 'function') continue;
    const frag = invoke(world, st, id, mod, 'snapshot', [world, p]);
    if (frag !== undefined) out[id] = frag;
  }
  return out;
}

export function featureOnEvent(world, ev) {
  const st = stateOf(world);
  for (const [id, mod] of ON_EVENT) {
    if (st.off.has(id)) continue;
    invoke(world, st, id, mod, 'onEvent', [world, ev]);
  }
}
