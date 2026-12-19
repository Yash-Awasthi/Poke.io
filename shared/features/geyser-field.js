// Geyser field: seeded geyser vents and eruptions beside volcanic and marsh towns.
// Pure registry module. Placement, phases, and eruption ids derive only from the world
// seed, town ids, and world.time; no RNG, wall clock, DOM, or world event state is used.
import { B } from '../biomes.js';
import { REGIONS } from '../regions.js';
import { hash32 } from '../worldevents.js';

// --- Tuning constants --------------------------------------------------------
export const MAX_VENTS = 6;
export const CYCLE = 18;
export const WARN = 3;
export const ERUPT = 1.5;
export const RADIUS = 90;
export const KNOCK = 260;
export const WET_TIME = 4;
export const ORB_EVERY = 3;
export const ORB = 'rare-candy';
export const OFFSET_MAX = 60;
export const NAME_MAX = 20;
export const SALT = 'geyser-field';

// Snapshot phase ids: idle, warning, erupting.
export const PHASE = Object.freeze({
  IDLE: 0,
  WARN: 1,
  ERUPT: 2,
});

// Player-facing strings. The server emits blast and feedOrb through world.fx;
// warn, orb, and safe remain available for client-side presentation.
export const MSG = Object.freeze({
  warn: (name) => `${name} geyser is rumbling!`,
  blast: () => 'A geyser blasts you skyward!',
  orb: (name) => `A Rare Candy shoots out of the ${name} geyser!`,
  feedOrb: (name) => `${name} geyser blasted out a Rare Candy!`,
  safe: () => 'You stay clear of the geyser blast.',
});

// Per-world state lives in a WeakMap; no feature fields are attached to world.
const S = new WeakMap();

// --- Value helpers -----------------------------------------------------------

function isObject(value) {
  return !!value && (typeof value === 'object' || typeof value === 'function');
}

