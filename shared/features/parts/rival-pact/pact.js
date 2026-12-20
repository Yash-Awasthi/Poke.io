// Rival pact hooks: duel recording, the one-time friendlyDuelWith wrapper,
// the `head` input request and the rivalry snapshot. Moved from
// shared/features/rival-pact.js lines 223-339. Model and roster helpers stay
// in ./model.js and ./roster.js: no RNG, clock, DOM or new world state here.

import { stateOf, getPlayer, human, clipName, pushTxt, MSG, RIVAL, winsFor, otherIdFor } from './model.js';
import { sortedPairs, nextPair, payRematch, announceFirst, announceRematch, shouldFeed, pushDuelFeed } from './roster.js';

/**
 * Apply one successful duel to the rivalry table, payout rematches and emit
 * personal lines plus the periodic positioned feed. No clear winner means no
 * record; pair rows always keep the lower id in `a`.
 */
export function recordDuel(world, st, p, q, beforeP, beforeQ) {
  if (!world || !st || !human(p) || !human(q) || p.id === q.id) return;

  const pWon = (p.friendlyWins || 0) > beforeP;
  const qWon = (q.friendlyWins || 0) > beforeQ;
  if (!pWon && !qWon) return;

  const winner = pWon ? p : q;
  const a = Math.min(p.id, q.id);
  const b = Math.max(p.id, q.id);
  const pair = nextPair(st, a, b, winner.id, world.time);

  if (pair.meets === 1) {
    announceFirst(world, p, q, pair);
    return;
  }

  const bond = RIVAL.rematchBond;
  const exp = payRematch(world, winner, bond);
  announceRematch(world, p, q, pair, bond, exp);
  if (shouldFeed(pair)) pushDuelFeed(world, p, q, pair);
}

/**
 * Handle the `head` request: report the player's most-played rivalry.
 * Only the player currently stored in `world.players` may act.
 */
export function input(world, p, msg) {
  const me = p ? getPlayer(world, p.id) : null;
  if (!me || me !== p) return;
  if (!msg || msg.op !== 'head') return;

  if (!human(me)) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }

  const st = stateOf(world);
  if (!st || st.pairs.size === 0) {
    pushTxt(world, me.id, MSG.none());
    return;
  }

  let found = null;
  for (const entry of sortedPairs(st)) {
    const pair = entry[1];
    if (pair.a === me.id || pair.b === me.id) {
      found = pair;
      break;
    }
  }
  if (!found) {
    pushTxt(world, me.id, MSG.none());
    return;
  }

  const otherId = otherIdFor(found, me.id);
  const other = getPlayer(world, otherId);
  const otherName = clipName(other && other.name, otherId);
  const wins = winsFor(found, me.id);
  const losses = found.meets - wins;
  pushTxt(world, me.id, MSG.head(otherName, wins, losses));
}

/**
 * Return the top rivalry pairs as `{ r: [[a, b, meets, winsA, winsB], ...] }`.
 * Pairs are ordered by meetings, recency and key, capped at `pairCap`, and an
 * empty table yields `undefined`.
 */
export function snapshot(world) {
  const st = stateOf(world);
  if (!st || st.pairs.size === 0) return undefined;
  const rows = sortedPairs(st)
    .slice(0, RIVAL.pairCap)
    .map(entry => {
      const pair = entry[1];
      return [pair.a, pair.b, pair.meets, pair.winsA, pair.winsB];
    });
  if (!rows.length) return undefined;
  return { r: rows };
}

/**
 * Install the one-time duel wrapper and ensure per-world state exists.
 * A missing `friendlyDuelWith` leaves the feature inert without error.
 */
export function init(world) {
  const st = stateOf(world);
  if (!st || st.wrapped) return;
  if (typeof world.friendlyDuelWith !== 'function') return;

  const origDuel = world.friendlyDuelWith;
  const wrapped = function (p, id) {
    const q = getPlayer(this, id);
    const beforeP = (p && p.friendlyWins) || 0;
    const beforeQ = (q && q.friendlyWins) || 0;
    const res = origDuel.call(this, p, id);
    if (res === true) {
      try {
        recordDuel(this, st, p, q, beforeP, beforeQ);
      } catch {}
    }
    return res;
  };

  st.wrapped = true;
  try {
    world.friendlyDuelWith = wrapped;
  } catch {
    st.wrapped = false;
  }
}
