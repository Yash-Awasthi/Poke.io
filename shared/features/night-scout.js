// Night scout feature: player-placed starlight flare beacons shared across one world.
// - A living human sending { f: 'night-scout', op: 'flare' } lights a beacon at their rounded
//   position for 25 s. Each player has a 2 s re-arm cooldown; pressing earlier answers with a
//   personal cooling line and spawns nothing.
// - At most four beacons are active per world; a fifth drops the oldest beacon by id.
// - Expiry and cooldown derive from world.time only, so paused worlds freeze consistently.
// - Zero RNG, zero Date, no DOM, no player row writes: beacons live in per-world WeakMap state
//   and surface as [x, y, leftSec, ownerId] rows under snap.f['night-scout'].
// - Client card 38-2b draws the light pools and countdown labels over night and dark vignettes.

const S = new WeakMap();

export const LIFE = 25;
export const MAX = 4;
export const CD = 2;
export const RADIUS_PX = 160;
export const SALT = 'night-scout';

const COORD_MAX = 1000000;
const COORD_MIN = 0;
const FEED_FALLBACK = 'A trainer';

export const MSG = Object.freeze({
  lit: (left) => `Starlight flare lit (${left} s).`,
  cooling: (sec) => `Flare re-arming (${sec}s).`,
  busy: () => 'Flares cannot be lit right now.',
  bad: () => 'Only a living trainer can light a flare.',
  feed: (name) => `${name} lit a starlight flare!`,
});

// --- small guards -----------------------------------------------------------

function isObj(v) {
  return (typeof v === 'object' && v !== null) || typeof v === 'function';
}

function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

// Resolve the authoritative player row when possible; fall back to the passed object.
function actor(world, p) {
  if (p && p.id != null && isObj(world) && world.players && typeof world.players.get === 'function') {
    const live = world.players.get(p.id);
    if (live) return live;
  }
  return p;
}

function validActor(me) {
  return (
    isHuman(me) &&
    !me.dead &&
    me.id != null &&
    Number.isFinite(me.x) &&
    Number.isFinite(me.y)
  );
}

// --- per-world state --------------------------------------------------------

function freshState() {
  return { beacons: [], next: 1, cd: new Map() };
}