function finiteOr(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function timeOf(world) {
  return finiteOr(world?.time, 0);
}

function seedOf(world) {
  return world?.seed;
}

function addFx(world, entry) {
  if (!isObject(world)) return;
  if (!Array.isArray(world.fx)) return;
  world.fx.push(entry);
}

// --- State helpers -----------------------------------------------------------

function blankState() {
  return {
    vents: null,
    fired: new Map(),
    live: null,
  };
}

function stateFor(world) {
  if (!isObject(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

function ensureVents(world, st) {
  if (!st.vents) st.vents = buildVents(world);
  return st.vents;
}

// --- Classification and placement --------------------------------------------

/** True for a living human who can be launched and soaked by a geyser. */
export function isHuman(p) {
  return !!(
    p &&
    !p.wild &&
    !p.npc &&
    !p.bot &&
    !p.dead &&
    !p.duel
  );
}

/** Regions whose terrain mix includes a volcano or a marsh can host vents. */
export function eligibleRegion(region) {
  const row = REGIONS[region | 0];
  const mix = Array.isArray(row?.mix) ? row.mix : [];
  return mix.includes(B.VOLCANO) || mix.includes(B.SWAMP);
}

function validTown(t) {
  return !!t && Number.isFinite(t.x) && Number.isFinite(t.y);
}

function townName(town) {
  return String(town.n || 'Town').slice(0, NAME_MAX);
}

function offsetFor(seed, town, axis) {
  const span = OFFSET_MAX * 2 + 1;
  const raw = hash32(seed, SALT, town.id, axis) % span;
  return raw - OFFSET_MAX;
}

function ventOffset(seed, town) {
  const roll = hash32(seed, SALT, town.id, 'off') % 1000;
  return (roll / 1000) * CYCLE;
}

function makeVent(seed, town, id) {
  const dx = offsetFor(seed, town, 'x');
  const dy = offsetFor(seed, town, 'y');
  const off = ventOffset(seed, town);
  return Object.freeze({
    id,
    town: town.id | 0,
    n: townName(town),
    x: Math.round(town.x + dx),
    y: Math.round(town.y + dy),
    off,
  });
}

function collectVents(seed, towns, chance, eligibleOnly) {
  const vents = [];
  for (const town of towns) {
    if (vents.length >= MAX_VENTS) break;
    if (!validTown(town)) continue;
    if (eligibleOnly && !eligibleRegion(town.region)) continue;
    const h = hash32(seed, SALT, town.id);
    if (h % 1000 >= chance) continue;
    vents.push(makeVent(seed, town, vents.length));
  }
  return vents;
}

/**
 * Build the frozen vent list for a world.
 * Volcanic and marsh towns are considered first, then sparse towns anywhere
 * serve as the fallback when the primary pass produced no vents.
 */
export function buildVents(world) {
  const seed = seedOf(world);
  const towns = Array.isArray(world?.towns) ? world.towns : [];
  let vents = collectVents(seed, towns, 420, true);
  if (!vents.length) {
    vents = collectVents(seed, towns, 60, false);
  }
  return Object.freeze(vents);
}

// --- Phase timing ------------------------------------------------------------

/**
 * Resolve a vent's phase at an absolute time. The cycle starts in eruption,
 * warning covers the final WARN seconds, and idle covers the remainder.
 * `key` is the cycle index and uniquely identifies one eruption.
 * Negative times normalize into the same cycle for deterministic queries.
 */
export function phaseAt(vent, time) {
  const off = finiteOr(vent?.off, 0);
  const t = finiteOr(time, 0);
  const raw = t + off;
  const local = ((raw % CYCLE) + CYCLE) % CYCLE;
  const cyc = Math.floor(raw / CYCLE);
  if (local < ERUPT) {
    return {
      ph: PHASE.ERUPT,
      rem: ERUPT - local,
      key: cyc,
    };
  }
  if (local >= CYCLE - WARN) {
    return {
      ph: PHASE.WARN,
      rem: CYCLE - local,
      key: cyc,
    };
  }
  return {
    ph: PHASE.IDLE,
    rem: CYCLE - WARN - local,
    key: cyc,
  };
}

// --- Player scan -------------------------------------------------------------

function playerValues(world) {
  const source = world?.players;
  if (!source) return [];
  if (typeof source.values === 'function') return source.values();
  if (Array.isArray(source)) return source;
  return [];
}

function livingHumans(world) {
  const out = [];
  for (const p of playerValues(world)) {
    if (!isHuman(p)) continue;
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    out.push(p);
  }
  return out;
}

// --- Eruption effects --------------------------------------------------------

// Add the outward impulse to existing knockback without losing prior velocity.
function pushAway(p, nx, ny) {
  const kx = finiteOr(p.kx, 0);
  const ky = finiteOr(p.ky, 0);
  p.kx = kx + nx * KNOCK;
  p.ky = ky + ny * KNOCK;
}

function soak(p) {
  p.wet = Math.max(finiteOr(p.wet, 0), WET_TIME);
}

function blastLine(p) {
  return {
    k: 'txt',
    id: p.id,
    x: Math.round(p.x),
    y: Math.round(p.y),
    s: MSG.blast(),
  };
}

function blastHuman(world, p, vent) {
  const dx = p.x - vent.x;
  const dy = p.y - vent.y;
  const distance = Math.hypot(dx, dy);
  if (distance > RADIUS) return;
  const d = distance || 1;
  const nx = dx / d;
  const ny = dy / d;
  pushAway(p, nx, ny);
  soak(p);
  addFx(world, blastLine(p));
}

function feedLine(vent) {
  return {
    k: 'feed',
    s: MSG.feedOrb(vent.n),
    x: vent.x,
    y: vent.y,
  };
}

// Spawn the rare-candy orb slightly above the vent and announce it to feeds.
function emitOrb(world, vent) {
  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb(ORB, vent.x, vent.y - 8);
  }
  addFx(world, feedLine(vent));
}

function orbDue(key) {
  return key % ORB_EVERY === 0;
}

function runEruption(world, vent, key, humans) {
  for (const p of humans) {
    blastHuman(world, p, vent);
  }
  if (orbDue(key)) {
    emitOrb(world, vent);
  }
}

function maybeFire(world, st, vent, phase, humans) {
  if (phase.ph !== PHASE.ERUPT) return;
  if (st.fired.get(vent.id) === phase.key) return;
  st.fired.set(vent.id, phase.key);
  runEruption(world, vent, phase.key, humans);
}

// --- Live rows ---------------------------------------------------------------

function liveItem(vent, phase) {
  return {
    vent,
    ph: phase.ph,
    rem: phase.rem,
    key: phase.key,
  };
}

function nextLive(vents, time) {
  const live = [];
  for (const vent of vents) {
    live.push(liveItem(vent, phaseAt(vent, time)));
  }
  return live;
}

function activeWorld(world) {
  return !world.over && world.mode !== 'br';
}

// --- Registry init and tick --------------------------------------------------

/**
 * Initialize per-world geyser state. Vent construction stays lazy so worlds
 * without towns or without eligible regions pay no placement cost.
 */
export function init(world) {
  if (!isObject(world)) return;
  S.set(world, blankState());
}

/**
 * Advance geysers using world.time. Each eruption fires once per cycle key:
 * living humans inside RADIUS are knocked away and soaked, and every third
 * eruption releases one rare-candy orb. Finished worlds and BR clear live
 * snapshot rows and stop firing while keeping their vent definitions.
 * dt is accepted for registry compatibility; timing comes from world.time.
 */
export function tick(world, dt) {
  if (!isObject(world)) return;
  if (!Number.isFinite(dt)) dt = 0;
  const st = stateFor(world);
  if (!st) return;
  const vents = ensureVents(world, st);
  if (!activeWorld(world)) {
    st.live = null;
    return;
  }
  const time = timeOf(world);
  const humans = livingHumans(world);
  const live = [];
  for (const vent of vents) {
    const phase = phaseAt(vent, time);
    live.push(liveItem(vent, phase));
    maybeFire(world, st, vent, phase, humans);
  }
  st.live = live;
}

// --- Registry snapshot -------------------------------------------------------

function phaseRow(item) {
  const vent = item.vent;
  return [
    vent.id | 0,
    vent.x | 0,
    vent.y | 0,
    item.ph | 0,
    Math.round(Math.max(0, item.rem) * 10) / 10,
    vent.n,
  ];
}

function snapshotLive(st, vents, time) {
  if (Array.isArray(st.live) && st.live.length === vents.length) {
    return st.live;
  }
  return nextLive(vents, time);
}

/**
 * Return compact vent rows for snap.f['geyser-field']:
 * [id, x, y, phase, remainingSeconds, townName]. Uses the last tick's live
 * rows when complete, otherwise computes phases without mutating state.
 */
export function snapshot(world, p) {
  if (!isObject(world)) return { v: [] };
  const st = stateFor(world);
  if (!st) return { v: [] };
  const vents = ensureVents(world, st);
  if (!vents || !vents.length) return { v: [] };
  const live = snapshotLive(st, vents, timeOf(world));
  const rows = [];
  for (const item of live) {
    if (!item || !item.vent) continue;
    rows.push(phaseRow(item));
    if (rows.length >= MAX_VENTS) break;
  }
  return { v: rows };
}

// Registry contract entry point.
export default { id: 'geyser-field', on: true, init, tick, snapshot };
