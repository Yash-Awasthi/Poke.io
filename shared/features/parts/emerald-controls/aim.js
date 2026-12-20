// @source emerald-controls.js 153-178, 200-271
import { STEADY, WINDUP, MSG, S, slotOf, hasCoords, isBusy, pushTxt, pushCooling, playerValues, isHuman, isLocked, isWindupArmed, readSlot } from './shared.js';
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

function windupNow(world) {
  return Number.isFinite(world?.time) ? world.time : 0;
}

// Stores the commit marker as a non-enumerable player field so player rows and
// JSON snapshots keep their existing enumerable keys.
function setCommit(me, slot, at) {
  Object.defineProperty(me, 'windupCommit', {
    value: { slot, at },
    writable: true,
    configurable: true,
    enumerable: false,
  });
}

function dropCommit(me) {
  if (me && Object.prototype.hasOwnProperty.call(me, 'windupCommit')) {
    try {
      delete me.windupCommit;
    } catch {
      // Configurable fields delete cleanly; exotic hosts that refuse are left alone.
    }
  }
}

function newRecord(slot, held, buffer = null) {
  return { slot, t: 0, held, committed: false, released: false, buffer };
}

function commitRecord(world, me, rec) {
  if (!rec || rec.committed) return false;
  rec.committed = true;
  setCommit(me, rec.slot, windupNow(world));
  return true;
}

// Turns a live buffered slot into a committed request once, clearing the buffer.
function activateBuffer(world, me, rec) {
  if (!rec || !rec.buffer || !(rec.buffer.ttl > 0)) return false;
  const slot = readSlot(rec.buffer.slot);
  if (slot < 0) {
    rec.buffer = null;
    return false;
  }
  rec.buffer = null;
  rec.slot = slot;
  rec.held = slot;
  rec.t = WINDUP.commit;
  commitRecord(world, me, rec);
  return rec.committed;
}

// Handles `op: 'windup'`: starts a pending commit window when the player can
// act, or queues the slot in the short buffer when busy/rolling/locked.
export function doWindup(world, me, msg, st) {
  if (!world || !me || !st) return false;
  if (!isWindupArmed(world, me)) return false;
  const slot = readSlot(msg?.slot);
  if (slot < 0) {
    pushTxt(world, me.id, MSG.empty());
    return false;
  }
  if (!(st.windup instanceof Map)) st.windup = new Map();
  dropCommit(me);
  if (isBusy(me) || isLocked(world, me)) {
    st.windup.set(me.id, newRecord(-1, slot, { slot, ttl: WINDUP.buffer }));
    return true;
  }
  st.windup.set(me.id, newRecord(slot, slot, null));
  return true;
}

// Handles `op: 'release'`: commits a pending windup whose elapsed time is in
// the commit window (plus boundary grace), or activates a live legal buffer.
export function doRelease(world, me, msg, st) {
  if (!world || !me || !st) return false;
  if (!isWindupArmed(world, me)) return false;
  const rec = st.windup instanceof Map ? st.windup.get(me.id) : null;
  if (!rec) return false;
  if (rec.slot >= 0) {
    rec.released = true;
    if (rec.committed) return true;
    if (rec.t <= WINDUP.commit + WINDUP.ppGrace) return commitRecord(world, me, rec);
    return false;
  }
  if (rec.buffer && rec.buffer.ttl > 0) {
    if (isBusy(me) || isLocked(world, me)) return false;
    rec.released = true;
    return activateBuffer(world, me, rec);
  }
  return false;
}

// Advances windup timers, landing memory and the local slot buffer for one
// player. Opt-in only: with the world flag off this is a no-op.
export function advanceWindup(world, p, dt, st) {
  if (!world || !p || p.id == null || !(dt > 0) || !st) return;
  if (world.opts?.windupInput !== true) return;
  if (!(st.windup instanceof Map)) st.windup = new Map();
  if (!(st.landing instanceof Map)) st.landing = new Map();
  if (!(st.prevUse instanceof Map)) st.prevUse = new Map();
  if (!isHuman(p)) return;

  const id = p.id;
  const now = windupNow(world);
  const cur = readSlot(p.use);
  const prev = st.prevUse.has(id) ? st.prevUse.get(id) : -1;
  st.prevUse.set(id, cur);

  if (p.dead) {
    st.windup.delete(id);
    dropCommit(p);
    st.landing.delete(id);
    return;
  }

  // While rolling, remember the absolute roll end so a later dodge can use
  // the landing grace even if the next tick has already cleared p.roll.
  if (p.roll > 0) st.landing.set(id, now + p.roll);

  let rec = st.windup.get(id) || null;
  if (cur >= 0 && cur !== prev) {
    dropCommit(p);
    if (isBusy(p) || isLocked(world, p)) rec = newRecord(-1, cur, { slot: cur, ttl: WINDUP.buffer });
    else rec = newRecord(cur, cur, null);
    st.windup.set(id, rec);
  }
  if (!rec) return;

  // Buffer-only record: decay, then commit on the first legal frame.
  if (rec.slot < 0) {
    if (rec.buffer) {
      rec.buffer.ttl -= dt;
      if (!(rec.buffer.ttl > 0)) {
        rec.buffer = null;
        st.windup.delete(id);
        return;
      }
    }
    if (rec.buffer && !isBusy(p) && !isLocked(world, p)) activateBuffer(world, p, rec);
    return;
  }

  const releasedByUse = prev >= 0 && cur < 0;
  const releaseFlag = p.inputRelease === true || releasedByUse;
  if (!rec.committed) {
    if (releaseFlag) {
      rec.released = true;
      if (rec.t <= WINDUP.commit + WINDUP.ppGrace) commitRecord(world, p, rec);
    }
    if (!rec.committed) {
      rec.t += dt;
      if (rec.t >= WINDUP.commit) commitRecord(world, p, rec);
    }
  } else if (releaseFlag) {
    rec.released = true;
  }
}

// Read-only view for tests and other features: { slot, phase, rem } or null.
export function windupFor(world, id) {
  const st = world ? S.get(world) : null;
  const map = st?.windup;
  if (!map || typeof map.get !== 'function') return null;
  const rec = map.get(id);
  if (!rec) return null;
  if (rec.slot >= 0) {
    const committed = rec.committed === true;
    return Object.freeze({
      slot: rec.slot,
      phase: committed ? 'committed' : 'windup',
      rem: committed ? 0 : Math.max(0, WINDUP.commit - rec.t),
    });
  }
  if (rec.buffer && rec.buffer.ttl > 0) {
    return Object.freeze({ slot: readSlot(rec.buffer.slot), phase: 'buffered', rem: Math.max(0, rec.buffer.ttl) });
  }
  return null;
}
