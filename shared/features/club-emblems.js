// LAN club membership, shared weekly club objectives and per-member reward claims.
// Registry feature (card 9-2a): state lives in a WeakMap keyed by the world so profile
// ledgers and world.featureState are never touched. No RNG, clocks or DOM are used;
// every count is driven by world events passed to onEvent during the tick.

import { CLUBS } from '../clubs.js';
import { DAY } from '../world/util.js';

const ID = 'club-emblems';
const WEEK_LEN = 7 * DAY;
const PLAYER_CAP = 16;
const COUNT_PAD = 1000;

// Weekly objective for each club, index-aligned with CLUBS.
const WEEKLY = Object.freeze([
  Object.freeze({ kind: 'find', need: 6, label: 'Discover 6 sites or relics' }),
  Object.freeze({ kind: 'treat', need: 10, label: 'Collect 10 treat orbs' }),
  Object.freeze({ kind: 'ko', need: 20, label: 'Knock out 20 wild Pokemon' }),
  Object.freeze({ kind: 'pick', need: 40, label: 'Pick up 40 orbs' }),
]);

// All player-facing lines and the feed line for the weekly reset.
const MSG = Object.freeze({
  unknownClub: 'Unknown club.',
  down: 'Not while you are down.',
  notInClub: 'You are not in a club.',
  joinFirst: 'Join a club first.',
  claimed: 'Weekly club reward already claimed this week.',
  weekReset: 'A new club week begins: weekly objectives have reset.',
  join: (c) => `LAN club: joined ${c.n} — ${c.motto}`,
  already: (c) => `Already in ${c.n}.`,
  joinFeed: (who, c) => `${who} joined ${c.n}!`,
  left: (c) => `Left ${c.n}.`,
  progress: (c, row, have) => `${c.n} weekly objective: ${have}/${row.need} so far.`,
  reward: (c) => `${c.n} weekly reward: Rare Candy and +2 bond!`,
  completeFeed: (c, row) => `${c.n} completed its weekly objective: ${row.label}!`,
  completeTxt: (c) => `${c.n} weekly objective complete — press claim for your reward.`,
  inspectClub: (c, row, have, count, done) =>
    `LAN club ${c.n}: ${row.label} ${have}/${row.need} (${count} members)${done ? ' — complete' : ''}.`,
  objective: (c, have, need) => `${c.n} ${have}/${need}`,
  inspectNone: (rows) => `No LAN club joined. Weekly objectives: ${rows.join(', ')}`,
});

// ---------------------------------------------------------------------------
// Per-world state and week bookkeeping
// ---------------------------------------------------------------------------

// Per-world state; world.featureState is intentionally never read or written.
const S = new WeakMap();

/** Build a fresh weekly state record for one world. */
function blankState() {
  return {
    week: -1,
    counts: [0, 0, 0, 0],
    done: [false, false, false, false],
    members: new Map(),
    claims: new Map(),
    ready: [false, false, false, false],
  };
}

/** Whether ci is a valid club index into CLUBS / WEEKLY. */
function validClub(ci) {
  return Number.isInteger(ci) && ci >= 0 && ci < WEEKLY.length;
}

/** Fetch the world state, creating it lazily for callers that bypass init. */
function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

/** Reset weekly progress, completion flags, readiness and claim masks. */
function resetWeek(st) {
  for (let ci = 0; ci < WEEKLY.length; ci++) {
    st.counts[ci] = 0;
    st.done[ci] = false;
    st.ready[ci] = false;
  }
  st.claims.clear();
}

/** Current weekly index from world.time (2520 seconds per week). */
function weekOf(world) {
  const time = world && world.time;
  return Number.isFinite(time) ? Math.floor(time / WEEK_LEN) : 0;
}

/** The players Map of a world, or null when the world is malformed. */
function playersOf(world) {
  const players = world && world.players;
  if (!players || typeof players.get !== 'function') return null;
  return players;
}

/** Membership check that works with a Map or a minimal Map-like stub. */
function hasPlayer(players, pid) {
  if (!players) return false;
  if (typeof players.has === 'function') return players.has(pid);
  return players.get(pid) !== undefined;
}

/** Append one fx object when the world exposes an fx list. */
function pushFx(world, fx) {
  const list = world && world.fx;
  if (list && typeof list.push === 'function') list.push(fx);
}

/** Push a personal text line to one player id. */
function sendTxt(world, p, s) {
  if (!p) return;
  pushFx(world, { k: 'txt', id: p.id, s });
}

/** Push one shared feed line. */
function sendFeed(world, s) {
  pushFx(world, { k: 'feed', s });
}

