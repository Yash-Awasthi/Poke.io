// Shared LAN club lifetime totals, member roster and club achievement tiers.
// Registry feature (card 41-1a): state lives in a per-world WeakMap so profile
// ledgers, world.featureState and player combat fields are never touched. No
// RNG, clocks or DOM are used; lifetime counts advance only from world fx
// events passed to onEvent during the tick.

import { CLUBS } from '../clubs.js';

const ID = 'club-achievements';
const COUNT_MAX = 10000;
const ROSTER_CAP = 16;
const MEMBER_TXT_CAP = 16;
const TIER_BITS = 4;
const TIER_MASK = (1 << TIER_BITS) - 1;

// Lifetime achievement tiers for each club, index-aligned with CLUBS.
// kind selects which world event counts toward the club's shared total.
export const CLUB_ACHIEVEMENTS = Object.freeze([
  Object.freeze({
    kind: 'disc',
    label: 'Trail Scouts',
    tiers: Object.freeze([5, 15, 40, 80]),
  }),
  Object.freeze({
    kind: 'treat',
    label: 'Treat Savers',
    tiers: Object.freeze([10, 30, 80, 150]),
  }),
  Object.freeze({
    kind: 'ko',
    label: 'Wild Busters',
    tiers: Object.freeze([10, 30, 80, 150]),
  }),
  Object.freeze({
    kind: 'relic',
    label: 'Relic Keepers',
    tiers: Object.freeze([2, 5, 10, 25]),
  }),
]);

// All player-facing lines, feed lines and tier announcements.
const MSG = Object.freeze({
  unknown: 'Unknown club.',
  dead: 'Not while you are down.',
  notInClub: 'You are not in a club.',
  join: (c) => `LAN club: joined ${c.n} — ${c.motto}`,
  already: (c) => `Already in ${c.n}.`,
  joinFeed: (who, c) => `${who} joined ${c.n}!`,
  left: (c) => `Left ${c.n}.`,
  tierFeed: (c, row, need) => `${c.n} club achievement: ${row.label} ${need}!`,
  tierTxt: (c, row, need) => `${c.n} ${row.label} ${need} unlocked!`,
  inspect: (c, row, count, tierN, next, members) =>
    next > 0
      ? `LAN club ${c.n}: ${count} ${row.label} lifetime, next tier ${next}, ${tierN}/${TIER_BITS} tiers, ${members} members.`
      : `LAN club ${c.n}: ${count} ${row.label} lifetime, all tiers earned, ${tierN}/${TIER_BITS} tiers, ${members} members.`,
  inspectNone: (parts) => `No LAN club joined. Club achievements: ${parts.join(', ')}.`,
  clubTier: (c, tierN) => `${c.n} ${tierN}/${TIER_BITS}`,
});

// ---------------------------------------------------------------------------
// Per-world state and actor guards
// ---------------------------------------------------------------------------

// Per-world state; world.featureState is intentionally never read or written.
const N = new WeakMap();

/** Build a fresh lifetime state record for one world. */
function blankState() {
  return {
    members: new Map(),
    counts: [0, 0, 0, 0],
    masks: [0, 0, 0, 0],
    tier: [0, 0, 0, 0],
  };
}

/** Return the world's state, creating it when the world is first seen. */
function ensureState(world) {
  let st = N.get(world);
  if (!st) {
    st = blankState();
    N.set(world, st);
  }
  return st;
}

/** Registry init hook: allocate state once per world. */
function init(world) {
  if (!world || typeof world !== 'object') return;
  ensureState(world);
}

/** Resolve the live player entity for a possibly stale client reference. */
function actorOf(world, p) {
  return world?.players?.get?.(p?.id) || p;
}

/** True only for a real, living human trainer record. */
function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

// ---------------------------------------------------------------------------
// Fx emitters
// ---------------------------------------------------------------------------

/** Push a personal text line to one player when world fx accepts pushes. */
function pushTxt(world, id, s) {
  if (typeof world?.fx?.push !== 'function') return;
  world.fx.push({ k: 'txt', id, s });
}

/** Push a shared feed line when world fx accepts pushes. */
function pushFeed(world, s) {
  if (typeof world?.fx?.push !== 'function') return;
  world.fx.push({ k: 'feed', s });
}

/**
 * Send one personal txt to every living human member of club ci that is
 * currently present in world.players, capped at MEMBER_TXT_CAP deliveries.
 */
