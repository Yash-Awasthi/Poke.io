// Seeded night aurora set-piece (requirement 19 rare world events).
// Pure feature module: no DOM, no clocks, no Math.random. Every choice is an FNV-1a hash
// of the world seed and the 90 s night slot, and per-world state lives in a WeakMap so
// the core world object is never mutated outside the public fx / gainBond / spawnOrb hooks.
import { hash32 } from '../worldevents.js';
import { REGIONS } from '../regions.js';

export const FIRST = 60;
export const CYCLE = 90;
export const CHANCE = 0.45;
export const TELEGRAPH = 6;
export const ACTIVE = 24;
export const BOND_EVERY = 8;
export const BOND = 1;
export const ORB = 'rare-candy';
export const SALT = 'aurora-sky';

export const MSG = Object.freeze({
  watch(region) {
    return `Aurora watch for ${region}: ribbons gather in 6s!`;
  },
  live(region) {
    return `Aurora lights up ${region} for 24s!`;
  },
  fade(region) {
    return `The aurora over ${region} fades and the sky returns to normal.`;
  },
  blessing() {
    return 'Aurora blessing: +1 bond';
  },
  gift(region) {
    return `The aurora gifts you a rare candy over ${region}!`;
  },
  nightOnly() {
    return 'Auroras only dance in the night sky.';
  },
});

// Per-world state. WeakMap keyed by the world object so state is collected with the world.
const S = new WeakMap();

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { slot: -1, cur: null, inside: new Map(), gifted: new Set() };
    S.set(world, st);
  }
  return st;
}

function ensure(world) {
  if (!world || typeof world !== 'object') return null;
  return stateOf(world);
}

function isHuman(p) {
  return !!(p && !p.wild && !p.npc && !p.bot && !p.dead && !p.duel);
}

function humans(world) {
  const out = [];
  if (!world || !world.players || typeof world.players.values !== 'function') return out;
  for (const q of world.players.values()) {
    if (!q) continue;
    if (q.wild || q.npc || q.bot || q.dead || q.duel) continue;
    out.push(q);
  }
  return out;
}

function forEachHuman(world, fn) {
  if (!world || !world.players || typeof world.players.values !== 'function') return;
  for (const q of world.players.values()) {
    if (!q || q.wild || q.npc || q.bot || q.dead || q.duel) continue;
    fn(q);
  }
}

function regionName(r) {
  const n = REGIONS[r] && REGIONS[r].n;
  return typeof n === 'string' && n ? n : 'Region ' + r;
}

function regionMatch(world, q, region) {
  return !!(
    q &&
    Number.isFinite(q.x) &&
    Number.isFinite(q.y) &&
    typeof world.regionOf === 'function' &&
    world.regionOf(q.x, q.y) === region
  );
}

function playerPos(q) {
  return { x: Math.round(q.x), y: Math.round(q.y) };
}

function pushFeed(world, s) {
  if (!world.fx || typeof world.fx.push !== 'function') return;
  world.fx.push({ k: 'feed', s });
}

function pushTxt(world, s, q) {
  if (!world.fx || typeof world.fx.push !== 'function') return;
  const pos = playerPos(q);
  world.fx.push({ k: 'txt', s, x: pos.x, y: pos.y });
}

function clearState(st) {
  st.cur = null;
  st.inside.clear();
  st.gifted.clear();
}

function nightNow(world) {
  if (typeof world.isNight !== 'function') return true;
  try {
    return !!world.isNight();
  } catch {
    return false;
  }
}

function safeTime(world) {
  return Number.isFinite(world.time) ? world.time : 0;
}

function safeStep(dt) {
  return Number.isFinite(dt) && dt > 0 ? Math.min(dt, 1) : 0;
}

function slotFor(time) {
  return Math.floor((time - FIRST) / CYCLE);
}

function rollOn(world, slot) {
  const threshold = Math.round(CHANCE * 1000);
  return hash32(world.seed, SALT, slot, 'on') % 1000 < threshold;
}

function regionFor(world, slot) {
  if (!REGIONS.length) return 0;
  return hash32(world.seed, SALT, slot, 'r') % REGIONS.length;
}

function startOrb(world, q) {
  if (typeof world.spawnOrb !== 'function') return;
  world.spawnOrb(ORB, Math.round(q.x) + 16, Math.round(q.y) + 8);
}

function grantBond(world, q) {
  if (typeof world.gainBond !== 'function') return;
  world.gainBond(q, BOND);
}

// Drops the previous slot's aurora. A live aurora announces its fade; a telegraph is silent.
function finishOpen(world, st) {
  const cur = st.cur;
  if (cur && cur.live) pushFeed(world, MSG.fade(regionName(cur.region)));
  clearState(st);
}

// Transition from the 6 s telegraph into the 24 s live window.
function goLive(world, st, cur) {
  cur.ph = 1;
  cur.t = ACTIVE;
  cur.live = true;
  pushFeed(world, MSG.live(regionName(cur.region)));
  forEachHuman(world, (q) => {
    if (!isHuman(q) || !regionMatch(world, q, cur.region) || st.gifted.has(q.id)) return;
    st.gifted.add(q.id);
    startOrb(world, q);
    pushTxt(world, MSG.gift(regionName(cur.region)), q);
  });
}

// Accumulates live seconds under the aurora and pays out one bond per BOND_EVERY seconds.
function liveStep(world, st, cur, safeDt) {
  forEachHuman(world, (q) => {
    if (!isHuman(q) || !regionMatch(world, q, cur.region)) return;
    const prev = st.inside.get(q.id) || 0;
    let acc = prev + safeDt;
    let blessed = false;
    while (acc >= BOND_EVERY) {
      acc -= BOND_EVERY;
      grantBond(world, q);
      blessed = true;
    }
    st.inside.set(q.id, acc);
    if (blessed) pushTxt(world, MSG.blessing(), q);
  });
}