/** Count declared members that are still present in world.players. */
function memberCount(world, st, ci) {
  const players = playersOf(world);
  if (!players || !st || typeof players.values !== 'function') return 0;
  let count = 0;
  for (const pl of players.values()) {
    if (pl && st.members.get(pl.id) === ci) count++;
  }
  return count;
}

/** Living human trainers are the only players who receive completion txt lines. */
function isLivingHuman(p) {
  return !!p && !p.dead && !p.bot && !p.wild && !p.npc;
}

/** Remove memberships and claim masks for players who left the world. */
function pruneState(world, st) {
  const players = playersOf(world);
  if (!players) return;
  for (const pid of Array.from(st.members.keys())) {
    if (!hasPlayer(players, pid)) st.members.delete(pid);
  }
  for (const pid of Array.from(st.claims.keys())) {
    if (!hasPlayer(players, pid)) st.claims.delete(pid);
  }
}

/**
 * Roll the week over when world.time enters a new 7-day block.
 * The first initialisation is silent; later rollovers push one feed line.
 */
function rollover(world, st) {
  const wk = weekOf(world);
  if (wk === st.week) return false;
  const prev = st.week;
  st.week = wk;
  resetWeek(st);
  if (prev >= 0 && wk > 0) sendFeed(world, MSG.weekReset);
  return true;
}

// ---------------------------------------------------------------------------
// Event matching and completion announcements
// ---------------------------------------------------------------------------

/** Check whether a matching fx counts for the given weekly kind. */
function matchesKind(kind, k, ev) {
  if (kind === 'find') return k === 'disc' || k === 'relic';
  if (kind === 'treat') {
    return (
      k === 'pick' &&
      typeof ev.it === 'string' &&
      ev.it !== 'e' &&
      ev.it !== 'x' &&
      ev.it !== 'poke-ball'
    );
  }
  if (kind === 'ko') return k === 'ko' && ev.w === 1;
  if (kind === 'pick') return k === 'pick';
  return false;
}

/** Resolve the player id that owns an event, or undefined when it cannot count. */
function eventOwner(ev, k) {
  if (k === 'ko') {
    if (ev.w !== 1) return undefined;
    return ev.by;
  }
  return ev.id;
}

/** Announce completion and tell every living declared member to claim. */
function announceComplete(world, st, ci) {
  const club = CLUBS[ci];
  const row = WEEKLY[ci];
  st.ready[ci] = true;
  sendFeed(world, MSG.completeFeed(club, row));
  const players = playersOf(world);
  if (!players || typeof players.values !== 'function') return;
  let sent = 0;
  for (const pl of players.values()) {
    if (sent >= PLAYER_CAP) break;
    if (!isLivingHuman(pl)) continue;
    if (st.members.get(pl.id) !== ci) continue;
    sendTxt(world, pl, MSG.completeTxt(club));
    sent++;
  }
}

// ---------------------------------------------------------------------------
// Player input operations
// ---------------------------------------------------------------------------

/** Resolve the acting player from a client message; only humans at the wheel act. */
function actingPlayer(world, p) {
  const players = playersOf(world);
  if (!players || !p) return null;
  const me = players.get(p.id);
  if (!me || me !== p || me.bot || me.wild || me.npc) return null;
  return me;
}

/** Apply a join request for a human trainer. */
function opJoin(world, st, me, msg) {
  const wanted = msg && typeof msg.club === 'string' ? msg.club : '';
  const ci = CLUBS.findIndex((c) => c.id === wanted);
  if (ci < 0) {
    sendTxt(world, me, MSG.unknownClub);
    return;
  }
  if (me.dead) {
    sendTxt(world, me, MSG.down);
    return;
  }
  const club = CLUBS[ci];
  if (st.members.get(me.id) === ci) {
    sendTxt(world, me, MSG.already(club));
    return;
  }
  st.members.set(me.id, ci);
  sendTxt(world, me, MSG.join(club));
  sendFeed(world, MSG.joinFeed(me.name || 'A trainer', club));
}

/** Remove a human trainer from their current club. */
function opLeave(world, st, me) {
  const old = st.members.get(me.id);
  if (!validClub(old)) {
    sendTxt(world, me, MSG.notInClub);
    return;
  }
  st.members.delete(me.id);
  sendTxt(world, me, MSG.left(CLUBS[old]));
}

