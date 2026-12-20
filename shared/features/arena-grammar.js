// Arena grammar feature: the player-reachable part of the adopted arena rules in shared/rules.js (ARENA).
// - Each living human gets 3 dash charges; each charge recharges in 3 s. A dash runs through the existing
//   dodge roll (p.wantDodge / p.dodgeCd -> movement.dodge) and adds 0.35 s of i-frames (p.prot).
// - A fresh swap (p.swapCd rising from 0) is pinned to the 4 s arena cooldown instead of the base 1.5 s.
// - A player-started trial counts down 180 s; when it ends, the existing stalemate pressure is forced on
//   by raising world.staleT to its max stack point, so stepStalemate ramps damage and halves healing.
// All timers are dt-driven, deterministic (no RNG, no Date, no DOM) and per-world state lives in a WeakMap.

import { ARENA, arenaSoftMul, STALEMATE } from '../rules.js';
import { MSG, feedTrial, stateOf, rowOf, isHuman, isLivingHuman, playersOf, prune, resolveMe, stepCharges, stepPending, stepSwap, init, snapshot } from './parts/arena-grammar/core.js';
import { doDash } from './parts/arena-grammar/dash.js';
import { doTrial, stepTrial } from './parts/arena-grammar/trial.js';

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

export const KIND = Object.freeze({
  ids: Object.freeze(['arena-grammar']),
  tables: Object.freeze({ ARENA, soft: ARENA.soft, compared: ARENA.compared }),
  softMul: arenaSoftMul,
});

export { ARENA, arenaSoftMul, STALEMATE, MSG };
export { input, playerTick, snapshot, init, feedTrial };
export default { id: 'arena-grammar', on: true, init, playerTick, input, snapshot };
