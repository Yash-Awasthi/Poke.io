// Per-player wanderer codex, friendly sparring and roster summary.
// Registry feature module: deterministic sim logic, no RNG, clocks or DOM.
import { WANDERERS, WANDER } from '../trainers.js';
import { sparScore, sparWinner, hash32 } from '../social.js';
import { clampBond } from '../friendship.js';

const TOTAL = WANDERERS.length;
const FULL = TOTAL > 0 ? (1 << TOTAL) - 1 : 0;
const FAR_RANGE = Math.max(1, Number(WANDER.leash) || 900);

const CODEX = Object.freeze({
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

const TEXT = Object.freeze({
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

function isObjectKey(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function init(world) {
  if (!isObjectKey(world)) return;
  S.set(world, { rows: new Map() });
}

function stateOf(world) {
  if (!isObjectKey(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

function stateIfAny(world) {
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

function rowFor(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = newRow();
    st.rows.set(pid, row);
  }
  return row;
}

function activePlayer(world, p) {
  if (!isObjectKey(world) || !world.players || !p) return null;
  if (typeof world.players.get !== 'function') return null;
  const me = world.players.get(p.id);
  if (!me || me !== p) return null;
  if (p.bot || p.wild || p.npc || p.dead) return null;
  return me;
}

function validSlot(idx) {
  return Number.isInteger(idx) && idx >= 0 && idx < TOTAL;
}

function countBits(mask) {
  let m = (mask | 0) & FULL;
  let n = 0;
  while (m) {
    m &= m - 1;
    n++;
  }
  return n;
}

function isWanderer(q) {
  return !!(q && q.npc && q.npc.kind === 'wanderer');
}

function dxOf(a, b) {
  return (b.x || 0) - (a.x || 0);
}

function dyOf(a, b) {
  return (b.y || 0) - (a.y || 0);
}

function distance(a, b) {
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

function pushFx(world, ev) {
  if (world && Array.isArray(world.fx)) world.fx.push(ev);
}

function tell(world, me, s) {
  pushFx(world, { k: 'txt', id: me.id, s });
}

function nearestWanderer(world, me, range, aliveOnly) {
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

function markSeen(world, me, row) {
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

function markBested(world, me, row) {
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

function playerTick(world, p, dt) {
  const me = activePlayer(world, p);
  if (!me) return;
  const st = stateOf(world);
  if (!st) return;
  const row = rowFor(st, me.id);
  if (row.cd > 0 && dt > 0) row.cd = Math.max(0, row.cd - dt);
  markSeen(world, me, row);
  markBested(world, me, row);
}

function sparScoreOf(p) {
  const lvl = p.lvl;
  const bench = Array.isArray(p.party) ? p.party.length : 0;
  const bond = clampBond(p.bd ?? 0);
  const hpRatio = p.mh > 0 ? p.hp / p.mh : 1;
  const kos = p.kills || 0;
  return sparScore({ lvl, bench, bond, hpRatio, kos });
}

function resolveSpar(world, me, q, row, idx) {
  const roster = WANDERERS[idx];
  const pScore = sparScoreOf(me);
  const wScore = sparScoreOf(q);
  const seed = hash32(world.seed, 'wanderer-spar', me.id, idx, Math.floor(world.time / 2));
  const side = sparWinner(seed, me.id, q.id, pScore, wScore);
  const won = side === 0;
  me.hp = Math.min(me.mh, me.hp + me.mh * CODEX.healMul);
  q.hp = Math.min(q.mh, q.hp + q.mh * CODEX.healMul);
  if (typeof world.gainBond === 'function') world.gainBond(me, won ? 2 : 1);
  row.cd = CODEX.sparCooldown;
  if (won) row.sparW = (row.sparW | 0) + 1;
  else row.sparL = (row.sparL | 0) + 1;
  pushFx(world, {
    k: 'txt',
    id: me.id,
    x: Math.round(me.x),
    y: Math.round(me.y),
    s: won ? TEXT.sparWin(roster.n, pScore, wScore) : TEXT.sparLoss(roster.n, pScore, wScore),
  });
  pushFx(world, {
    k: 'feed',
    s: TEXT.sparFeed(me.name, roster.n, Math.max(pScore, wScore), Math.min(pScore, wScore)),
    x: Math.round(((me.x || 0) + (q.x || 0)) / 2),
    y: Math.round(((me.y || 0) + (q.y || 0)) / 2),
  });
}

function handleSpar(world, me, msg) {
  if (typeof world.socialReady !== 'function' || !world.socialReady(me)) return;
  if (!msg || !Number.isInteger(msg.id)) return;
  const st = stateOf(world);
  if (!st) return;
  const row = rowFor(st, me.id);
  if (row.cd > 0) {
    tell(world, me, TEXT.cooldown(Math.ceil(row.cd)));
    return;
  }
  const q = world.players.get(msg.id);
  if (!q || q === me || !isWanderer(q) || q.dead) return;
  const idx = q.npc.idx;
  if (!validSlot(idx)) return;
  if (distance(me, q) > CODEX.sparRange) {
    tell(world, me, TEXT.outOfRange);
    return;
  }
  if (q.npc.mode === 'challenge' || q.cool > 0 || q.prot) {
    tell(world, me, TEXT.busy);
    return;
  }
  resolveSpar(world, me, q, row, idx);
}

function nearestHint(world, me) {
  const near = nearestWanderer(world, me, CODEX.hintRange, true);
  if (!near) return TEXT.noHint;
  const paces = Math.round(near.dist / CODEX.pacePx);
  return TEXT.hint(WANDERERS[near.idx].n, paces);
}

function handleInspect(world, me) {
  const st = stateOf(world);
  if (!st) return;
  const row = rowFor(st, me.id);
  const bested = countBits(row.bested);
  const seen = countBits(row.seen);
  tell(world, me, TEXT.inspect(bested, seen) + nearestHint(world, me));
}

function input(world, p, msg) {
  if (!msg || msg.f !== 'wanderer-codex') return;
  const me = activePlayer(world, p);
  if (!me) return;
  const op = msg.op;
  if (op === 'spar') {
    handleSpar(world, me, msg);
    return;
  }
  if (op === 'inspect') handleInspect(world, me);
}

function tick(world, dt) {
  if (!isObjectKey(world) || !world.players || typeof world.players.has !== 'function') return;
  const st = stateIfAny(world);
  if (!st || st.rows.size === 0) return;
  const gone = [];
  for (const pid of st.rows.keys()) {
    if (!world.players.has(pid)) gone.push(pid);
  }
  for (const pid of gone) st.rows.delete(pid);
}

function rowSnapshot(row) {
  const seen = (row.seen | 0) & FULL;
  const bested = (row.bested | 0) & FULL;
  if (seen === 0 && bested === 0) return null;
  return [seen, bested];
}

function snapshot(world, p) {
  if (!isObjectKey(world) || !world.players) return undefined;
  if (typeof world.players.values !== 'function') return undefined;
  const st = stateIfAny(world);
  if (!st || st.rows.size === 0) return undefined;
  const d = [];
  for (const pl of world.players.values()) {
    if (d.length >= CODEX.snapshotCap) break;
    if (!pl) continue;
    const row = st.rows.get(pl.id);
    if (!row) continue;
    const pair = rowSnapshot(row);
    if (!pair) continue;
    d.push([pl.id, pair[0], pair[1]]);
  }
  if (d.length === 0) return undefined;
  return { d };
}

export default {
  id: 'wanderer-codex',
  on: true,
  init,
  tick,
  playerTick,
  input,
  snapshot,
};
