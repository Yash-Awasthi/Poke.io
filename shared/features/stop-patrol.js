// BR-RESSTOPS: server-authoritative research stop claims (shared feature).
// A living human within 60 px of a town's deterministic stop can claim it once per 120 s cooldown,
// receiving a Rare Candy orb at their feet. Stop positions are always recomputed from world.seed and
// world.towns; client coordinates and client timers are never trusted. Per-world state lives in a
// WeakMap and cooldown math uses world.time only: deterministic, no RNG, no clocks, no DOM.
import {
  RESEARCH_STOP,
  RESEARCH_STOP_FEED,
  researchStops,
  stopReady,
  stopCooldownLeft,
  claimResearchStop,
} from '../researchStops.js';

const NEAR_MAX = 8; // maximum nearest-stop rows exposed in the snapshot
const NAME_MAX = 20; // maximum town-name length kept per snapshot row
const ORB = 'rare-candy'; // orb kind spawned on a successful claim
const SALT_DX = 22; // orb spawn offset east of the claimer (px)
const SALT_DY = 6; // orb spawn offset south of the claimer (px)

const MSG = Object.freeze({
  far: () => 'Too far from the research stop - stand within 60 px',
  invalid: () => 'That research stop does not exist',
  busy: () => 'Research stops are unavailable right now',
  claimed: name => `Research stop ${name}: Rare Candy orb received!`,
  feed: (who, name) => `${who} claimed the research stop in ${name}!`,
  noStops: () => 'No research stops in this world',
});

// Per-world state: { stops, byId, ledgers, built }. Kept off the world object itself.
const S = new WeakMap();

/** Create a blank state record for one world. */
function blankState() {
  return {
    stops: [],
    byId: new Map(),
    ledgers: new Map(),
    built: false,
  };
}

/** Return the per-world state, creating it lazily. */
function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

/** Town list of a world; missing or malformed lists behave as empty. */
function townList(world) {
  return world && Array.isArray(world.towns) ? world.towns : [];
}

/** Copy one deterministic stop into a plain internal row; null when malformed. */
function sanitizeStop(s) {
  if (!s || !Number.isFinite(s.x) || !Number.isFinite(s.y)) return null;
  return {
    id: s.id | 0,
    town: s.town | 0,
    n: String(s.n || ''),
    region: s.region | 0,
    x: s.x,
    y: s.y,
  };
}

/**
 * Build the deterministic stop table once per world from the seed and the real town list.
 * Rows are plain copies so downstream code cannot mutate the frozen source records.
 */
function ensureStops(world, st) {
  if (st.built) return st.stops;
  st.built = true;
  const rows = researchStops(world.seed, townList(world));
  const stops = [];
  const byId = new Map();
  for (const raw of rows) {
    const row = sanitizeStop(raw);
    if (!row || byId.has(row.id)) continue;
    stops.push(row);
    byId.set(row.id, row);
  }
  st.stops = stops;
  st.byId = byId;
  return stops;
}

/** Normalized ledger key for a player id. */
function ledgerKey(pid) {
  return Number.isFinite(pid) ? pid | 0 : -1;
}

/** Per-player cooldown ledger compatible with stopReady, stopCooldownLeft and claimResearchStop. */
function ledgerOf(st, pid) {
  const key = ledgerKey(pid);
  let ledger = st.ledgers.get(key);
  if (!ledger) {
    ledger = { last: {} };
    st.ledgers.set(key, ledger);
  }
  return ledger;
}

/** A player that may claim stops: alive, present, human-controlled and not duelling. */
function isDriver(p) {
  return !!(p && !p.wild && !p.npc && !p.bot && !p.dead && !p.duel);
}

/** Snapshot eligibility: living humans only (duels are allowed to be listed). */
function isLivingHuman(p) {
  return !!(p && !p.wild && !p.npc && !p.bot && !p.dead);
}

/** The world's player map when it exposes Map-like access, otherwise null. */
function playerMap(world) {
  const players = world && world.players;
  return players && typeof players.get === 'function' && typeof players.values === 'function'
    ? players
    : null;
}

