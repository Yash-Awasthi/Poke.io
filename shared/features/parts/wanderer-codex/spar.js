// Part: wanderer codex player tick, sparring, inspect hint and input/tick hooks.
import { WANDERERS } from '../../../trainers.js';
import { sparScore, sparWinner, hash32 } from '../../../social.js';
import { clampBond } from '../../../friendship.js';
import { CODEX, TEXT, stateOf, stateIfAny, rowFor, activePlayer, validSlot, countBits, isWanderer, isObjectKey, distance, nearestWanderer, markSeen, markBested, pushFx, tell } from './codex.js';

export function playerTick(world, p, dt) {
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

export function input(world, p, msg) {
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

export function tick(world, dt) {
  if (!isObjectKey(world) || !world.players || typeof world.players.has !== 'function') return;
  const st = stateIfAny(world);
  if (!st || st.rows.size === 0) return;
  const gone = [];
  for (const pid of st.rows.keys()) {
    if (!world.players.has(pid)) gone.push(pid);
  }
  for (const pid of gone) st.rows.delete(pid);
}
