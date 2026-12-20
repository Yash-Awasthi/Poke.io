import { BOUNTY, S, bountyTier } from './table.js';
import { isTrainer, human, coord, stateFor, rowOf, remember, playerOf, eventAllowed, bossLevel, chunkFor, expFor, payExp, dropOrbs, bossNameFor, pushRewardFx } from './reward.js';

function record(st, killer, tier, exp, time) {
  const row = rowOf(st, killer.id);
  row.count++;
  row.lastTier = tier.tier;
  row.lastT = Number.isFinite(time) ? time : 0;
  st.n++;
  st.last = { tier: tier.tier, exp };
  return row;
}

function compareIds(a, b) {
  if (typeof a.id === 'number' && typeof b.id === 'number') {
    return a.id - b.id;
  }
  const as = String(a.id);
  const bs = String(b.id);
  if (as < bs) return -1;
  if (as > bs) return 1;
  return 0;
}

function livingHumans(world) {
  const out = [];
  const players = world.players;
  if (!players || typeof players.values !== 'function') return out;
  for (const q of players.values()) {
    if (!isTrainer(q) || q.dead) continue;
    if (q.id === undefined || q.id === null) continue;
    out.push(q);
  }
  out.sort(compareIds);
  return out;
}

function rowEntry(row) {
  return [row.count | 0, row.lastTier, Math.round(row.lastT * 10) / 10];
}

function buildSnapshot(st, world) {
  const players = livingHumans(world);
  const p = {};
  let kept = 0;
  for (let i = 0; i < players.length && kept < BOUNTY.rowCap; i++) {
    const q = players[i];
    const row = st.rows.get(String(q.id));
    if (!row) continue;
    p[String(q.id)] = rowEntry(row);
    kept++;
  }
  return {
    n: st.n | 0,
    p,
  };
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  try {
    stateFor(world);
  } catch {
    return;
  }
}

export function snapshot(world, _p = null) {
  try {
    if (!world || typeof world !== 'object') return undefined;
    const st = S.get(world);
    if (!st) return undefined;
    if (st.n === 0 && st.rows.size === 0) return undefined;
    return buildSnapshot(st, world);
  } catch {
    return undefined;
  }
}

export function onEvent(world, ev) {
  try {
    if (!eventAllowed(world, ev)) return;
    const boss = playerOf(world, ev.id);
    const killer = playerOf(world, ev.by);
    if (!human(killer)) return;
    const key = String(ev.id) + ':' + String(ev.by);
    const st = stateFor(world);
    if (!remember(st, key)) return;

    const lvl = bossLevel(boss);
    const tier = bountyTier(lvl);
    const chunk = chunkFor(world, killer);
    const exp = expFor(chunk, tier.expMul);
    payExp(world, killer, exp);

    const bossX = boss ? boss.x : undefined;
    const bossY = boss ? boss.y : undefined;
    const bx = coord(ev.x, bossX, killer.x);
    const by = coord(ev.y, bossY, killer.y);
    dropOrbs(world, tier, bx, by);

    record(st, killer, tier, exp, world.time);

    const bossName = bossNameFor(world, boss, ev);
    pushRewardFx(world, killer, tier, exp, bossName, bx, by);
  } catch {
    return;
  }
}