function announceMembers(world, st, ci, s) {
  const players = world?.players;
  if (!players || typeof players.get !== 'function') return;
  if (typeof world.fx?.push !== 'function') return;
  let sent = 0;
  for (const [pid, memberCi] of st.members) {
    if (memberCi !== ci) continue;
    const pl = players.get(pid);
    if (!pl || !isHuman(pl) || pl.dead) continue;
    world.fx.push({ k: 'txt', id: pid, s });
    sent++;
    if (sent >= MEMBER_TXT_CAP) break;
  }
}

// ---------------------------------------------------------------------------
// Tier and membership arithmetic
// ---------------------------------------------------------------------------

/** Count set bits in a small non-negative tier mask. */
function countBits(mask) {
  let n = 0;
  let m = mask | 0;
  while (m) {
    n += m & 1;
    m >>>= 1;
  }
  return n;
}

/** Next unearned tier value for club ci, or 0 when every tier is earned. */
function nextTierNeed(ci, mask) {
  const row = CLUB_ACHIEVEMENTS[ci];
  if (!row) return 0;
  for (let t = 0; t < row.tiers.length; t++) {
    if ((mask & (1 << t)) === 0) return row.tiers[t];
  }
  return 0;
}

/** Count declared members of club ci still present in world.players. */
function memberCount(world, st, ci) {
  if (!st) return 0;
  const players = world?.players;
  if (!players || typeof players.get !== 'function') return 0;
  let n = 0;
  for (const [pid, memberCi] of st.members) {
    if (memberCi === ci && players.get(pid)) n++;
  }
  return n;
}

/** Whether a player is still present in the world player map. */
function playerPresent(world, pid) {
  const players = world?.players;
  if (!players) return false;
  if (typeof players.has === 'function') return players.has(pid);
  if (typeof players.get === 'function') return players.get(pid) !== undefined;
  return false;
}

// ---------------------------------------------------------------------------
// Event pipeline
// ---------------------------------------------------------------------------

/** Whether a counted fx event matches the club's achievement kind. */
function eventMatches(kind, k, ev) {
  if (kind === 'disc') return k === 'disc';
  if (kind === 'relic') return k === 'relic';
  if (kind === 'ko') return k === 'ko' && ev.w === 1;
  if (kind === 'treat') {
    if (k !== 'pick') return false;
    const it = ev.it;
    return typeof it === 'string' && it !== 'e' && it !== 'x' && it !== 'poke-ball';
  }
  return false;
}

/**
 * Recompute reached tiers from the new lifetime count and announce each
 * newly crossed tier exactly once: one feed line plus a personal txt to
 * every living human member of the club.
 */
function applyTiers(world, st, ci, row, count) {
  const tiers = row.tiers;
  const prev = (st.masks[ci] || 0) & TIER_MASK;
  let reached = 0;
  for (let t = 0; t < tiers.length && t < TIER_BITS; t++) {
    if (count >= tiers[t]) reached |= 1 << t;
  }
  const mask = (prev | reached) & TIER_MASK;
  const fresh = reached & ~prev & TIER_MASK;
  st.masks[ci] = mask;
  st.tier[ci] = countBits(mask);
  if (!fresh) return;
  const club = CLUBS[ci];
  if (!club) return;
  for (let t = 0; t < TIER_BITS; t++) {
    if ((fresh & (1 << t)) === 0) continue;
    const need = tiers[t];
    if (need === undefined) continue;
    pushFeed(world, MSG.tierFeed(club, row, need));
    announceMembers(world, st, ci, MSG.tierTxt(club, row, need));
  }
}

/**
 * Resolve the owning player from an fx event, check enrollment in a club and
 * feed a matching event into that club's lifetime counter.
 */
function countEvent(world, st, ev) {
  const k = ev.k;
  let pid;
  if (k === 'ko') {
    if (ev.w !== 1) return;
    pid = ev.by;
  } else {
    pid = ev.id;
  }
  if (pid === undefined || pid === null) return;
  const ci = st.members.get(pid);
  if (ci === undefined) return;
  const row = CLUB_ACHIEVEMENTS[ci];
  if (!row) return;
  if (!eventMatches(row.kind, k, ev)) return;
  const count = Math.min((st.counts[ci] || 0) + 1, COUNT_MAX);
  st.counts[ci] = count;
  applyTiers(world, st, ci, row, count);
}

/**
 * Registry event hook: called once per fx pushed to world.fx during the tick.
 * Ignores its own txt/feed lines and any unrelated fx kinds.
 */
function onEvent(world, ev) {
  const st = N.get(world);
  if (!st) return;
  const k = ev?.k;
  if (k !== 'disc' && k !== 'relic' && k !== 'ko' && k !== 'pick') return;
  countEvent(world, st, ev);
}

