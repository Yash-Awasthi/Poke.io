// @source emerald-controls.js 139-152, 179-199
import { STEADY, WINDUP, MSG, hasCoords, readDirection, guardOpen, pushTxt, pushCooling, isWindupArmed } from './shared.js';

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

// Removes an uncommitted windup (or buffered slot) for a player without touching PP or moves.
function cancelPending(me, st) {
  if (!me || !st || !(st.windup instanceof Map)) return false;
  const rec = st.windup.get(me.id);
  if (!rec || rec.committed) return false;
  st.windup.delete(me.id);
  if (Object.prototype.hasOwnProperty.call(me, 'windupCommit')) {
    try {
      delete me.windupCommit;
    } catch {
      // The commit field is configurable; ignore exotic hosts that refuse deletion.
    }
  }
  return true;
}

// Handles a dodge pressed during a roll or within the landing grace window.
// Returns true when the landing branch applied (even if a cooldown rejected
// the roll itself), false when the caller should use the normal dodge path.
export function doLandingDodge(world, me, msg, st) {
  try {
    if (!world || !me || !st) return false;
    if (world.opts?.windupInput !== true || !isWindupArmed(world, me)) return false;
    const now = Number.isFinite(world.time) ? world.time : 0;
    const rolling = me.roll > 0;
    if (!(st.landing instanceof Map)) st.landing = new Map();
    if (rolling) st.landing.set(me.id, now + me.roll);
    const landingAt = st.landing.get(me.id);
    const since = Number.isFinite(landingAt) ? Math.max(0, now - landingAt) : Infinity;
    const recent = since <= WINDUP.landing;
    if (!rolling && !recent) return false;

    const dir = readDirection(msg || {});
    if (!dir) {
      pushTxt(world, me.id, MSG.bad());
      return true;
    }
    cancelPending(me, st);
    if (!guardOpen(st, me.id, now)) return true;
    if (me.dodgeCd > 0) {
      pushCooling(world, me, me.dodgeCd);
      return true;
    }
    st.guard.set(me.id, now);
    me.dodgeDir = { ix: dir.ix, iy: dir.iy };
    me.wantDodge = true;
    return true;
  } catch {
    return false;
  }
}

// Handles `op: 'dodge'`: normalizes the requested roll direction, enforces the
// guard window and the player's roll cooldown, then arms the movement tick.
// With windup input armed, a valid dodge also cancels any pending windup, and
// dodges during/just after a roll take the landing branch.
export function doDodge(world, me, msg, st) {
  const dir = readDirection(msg);
  if (!dir) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }

  const windupOn = world?.opts?.windupInput === true;
  if (windupOn && isWindupArmed(world, me)) {
    cancelPending(me, st);
    if (doLandingDodge(world, me, msg, st)) return;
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
