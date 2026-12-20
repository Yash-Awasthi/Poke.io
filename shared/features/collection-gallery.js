// BR-ACHIEVEMENTS-S3 collection gallery (user_requirement.md item 25):
// achievements, titles and collection milestones.
//
// Five collection sets derived from authoritative world state (relics, sites,
// five activity medal kinds, camp decor + crafts, bond) can be turned in for
// permanent gallery stamps while standing in a town or inside the player's own
// camp. The feature is a self-contained registry module: it keeps per-world
// state in a WeakMap, leaves existing world and feature fields untouched, never
// edits existing files, and uses no RNG, clocks or DOM so replays stay
// deterministic.

import { baseRadius } from '../bases.js';

/** Frozen gallery sets in display order; each row carries its progress need. */
export const SETS = Object.freeze([
  Object.freeze({ id: 'relic-set', n: 'Relic Set', need: 5, desc: 'Uncover 5 regional relics.' }),
  Object.freeze({ id: 'site-set', n: 'Site Set', need: 5, desc: 'Discover 5 hidden exploration sites.' }),
  Object.freeze({ id: 'medal-set', n: 'Medal Set', need: 5, desc: 'Earn at least one of each of the five activity medal kinds.' }),
  Object.freeze({ id: 'camp-set', n: 'Camp Set', need: 6, desc: 'Have 6 camp decorations placed or crafted.' }),
  Object.freeze({ id: 'bond-set', n: 'Bond Set', need: 48, desc: 'Raise bond to 48.' }),
]);

/** The five activity medal kinds tracked by the medal set. */
export const MEDAL_KINDS = Object.freeze(['race', 'circuit', 'fish', 'contest', 'bracket']);

/** Frozen player-facing strings for refusals, rewards and feed lines. */
export const STR = Object.freeze({
  notNow: 'You cannot claim a gallery stamp right now.',
  noTown: 'Stand in a town or inside your own camp to claim a gallery stamp.',
  unknown: 'Unknown collection set.',
  need: (name, have, need) => `${name}: ${have}/${need} collected.`,
  already: name => `${name} is already stamped in your gallery.`,
  claimed: name => `${name} stamped! Your collection gallery grows.`,
  feed: (name, who) => `${who} stamped ${name} in their collection gallery.`,
  allFive: 'All five gallery stamps complete! Your collection gallery is full.',
});

/** Per-world state: claimed player id -> 5-bit stamp mask. */
const S = new WeakMap();

/** Set row id -> index in SETS, used for bit positions and lookups. */
const ROW_INDEX = new Map(SETS.map((row, i) => [row.id, i]));

/** Minimal safe check for a non-null object-like value. */
function isObj(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

/** Clamp a numeric progress value into the 0..999 range, defaulting to 0. */
function capCount(v) {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(999, Math.floor(v)));
}

/** Length of an array-like value, or 0 for malformed or missing fields. */
function arrayLen(v) {
  return Array.isArray(v) ? v.length : 0;
}

/** Return (or lazily create) the per-world gallery state bucket in S. */
function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { claimed: new Map() };
    S.set(world, st);
  }
  return st;
}

/** Initialize a fresh gallery ledger for a world. */
export function init(world) {
  if (!isObj(world)) return;
  S.set(world, { claimed: new Map() });
}

/** Look up a frozen set row by id; malformed or unknown ids return null. */
export function setOf(id) {
  if (typeof id !== 'string') return null;
  return SETS.find(row => row.id === id) || null;
}

/** Index of a frozen set row inside SETS, or -1 when not found. */
export function indexOfRow(row) {
  if (!isObj(row)) return -1;
  const i = ROW_INDEX.get(row.id);
  return Number.isInteger(i) ? i : SETS.indexOf(row);
}

/** Count how many of the five activity medal kinds have at least one medal. */
function medalKindsDone(p) {
  const act = isObj(p.act) ? p.act : null;
  const medals = act && isObj(act.medals) ? act.medals : null;
  if (!medals) return 0;
  let n = 0;
  for (const k of MEDAL_KINDS) {
    if ((medals[k] | 0) >= 1) n++;
  }
  return n;
}

/** Combined placed camp decorations plus crafted camp items, capped at 8. */
function campCount(p) {
  const camp = p.camp;
  if (!isObj(camp)) return 0;
  const placed = arrayLen(camp.decor);
  const crafted = arrayLen(p.campCraft);
  return Math.min(8, placed + crafted);
}

/** Bond progress for the bond set, floored and clamped to 0..999. */
function bondProgress(p) {
  return capCount(p.bd);
}

/** Relic progress for the relic set. */
function relicProgress(p) {
  return Math.min(999, arrayLen(p.relics));
}

/** Discovery progress for the site set. */
function siteProgress(p) {
  return Math.min(999, arrayLen(p.disc));
}

/**
 * Progress number for a single gallery set id against a player. Reads only
 * authoritative fields, never mutates, and returns 0 for malformed values.
 */