/** Pay one weekly club reward to a declared member who has not claimed it yet. */
function opClaim(world, st, me) {
  const ci = st.members.get(me.id);
  if (!validClub(ci)) {
    sendTxt(world, me, MSG.joinFirst);
    return;
  }
  const club = CLUBS[ci];
  const row = WEEKLY[ci];
  if (!st.done[ci]) {
    const have = Math.min(st.counts[ci], row.need);
    sendTxt(world, me, MSG.progress(club, row, have));
    return;
  }
  const mask = st.claims.get(me.id) || 0;
  const bit = 1 << ci;
  if (mask & bit) {
    sendTxt(world, me, MSG.claimed);
    return;
  }
  st.claims.set(me.id, mask | bit);
  const x = Math.round(me.x) + 30;
  const y = Math.round(me.y);
  if (typeof world.spawnOrb === 'function') world.spawnOrb('rare-candy', x, y);
  if (typeof world.gainBond === 'function') world.gainBond(me, 2);
  sendTxt(world, me, MSG.reward(club));
}

/** Narrate the caller's club progress, or every club's progress when none is joined. */
function opInspect(world, st, me) {
  const ci = st.members.get(me.id);
  if (validClub(ci)) {
    const club = CLUBS[ci];
    const row = WEEKLY[ci];
    const have = Math.min(st.counts[ci], row.need);
    const count = memberCount(world, st, ci);
    const done = !!st.done[ci];
    sendTxt(world, me, MSG.inspectClub(club, row, have, count, done));
    return;
  }
  const rows = CLUBS.map((club, i) => {
    const need = WEEKLY[i].need;
    const have = Math.min(st.counts[i] || 0, need);
    return MSG.objective(club, have, need);
  });
  sendTxt(world, me, MSG.inspectNone(rows));
}

// ---------------------------------------------------------------------------
// Registry hooks
// ---------------------------------------------------------------------------

/** Initialise per-world feature state once; core calls init on every tick. */
function init(world) {
  if (!world || typeof world !== 'object') return;
  if (!S.has(world)) S.set(world, blankState());
}

/** Advance weekly rollover and prune disconnected players. */
function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  const st = stateOf(world);
  rollover(world, st);
  pruneState(world, st);
}

/** Count one matching world event for its owner's declared club. */
function onEvent(world, ev) {
  if (!world || typeof world !== 'object') return;
  const st = S.get(world);
  if (!st) return;
  const k = ev && ev.k;
  if (k !== 'disc' && k !== 'relic' && k !== 'ko' && k !== 'pick') return;
  if (weekOf(world) !== st.week) return;
  const pid = eventOwner(ev, k);
  if (pid === undefined || pid === null) return;
  const ci = st.members.get(pid);
  if (!validClub(ci)) return;
  const row = WEEKLY[ci];
  if (!matchesKind(row.kind, k, ev)) return;
  const cap = row.need + COUNT_PAD;
  st.counts[ci] = Math.min(st.counts[ci] + 1, cap);
  if (!st.done[ci] && st.counts[ci] >= row.need) {
    st.done[ci] = true;
    announceComplete(world, st, ci);
  }
}

/** Handle one client message addressed to this feature. */
function input(world, p, msg) {
  if (!world || typeof world !== 'object') return;
  const me = actingPlayer(world, p);
  if (!me) return;
  const op = msg && msg.op;
  if (op !== 'join' && op !== 'leave' && op !== 'claim' && op !== 'inspect') return;
  const st = stateOf(world);
  if (op === 'join') {
    opJoin(world, st, me, msg);
  } else if (op === 'leave') {
    opLeave(world, st, me);
  } else if (op === 'claim') {
    opClaim(world, st, me);
  } else {
    opInspect(world, st, me);
  }
}

/** Compact, numbers-only view consumed by the client HUD and smoke checks. */
function snapshot(world, p) {
  const st = S.get(world);
  if (!st) return undefined;
  const wk = st.week;
  const c = [];
  for (let ci = 0; ci < WEEKLY.length; ci++) {
    const raw = st && st.counts[ci] ? st.counts[ci] : 0;
    const need = WEEKLY[ci].need;
    const have = Math.min(raw, need);
    const count = st ? memberCount(world, st, ci) : 0;
    const done = st && st.done[ci] ? 1 : 0;
    c.push([ci, have, need, count, done]);
  }
  const m = [];
  const cl = [];
  if (st) {
    const players = playersOf(world);
    if (players && typeof players.values === 'function') {
      for (const pl of players.values()) {
        if (m.length >= PLAYER_CAP) break;
        if (!pl) continue;
        const ci = st.members.get(pl.id);
        if (validClub(ci)) m.push([pl.id, ci]);
      }
    }
    for (const [pid, mask] of st.claims) {
      if (cl.length >= PLAYER_CAP) break;
      if (mask !== 0) cl.push([pid, mask]);
    }
  }
  const earned = st.done.some(Boolean) || st.counts.some((n) => n > 0);
  if (m.length === 0 && cl.length === 0 && !earned) return undefined;
  return { wk, c, m, cl };
}

export default {
  id: ID,
  on: true,
  init,
  tick,
  input,
  snapshot,
  onEvent,
};
