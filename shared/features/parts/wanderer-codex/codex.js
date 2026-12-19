// Per-player wanderer codex, friendly sparring and roster summary.
// Part: codex state, roster helpers and codex marks. Deterministic, no RNG, clocks or DOM.
import { WANDERERS, WANDER } from '../../../trainers.js';

export const TOTAL = WANDERERS.length;
export const FULL = TOTAL > 0 ? (1 << TOTAL) - 1 : 0;
const FAR_RANGE = Math.max(1, Number(WANDER.leash) || 900);

export const CODEX = Object.freeze({
  seenRange: 180,
  bestRange: FAR_RANGE,
  hintRange: FAR_RANGE,
  sparRange: 240,
  sparCooldown: 20,
  healMul: 0.15,
  maxCredit: 3,
  pacePx: 32,
  snapshotCap: 16,
  fullMask: FULL,
});

export const TEXT = Object.freeze({
  seen: (name, title) => `Codex: ${name} the ${title} recorded.`,
  bested: name => `Codex: ${name} bested!`,
  complete: name => `${name || 'A trainer'} has bested all ${TOTAL} wandering trainers!`,
  cooldown: secs => `Wanderer spar cooldown: ${secs}s.`,
  outOfRange: 'No wandering trainer within sparring range.',
  busy: 'The wanderer is busy.',
  sparWin: (name, pScore, wScore) => `You outsparred ${name} (${pScore} vs ${wScore})!`,
  sparLoss: (name, pScore, wScore) => `${name} outsparred you (${wScore} vs ${pScore}).`,
  sparFeed: (name, foe, hi, lo) => `Friendly spar: ${name || 'Trainer'} vs ${foe} (${hi} to ${lo})!`,
  inspect: (bested, seen) => `Wanderer codex: ${bested}/${TOTAL} bested, ${seen}/${TOTAL} seen.`,
  hint: (name, paces) => ` Nearest: ${name} (${paces} paces).`,
  noHint: ' None nearby.',
});

// Per-world state lives in this WeakMap, keyed by world, never in world.featureState.
const S = new WeakMap();

export function isObjectKey(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

export function init(world) {
  if (!isObjectKey(world)) return;
  S.set(world, { rows: new Map() });
}

export function stateOf(world) {
  if (!isObjectKey(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

export function stateIfAny(world) {
  if (!isObjectKey(world)) return null;
  return S.get(world) || null;
}

function newRow() {
  return {
    seen: 0,
    bested: 0,
    lastWins: 0,
    cd: 0,
    sparW: 0,
    sparL: 0,
    done: false,
  };
}

export function rowFor(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = newRow();
    st.rows.set(pid, row);
  }
  return row;
}

export function activePlayer(world, p) {
  if (!isObjectKey(world) || !world.players || !p) return null;
  if (typeof world.players.get !== 'function') return null;
  const me = world.players.get(p.id);
  if (!me || me !== p) return null;
  if (p.bot || p.wild || p.npc || p.dead) return null;
  return me;
}

export function validSlot(idx) {
  return Number.isInteger(idx) && idx >= 0 && idx < TOTAL;
}

export function countBits(mask) {
  let m = (mask | 0) & FULL;
  let n = 0;
  while (m) {
    m &= m - 1;
    n++;
  }
  return n;
}

export function isWanderer(q) {
  return !!(q && q.npc && q.npc.kind === 'wanderer');
}

function dxOf(a, b) {
  return (b.x || 0) - (a.x || 0);
}

function dyOf(a, b) {
  return (b.y || 0) - (a.y || 0);
}

export function distance(a, b) {
  return Math.hypot(dxOf(a, b), dyOf(a, b));
}

function distanceSq(a, b) {
  const dx = dxOf(a, b);
  const dy = dyOf(a, b);
  return dx * dx + dy * dy;
}

function playerValues(world) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return null;
  return players;
}

function idLess(a, b) {
  if (a === b) return false;
  if (typeof a === 'number' && typeof b === 'number') return a < b;
  return String(a) < String(b);
}

export function pushFx(world, ev) {
  if (world && Array.isArray(world.fx)) world.fx.push(ev);
}

export function tell(world, me, s) {
  pushFx(world, { k: 'txt', id: me.id, s });
}

export function nearestWanderer(world, me, range, aliveOnly) {
  const players = playerValues(world);
  if (!players || !me) return null;
  let bestQ = null;
  let bestIdx = -1;
  let bestDist = range;
  for (const q of players.values()) {
    if (!q || q === me || !isWanderer(q)) continue;
    if (aliveOnly && q.dead) continue;
    const idx = q.npc.idx;
    if (!validSlot(idx)) continue;
    const d = distance(me, q);
    if (d > range) continue;
    if (!bestQ || d < bestDist || (d === bestDist && idLess(q.id, bestQ.id))) {
      bestQ = q;
      bestIdx = idx;
      bestDist = d;
    }
  }
  if (!bestQ) return null;
  return { q: bestQ, idx: bestIdx, dist: bestDist };
}

export function markSeen(world, me, row) {
  const players = playerValues(world);
  if (!players) return;
  const r2 = CODEX.seenRange * CODEX.seenRange;
  for (const q of players.values()) {
    if (!q || q === me || !isWanderer(q) || q.dead) continue;
    const idx = q.npc.idx;
    if (!validSlot(idx)) continue;
    const bit = 1 << idx;
    if (row.seen & bit) continue;
    if (distanceSq(me, q) > r2) continue;
    row.seen |= bit;
    const roster = WANDERERS[idx];
    tell(world, me, TEXT.seen(roster.n, roster.title));
  }
}

function lowestUnbested(row, usedMask) {
  for (let i = 0; i < TOTAL; i++) {
    const bit = 1 << i;
    if ((row.bested & bit) === 0 && (usedMask & bit) === 0) return i;
  }
  return -1;
}

function chooseBestSlots(world, me, row, count) {
  const picks = [];
  let used = 0;
  const near = nearestWanderer(world, me, CODEX.bestRange, false);
  if (near) {
    const bit = 1 << near.idx;
    if ((row.bested & bit) === 0) {
      picks.push(near.idx);
      used |= bit;
    }
  }
  while (picks.length < count) {
    const idx = lowestUnbested(row, used);
    if (idx < 0) break;
    picks.push(idx);
    used |= 1 << idx;
  }
  return picks;
}

export function markBested(world, me, row) {
  const wins = me.wanderWins | 0;
  if (wins > row.lastWins) {
    const delta = Math.min(CODEX.maxCredit, wins - row.lastWins);
    const picks = chooseBestSlots(world, me, row, delta);
    for (const idx of picks) {
      const bit = 1 << idx;
      if (row.bested & bit) continue;
      row.bested |= bit;
      tell(world, me, TEXT.bested(WANDERERS[idx].n));
    }
    if (row.bested === CODEX.fullMask && !row.done) {
      row.done = true;
      pushFx(world, { k: 'feed', s: TEXT.complete(me.name) });
    }
  }
  row.lastWins = wins;
}