export function progressOf(p, id) {
  if (!isObj(p)) return 0;
  switch (id) {
    case 'relic-set':
      return relicProgress(p);
    case 'site-set':
      return siteProgress(p);
    case 'medal-set':
      return medalKindsDone(p);
    case 'camp-set':
      return campCount(p);
    case 'bond-set':
      return bondProgress(p);
    default:
      return 0;
  }
}

/** True when the player's progress on a frozen set row meets or exceeds its need. */
export function done(p, row) {
  if (!row || typeof row !== 'object') return false;
  return progressOf(p, row.id) >= row.need;
}

/** Five-bit mask of every gallery set currently completed by the player. */
export function maskOf(p) {
  let mask = 0;
  if (!isObj(p)) return mask;
  for (let i = 0; i < SETS.length; i++) {
    if (done(p, SETS[i])) mask |= bitOf(i);
  }
  return mask;
}

/** Claimed stamp mask for a player id in the per-world gallery ledger. */
export function claimedMask(st, pid) {
  if (!st || !st.claimed || typeof st.claimed.get !== 'function') return 0;
  return st.claimed.get(pid) | 0;
}

/** Read a player's claimed mask, lazily inserting a zero entry when absent. */
export function rowOf(st, pid) {
  const cur = st.claimed.get(pid);
  if (cur === undefined) {
    st.claimed.set(pid, 0);
    return 0;
  }
  return cur | 0;
}

/** True for a living human player row eligible for gallery snapshot tracking. */
function isHuman(q) {
  return !!q && !q.wild && !q.npc && !q.bot;
}

/** Bit mask for the set at index `idx`, or 0 when the index is out of range. */
function bitOf(idx) {
  return Number.isInteger(idx) && idx >= 0 && idx < SETS.length ? 1 << idx : 0;
}

/** True when a stamp mask already carries the set at index `idx`. */
function hasStamp(mask, idx) {
  const bit = bitOf(idx);
  return bit !== 0 && ((mask | 0) & bit) !== 0;
}

/** Return a stamp mask with the set at index `idx` added to it. */
function withStamp(mask, idx) {
  return mask | 0 | bitOf(idx);
}

/** Progress for a set row clamped to its need so snapshot numbers stay small. */
function clampedProgress(p, row) {
  return Math.min(row.need, progressOf(p, row.id));
}

/** Count the number of set bits in a gallery stamp mask. */
function popcount(mask) {
  let v = mask & 31;
  let n = 0;
  while (v) {
    v &= v - 1;
    n++;
  }
  return n;
}

/** Round a coordinate safely to an integer, falling back to 0. */
function coord(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : 0;
}

/** Push an effect onto the world fx queue when one exists. */
function pushFx(world, ev) {
  if (world && world.fx && typeof world.fx.push === 'function') world.fx.push(ev);
}

/** Emit a personal floating text line at the player's position. */
function say(world, me, text) {
  pushFx(world, { k: 'txt', id: me.id, x: coord(me.x), y: coord(me.y), s: text });
}

/** Emit a public feed line at the player's position. */
function announce(world, me, text) {
  pushFx(world, { k: 'feed', s: text, x: coord(me.x), y: coord(me.y) });
}

/** True when the player stands inside the 170 px town interaction radius. */
function nearTownAt(world, p) {
  return typeof world.nearTown === 'function' && !!world.nearTown(p.x, p.y, 170);
}

/** True when the player stands inside the footprint of their own camp. */
function insideOwnCamp(world, p) {
  const camp = p.camp;
  if (!isObj(camp)) return false;
  if (typeof world.inBase === 'function') return !!world.inBase(p, camp);
  const decor = Array.isArray(camp.decor) ? camp.decor : [];
  return Math.hypot(p.x - camp.x, p.y - camp.y) <= baseRadius(decor);
}

/** True while a player stands in a town (170 px) or inside their own camp. */
export function atGallery(world, p) {
  if (!isObj(world) || !isObj(p)) return false;
  return nearTownAt(world, p) || insideOwnCamp(world, p);
}

/** True when a player is able to interact with the collection gallery at all. */
function canClaim(world, me) {
  if (me.dead || me.wild || me.npc || me.bot) return false;
  if (world.mode === 'br' || world.over) return false;
  if (me.duel) return false;
  return true;
}

/** Pay the claim reward: 3x level-chunk EXP and +1 bond through world helpers. */
function payReward(world, me) {
  if (typeof world.gain === 'function' && typeof world.lvlChunk === 'function') {
    const chunk = world.lvlChunk(me);
    if (Number.isFinite(chunk)) world.gain(me, chunk * 3);
  }
  if (typeof world.gainBond === 'function') world.gainBond(me, 1);
}

