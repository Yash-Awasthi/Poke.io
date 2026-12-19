// BR-RESSTOPS / BR-EGGS-S2: seeded three-town research circuit (shared feature).
// Every 12-minute world cycle picks three deterministic towns from world.towns. A living human
// standing within 60 px of one of those stops can claim it once per cycle: the stop position is
// always recomputed from world.seed and the town record, never taken from the client message.
// Claiming all three slots in the same cycle pays bonus EXP, bond and a rare-candy orb.
// Per-world state lives in a WeakMap; this module is deterministic and has no RNG, clocks or DOM.
import { RESEARCH_STOP, researchStopAtTown } from '../researchStops.js';
import { hash32 } from '../coop.js';

export const PERIOD = 720; // seconds per research-circuit cycle
export const SLOTS = 3; // towns visited per cycle
export const RADIUS = RESEARCH_STOP.radius; // claim radius in world pixels (60)
export const ROW_MAX = 8; // maximum player progress rows exposed in the snapshot
export const NAME_MAX = 20; // maximum town-name length kept per snapshot row
export const SALT = 'stop-circuit'; // hash salt separating this circuit from other seeded picks
export const BOND = 2; // bond awarded for a full circuit
export const EXP_MUL = 2; // level-chunk EXP multiplier for a full circuit
export const ORB_SLOT = 'e'; // orb spawned for each claimed slot
export const ORB_BONUS = 'rare-candy'; // orb spawned for completing all three slots

export const MSG = Object.freeze({
  newCircuit: names => `Town circuit: ${names} — claim all three this cycle!`,
  claim: (town, have) => `Circuit stop ${town} claimed (${have}/${SLOTS})`,
  already: () => 'This circuit stop is already claimed this cycle',
  far: () => 'Too far from a circuit stop - stand within 60 px',
  done: (who, names) => `${who} completed the town circuit: ${names}!`,
  reward: () => 'Circuit complete: 2x EXP, +2 bond and a Rare Candy orb!',
  busy: () => 'Town circuits are unavailable right now',
});

const FULL_MASK = (1 << SLOTS) - 1; // 3-bit mask with every circuit slot set
const CLAIM_ORB_DX = 14; // base eastward offset for a slot-orb spawn
const CLAIM_ORB_STEP = 6; // extra eastward offset per slot index
const CLAIM_ORB_DY = 6; // southward offset for a slot-orb spawn
const BONUS_ORB_DX = 24; // eastward offset for the completion orb
const BONUS_ORB_DY = -6; // northward offset for the completion orb

// Per-world state: { cyc, rows, prog } where prog maps player id to a 0..7 slot bitmask.
const S = new WeakMap();

/** True only for non-null objects, which are safe WeakMap keys and world records. */
function isObject(value) {
  return !!value && typeof value === 'object';
}

