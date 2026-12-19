// Rally beacon: deterministic scheduled shared exploration events with history.
// Separate from the host-started survey rally (world.survey). No RNG, no Date, no DOM.
import { hash32 } from '../hosted.js';
import { TILE } from '../map.js';

const FIRST = 45;
const CYCLE = 180;
const CHANCE = 0.6;
const TELEGRAPH = 10;
const ACTIVE = 30;
const RADIUS = 160;
const NEED = 10;
const HIST_MAX = 4;
const EXP_MUL = 2;
const BOND = 1;
const SALT = 'rally-beacon';

const MSG = Object.freeze({
  telegraph: name => `Rally beacon announced at ${name}!`,
  live: name => `The rally at ${name} is live for 30 s!`,
  progress: (name, have, need) => `Rally at ${name}: ${have}/${need} charged`,
  done: (name, count) => `Rally at ${name} complete! ${count} trainer${count === 1 ? '' : 's'} answered.`,
  faded: name => `The rally at ${name} faded with no reward.`,
  reward: () => 'Rally reward: 2x EXP, +1 bond, rare candy!',
  feedDone: (name, who, count) => `Rally at ${name} complete! ${who} and ${count} trainer${count === 1 ? '' : 's'} shared the spoils.`,
});

// Per-world state, keyed by the world object; never stored on the world itself.
const S = new WeakMap();

/**
 * Fresh state record for one world.
 * slot: last processed 180 s slot index.
 * cur: active or telegraphing beacon or null.
 * charge: shared charge accumulated in the current event.
 * inside: ids of humans currently inside the ring.
 * contributors: ids of humans that were inside at least once this event.
 * hist: completed events as [siteId, winners] rows, capped to HIST_MAX.
 * tAcc: reserved per-player accumulator map (unused by the base flow).
 * started: true once tick has processed a valid world time.
 */
function freshState() {
  return {
    slot: -1,
    cur: null,
    charge: 0,
    inside: new Set(),
    contributors: new Set(),
    hist: [],
    tAcc: new Map(),
    started: false,
  };
}

/** Fetch or lazily create the state for a world. */
function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = freshState();
    S.set(world, st);
  }
  return st;
}

/** True when q is a living human trainer (not wild, NPC, bot or dead). */
function isHuman(q) {
  return !!q && !q.wild && !q.npc && !q.bot && !q.dead;
}

/** Living human trainers only: bots, wilds, NPCs and the dead never charge or get rewards. */
function humans(world) {
  const out = [];
  const list = world && world.players;
  if (!list || typeof list.values !== 'function') return out;
  for (const q of list.values()) {
    if (isHuman(q)) out.push(q);
  }
  return out;
}

/** Finite number coercion with a fallback; keeps snapshot and fx compact. */
function num(v, fallback = 0) {
  return Number.isFinite(v) ? v : fallback;
}

/** Rounded integer coordinate. */
function coord(v) {
  return Math.round(num(v, 0));
}

/** Push one fx row onto the world feed list when present. */
function pushFx(world, fx) {
  if (world && Array.isArray(world.fx)) world.fx.push(fx);
}

/** Push a shared announcement row with the event position. */
function pushFeed(world, text, x, y) {
  pushFx(world, { k: 'feed', s: text, x: coord(x), y: coord(y) });
}

/** Push a personal text row above a player at the given position. */
function pushTxtAt(world, id, x, y, text) {
  pushFx(world, { k: 'txt', id, x: coord(x), y: coord(y), s: text });
}

/** Push a personal text row above a player. */
function pushTxt(world, q, text) {
  pushTxtAt(world, q.id, num(q.x, 0), num(q.y, 0), text);
}

/** Rounded centroid of living humans, or (0, 0) when none exist. */
function humanCentroid(world) {
  const hs = humans(world);
  if (!hs.length) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const q of hs) {
    sx += num(q.x, 0);
    sy += num(q.y, 0);
  }
  return { x: Math.round(sx / hs.length), y: Math.round(sy / hs.length) };
}