function stateOf(world) {
  if (!isObj(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = freshState();
    S.set(world, st);
  }
  return st;
}

// Read-only lookup for snapshot: never creates state for a world without beacons.
function readState(world) {
  if (!isObj(world)) return null;
  return S.get(world) || null;
}

function beaconCount(st) {
  return st && Array.isArray(st.beacons) ? st.beacons.length : 0;
}

function hasRoom(st) {
  return beaconCount(st) < MAX;
}

function addBeacon(st, ownerId, x, y, expireAt) {
  const b = { id: st.next++, o: ownerId, x, y, t: expireAt };
  st.beacons.push(b);
  return b;
}

function lastFlare(st, pid) {
  return st && st.cd ? st.cd.get(pid) : undefined;
}

function armCooldown(st, pid, now) {
  if (st && st.cd) st.cd.set(pid, now);
}

// --- timing helpers ---------------------------------------------------------

function timeOf(world) {
  return isObj(world) && Number.isFinite(world.time) ? world.time : 0;
}

function coolingLeft(now, last) {
  const elapsed = now - last;
  return Math.ceil((CD - elapsed) * 10) / 10;
}

function isCooling(last, now) {
  return last != null && now - last < CD;
}

function isBusy(world, me) {
  return !!world.over || world.mode === 'br' || !!me.duel;
}

// Returns the personal cooling line when the player is still re-arming, else null.
function cooldownLine(st, pid, now) {
  const last = lastFlare(st, pid);
  if (!isCooling(last, now)) return null;
  return MSG.cooling(coolingLeft(now, last));
}

// --- position helpers -------------------------------------------------------

function clampCoord(v) {
  if (!Number.isFinite(v)) return COORD_MIN;
  const lo = Math.max(COORD_MIN, v);
  const hi = Math.min(COORD_MAX, lo);
  return Math.round(hi);
}

function beaconPos(me) {
  return [clampCoord(me.x), clampCoord(me.y)];
}

// --- fx push helpers --------------------------------------------------------

function pushFx(world, fx) {
  if (isObj(world) && Array.isArray(world.fx)) world.fx.push(fx);
}

function pushTxt(world, id, s) {
  pushFx(world, { k: 'txt', id, s });
}

function pushTxtAt(world, id, s, x, y) {
  pushFx(world, { k: 'txt', id, x, y, s });
}

function pushFeed(world, name, x, y) {
  pushFx(world, { k: 'feed', s: MSG.feed(name), x, y });
}

function refuse(world, id, line) {
  if (id != null) pushTxt(world, id, line);
}

function ownerName(me) {
  return me && typeof me.name === 'string' && me.name ? me.name : FEED_FALLBACK;
}

function announceFlare(world, me, x, y) {
  pushTxtAt(world, me.id, MSG.lit(LIFE), x, y);
  pushFeed(world, ownerName(me), x, y);
}

// --- beacon list helpers ----------------------------------------------------

function validBeacon(b) {
  return (
    !!b &&
    Number.isFinite(b.t) &&
    Number.isFinite(b.x) &&
    Number.isFinite(b.y) &&
    b.o != null
  );
}

function dropOldest(st) {
  if (!Array.isArray(st.beacons) || !st.beacons.length) return;
  st.beacons.sort((a, b) => a.id - b.id);
  st.beacons.shift();
}

function trimBeacons(st) {
  while (hasRoom(st) === false) dropOldest(st);
}

function liveBeacons(st, now) {
  if (!Array.isArray(st.beacons)) return [];
  const out = [];
  for (const b of st.beacons) {
    if (!validBeacon(b) || !(b.t > now)) continue;
    out.push(b);
  }
  return out;
}

function playersLike(world) {
  const pl = isObj(world) ? world.players : null;
  if (!pl || typeof pl.has !== 'function' || typeof pl.get !== 'function') return null;
  return pl;
}

function pruneCooldowns(st, players) {
  if (!st || !st.cd || !players) return;
  for (const pid of st.cd.keys()) {
    if (!players.has(pid)) st.cd.delete(pid);
  }
}

// --- input hook -------------------------------------------------------------

/**
 * Handle a routed feature message. Only { op: 'flare' } acts; anything else is ignored.
 * Rejected actors never throw and never spawn a beacon. Busy and cooling refusals push a
 * personal text line; a successful flare pushes the personal line plus a world feed line.
 *
 * @param {object} world authoritative world
 * @param {object} p player row (or actor-shaped object)
 * @param {{op?: string}} msg routed input message
 * @returns {void}
 */
export function input(world, p, msg) {
  if (!isObj(world)) return;
  if (!msg || typeof msg !== 'object' || msg.op !== 'flare') return;
  const st = stateOf(world);
  if (!st) return;

  const me = actor(world, p);
  if (!validActor(me)) {
    if (me && me.id != null) refuse(world, me.id, MSG.bad());
    return;
  }

  if (isBusy(world, me)) {
    refuse(world, me.id, MSG.busy());
    return;
  }

  const now = timeOf(world);
  const cooling = cooldownLine(st, me.id, now);
  if (cooling) {
    refuse(world, me.id, cooling);
    return;
  }

  armCooldown(st, me.id, now);
  trimBeacons(st);

  const [x, y] = beaconPos(me);
  addBeacon(st, me.id, x, y, now + LIFE);
  announceFlare(world, me, x, y);
}

// --- tick hook --------------------------------------------------------------

/**
 * Expire beacons against world.time and prune cooldown rows for departed players.
 * dt is intentionally unused: expiry reads world.time so paused worlds freeze together.
 *
 * @param {object} world authoritative world
 * @param {number} dt unused step delta
 * @returns {void}
 */
export function tick(world, dt) {
  if (!isObj(world)) return;
  const st = stateOf(world);
  if (!st) return;

  const now = timeOf(world);
  if (Array.isArray(st.beacons) && st.beacons.length) {
    st.beacons = st.beacons.filter((b) => !!b && b.t > now);
  }

  const players = playersLike(world);
  if (players) pruneCooldowns(st, players);
}

// --- snapshot hook ----------------------------------------------------------

function rowOf(b, now) {
  const left = Math.max(0, Math.ceil(b.t - now));
  return [b.x | 0, b.y | 0, left | 0, b.o | 0];
}

/**
 * Snapshot fragment merged at snap.f['night-scout'].
 * Rows are [x, y, leftSec, ownerId], capped at MAX; r carries the light radius in pixels.
 *
 * @param {object} world authoritative world
 * @param {object|null} p unused (called with null)
 * @returns {{ b: number[][], r: number }}
 */
export function snapshot(world, p) {
  const empty = { b: [], r: RADIUS_PX };
  if (!isObj(world)) return empty;
  const st = readState(world);
  if (!st) return empty;

  const now = timeOf(world);
  const active = liveBeacons(st, now);
  if (!active.length) return empty;

  if (active.length > MAX) active.splice(0, active.length - MAX);
  const rows = [];
  for (const b of active) rows.push(rowOf(b, now));
  return { b: rows, r: RADIUS_PX };
}

// --- default export ---------------------------------------------------------

export default { id: 'night-scout', on: true, input, tick, snapshot };