/** Resolve the authoritative actor record from the live player map, falling back to the passed object. */
function resolveActor(world, p) {
  const map = playerMap(world);
  const id = p && Number.isFinite(p.id) ? p.id : null;
  const live = map && id !== null ? map.get(id) : null;
  return live || p || null;
}

/** Integer player id for fx entries; missing ids collapse to 0. */
function actorId(p) {
  return p && Number.isFinite(p.id) ? p.id | 0 : 0;
}

/** Display name used in the world feed; blank or missing names become Trainer. */
function actorName(p) {
  const name = p && p.name;
  return typeof name === 'string' && name.length ? name : 'Trainer';
}

/** Both coordinates must be finite numbers. */
function finitePoint(x, y) {
  return Number.isFinite(x) && Number.isFinite(y);
}

/** Safe integer coordinate for fx entries; non-finite values collapse to 0. */
function px(v) {
  return Number.isFinite(v) ? Math.round(v) : 0;
}

/** Push one fx entry when the world exposes an fx list. */
function pushFx(world, entry) {
  if (world && Array.isArray(world.fx)) world.fx.push(entry);
}

/** Personal text line shown to one player. */
function tell(world, me, text) {
  pushFx(world, {
    k: 'txt',
    id: actorId(me),
    x: px(me && me.x),
    y: px(me && me.y),
    s: String(text),
  });
}

/** World feed line anchored at the stop's position. */
function announce(world, who, stop) {
  pushFx(world, {
    k: 'feed',
    s: MSG.feed(who, stop.n),
    x: px(stop.x),
    y: px(stop.y),
  });
}

/** Current world time in seconds; defaults to 0 when missing or malformed. */
function nowSec(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

/** Real world-space distance between an actor and a stop; Infinity on non-finite coordinates. */
function stopDistance(me, stop) {
  if (!me || !stop || !finitePoint(me.x, me.y) || !finitePoint(stop.x, stop.y)) return Infinity;
  return Math.hypot(me.x - stop.x, me.y - stop.y);
}

/**
 * Cooldown view of one stop for one ledger at nowSec.
 * @returns {{ready: boolean, left: number}}
 */
function stopStatus(ledger, stopId, now) {
  if (stopReady(ledger, stopId, now, RESEARCH_STOP.cooldown)) return { ready: true, left: 0 };
  return {
    ready: false,
    left: stopCooldownLeft(ledger, stopId, now, RESEARCH_STOP.cooldown),
  };
}

/** Personal claim confirmation line for a stop. */
function claimLine(stop) {
  return typeof RESEARCH_STOP_FEED.claimed === 'function'
    ? RESEARCH_STOP_FEED.claimed(stop.n)
    : MSG.claimed(stop.n);
}

/** Personal cooling line built from the authoritative remaining seconds. */
function coolingLine(ledger, stopId, now, res) {
  const fallback = stopStatus(ledger, stopId, now).left;
  const left = res && Number.isFinite(res.left) ? res.left : fallback;
  return RESEARCH_STOP_FEED.cooling(left);
}

/** Spawn the rare-candy orb beside the claimer using their rounded world position. */
function spawnReward(world, me) {
  if (typeof world.spawnOrb !== 'function') return false;
  const x = Math.round(me.x) + SALT_DX;
  const y = Math.round(me.y) + SALT_DY;
  if (!finitePoint(x, y)) return false;
  world.spawnOrb(ORB, x, y);
  return true;
}

/** Publish the reward orb, the personal confirmation line and the positioned feed line. */
function awardStop(world, me, stop) {
  spawnReward(world, me);
  tell(world, me, claimLine(stop));
  announce(world, actorName(me), stop);
}

/** Nearest stop row to a point by squared distance, or null when none has finite coordinates. */
function nearestStop(st, x, y) {
  if (!st || !Array.isArray(st.stops) || !finitePoint(x, y)) return null;
  let best = null;
  let bestD = Infinity;
  for (const row of st.stops) {
    if (!row || !finitePoint(row.x, row.y)) continue;
    const dx = row.x - x;
    const dy = row.y - y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = row;
    }
  }
  return best;
}

/** World-level gates shared by every claim attempt. */
function claimAllowed(world, me) {
  if (!me || !isDriver(me)) return false;
  if (world.over) return false;
  if (world.mode === 'br') return false;
  return true;
}

