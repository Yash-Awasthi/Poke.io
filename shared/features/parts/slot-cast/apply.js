import { actor, validCaster, validMessage, validWorld } from './validate.js';
import { applyAim, rejectBlocked, rejectBusy, rejectCooldown, rejectDelegate, rejectMove, rejectSlot } from './gate.js';

function dispatchCast(world, me, msg) {
  const slot = msg.slot;
  if (rejectSlot(world, me, slot)) return;
  if (rejectBusy(world, me)) return;
  if (rejectMove(world, me, slot)) return;
  if (rejectCooldown(world, me, slot)) return;
  applyAim(me, msg);
  if (rejectDelegate(world, me)) return;
  world.useMove(me, slot);
}

export function input(world, p, msg) {
  if (!validWorld(world)) return;
  if (!validMessage(msg)) return;
  const me = actor(world, p);
  if (!validCaster(me)) return;
  if (rejectBlocked(world, me)) return;
  dispatchCast(world, me, msg);
}
