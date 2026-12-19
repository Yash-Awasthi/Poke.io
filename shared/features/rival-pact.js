/**
 * Rival pact: persistent head-to-head rematch stakes for friendly duels.
 *
 * Wraps `world.friendlyDuelWith` once per world, records successful duels
 * between living humans, rewards rematch winners through the world's bond
 * and EXP helpers, and exposes a compact rivalry snapshot. No RNG draws,
 * timers, DOM access or direct writes to existing player records.
 */

const S = new WeakMap();
const PAIR_MAX = 24;

const RIVAL = Object.freeze({
  pairCap: 6,
  nameMax: 12,
  rematchBond: 1,
  rematchExpMul: 0.5,
  feedEvery: 3,
});

const MSG = Object.freeze({
  bad: () => 'Not now.',
  first: (other, wins, losses) => `Rivalry started with ${other}: ${wins}W/${losses}L.`,
  rematch: (other, wins, losses, bond, exp) => `Rivalry rematch vs ${other}: ${wins}W/${losses}L (+${bond} bond, +${exp} EXP).`,
  none: () => 'No rivalries yet.',
  head: (other, wins, losses) => `Rival vs ${other}: ${wins}W/${losses}L.`,
});

const feed = (nameA, nameB, winsA, winsB) =>
  `Rivalry rematch: ${nameA} ${winsA}-${winsB} ${nameB}.`;

function isObject(value) {
  return !!value && (typeof value === 'object' || typeof value === 'function');
}

function stateOf(world) {
  if (!isObject(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = { wrapped: false, pairs: new Map() };
    S.set(world, st);
  }
  return st;
}

function getPlayer(world, id) {
  const map = world && world.players;
  if (!map || typeof map.get !== 'function') return null;
  return map.get(id) || null;
}

function human(p) {
  return (
    !!p &&
    !p.dead &&
    !p.wild &&
    !p.npc &&
    !p.bot &&
    Number.isFinite(p.id) &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y)
  );
}

function clipName(name, id) {
  const raw = String(name || `Trainer ${id}`);
  if (raw.length <= RIVAL.nameMax) return raw;
  return raw.slice(0, RIVAL.nameMax);
}

function pushFx(world, fx) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  world.fx.push(fx);
}

function pushTxt(world, id, s) {
  pushFx(world, { k: 'txt', id, s });
}

/**
 * Build the canonical map key for a pair of player ids.
 * Ids are coerced to signed 32-bit integers and ordered low to high.
 */
export function rivalKey(idA, idB) {
  const a = idA | 0;
  const b = idB | 0;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return `${lo}-${hi}`;
}

/**
 * Fold one more duel result into a rivalry row without mutating the input.
 * The lower id is always `a`, so winsA belongs to a and winsB belongs to b.
 */
export function rivalRecord(pair, winnerId) {
  const src = pair || {};
  return {
    ...src,
    meets: (src.meets || 0) + 1,
    winsA: (src.winsA || 0) + (winnerId === src.a ? 1 : 0),
    winsB: (src.winsB || 0) + (winnerId === src.b ? 1 : 0),
  };
}

function winsFor(pair, id) {
  return id === pair.a ? pair.winsA : pair.winsB;
}

function lossesFor(pair, id) {
  return pair.meets - winsFor(pair, id);
}

function otherIdFor(pair, id) {
  return id === pair.a ? pair.b : pair.a;
}

function playerName(world, id, p, q) {
  const inWorld = getPlayer(world, id);
  const player = inWorld || (p && p.id === id ? p : null) || (q && q.id === id ? q : null);
  return clipName(player && player.name, id);
}

function orderPairs(left, right) {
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

function sortedPairs(st) {
  return [...st.pairs.entries()].sort(orderPairs);
}

/**
 * Bound the pair table by dropping rows with the oldest last-duel time.
 * Ties keep insertion order because the sort is stable.
 */
function prunePairs(st) {
  if (st.pairs.size <= PAIR_MAX) return;
  const oldest = [...st.pairs.entries()].sort((left, right) => left[1].lastT - right[1].lastT);
  for (let i = 0; i < oldest.length && st.pairs.size > PAIR_MAX; i++) {
    st.pairs.delete(oldest[i][0]);
  }
}

function nextPair(st, a, b, winnerId, time) {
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
    winnerId
  );
  pair.lastT = Number.isFinite(time) ? Math.round(time * 10) / 10 : 0;
  st.pairs.set(key, pair);
  prunePairs(st);
  return pair;
}

function rematchExp(world, winner) {
  const chunk = typeof world.lvlChunk === 'function' ? world.lvlChunk(winner) : 50;
  const base = Number.isFinite(chunk) && chunk > 0 ? chunk : 50;
  return Math.max(1, Math.round(base * RIVAL.rematchExpMul));
}

function payRematch(world, winner, bond) {
  const exp = rematchExp(world, winner);
  if (typeof world.gainBond === 'function') world.gainBond(winner, bond);
  if (typeof world.gain === 'function') world.gain(winner, exp);
  return exp;
}

function announceFirst(world, p, q, pair) {
  const otherP = clipName(q.name, q.id);
  const otherQ = clipName(p.name, p.id);
  const winsP = winsFor(pair, p.id);
  const lossesP = lossesFor(pair, p.id);
  const winsQ = winsFor(pair, q.id);
  const lossesQ = lossesFor(pair, q.id);
  pushTxt(world, p.id, MSG.first(otherP, winsP, lossesP));
  pushTxt(world, q.id, MSG.first(otherQ, winsQ, lossesQ));
}

function announceRematch(world, p, q, pair, bond, exp) {
  const otherP = clipName(q.name, q.id);
  const otherQ = clipName(p.name, p.id);
  const winsP = winsFor(pair, p.id);
  const lossesP = lossesFor(pair, p.id);
  const winsQ = winsFor(pair, q.id);
  const lossesQ = lossesFor(pair, q.id);
  pushTxt(world, p.id, MSG.rematch(otherP, winsP, lossesP, bond, exp));
  pushTxt(world, q.id, MSG.rematch(otherQ, winsQ, lossesQ, bond, exp));
}

function shouldFeed(pair) {
  return pair.meets === 2 || pair.meets % RIVAL.feedEvery === 0;
}

function pushDuelFeed(world, p, q, pair) {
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

/**
 * Apply one successful duel to the rivalry table, payout rematches and emit
 * personal lines plus the periodic positioned feed. No clear winner means no
 * record; pair rows always keep the lower id in `a`.
 */
function recordDuel(world, st, p, q, beforeP, beforeQ) {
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
function input(world, p, msg) {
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
function snapshot(world) {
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
function init(world) {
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

/**
 * Feature contract consumed by the shared feature registry.
 */
export default { id: 'rival-pact', on: true, init, input, snapshot };