/** Parse the requested town id without ever trusting coordinate fields from the message. */
function parseStopId(msg) {
  return msg && Number.isFinite(msg.id) ? msg.id | 0 : -1;
}

/** Look up a stop in the authoritative internal table. */
function lookupStop(st, msg) {
  return st.byId.get(parseStopId(msg)) || null;
}

/** Prepare per-world state; stop positions are built only once the world has towns. */
export function init(world) {
  if (!world || typeof world !== 'object') return;
  const st = stateOf(world);
  if (townList(world).length) ensureStops(world, st);
}

/** Delete ledger entries whose player id is no longer present in the world's player map. */
function pruneLedgers(st, map) {
  if (!map || typeof map.has !== 'function') return;
  for (const pid of st.ledgers.keys()) {
    if (!map.has(pid) && !map.has(String(pid))) st.ledgers.delete(pid);
  }
}

/** Tick hook: prune cooldown ledgers of players that left the world. */
export function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  const st = S.get(world);
  if (!st) return;
  pruneLedgers(st, playerMap(world));
  void dt;
}

/**
 * Handle { f: 'stop-patrol', op: 'claim', id: townId }.
 * All validation is world-authoritative: actor liveness, stop existence, real distance and cooldown.
 */
export function input(world, p, msg) {
  if (!world || !msg || typeof msg !== 'object' || msg.op !== 'claim') return;
  const st = stateOf(world);
  const me = resolveActor(world, p);
  if (!claimAllowed(world, me)) {
    tell(world, me, MSG.busy());
    return;
  }
  ensureStops(world, st);
  if (!st.stops.length) {
    tell(world, me, MSG.noStops());
    return;
  }
  const stop = lookupStop(st, msg);
  if (!stop) {
    tell(world, me, MSG.invalid());
    return;
  }
  if (!(stopDistance(me, stop) <= RESEARCH_STOP.radius)) {
    tell(world, me, MSG.far());
    return;
  }
  const now = nowSec(world);
  const ledger = ledgerOf(st, me.id);
  const res = claimResearchStop(ledger, stop.id, now, RESEARCH_STOP.cooldown);
  if (!res || !res.ok) {
    if (res && res.reason === 'cooldown') tell(world, me, coolingLine(ledger, stop.id, now, res));
    else tell(world, me, MSG.invalid());
    return;
  }
  awardStop(world, me, stop);
}

/** Compact snapshot row [pid, stopId, stopX, stopY, cooldownLeftSec, townName] for one player. */
function nearRow(st, q, now) {
  const stop = nearestStop(st, q.x, q.y);
  if (!stop) return null;
  const status = stopStatus(ledgerOf(st, q.id), stop.id, now);
  const left = Math.ceil(status.left);
  return [
    actorId(q),
    stop.id | 0,
    Math.round(stop.x) | 0,
    Math.round(stop.y) | 0,
    Math.max(0, Number.isFinite(left) ? left : 0) | 0,
    String(stop.n).slice(0, NAME_MAX),
  ];
}

/** Collect up to NEAR_MAX nearest-stop rows for living humans with finite coordinates. */
function collectNear(st, map, now) {
  const rows = [];
  if (!map) return rows;
  for (const q of map.values()) {
    if (rows.length >= NEAR_MAX) break;
    if (!isLivingHuman(q)) continue;
    if (!finitePoint(q.x, q.y)) continue;
    const row = nearRow(st, q, now);
    if (row) rows.push(row);
  }
  return rows;
}

/**
 * Snapshot fragment: { n, r } where n is the stop count and r holds up to NEAR_MAX rows of
 * [pid, stopId, stopX, stopY, cooldownLeftSec, townName] for living humans, nearest stop each.
 */
export function snapshot(world) {
  if (!world || typeof world !== 'object') return { n: 0, r: [] };
  const st = stateOf(world);
  ensureStops(world, st);
  const rows = collectNear(st, playerMap(world), nowSec(world));
  return { n: st.stops.length | 0, r: rows };
}

export default { id: 'stop-patrol', on: true, init, tick, input, snapshot };
