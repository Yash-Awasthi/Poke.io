import {
  DM, GOAL_KINDS, MOD_RATION, TEXT, goalIndex, goalText, planFor, ready, today,
} from './plan.js';
import {
  S, applyMods, ensureRow, eventOwner, gainBond, gainChunk, getState,
  modMask, modNames, progressLine, pushFeed, pushTxt, statusWord,
} from './state.js';

function handleAccept(world, st, me, day) {
  const row = ensureRow(st, me, day);
  if (!row) return;
  if (row.done) {
    pushTxt(world, me.id, TEXT.done);
    return;
  }
  if (row.active) {
    pushTxt(world, me.id, `Daily contract (${day}): ${modNames(row)} | ${progressLine(row)}`);
    return;
  }
  const plan = planFor(day);
  row.active = true;
  row.done = false;
  row.mods = plan.mods.slice();
  row.goalK = plan.goalK;
  row.need = plan.need;
  row.have = 0;
  row.picks = 0;
  row.lx = me.x;
  row.ly = me.y;
  pushTxt(world, me.id, `Daily contract (${day}): ${modNames(row)} | Goal: ${goalText(row)}`);
}

function handleInspect(world, st, me, day) {
  const row = st.rows.get(me.id);
  if (!row || row.day !== day || (!row.active && !row.done)) {
    pushTxt(world, me.id, `Daily ${day}: ${TEXT.none}`);
    return;
  }
  pushTxt(world, me.id, `Daily ${day} [${statusWord(row)}]: ${modNames(row)} | ${progressLine(row)}`);
}

/** Input hook: op 'accept' takes today's contract, op 'inspect' narrates current state. */
export function input(world, p, msg) {
  if (!world || !msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (op !== 'accept' && op !== 'inspect') return;
  const me = world.players?.get?.(p?.id) || null;
  if (!ready(world, me)) {
    if (me) pushTxt(world, me.id, TEXT.notNow);
    return;
  }
  const st = getState(world);
  const day = today();
  if (op === 'accept') handleAccept(world, st, me, day);
  else handleInspect(world, st, me, day);
}

function isHumanRow(world, pid, q) {
  return !!q && world.players.get(pid) === q && !q.wild && !q.npc && !q.bot && !q.dead;
}

function tickRation(q, dt) {
  if (q.calm > 3 && q.hp > 0 && q.hp < q.mh && !q.duel && !q.race) {
    q.hp = Math.min(q.mh, q.hp + q.mh * 0.01 * dt);
  }
}

function tickWalk(world, row, q) {
  if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return;
  if (!Number.isFinite(row.lx) || !Number.isFinite(row.ly)) {
    row.lx = q.x;
    row.ly = q.y;
    return;
  }
  const d = Math.hypot(q.x - row.lx, q.y - row.ly);
  row.lx = q.x;
  row.ly = q.y;
  if (d > 0 && d <= DM.jumpMax) row.have += d;
  if (row.have >= row.need) complete(world, row, q);
}

/** Per-player tick: Field Ration regen and walk-goal progress for active human rows. */
export function playerTick(world, p, dt) {
  if (!world || !p || typeof p !== 'object') return;
  if (!Number.isFinite(dt) || dt <= 0) return;
  const st = S.get(world);
  if (!st || !st.rows || !st.rows.size) return;
  if (typeof world.players?.get !== 'function') return;
  for (const [pid, row] of st.rows) {
    const q = world.players.get(pid);
    if (q !== p) continue;
    if (!row || !row.active || row.done) continue;
    if (!isHumanRow(world, pid, q)) continue;
    if (Array.isArray(row.mods) && row.mods.includes(MOD_RATION)) tickRation(q, dt);
    if (row.goalK === 'walk') tickWalk(world, row, q);
  }
}

/**
 * Fx event hook: applies active modifiers for the event owner and advances ko/orb goals.
 * Kills credit the killer (ev.by); pickups, level-ups and rolls credit ev.id.
 */
export function onEvent(world, ev) {
  if (!world || !ev || typeof ev !== 'object') return;
  const st = S.get(world);
  if (!st || !st.rows || !st.rows.size) return;
  if (typeof world.players?.get !== 'function') return;
  const pid = eventOwner(ev);
  if (pid === null || pid === undefined) return;
  const row = st.rows.get(pid);
  if (!row || !row.active || row.done) return;
  const p = world.players.get(pid);
  if (!p || !isHumanRow(world, pid, p)) return;
  applyMods(world, row, p, ev);
  if (row.done) return;
  let step = 0;
  if (row.goalK === 'ko' && ev.k === 'ko' && ev.by === pid && ev.w === 1) step = 1;
  else if (row.goalK === 'orb' && ev.k === 'pick' && ev.id === pid) step = 1;
  if (step > 0) {
    row.have = (Number.isFinite(row.have) ? row.have : 0) + step;
    if (row.have >= row.need) complete(world, row, p);
  }
}

/**
 * Finish a contract exactly once: switch modifiers off, pay 6x level-chunk EXP and +2 bond,
 * drop a rare-candy orb beside the player, and narrate to the player plus the world feed.
 */
export function complete(world, row, p) {
  if (!row || row.done) return;
  row.active = false;
  row.done = true;
  const need = Number.isFinite(row.need) ? row.need : 0;
  row.have = Math.min(Number.isFinite(row.have) ? row.have : need, need);
  if (p && typeof p === 'object') {
    gainChunk(world, p, DM.expMul);
    gainBond(world, p, DM.bond);
    if (typeof world.spawnOrb === 'function') {
      const px = Number.isFinite(p.x) ? Math.round(p.x) : 0;
      const py = Number.isFinite(p.y) ? Math.round(p.y) : 0;
      world.spawnOrb(DM.orb, px + DM.orbDx, py, 1);
    }
    pushTxt(world, p.id, TEXT.complete);
    const fx = Number.isFinite(p.x) ? Math.round(p.x) : 0;
    const fy = Number.isFinite(p.y) ? Math.round(p.y) : 0;
    pushFeed(world, TEXT.feed(p), fx, fy);
  }
}

/**
 * World snapshot fragment: { r: rows } where each row is
 * [pid | 0, day, st (0 none/1 active/2 done), modsMask, k (0..2), need, have].
 * Stale pids are pruned, rows are sorted by pid and capped at DM.rowCap.
 */
export function snapshot(world, p) {
  if (!world) return undefined;
  const st = S.get(world);
  if (!st || !st.rows || !st.rows.size) return undefined;
  const players = world.players;
  if (players && typeof players.has === 'function') {
    for (const pid of Array.from(st.rows.keys())) {
      if (!players.has(pid)) st.rows.delete(pid);
    }
  }
  if (!st.rows.size) return undefined;
  const rows = [];
  for (const [pid, row] of st.rows) {
    if (!row || typeof row !== 'object') continue;
    const stv = row.done ? 2 : row.active ? 1 : 0;
    const day = typeof row.day === 'string' ? row.day : '';
    const mask = modMask(row, stv === 1);
    const k = goalIndex(row.goalK);
    const defNeed = DM.goalNeed[GOAL_KINDS[k]] || DM.goalNeed.ko;
    const need = Number.isFinite(row.need) ? Math.max(1, Math.round(row.need)) : defNeed;
    const have = Number.isFinite(row.have) ? Math.max(0, Math.min(need, Math.floor(row.have))) : 0;
    rows.push([Number(pid) | 0, day, stv, mask, k, need, have]);
  }
  if (!rows.length) return undefined;
  rows.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  if (rows.length > DM.rowCap) rows.length = DM.rowCap;
  return { r: rows };
}