/** Pick from world.sites by hash; null when the table is empty or unusable. */
function pickSite(world, slot) {
  if (!Array.isArray(world.sites) || !world.sites.length) return null;
  const s = world.sites[hash32(world.seed, SALT, slot, 's') % world.sites.length];
  if (!s) return null;
  return {
    siteId: s.id | 0,
    name: String(s.n || s.type || 'Site'),
    x: coord(s.x),
    y: coord(s.y),
  };
}

/** Pick from world.towns by hash; site ids are encoded as -(id) - 1. */
function pickTown(world, slot) {
  if (!Array.isArray(world.towns) || !world.towns.length) return null;
  const t = world.towns[hash32(world.seed, SALT, slot, 't') % world.towns.length];
  if (!t) return null;
  return {
    siteId: -(t.id | 0) - 1,
    name: String(t.n || 'Town'),
    x: coord(t.x),
    y: coord(t.y),
  };
}

/** Deterministic site/town choice from seed, slot and the world tables. */
function pickBeacon(world, slot) {
  const site = pickSite(world, slot);
  if (site) return site;
  const town = pickTown(world, slot);
  if (town) return town;
  const c = humanCentroid(world);
  return { siteId: -1, name: 'Open Field', x: c.x, y: c.y };
}

/** Roll the 60% slot chance and build the event row, or null. */
function scheduleFor(world, slot) {
  if (hash32(world.seed, SALT, slot, 'on') % 1000 >= Math.round(CHANCE * 1000)) return null;
  if (!humans(world).length) return null;
  return { slot, ...pickBeacon(world, slot) };
}

/** Reset the registry feature state for a world. */
export function init(world) {
  const st = freshState();
  st.started = false;
  S.set(world, st);
}

/** Clear the active event, charge, ring occupants and contributor list. */
function resetEvent(st) {
  st.cur = null;
  st.charge = 0;
  st.inside.clear();
  st.contributors.clear();
}

/** Start a new slot: reset old event state and announce a telegraph when rolled. */
function startSlot(world, st, slot) {
  st.slot = slot;
  resetEvent(st);
  const row = scheduleFor(world, slot);
  if (!row) return;
  st.cur = { ...row, ph: 0, t: TELEGRAPH, announcedLive: false };
  pushFeed(world, MSG.telegraph(row.name), row.x, row.y);
}

/** True when q is within RADIUS pixels of the beacon position. */
function inRing(q, cur) {
  const dx = num(q.x, 0) - cur.x;
  const dy = num(q.y, 0) - cur.y;
  return Math.hypot(dx, dy) <= RADIUS;
}

/** Living humans currently inside the beacon ring. */
function gatherInside(hs, cur) {
  const inside = [];
  for (const q of hs) {
    if (inRing(q, cur)) inside.push(q);
  }
  return inside;
}

/** Record ring occupants and contributors for this tick. */
function markInside(st, inside) {
  st.inside.clear();
  for (const q of inside) {
    st.inside.add(q.id);
    st.contributors.add(q.id);
  }
}

/** Advance the telegraph phase; flip to active when the timer runs out. */
function tickTelegraph(world, st, cur, dt) {
  cur.t -= dt;
  if (cur.t > 0) return;
  cur.ph = 1;
  cur.t = ACTIVE;
  if (!cur.announcedLive) {
    cur.announcedLive = true;
    pushFeed(world, MSG.live(cur.name), cur.x, cur.y);
  }
}

/** Add charge for the time slice; announce whole-point progress to those inside. */
function chargeBeacon(world, st, cur, inside, dt) {
  const rate = Math.max(0, inside.length);
  const prev = st.charge;
  st.charge += rate * dt;
  const before = Math.floor(prev);
  const after = Math.floor(st.charge);
  if (after > before && inside.length) {
    const have = Math.min(NEED, after);
    for (const q of inside) pushTxt(world, q, MSG.progress(cur.name, have, NEED));
  }
}

/** Advance the active phase: charge, complete on NEED, or fade at timeout. */
function tickActive(world, st, cur, hs, dt) {
  const inside = gatherInside(hs, cur);
  markInside(st, inside);
  chargeBeacon(world, st, cur, inside, dt);
  if (st.charge >= NEED) {
    complete(world, st, cur, hs);
    return;
  }
  cur.t -= dt;
  if (cur.t <= 0) {
    pushFeed(world, MSG.faded(cur.name), cur.x, cur.y);
    resetEvent(st);
  }
}

