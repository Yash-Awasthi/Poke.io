// Arena grammar feature: the player-reachable part of the adopted arena rules in shared/rules.js (ARENA).
// - Each living human gets 3 dash charges; each charge recharges in 3 s. A dash runs through the existing
//   dodge roll (p.wantDodge / p.dodgeCd -> movement.dodge) and adds 0.35 s of i-frames (p.prot).
// - A fresh swap (p.swapCd rising from 0) is pinned to the 4 s arena cooldown instead of the base 1.5 s.
// - A player-started trial counts down 180 s; when it ends, the existing stalemate pressure is forced on
//   by raising world.staleT to its max stack point, so stepStalemate ramps damage and halves healing.
// All timers are dt-driven, deterministic (no RNG, no Date, no DOM) and per-world state lives in a WeakMap.

import { ARENA, arenaSoftMul, STALEMATE } from '../rules.js';

const S = new WeakMap();

const MSG = Object.freeze({
  noCharge: 'No dash charge left yet.',
  trialOn: 'Arena Trial started: sudden death in 180 s.',
  trialOff: 'Arena Trial cancelled.',
  sudden: 'Sudden death! The arena sharpens.',
  trialDone: 'Sudden death! The arena sharpens.',
  unknown: 'Unknown arena op.',
});

function feedTrial(name) {
  return `${name} started an Arena Trial (180 s sudden death).`;
}

function freshRow() {
  return {
    chg: ARENA.dashCharges,
    t: 0,
    pend: 0,
    pendT: 0,
    lastSwap: 0,
    trial: 0,
    trialT: 0,
    sudden: 0,
    used: 0,
  };
}

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

function rowOf(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = freshRow();
    st.rows.set(pid, row);
  }
  return row;
}

function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

function isLivingHuman(p) {
  return isHuman(p) && !p.dead;
}

function playersOf(world) {
  return world && world.players && typeof world.players.get === 'function' ? world.players : null;
}

function pushFx(world, fx) {
  if (world && Array.isArray(world.fx)) world.fx.push(fx);
}

function pushTxt(world, id, s) {
  pushFx(world, { k: 'txt', id, s });
}

function pushFeed(world, s, p) {
  const x = Number.isFinite(p && p.x) ? Math.round(p.x) : 0;
  const y = Number.isFinite(p && p.y) ? Math.round(p.y) : 0;
  pushFx(world, { k: 'feed', s, x, y });
}

function prune(st, players) {
  if (!players || typeof players.has !== 'function') return;
  for (const pid of st.rows.keys()) {
    if (!players.has(pid)) st.rows.delete(pid);
  }
}

function resolveMe(world, p) {
  const players = playersOf(world);
  if (!players || !p || p.id === undefined || p.id === null) return null;
  const me = players.get(p.id);
  return me && me === p ? me : null;
}

function doDash(world, me, msg, st) {
  if (!isLivingHuman(me)) return;
  if (me.duel || world.mode === 'br' || world.over) return;
  const row = rowOf(st, me.id);
  if (row.chg <= 0 || row.pend > 0) {
    pushTxt(world, me.id, MSG.noCharge);
    return;
  }
  row.chg--;
  row.pend = 1;
  row.pendT = 0;
  row.used++;
  me.dodgeCd = 0;
  me.wantDodge = true;
  if (Number.isFinite(msg.dx) && Number.isFinite(msg.dy) && (msg.dx || msg.dy)) {
    me.dodgeDir = { ix: msg.dx, iy: msg.dy };
  } else {
    me.dodgeDir = null;
  }
}

function doTrial(world, me, msg, st) {
  if (!isLivingHuman(me)) return;
  if (world.over || world.mode === 'br') return;
  const on = msg.on === 1 || msg.on === true || msg.on === 'on';
  const row = rowOf(st, me.id);
  if (on) {
    if (row.trial) return;
    row.trial = 1;
    row.trialT = 0;
    row.sudden = 0;
    pushTxt(world, me.id, MSG.trialOn);
    pushFeed(world, feedTrial(me.name || 'A trainer'), me);
  } else {
    row.trial = 0;
    row.trialT = 0;
    row.sudden = 0;
    pushTxt(world, me.id, MSG.trialOff);
  }
}