// ---------------------------------------------------------------------------
// Input operations
// ---------------------------------------------------------------------------

/** Join a club or switch to another one; announces the join on success. */
function joinClub(world, st, me, msg) {
  const ci = CLUBS.findIndex((c) => c.id === msg.club);
  if (ci < 0) {
    pushTxt(world, me.id, MSG.unknown);
    return;
  }
  const club = CLUBS[ci];
  const old = st.members.get(me.id);
  if (old === ci) {
    pushTxt(world, me.id, MSG.already(club));
    return;
  }
  st.members.set(me.id, ci);
  pushTxt(world, me.id, MSG.join(club));
  pushFeed(world, MSG.joinFeed(me.name || 'A trainer', club));
}

/** Remove the caller's membership when they are in a club. */
function leaveClub(world, st, me) {
  const old = st.members.get(me.id);
  if (old === undefined) {
    pushTxt(world, me.id, MSG.notInClub);
    return;
  }
  st.members.delete(me.id);
  pushTxt(world, me.id, MSG.left(CLUBS[old]));
}

/** Describe the caller's club lifetime count, next tier and roster size. */
function inspectClub(world, st, me) {
  const ci = st.members.get(me.id);
  if (ci === undefined) {
    const parts = [];
    for (let i = 0; i < CLUBS.length; i++) {
      parts.push(MSG.clubTier(CLUBS[i], st.tier[i] || 0));
    }
    pushTxt(world, me.id, MSG.inspectNone(parts));
    return;
  }
  const club = CLUBS[ci];
  const row = CLUB_ACHIEVEMENTS[ci];
  const count = Math.min(st.counts[ci] || 0, COUNT_MAX);
  const mask = (st.masks[ci] || 0) & TIER_MASK;
  const tierN = st.tier[ci] || 0;
  const next = nextTierNeed(ci, mask);
  const members = memberCount(world, st, ci);
  pushTxt(world, me.id, MSG.inspect(club, row, count, tierN, next, members));
}

/**
 * Registry input hook for messages with f === 'club-achievements'.
 * Only living humans may join, leave or inspect; unknown ops stay silent.
 */
function input(world, p, msg) {
  if (!msg || typeof msg.op !== 'string') return;
  const op = msg.op;
  if (op !== 'join' && op !== 'leave' && op !== 'inspect') return;
  const me = actorOf(world, p);
  if (!isHuman(me) || me.id == null) return;
  if (typeof world?.fx?.push !== 'function') return;
  if (me.dead) {
    pushTxt(world, me.id, MSG.dead);
    return;
  }
  const st = ensureState(world);
  if (op === 'join') joinClub(world, st, me, msg);
  else if (op === 'leave') leaveClub(world, st, me);
  else inspectClub(world, st, me);
}

// ---------------------------------------------------------------------------
// Tick and snapshot
// ---------------------------------------------------------------------------

/**
 * Registry tick hook (runs after stepHosted): drop memberships for players
 * that left the world. Lifetime counts and earned tiers are never reset.
 */
function tick(world, _dt) {
  const st = N.get(world);
  if (!st) return;
  for (const pid of Array.from(st.members.keys())) {
    if (!playerPresent(world, pid)) st.members.delete(pid);
  }
}

/**
 * Registry snapshot hook: compact club rows and roster.
 * Row: [ci, count, mask, tier, memberCount, nextNeed].
 * Roster: [[pid, ci], ...] for declared players still in world.players.
 */
function snapshot(world, _p = null) {
  const st = N.get(world);
  const rows = [];
  let active = false;
  for (let ci = 0; ci < CLUBS.length && ci < TIER_BITS; ci++) {
    const count = Math.min(st?.counts?.[ci] || 0, COUNT_MAX);
    const mask = (st?.masks?.[ci] || 0) & TIER_MASK;
    const tier = st?.tier?.[ci] || 0;
    const members = memberCount(world, st, ci);
    const next = nextTierNeed(ci, mask);
    if (count || mask || tier || members) active = true;
    rows.push([ci, count, mask, tier, members, next]);
  }
  const roster = [];
  if (st) {
    const players = world?.players;
    if (players && typeof players.get === 'function') {
      for (const [pid, ci] of st.members) {
        if (roster.length >= ROSTER_CAP) break;
        if (!players.get(pid)) continue;
        const id = Number(pid);
        if (!Number.isFinite(id)) continue;
        roster.push([id, ci]);
      }
    }
  }
  if (!active && roster.length === 0) return undefined;
  return { c: rows, r: roster };
}

export default { id: ID, on: true, init, tick, input, snapshot, onEvent };
