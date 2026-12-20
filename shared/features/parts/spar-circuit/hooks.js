import { CD, HIST_MAX, MAX_PENDING, MSG, REC_KEEP, REC_MAX, pushTxt, pushTxtId, ready, stateOf } from './state.js';
import { doInvite } from './invites.js';
import { doAccept, doDecline, doCancel } from './duel.js';

/** Feature input hook: dispatch spar-circuit wire messages. */
export function input(world, p, msg) {
  if (!world || !msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (op !== 'invite' && op !== 'accept' && op !== 'decline' && op !== 'cancel') return;
  const me = (p && world.players.get(p.id)) || p;
  if (!me) return;
  const st = stateOf(world);
  if (!ready(world, me)) {
    pushTxt(world, me, MSG.busy());
    return;
  }
  if (op === 'invite') return doInvite(world, st, me, msg);
  if (op === 'accept') return doAccept(world, st, me, msg);
  if (op === 'decline') return doDecline(world, st, me, msg);
  if (op === 'cancel') return doCancel(world, st, me);
}

// --- tick --------------------------------------------------------------------------------------

/** Expire timed-out invites and announce them to both sides (no feed line). */
function expireInvites(world, st) {
  if (!st.invites.length) return;
  const expired = [];
  const keep = [];
  for (let i = 0; i < st.invites.length; i++) {
    const r = st.invites[i];
    if (world.time >= r.expiresAt) expired.push(r);
    else keep.push(r);
  }
  if (!expired.length) return;
  st.invites = keep;
  for (let i = 0; i < expired.length; i++) {
    const r = expired[i];
    const a = world.players.get(r.from);
    const b = world.players.get(r.to);
    if (a) pushTxt(world, a, MSG.expired());
    else pushTxtId(world, r.from, MSG.expired(), 0, 0);
    if (b) pushTxt(world, b, MSG.expired());
    else pushTxtId(world, r.to, MSG.expired(), 0, 0);
  }
}

/** Prune records for disconnected players and enforce the record cap. */
function pruneRecords(world, st) {
  for (const id of [...st.rec.keys()]) {
    if (!world.players || !world.players.has(id)) st.rec.delete(id);
  }
  while (st.rec.size > REC_KEEP) {
    const first = st.rec.keys().next();
    if (first.done) break;
    st.rec.delete(first.value);
  }
}

/** Drop stale cooldown markers once they are well past. */
function pruneCooldowns(world, st) {
  const cutoff = world.time - CD;
  for (const [id, until] of [...st.cds.entries()]) {
    if (until < cutoff) st.cds.delete(id);
  }
}

/** Feature tick hook: expiry, resets during end-of-match / battle royale, and state pruning. */
export function tick(world, dt) {
  if (!world) return;
  const st = stateOf(world);
  expireInvites(world, st);
  if (world.over || world.mode === 'br') {
    st.invites = [];
  } else {
    pruneRecords(world, st);
    pruneCooldowns(world, st);
  }
}

// --- snapshot ----------------------------------------------------------------------------------

/** Feature snapshot hook: compact invites, records and recent history for the client panel. */
export function snapshot(world) {
  const st = stateOf(world);
  const now = Number.isFinite(world.time) ? world.time : 0;
  return {
    i: st.invites.slice(0, MAX_PENDING).map(r => [r.from | 0, r.to | 0, r.stake | 0, Math.ceil(Math.max(0, r.expiresAt - now))]),
    r: [...st.rec.entries()].slice(0, REC_MAX).map(([id, v]) => [id | 0, v.w | 0, v.l | 0, v.s | 0]),
    h: st.hist.slice(-HIST_MAX).map(row => [row[0] | 0, row[1] | 0, row[2] | 0]),
  };
}