function input(world, p, msg) {
  if (!world || !msg || msg.f !== 'arena-grammar') return;
  const me = resolveMe(world, p);
  if (!me) return;
  const st = stateOf(world);
  prune(st, playersOf(world));
  if (!isLivingHuman(me)) return;
  if (msg.op === 'dash') doDash(world, me, msg, st);
  else if (msg.op === 'trial') doTrial(world, me, msg, st);
  else return;
}

function stepCharges(row, dt) {
  if (row.chg < ARENA.dashCharges) {
    row.t += dt;
    while (row.t >= ARENA.dashRecharge && row.chg < ARENA.dashCharges) {
      row.t -= ARENA.dashRecharge;
      row.chg++;
    }
  } else {
    row.t = 0;
  }
}

function stepPending(p, row, dt) {
  if (row.pend <= 0) return;
  row.pendT += dt;
  if (p.roll > 0 || p.dash > 0) {
    p.prot = Math.max(p.prot || 0, ARENA.iframe);
    row.pend = 0;
    row.pendT = 0;
  } else if (row.pendT >= 0.3) {
    if (p.wantDodge) p.wantDodge = false;
    row.pend = 0;
    row.pendT = 0;
    row.chg = Math.min(ARENA.dashCharges, row.chg + 1);
  }
}

function stepSwap(p, row) {
  if (p.swapCd > 0 && (row.lastSwap <= 0 || p.swapCd > row.lastSwap + 0.2)) {
    if (p.swapCd < ARENA.swapCd) p.swapCd = ARENA.swapCd;
  }
  row.lastSwap = p.swapCd;
}

function stepTrial(world, p, row, dt) {
  if (!row.trial) return;
  if (p.dead || world.over || world.mode === 'br') {
    row.trial = 0;
    row.trialT = 0;
    row.sudden = 0;
    return;
  }
  row.trialT += dt;
  if (row.trialT >= ARENA.suddenDeath && !row.sudden) {
    row.sudden = 1;
    const floor = STALEMATE.start + STALEMATE.step * STALEMATE.maxStacks;
    const cur = Number.isFinite(world.staleT) ? world.staleT : 0;
    world.staleT = Math.max(cur, floor);
    pushTxt(world, p.id, MSG.sudden);
    pushFeed(world, MSG.sudden, p);
  }
}

function playerTick(world, p, dt) {
  if (!world || !p || !(dt > 0)) return;
  if (!isHuman(p)) return;
  if (p.id === undefined || p.id === null) return;
  const st = stateOf(world);
  prune(st, playersOf(world));
  const row = rowOf(st, p.id);
  stepCharges(row, dt);
  stepPending(p, row, dt);
  stepSwap(p, row);
  stepTrial(world, p, row, dt);
}

function init(world) {
  // State is created lazily per world in stateOf; nothing to push or seed here.
}

function snapshot(world) {
  const players = playersOf(world);
  if (!players || typeof players.values !== 'function') return undefined;
  const st = S.get(world);
  const rows = [];
  for (const p of players.values()) {
    if (!isLivingHuman(p)) continue;
    if (p.id === undefined || p.id === null) continue;
    rows.push(p);
  }
  if (!rows.length) return undefined;
  rows.sort((a, b) => Number(a.id) - Number(b.id));
  const out = {};
  const limit = Math.min(rows.length, 8);
  for (let i = 0; i < limit; i++) {
    const p = rows[i];
    const row = st && st.rows.get(p.id);
    const chg = row ? row.chg : ARENA.dashCharges;
    const pend = row ? row.pend : 0;
    const trial = row ? row.trial : 0;
    const sudden = row ? row.sudden : 0;
    const trialT = row ? row.trialT : 0;
    const left = trial ? Math.max(0, Math.ceil(ARENA.suddenDeath - trialT)) : 0;
    out[p.id] = [chg, pend ? 1 : 0, trial ? 1 : 0, sudden ? 1 : 0, left];
  }
  return { p: out };
}

export const KIND = Object.freeze({
  ids: Object.freeze(['arena-grammar']),
  tables: Object.freeze({ ARENA, soft: ARENA.soft, compared: ARENA.compared }),
  softMul: arenaSoftMul,
});

export { ARENA, arenaSoftMul, STALEMATE, MSG };
export { input, playerTick, snapshot, init, feedTrial };
export default { id: 'arena-grammar', on: true, init, playerTick, input, snapshot };