/** Announce completion of all five stamps and drop the one-time Rare Candy orb. */
function finishGallery(world, me, mask) {
  if (mask !== 31 || typeof world.spawnOrb !== 'function') return;
  const x = coord(me.x);
  const y = coord(me.y);
  world.spawnOrb('rare-candy', x + 24, y);
  pushFx(world, { k: 'txt', id: me.id, x, y, s: STR.allFive });
  pushFx(world, {
    k: 'feed',
    s: (me.name || 'A trainer') + ' completed the full collection gallery!',
    x,
    y,
  });
}

/**
 * Attempt to stamp one completed set on a player's gallery. Checks run in
 * fixed order: busy state, set id, location, duplicate claim, completion.
 * Refusals narrate without mutating; success stamps, rewards and announces.
 */
function applyClaim(world, me, msg) {
  if (!canClaim(world, me)) {
    say(world, me, STR.notNow);
    return;
  }

  const row = setOf(msg.id);
  if (!row) {
    say(world, me, STR.unknown);
    return;
  }
  const idx = indexOfRow(row);
  if (idx < 0) {
    say(world, me, STR.unknown);
    return;
  }

  if (!atGallery(world, me)) {
    say(world, me, STR.noTown);
    return;
  }

  const st = stateOf(world);
  const mask = rowOf(st, me.id);
  if (hasStamp(mask, idx)) {
    say(world, me, STR.already(row.n));
    return;
  }

  const have = progressOf(me, row.id);
  if (have < row.need) {
    say(world, me, STR.need(row.n, have, row.need));
    return;
  }

  const nextMask = withStamp(mask, idx);
  st.claimed.set(me.id, nextMask);
  me.galleryStamps = (me.galleryStamps | 0) + 1;
  payReward(world, me);
  say(world, me, STR.claimed(row.n));
  announce(world, me, STR.feed(row.n, me.name || 'A trainer'));
  finishGallery(world, me, nextMask);
}

/**
 * Handle gallery input messages: only `{ op: 'claim', id }` acts; unknown ops
 * are ignored silently. Sender must equal the authoritative world player.
 */
export function input(world, p, msg) {
  if (!isObj(world) || !isObj(msg)) return;
  const me = p && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p) return;
  if (msg.op !== 'claim') return;
  applyClaim(world, me, msg);
}

/** Compare player ids numerically when possible, falling back to string order. */
function compareIds(a, b) {
  if (typeof a === 'number' && typeof b === 'number' && a !== b) return a - b;
  const as = String(a);
  const bs = String(b);
  if (as < bs) return -1;
  if (as > bs) return 1;
  return 0;
}

/** Living human players in the world, ordered by id ascending. */
function humansOf(world) {
  const out = [];
  for (const q of world.players.values()) {
    if (isHuman(q)) out.push(q);
  }
  out.sort((a, b) => compareIds(a.id, b.id));
  return out;
}

/** Clamped progress numbers for all five sets in SETS order. */
function progressValues(h) {
  const vals = [];
  for (const row of SETS) vals.push(clampedProgress(h, row));
  return vals;
}

/** Build one human's snapshot payload: claimed mask, clamped progress, totals. */
function rowSnapshot(h, st) {
  const vals = progressValues(h);
  let sum = 0;
  for (const v of vals) sum += v;
  const mask = claimedMask(st, h.id) & 31;
  return { id: h.id, mask, vals, count: popcount(mask), sum };
}

/** True when at least one capped human carries a stamp or any progress. */
function hasActivity(entries) {
  for (const e of entries) {
    if (e.mask !== 0 || e.sum > 0) return true;
  }
  return false;
}

/** Leaderboard comparator: stamps desc, progress sum desc, then id asc. */
function compareEntries(a, b) {
  if (b.count !== a.count) return b.count - a.count;
  if (b.sum !== a.sum) return b.sum - a.sum;
  return compareIds(a.id, b.id);
}

/** Rank leaderboard entries and trim them to the top eight triplets. */
function rankEntries(entries) {
  return entries
    .sort(compareEntries)
    .slice(0, 8)
    .map(e => [e.id, e.count, e.sum]);
}

/**
 * Snapshot fragment for up to 8 humans ordered by id: q[id] claimed mask,
 * p[id] clamped progress in SETS order, b top-8 [id, count, sum] rows.
 * Returns undefined for idle or bot-only worlds; stays under 2048 bytes JSON.
 */
export function snapshot(world, p) {
  if (!isObj(world) || !world.players || typeof world.players.values !== 'function') return undefined;
  const humans = humansOf(world);
  if (!humans.length) return undefined;

  const capped = humans.slice(0, 8);
  const st = S.get(world) || null;
  const q = {};
  const pr = {};
  const entries = [];

  for (const h of capped) {
    const snap = rowSnapshot(h, st);
    q[h.id] = snap.mask;
    pr[h.id] = snap.vals;
    entries.push(snap);
  }

  if (!hasActivity(entries)) return undefined;
  return { q, p: pr, b: rankEntries(entries) };
}

export default { id: 'collection-gallery', on: true, init, input, snapshot };
