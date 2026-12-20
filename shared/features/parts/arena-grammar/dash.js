// Dash op for the arena grammar feature.

import { MSG, isLivingHuman, pushTxt, rowOf } from './core.js';

export function doDash(world, me, msg, st) {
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
