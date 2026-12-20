// @source emerald-controls.js 153-178, 200-271
import { STEADY, MSG, slotOf, hasCoords, isBusy, pushTxt, pushCooling, playerValues } from './shared.js';
import { withinSteadyRange, tieBreak } from './dodge.js';

// Scans the world for the nearest living non-self player, ties going to the
// smaller id. Targets outside STEADY.range (plus their radius) are skipped.
function nearestTarget(world, me) {
  if (!hasCoords(me)) return null;
  let best = null;
  let bestD = Infinity;
  for (const q of playerValues(world)) {
    if (!q || q === me || q.dead) continue;
    const d = withinSteadyRange(me, q);
    if (d < 0) continue;
    if (d < bestD || (d === bestD && tieBreak(q, best))) {
      bestD = d;
      best = q;
    }
  }
  if (!best) return null;
  return { x: best.x, y: best.y, d: bestD };
}

// Points the caster at the snapped target and pulls the aim distance into
// the same 60..460 band the regular aim controls use.
function applySnap(me, target) {
  me.aim = Math.atan2(target.y - me.y, target.x - me.x);
  me.ad = Math.min(460, Math.max(60, target.d));
}

// Handles the press half of `op: 'hold'`: remembers the slot and zeroes the
// charge accumulator for that player.
function holdStart(world, me, msg, st) {
  const slot = slotOf(msg.slot);
  if (slot < 0) {
    pushTxt(world, me.id, MSG.empty());
    return;
  }
  // A fresh hold always restarts the charge, even if a previous record was
  // left behind by a dropped release message.
  st.aim.set(me.id, { slot, t: 0 });
}

// Resolves which move slot a release refers to: an explicit valid slot on the
// release message wins, otherwise the slot remembered from the press.
function releaseSlot(msg, rec) {
  const asked = slotOf(msg.slot);
  if (asked >= 0) return asked;
  return rec ? rec.slot : -1;
}

// True when the move slot holds a real move id on a player with a move list.
function slotReady(me, slot) {
  if (slot < 0) return false;
  if (!Array.isArray(me.moves)) return false;
  return !!me.moves[slot];
}

// Handles the release half of `op: 'hold'`: validates the slot, honors busy
// and cooldown gates, snaps aim only on a full steady charge, then casts the
// move through world.useMove and reports steady vs quick in the fx text.
function holdRelease(world, me, msg, st) {
  const rec = st.aim.get(me.id);
  st.aim.delete(me.id);

  const slot = releaseSlot(msg, rec);
  if (!slotReady(me, slot)) {
    pushTxt(world, me.id, MSG.empty());
    return;
  }

  if (isBusy(me)) {
    pushTxt(world, me.id, MSG.busy());
    return;
  }

  const cd = me.cd?.[slot] ?? 0;
  if (cd > 0) {
    pushCooling(world, me, me.cd[slot] || 0);
    return;
  }

  const charge = rec ? rec.t : 0;
  const charged = charge >= STEADY.need;
  if (charged) {
    const target = nearestTarget(world, me);
    if (target) applySnap(me, target);
  }

  if (typeof world.useMove === 'function') world.useMove(me, slot);
  pushTxt(world, me.id, charged ? MSG.steady() : MSG.quick());
}

function readHoldOn(msg) {
  return msg.on === 1 || msg.on === true || msg.on === 'on';
}

export function doHold(world, me, msg, st) {
  if (readHoldOn(msg)) holdStart(world, me, msg, st);
  else holdRelease(world, me, msg, st);
}
