import { MSG, isObj, finiteNum, isBusy, clampAim, validSlot, pushTxt, hasMove, slotCooldown, ceilTenths } from './validate.js';

function worldEnded(world) {
  return !!world.over;
}

function worldModeIs(world, mode) {
  return world.mode === mode;
}

function worldBattleRoyale(world) {
  return worldModeIs(world, 'br');
}

function casterDueling(me) {
  return !!me.duel;
}

function blockedByWorld(world, me) {
  if (worldEnded(world)) return true;
  if (worldBattleRoyale(world)) return true;
  if (casterDueling(me)) return true;
  return false;
}

function fail(world, me, text) {
  pushTxt(world, me.id, text);
  return false;
}

function rejectBlocked(world, me) {
  if (!blockedByWorld(world, me)) return false;
  fail(world, me, MSG.busy());
  return true;
}

function rejectSlot(world, me, slot) {
  if (validSlot(slot)) return false;
  fail(world, me, MSG.bad());
  return true;
}

function rejectBusy(world, me) {
  if (!isBusy(me)) return false;
  fail(world, me, MSG.busy());
  return true;
}

function rejectMove(world, me, slot) {
  if (hasMove(me, slot)) return false;
  fail(world, me, MSG.empty());
  return true;
}

function rejectCooldown(world, me, slot) {
  const cd = slotCooldown(me, slot);
  if (cd <= 0) return false;
  fail(world, me, MSG.cooling(ceilTenths(cd)));
  return true;
}

function aimOf(msg) {
  if (!finiteNum(msg.aim)) return null;
  return clampAim(msg.aim);
}

function applyAim(me, msg) {
  const aim = aimOf(msg);
  if (aim === null) return false;
  me.aim = aim;
  return true;
}

function canDelegate(world, me) {
  if (typeof world.useMove !== 'function') return false;
  if (!isObj(me.cd)) return false;
  return true;
}

function rejectDelegate(world, me) {
  if (canDelegate(world, me)) return false;
  fail(world, me, MSG.empty());
  return true;
}

export { rejectBlocked, rejectSlot, rejectBusy, rejectMove, rejectCooldown, applyAim, rejectDelegate };