/** True when value is a usable finite number. */
function finite(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Finite coordinate rounded to the nearest integer, or 0 for malformed values. */
function roundCoord(value) {
  return finite(value) ? Math.round(value) : 0;
}

/** Integer player id for fx entries; missing or non-finite ids collapse to 0. */
function actorId(p) {
  return p && finite(p.id) ? p.id | 0 : 0;
}

/** Display name used in the completion feed; blank or missing names become Trainer. */
function actorName(p) {
  return p && p.name ? p.name : 'Trainer';
}

/** Push one fx entry when the world exposes a mutable fx list. */
function pushFx(world, entry) {
  if (world && Array.isArray(world.fx)) world.fx.push(entry);
}

/** Personal text line shown to one player, anchored at their rounded position. */
function tell(world, p, text) {
  pushFx(world, {
    k: 'txt',
    id: actorId(p),
    x: roundCoord(p && p.x),
    y: roundCoord(p && p.y),
    s: String(text),
  });
}

/** World feed line anchored at a circuit stop position. */
function pushFeed(world, text, x, y) {
  pushFx(world, {
    k: 'feed',
    s: String(text),
    x: finite(x) ? x : 0,
    y: finite(y) ? y : 0,
  });
}

/** The world's player map when it exposes Map-like access, otherwise null. */
function playerMap(world) {
  const players = world && world.players;
  if (!players || typeof players.get !== 'function' || typeof players.values !== 'function') {
    return null;
  }
  return players;
}

/** A living human trainer: present, not wild, not an NPC, not a bot and not dead. */
function isHuman(q) {
  return !!(q && !q.wild && !q.npc && !q.bot && !q.dead);
}

/** All living human trainers in the world's player map, in map iteration order. */
export function humans(world) {
  const map = playerMap(world);
  const out = [];
  if (!map) return out;
  for (const q of map.values()) {
    if (isHuman(q)) out.push(q);
  }
  return out;
}

/** Create a blank per-world state record. */
function blankState() {
  return {
    cyc: -1,
    rows: [],
    prog: new Map(),
  };
}

/** Return the per-world state, creating it lazily on first use. */
function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

/**
 * Build one internal circuit row for a chosen town at a given slot index.
 * The stop position comes from researchStopAtTown(seed, town); the computed stop is
 * authoritative, so malformed town coordinates fall back to the town record only when needed.
 * Returns null when no deterministic stop can be produced for the town.
 */
function circuitRow(seed, town, slot) {
  const stop = researchStopAtTown(seed, town);
  if (!stop) return null;
  const sx = finite(stop.x) ? stop.x : town.x;
  const sy = finite(stop.y) ? stop.y : town.y;
  return {
    slot: slot | 0,
    town: town.id | 0,
    n: String(stop.n || town.n || 'Town'),
    x: Math.round(sx),
    y: Math.round(sy),
  };
}

/**
 * Deterministic list of 1..SLOTS circuit rows for one cycle.
 * Towns with finite coordinates are filtered in order, then distinct indices are walked from a
 * seeded start with a seeded step until three are picked or the walk has visited the whole array.
 * Pure function of world.seed, cycle and town coordinates: zero RNG and no input mutation.
 */
export function circuitFor(world, cyc) {
  if (!isObject(world)) return [];
  const towns = Array.isArray(world.towns)
    ? world.towns.filter(t => t && finite(t.x) && finite(t.y))
    : [];
  if (!towns.length) return [];
  const total = towns.length;
  const start = hash32(world.seed, SALT, cyc, 'i') % total;
  const step = 1 + (hash32(world.seed, SALT, cyc, 'st') % Math.max(1, total - 1));
  const picked = [];
  const seen = new Set();
  for (let k = 0; k < total && picked.length < SLOTS; k++) {
    const idx = (start + k * step) % total;
    if (seen.has(idx)) continue;
    seen.add(idx);
    picked.push(towns[idx]);
  }
  const rows = [];
  for (const town of picked) {
    const row = circuitRow(world.seed, town, rows.length);
    if (row) rows.push(row);
  }
  return rows;
}

/** Current circuit cycle index derived only from authoritative world.time. */
export function cycOf(world) {
  const time = world && finite(world.time) ? world.time : 0;
  return Math.floor(Math.max(0, time) / PERIOD);
}

/** Whole seconds remaining in the current cycle for the snapshot countdown. */
function remainingSec(world) {
  const time = world && finite(world.time) ? world.time : 0;
  return Math.ceil(Math.max(0, PERIOD - (time % PERIOD)));
}

/**
 * Advance per-world circuit state to the cycle implied by world.time.
 * A changed cycle rerolls the three rows and clears every progress mask. When announce is true,
 * living humans present in the world see a positioned feed line for the new circuit.
 */
export function rollover(world, st, announce) {
  const cyc = cycOf(world);
  if (cyc === st.cyc) return;
  st.cyc = cyc;
  st.rows = circuitFor(world, cyc);
  st.prog.clear();
  if (announce && st.rows.length && humans(world).length) {
    const names = st.rows.map(r => r.n).join(', ');
    pushFeed(world, MSG.newCircuit(names), st.rows[0].x, st.rows[0].y);
  }
}

/** Delete progress entries whose player ids are no longer keys in world.players. */
function pruneProgress(world, st) {
  const map = world && world.players;
  if (!map || typeof map.has !== 'function') return;
  for (const pid of st.prog.keys()) {
    if (!map.has(pid)) st.prog.delete(pid);
  }
}

/**
 * Tick hook, called after stepHosted. Active circuits only advance while the world is running,
 * not in battle-royale mode, and at least one living human is present. The cycle rollover announces
 * the new circuit once; stale player progress from players who left is pruned afterward.
 */
export function tick(world, dt) {
  void dt;
  if (!isObject(world)) return;
  if (world.over || world.mode === 'br') return;
  if (!humans(world).length) return;
  const st = stateOf(world);
  rollover(world, st, true);
  pruneProgress(world, st);
}

/** Number of set bits among the three circuit slots. */
export function popcount(mask) {
  let count = 0;
  const bits = mask | 0;
  for (let i = 0; i < SLOTS; i++) {
    if (bits & (1 << i)) count++;
  }
  return count;
}

/** Resolve the authoritative actor from the live player map, falling back to the passed object. */
function resolveActor(world, p) {
  const map = playerMap(world);
  const id = p && p.id;
  const live = map && id !== undefined ? map.get(id) : null;
  return live || p || null;
}

/** Whether an actor may claim a circuit slot right now. */
function canClaim(world, me) {
  if (!me) return false;
  if (me.wild || me.npc || me.bot || me.dead || me.duel) return false;
  if (world.over || world.mode === 'br') return false;
  return true;
}

/** First circuit row within RADIUS of the actor, or null when none qualifies. */
function rowAt(st, me) {
  if (!me || !Array.isArray(st.rows)) return null;
  for (const row of st.rows) {
    if (!row) continue;
    if (Math.hypot(me.x - row.x, me.y - row.y) <= RADIUS) return row;
  }
  return null;
}

/** Spawn an orb when the world exposes spawnOrb; malformed or missing hooks are ignored. */
function spawnOrb(world, kind, x, y) {
  if (typeof world.spawnOrb !== 'function') return;
  world.spawnOrb(kind, x, y);
}

/** Spawn the single-slot orb at the claimer's feet, staggered by slot index. */
function spawnSlotOrb(world, me, slot) {
  const x = Math.round(me.x) + CLAIM_ORB_DX + slot * CLAIM_ORB_STEP;
  const y = Math.round(me.y) + CLAIM_ORB_DY;
  spawnOrb(world, ORB_SLOT, x, y);
}

/** Award the full-circuit payout: 2x level-chunk EXP, +2 bond, rare-candy orb and feed line. */
function grantReward(world, me, st, row) {
  if (typeof world.gain === 'function' && typeof world.lvlChunk === 'function') {
    world.gain(me, world.lvlChunk(me) * EXP_MUL);
  }
  if (typeof world.gainBond === 'function') world.gainBond(me, BOND);
  spawnOrb(world, ORB_BONUS, Math.round(me.x) + BONUS_ORB_DX, Math.round(me.y) + BONUS_ORB_DY);
  tell(world, me, MSG.reward());
  const names = st.rows.map(r => r.n).join(', ');
  pushFeed(world, MSG.done(actorName(me), names), row.x, row.y);
}

/**
 * Input hook for { f: 'stop-circuit', op: 'claim' }.
 * The actor is resolved from the authoritative player map. Ineligible actors receive a busy line.
 * On a valid claim the stop is matched by real distance to one of the current cycle's rows, the
 * slot bit is set once, an 'e' orb spawns and a personal confirmation line is sent. Completing all
 * three slots pays the full reward and publishes a positioned completion feed at the last stop.
 */
export function input(world, p, msg) {
  if (!isObject(world)) return;
  if (!msg || typeof msg !== 'object' || msg.op !== 'claim') return;
  const st = stateOf(world);
  const me = resolveActor(world, p);
  if (!canClaim(world, me)) {
    tell(world, me, MSG.busy());
    return;
  }
  rollover(world, st, false);
  if (!st.rows.length) {
    tell(world, me, MSG.far());
    return;
  }
  const row = rowAt(st, me);
  if (!row) {
    tell(world, me, MSG.far());
    return;
  }
  let mask = st.prog.get(me.id) | 0;
  const bit = 1 << row.slot;
  if (mask & bit) {
    tell(world, me, MSG.already());
    return;
  }
  mask |= bit;
  st.prog.set(me.id, mask);
  spawnSlotOrb(world, me, row.slot);
  tell(world, me, MSG.claim(row.n, popcount(mask)));
  if (mask === FULL_MASK) {
    grantReward(world, me, st, row);
  }
}

/** Compact snapshot rows: [slot, townId, x, y, truncatedTownName] for at most SLOTS stops. */
function snapshotRows(st) {
  return st.rows.slice(0, SLOTS).map(r => [
    r.slot | 0,
    r.town | 0,
    r.x | 0,
    r.y | 0,
    String(r.n || '').slice(0, NAME_MAX),
  ]);
}

/** Compact progress rows: [playerId, 3-bit mask] for at most ROW_MAX living humans. */
function snapshotProgress(world, st) {
  const rows = [];
  for (const q of humans(world)) {
    if (rows.length >= ROW_MAX) break;
    rows.push([q.id | 0, (st.prog.get(q.id) | 0) & FULL_MASK]);
  }
  return rows;
}

/**
 * Snapshot fragment: { c, t, r, p } where c is the cycle index, t the seconds left in the cycle,
 * r the three circuit stops and p the living humans' 3-bit claim masks. Calling the snapshot keeps
 * rows in sync with world.time without publishing a feed line.
 */
export function snapshot(world) {
  if (!isObject(world)) {
    return { c: 0, t: PERIOD, r: [], p: [] };
  }
  const st = stateOf(world);
  if (cycOf(world) !== st.cyc) rollover(world, st, false);
  return {
    c: st.cyc | 0,
    t: remainingSec(world),
    r: snapshotRows(st),
    p: snapshotProgress(world, st),
  };
}

/** Prepare per-world circuit state lazily; rows are computed on the first tick, input or snapshot. */
export function init(world) {
  if (!isObject(world)) return;
  stateOf(world);
}

export default { id: 'stop-circuit', on: true, init, tick, input, snapshot };
