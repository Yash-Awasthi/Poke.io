// Rival pact pair roster: player naming, pair ordering, pruning, rematch payouts,
// announcements and the periodic duel feed. Moved from shared/features/rival-pact.js
// lines 118-221. State, messages and shared helpers stay in model.js: no RNG, no clock,
// no DOM and no new world state here.

import { RIVAL, MSG, PAIR_MAX, feed, clipName, pushFx, pushTxt, winsFor, lossesFor, rivalKey, rivalRecord, getPlayer } from './model.js';

export function playerName(world, id, p, q) {
  const inWorld = getPlayer(world, id);
  const player = inWorld || (p && p.id === id ? p : null) || (q && q.id === id ? q : null);
  return clipName(player && player.name, id);
}

export function orderPairs(left, right) {
  const keyA = left[0];
  const keyB = right[0];
  const a = left[1];
  const b = right[1];
  if (b.meets !== a.meets) return b.meets - a.meets;
  if (b.lastT !== a.lastT) return b.lastT - a.lastT;
  if (keyA < keyB) return -1;
  if (keyA > keyB) return 1;
  return 0;
}

export function sortedPairs(st) {
  return [...st.pairs.entries()].sort(orderPairs);
}

/**
 * Bound the pair table by dropping rows with the oldest last-duel time.
 * Ties keep insertion order because the sort is stable.
 */
export function prunePairs(st) {
  if (st.pairs.size <= PAIR_MAX) return;
  const oldest = [...st.pairs.entries()].sort((left, right) => left[1].lastT - right[1].lastT);
  for (let i = 0; i < oldest.length && st.pairs.size > PAIR_MAX; i++) {
    st.pairs.delete(oldest[i][0]);
  }
}

export function nextPair(st, a, b, winnerId, time) {
  const key = rivalKey(a, b);
  const prev = st.pairs.get(key);
  const pair = rivalRecord(
    {
      a,
      b,
      meets: prev ? prev.meets || 0 : 0,
      winsA: prev ? prev.winsA || 0 : 0,
      winsB: prev ? prev.winsB || 0 : 0,
    },
    winnerId,
  );
  pair.lastT = Number.isFinite(time) ? Math.round(time * 10) / 10 : 0;
  st.pairs.set(key, pair);
  prunePairs(st);
  return pair;
}

export function rematchExp(world, winner) {
  const chunk = typeof world.lvlChunk === 'function' ? world.lvlChunk(winner) : 50;
  const base = Number.isFinite(chunk) && chunk > 0 ? chunk : 50;
  return Math.max(1, Math.round(base * RIVAL.rematchExpMul));
}

export function payRematch(world, winner, bond) {
  const exp = rematchExp(world, winner);
  if (typeof world.gainBond === 'function') world.gainBond(winner, bond);
  if (typeof world.gain === 'function') world.gain(winner, exp);
  return exp;
}

export function announceFirst(world, p, q, pair) {
  const otherP = clipName(q.name, q.id);
  const otherQ = clipName(p.name, p.id);
  const winsP = winsFor(pair, p.id);
  const lossesP = lossesFor(pair, p.id);
  const winsQ = winsFor(pair, q.id);
  const lossesQ = lossesFor(pair, q.id);
  pushTxt(world, p.id, MSG.first(otherP, winsP, lossesP));
  pushTxt(world, q.id, MSG.first(otherQ, winsQ, lossesQ));
}

export function announceRematch(world, p, q, pair, bond, exp) {
  const otherP = clipName(q.name, q.id);
  const otherQ = clipName(p.name, p.id);
  const winsP = winsFor(pair, p.id);
  const lossesP = lossesFor(pair, p.id);
  const winsQ = winsFor(pair, q.id);
  const lossesQ = lossesFor(pair, q.id);
  pushTxt(world, p.id, MSG.rematch(otherP, winsP, lossesP, bond, exp));
  pushTxt(world, q.id, MSG.rematch(otherQ, winsQ, lossesQ, bond, exp));
}

export function shouldFeed(pair) {
  return pair.meets === 2 || pair.meets % RIVAL.feedEvery === 0;
}

export function pushDuelFeed(world, p, q, pair) {
  const nameA = playerName(world, pair.a, p, q);
  const nameB = playerName(world, pair.b, p, q);
  const x = Math.round((p.x + q.x) / 2);
  const y = Math.round((p.y + q.y) / 2);
  pushFx(world, {
    k: 'feed',
    s: feed(nameA, nameB, pair.winsA, pair.winsB),
    x,
    y,
  });
}