/** Grant one contributor: 2x level-chunk EXP, +1 bond, a rare-candy orb and a text row. */
function rewardOne(world, q) {
  if (typeof world.gain === 'function' && typeof world.lvlChunk === 'function') {
    world.gain(q, world.lvlChunk(q) * EXP_MUL);
  }
  if (typeof world.gainBond === 'function') world.gainBond(q, BOND);
  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb('rare-candy', coord(q.x) + 18, coord(q.y));
  }
  pushTxt(world, q, MSG.reward());
}

/** Append a [siteId, winners] row to history and trim to HIST_MAX. */
function recordHistory(st, siteId, count) {
  st.hist.push([siteId | 0, count | 0]);
  const extra = st.hist.length - HIST_MAX;
  if (extra > 0) st.hist.splice(0, extra);
}

/** Pay every contributor, announce the result, record history and clear the event. */
function complete(world, st, cur, hs) {
  const winners = hs.filter(q => st.contributors.has(q.id));
  for (const q of winners) rewardOne(world, q);
  const who = winners[0]?.name || 'Trainers';
  pushFeed(world, MSG.feedDone(cur.name, who, winners.length), cur.x, cur.y);
  recordHistory(st, cur.siteId, winners.length);
  resetEvent(st);
}

/** World-time seconds clamped to a finite non-negative number. */
function worldTime(world) {
  return Math.max(0, num(world.time, 0));
}

/** Slot index for a world time, matching FIRST + slot * CYCLE windows. */
function slotAt(time) {
  return Math.floor((time - FIRST) / CYCLE);
}

/** Normalize dt to a non-negative finite step. */
function stepTime(dt) {
  return Number.isFinite(dt) && dt > 0 ? dt : 0;
}

/** True when the world is in a battle-royale or finished state that suppresses rallies. */
function suppress(world) {
  return !!world.over || world.mode === 'br';
}

/** Clear only the active beacon and contributors (battle-royale / game over path). */
function haltEvent(st) {
  st.cur = null;
  st.contributors.clear();
}

/** Advance a live beacon for one tick, depending on its phase. */
function advanceBeacon(world, st, hs, dt) {
  const cur = st.cur;
  if (!cur) return;
  if (cur.ph === 0) tickTelegraph(world, st, cur, dt);
  else tickActive(world, st, cur, hs, dt);
}

/** Shared feature tick: schedule slots, run the telegraph, then the active window. */
export function tick(world, dt) {
  if (!world) return;
  const st = stateOf(world);
  if (suppress(world)) {
    haltEvent(st);
    return;
  }
  const hs = humans(world);
  if (!hs.length) return;
  const time = worldTime(world);
  if (time < FIRST) return;
  const step = stepTime(dt);
  if (!st.started) st.started = true;
  const slot = slotAt(time);
  if (slot !== st.slot) {
    startSlot(world, st, slot);
    return;
  }
  advanceBeacon(world, st, hs, step);
}

/** Compact beacon row for the snapshot, or null when no event is current. */
function beaconRow(st) {
  const cur = st.cur;
  if (!cur) return null;
  return [
    cur.ph | 0,
    cur.x | 0,
    cur.y | 0,
    Math.ceil(Math.max(0, num(cur.t, 0))),
    Math.min(NEED, Math.floor(Math.max(0, num(st.charge, 0)))),
    NEED,
  ];
}

/** Compact history rows, newest last, already capped at HIST_MAX. */
function historyRows(st) {
  return st.hist.slice(-HIST_MAX).map(r => [r[0] | 0, r[1] | 0]);
}

/** Snapshot fragment merged at snap.f['rally-beacon']; always small and total. */
export function snapshot(world) {
  const st = world ? S.get(world) : null;
  if (!st) return { b: null, h: [] };
  return { b: beaconRow(st), h: historyRows(st) };
}

export default { id: 'rally-beacon', on: true, init, tick, snapshot };