function endWindow(world, st, cur) {
  if (cur && cur.live) pushFeed(world, MSG.fade(regionName(cur.region)));
  clearState(st);
}

// Handle a brand new slot: close any open aurora, roll the seed hash and open a telegraph.
function openSlot(world, st, slot) {
  if (st.cur) finishOpen(world, st);
  st.slot = slot;
  clearState(st);
  if (!rollOn(world, slot)) return;
  const region = regionFor(world, slot);
  st.cur = { slot, region, ph: 0, t: TELEGRAPH, live: false };
  pushFeed(world, MSG.watch(regionName(region)));
}

// Advance the open aurora for the current slot by one clamped step.
function stepCur(world, st, safeDt) {
  const cur = st.cur;
  if (!cur) return;
  cur.t -= safeDt;
  if (cur.ph === 0) {
    if (cur.t <= 0) goLive(world, st, cur);
    return;
  }
  liveStep(world, st, cur, safeDt);
  if (cur.t <= 0) endWindow(world, st, cur);
}

// The core rule: called once per world tick after stepHosted.
export function tick(world, dt) {
  const st = ensure(world);
  if (!st) return;
  if (world.over || world.mode === 'br') {
    clearState(st);
    return;
  }
  const safeDt = safeStep(dt);
  const time = safeTime(world);
  if (time < FIRST) return;
  if (!nightNow(world)) {
    if (st.cur) clearState(st);
    return;
  }
  const slot = slotFor(time);
  if (slot !== st.slot) openSlot(world, st, slot);
  else stepCur(world, st, safeDt);
}

export function init(world) {
  ensure(world);
}

// Compact snapshot for the client sky ribbons and HUD banner:
// { a: [phase, region, remainingSeconds] | null }.
export function snapshot(world) {
  const st = world && S.get(world);
  const cur = st && st.cur;
  if (!cur) return { a: null };
  return {
    a: [cur.ph | 0, cur.region | 0, Math.ceil(Math.max(0, cur.t))],
  };
}

// Shared read-only helper: current aurora phase row for UI or tests, or null.
export function auroraState(world) {
  const st = world && S.get(world);
  const cur = st && st.cur;
  if (!cur) return null;
  return {
    slot: cur.slot,
    region: cur.region,
    regionName: regionName(cur.region),
    phase: cur.ph | 0,
    live: !!cur.live,
    remaining: Math.ceil(Math.max(0, cur.t)),
  };
}

// Pure schedule probe: does a seeded slot roll an aurora, and in which region?
export function auroraSlot(seed, slot) {
  const s = Number.isFinite(slot) ? Math.floor(slot) : 0;
  const threshold = Math.round(CHANCE * 1000);
  const on = hash32(seed, SALT, s, 'on') % 1000 < threshold;
  if (!on) return { on: false, region: -1, name: '' };
  const region = REGIONS.length ? hash32(seed, SALT, s, 'r') % REGIONS.length : 0;
  return { on: true, region, name: regionName(region) };
}

// Pure time probe: the slot index active at a world time, or -1 before FIRST.
export function slotAt(time) {
  if (!Number.isFinite(time) || time < FIRST) return -1;
  return slotFor(time);
}

// Pure time probe: world time (seconds) at which the next slot opens.
export function nextSlotTime(time) {
  if (!Number.isFinite(time) || time < FIRST) return FIRST;
  const slot = slotFor(time);
  const start = FIRST + slot * CYCLE;
  return start > time ? start : start + CYCLE;
}

// Pure time probe: seconds remaining until the next slot opens (0 on a slot boundary).
export function untilNextSlot(time) {
  if (!Number.isFinite(time) || time < FIRST) return FIRST - (Number.isFinite(time) ? time : 0);
  return Math.max(0, nextSlotTime(time) - time);
}

// Whether a player currently stands inside the live aurora region.
export function underAurora(world, q) {
  const st = world && S.get(world);
  const cur = st && st.cur;
  if (!cur || !cur.live) return false;
  return regionMatch(world, q, cur.region);
}

// Pure schedule preview: timings for the aurora seeded into a slot, or null when it stays dark.
export function auroraWindow(seed, slot) {
  const s = Number.isFinite(slot) ? Math.floor(slot) : 0;
  const rolled = auroraSlot(seed, s);
  if (!rolled.on) return null;
  const at = FIRST + s * CYCLE;
  return {
    slot: s,
    at,
    watchAt: at,
    liveAt: at + TELEGRAPH,
    endAt: at + TELEGRAPH + ACTIVE,
    region: rolled.region,
    name: rolled.name,
  };
}

// Pure phase probe within a slot window: 0 telegraph, 1 live, -1 outside any aurora window.
export function auroraPhase(seed, slot, elapsed) {
  const win = auroraWindow(seed, slot);
  if (!win || !Number.isFinite(elapsed) || elapsed < 0) return -1;
  if (elapsed < TELEGRAPH) return 0;
  if (elapsed < TELEGRAPH + ACTIVE) return 1;
  return -1;
}

// Text helpers exposed for the feed/HUD consumers.
export function auroraLabel(region) {
  return regionName(region | 0);
}

export const AURORA_FEED = Object.freeze({
  watch: MSG.watch,
  live: MSG.live,
  fade: MSG.fade,
  blessing: MSG.blessing,
  gift: MSG.gift,
  nightOnly: MSG.nightOnly,
});

export default {
  id: 'aurora-sky',
  on: true,
  init,
  tick,
  snapshot,
};
