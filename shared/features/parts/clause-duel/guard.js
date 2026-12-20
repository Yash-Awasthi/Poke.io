import { CODE_WORD, MSG, WRAPPED, actor, emitTxt, hasFx, isClauseOn, isHuman, isObjectLike, legality, reportLine, setClauseOn } from './model.js';

function isBusy(world, me) {
  if (!world) return false;
  if (world.over) return true;
  if (world.mode === 'br') return true;
  return !!(me && (me.duel || me.race));
}

function parseOp(msg) {
  if (!isObjectLike(msg) || typeof msg.op !== 'string') return null;
  if (msg.op !== 'toggle' && msg.op !== 'check') return null;
  return msg.op;
}

function eligibleCaller(world, me) {
  return isHuman(me) && me.id != null && hasFx(world);
}

function toggleClause(world, me) {
  return setClauseOn(world, me, !isClauseOn(world, me));
}

function reportClause(world, me) {
  emitTxt(world, me, reportLine(me));
}

function targetPlayer(world, id) {
  if (!isObjectLike(world)) return null;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  return players.get(id) || null;
}

function firstViolation(p, fallbackName) {
  const r = legality(p);
  if (r.ok) return null;
  const who = (p && p.name) || fallbackName;
  return MSG.illegal(who, CODE_WORD[r.code]);
}

function targetViolation(world, id) {
  const target = targetPlayer(world, id);
  if (!target || !isHuman(target)) return null;
  return firstViolation(target, 'Target');
}

function guardCall(world, p, id, orig) {
  if (!isClauseOn(world, p) || !isObjectLike(p) || !isHuman(p) || p.dead) {
    return orig.call(world, p, id);
  }
  const ownText = firstViolation(p, 'You');
  if (ownText) {
    emitTxt(world, p, ownText);
    return false;
  }
  const targetText = targetViolation(world, id);
  if (targetText) {
    emitTxt(world, p, targetText);
    return false;
  }
  return orig.call(world, p, id);
}

function installGuard(world) {
  const orig = world.friendlyDuelWith;
  world.friendlyDuelWith = function (p, id) {
    return guardCall(this, p, id, orig);
  };
}

export function init(world) {
  if (!isObjectLike(world)) return;
  try {
    if (typeof world.friendlyDuelWith !== 'function' || WRAPPED.has(world)) return;
    WRAPPED.add(world);
    installGuard(world);
  } catch (_) {
    return;
  }
}

// Registry hooks.
export function input(world, p, msg) {
  const op = parseOp(msg);
  if (!op) return;
  const me = actor(world, p);
  if (!eligibleCaller(world, me)) return;
  if (isBusy(world, me)) {
    emitTxt(world, me, MSG.busy());
    return;
  }
  if (op === 'toggle') {
    const next = toggleClause(world, me);
    emitTxt(world, me, next ? MSG.on() : MSG.off());
    return;
  }
  reportClause(world, me);
}
