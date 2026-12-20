// @source emerald-controls.js 139-152, 179-199
import { STEADY, MSG, hasCoords, readDirection, guardOpen, pushTxt, pushCooling } from './shared.js';

// Range check from the caster, including the target's body radius. Returns
// the raw distance or -1 when the target is out of reach.
export function withinSteadyRange(me, q) {
  if (!hasCoords(q)) return -1;
  const d = Math.hypot(q.x - me.x, q.y - me.y);
  return d <= STEADY.range + (q.r || 0) ? d : -1;
}

export function tieBreak(q, best) {
  if (!best) return true;
  return Number(q.id) < Number(best.id);
}

// Handles `op: 'dodge'`: normalizes the requested roll direction, enforces the
// guard window and the player's roll cooldown, then arms the movement tick.
export function doDodge(world, me, msg, st) {
  const dir = readDirection(msg);
  if (!dir) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }

  const now = Number.isFinite(world.time) ? world.time : 0;
  if (!guardOpen(st, me.id, now)) return;

  // A roll that is still recharging does not arm the pending dodge; the
  // movement tick would otherwise swallow the request silently.
  if (me.dodgeCd > 0) {
    pushCooling(world, me, me.dodgeCd);
    return;
  }

  st.guard.set(me.id, now);
  me.dodgeDir = { ix: dir.ix, iy: dir.iy };
  me.wantDodge = true;
}
