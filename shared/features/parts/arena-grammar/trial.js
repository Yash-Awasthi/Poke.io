// Trial ops and timers for the arena grammar feature.

import { ARENA, STALEMATE } from '../../../rules.js';
import { MSG, feedTrial, isLivingHuman, pushFeed, pushTxt, rowOf } from './core.js';

export function doTrial(world, me, msg, st) {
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

export function stepTrial(world, p, row, dt) {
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
