// Spar circuit: wagered friendly duels with invites (shared feature, requirement 27 / BR-SOCIAL).
// Pure per-world feature state in a WeakMap; deterministic (no world RNG, no Math.random, no Date, no DOM).
// The one-key world.friendlyDuelWith path stays untouched; this feature adds invite/accept/decline prompts
// and a bond wager on top of the shared spar scoring helpers.

import { sparScore, sparWinner, hash32 } from '../social.js';
import { clampBond } from '../friendship.js';

const RANGE = 240;
const INVITE_TIME = 15;
const CD = 15;
const HIST_MAX = 4;
const REC_MAX = 12;
const HEAL = 0.15;
const STAKES = Object.freeze([1, 2]);

const MAX_PENDING = 16;
const MAX_PER_PLAYER = 3;
const REC_KEEP = 32;
const ACCEPT_SLACK = 60;

const MSG = Object.freeze({
  inviteSent: (name, stake) => `Spar invite sent to ${name} (stake ${stake} bond).`,
  inviteGot: (name, stake) => `Spar invite from ${name} (stake ${stake}).`,
  accepted: name => `${name} accepted the spar.`,
  declined: name => `${name} declined the spar.`,
  expired: () => 'Spar invite expired.',
  cool: left => `Spar cooldown: ${Math.max(0, Math.ceil(left))}s left.`,
  far: () => 'No trainer in range.',
  busy: () => 'Not now.',
  noStake: () => 'Both fighters need at least that much bond.',
  win: (loser, stake) => `You won the spar against ${loser} (+${stake} bond).`,
  lose: (winner, stake) => `You lost the spar against ${winner} (-${stake} bond).`,
  feed: (winner, loser, stake, ws, ls) =>
    `Spar circuit: ${winner} beat ${loser} for ${stake} bond (${ws}W-${ls}L).`,
  inviteFeed: (host, target, stake) => `${host} challenged ${target} to a ${stake}-bond spar.`,
});

/** Per-world state keyed by the world object; never stored on world itself. */
const S = new WeakMap();

/** Lazily create the spar-circuit state for a world. */
export function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = {
      invites: [],
      cds: new Map(),
      rec: new Map(),
      hist: [],
      seq: 0,
    };
    S.set(world, st);
  }
  return st;
}

/** A living human player: not wild, not npc, not bot, not dead. */
export function isHuman(p) {
  return !!(p && !p.wild && !p.npc && !p.bot && !p.dead);
}

/** A human who can take part in a spar right now. */
export function ready(world, p) {
  return isHuman(p) && !world.over && world.mode !== 'br' && !p.duel && !p.race;
}

/** Display name fallback. */
function nameOf(p) {
  return (p && p.name) || 'Trainer';
}

/** Safe integer id coercion for wire messages. */
function pidOf(v) {
  return v | 0;
}

/** Push a personal text line through the world fx queue. */
function pushTxt(world, target, s) {
  if (!world || !Array.isArray(world.fx) || !target) return;
  const x = Number.isFinite(target.x) ? Math.round(target.x) : 0;
  const y = Number.isFinite(target.y) ? Math.round(target.y) : 0;
  world.fx.push({ k: 'txt', id: target.id, s, x, y });
}

/** Push a text line to a pid even when the player object is already gone. */
function pushTxtId(world, id, s, x, y) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, s, x: Math.round(x || 0), y: Math.round(y || 0) });
}

/** Push a world feed line. */
function pushFeed(world, s, x, y) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s, x: Math.round(x || 0), y: Math.round(y || 0) });
}

/** Cooldown remaining in seconds (<= 0 means ready). */
function cdLeft(st, world, id) {
  const until = st.cds.get(id) ?? 0;
  return until - world.time;
}

/** Record row for a player id; created lazily with zeros. */
function recOf(st, id) {
  let r = st.rec.get(id);
  if (!r) {
    r = { w: 0, l: 0, s: 0 };
    st.rec.set(id, r);
  }
  return r;
}

/** Remove every invite matching a predicate, returning how many were removed. */
function dropInvites(st, pred) {
  const before = st.invites.length;
  st.invites = st.invites.filter(r => !pred(r));
  return before - st.invites.length;
}

/** Find the invite row from one player to another. */
function findInvite(st, fromId, toId) {
  for (let i = 0; i < st.invites.length; i++) {
    const r = st.invites[i];
    if (r.from === fromId && r.to === toId) return i;
  }
  return -1;
}

/** Drop the oldest invites for a player matching pred until at most max remain. */
function capInvites(st, pred, max) {
  const matching = st.invites.filter(pred);
  let excess = matching.length - max;
  if (excess <= 0) return;
  const doomed = new Set();
  for (let i = 0; i < matching.length && excess > 0; i++) {
    doomed.add(matching[i]);
    excess--;
  }
  st.invites = st.invites.filter(r => !doomed.has(r));
}

/** Trim pending invites to the global cap, dropping the oldest rows first. */
function capPending(st) {
  while (st.invites.length > MAX_PENDING) st.invites.shift();
}

/** Score a fighter with the shared friendly-duel formula. */
function scoreOf(p) {
  return sparScore({
    lvl: p.lvl,
    bench: Array.isArray(p.party) ? p.party.length : 0,
    bond: p.bd ?? 0,
    hpRatio: p.mh > 0 ? p.hp / p.mh : 1,
    kos: p.kills || 0,
  });
}

/** Distance between two players in world units (NaN when coordinates are missing). */
function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Heal a fighter by HEAL of max HP, but never above max and never revive the dead. */
function heal(p) {
  if (p.mh > 0 && p.hp > 0) p.hp = Math.min(p.mh, p.hp + p.mh * HEAL);
}

/** Create a blank state for a world on init. */
export function init(world) {
  const st = stateOf(world);
  st.invites = [];
  st.cds = new Map();
  st.rec = new Map();
  st.hist = [];
  st.seq = 0;
}

// --- invite -------------------------------------------------------------------------------------

function doInvite(world, st, me, msg) {
  const to = pidOf(msg.to);
  const q = world.players.get(to);
  if (!q || q === me || q.id === me.id || !ready(world, q)) {
    pushTxt(world, me, MSG.busy());
    return;
  }
  if (!(dist(me, q) <= RANGE)) {
    pushTxt(world, me, MSG.far());
    return;
  }
  const stake = msg.stake === 2 ? 2 : msg.stake === 1 ? 1 : 0;
  if (stake !== 1 && stake !== 2) {
    pushTxt(world, me, MSG.noStake());
    return;
  }
  if (STAKES.indexOf(stake) < 0 || (me.bd ?? 0) < stake || (q.bd ?? 0) < stake) {
    pushTxt(world, me, MSG.noStake());
    return;
  }
  const left = cdLeft(st, world, me.id);
  if (left > 0) {
    pushTxt(world, me, MSG.cool(left));
    return;
  }
  // One live outgoing invite per inviter; replace any previous one (including a self-pair).
  dropInvites(st, r => r.from === me.id);
  st.invites.push({
    from: me.id,
    to: q.id,
    stake,
    t: INVITE_TIME,
    expiresAt: world.time + INVITE_TIME,
  });
  capInvites(st, r => r.from === me.id, MAX_PER_PLAYER);
  capInvites(st, r => r.to === q.id, MAX_PER_PLAYER);
  capPending(st);
  pushTxt(world, me, MSG.inviteSent(nameOf(q), stake));
  pushTxt(world, q, MSG.inviteGot(nameOf(me), stake));
  const mx = Number.isFinite(me.x) ? me.x : 0;
  const my = Number.isFinite(me.y) ? me.y : 0;
  pushFeed(world, MSG.inviteFeed(nameOf(me), nameOf(q), stake), mx, my);
}

// --- accept ------------------------------------------------------------------------------------

function doAccept(world, st, me, msg) {
  const fromId = pidOf(msg.from);
  const idx = findInvite(st, fromId, me.id);
  if (idx < 0) {
    pushTxt(world, me, MSG.expired());
    return;
  }
  const row = st.invites[idx];
  st.invites = st.invites.filter((_, i) => i !== idx);
  const q = world.players.get(fromId);
  if (!q || !ready(world, q) || !(dist(q, me) <= RANGE + ACCEPT_SLACK)) {
    pushTxt(world, me, MSG.far());
    return;
  }
  const stake = row.stake === 2 ? 2 : 1;
  if ((q.bd ?? 0) < stake || (me.bd ?? 0) < stake) {
    pushTxt(world, me, MSG.noStake());
    return;
  }
  const leftQ = cdLeft(st, world, q.id);
  const leftMe = cdLeft(st, world, me.id);
  if (leftQ > 0 || leftMe > 0) {
    pushTxt(world, me, MSG.cool(Math.max(leftQ, leftMe)));
    return;
  }
  const scoreA = scoreOf(q);
  const scoreB = scoreOf(me);
  const who = sparWinner(world.seed, q.id, me.id, scoreA, scoreB);
  const win = who === 0 ? q : me;
  const lose = who === 0 ? me : q;
  win.bd = clampBond((win.bd ?? 0) + stake);
  lose.bd = clampBond((lose.bd ?? 0) - stake);
  heal(q);
  heal(me);
  st.cds.set(q.id, world.time + CD);
  st.cds.set(me.id, world.time + CD);
  const wr = recOf(st, win.id);
  wr.w = (wr.w || 0) + 1;
  wr.s = (wr.s || 0) + 1;
  const lr = recOf(st, lose.id);
  lr.l = (lr.l || 0) + 1;
  lr.s = 0;
  st.hist.push([win.id, lose.id, stake]);
  while (st.hist.length > HIST_MAX) st.hist.shift();
  st.seq += 1;
  pushTxt(world, win, MSG.win(nameOf(lose), stake));
  pushTxt(world, lose, MSG.lose(nameOf(win), stake));
  const wx = Number.isFinite(win.x) ? win.x : 0;
  const wy = Number.isFinite(win.y) ? win.y : 0;
  pushFeed(world, MSG.feed(nameOf(win), nameOf(lose), stake, wr.w, wr.l), wx, wy);
  if (typeof world.gainBond === 'function') world.gainBond(win, 1);
}

// --- decline / cancel --------------------------------------------------------------------------

function doDecline(world, st, me, msg) {
  const fromId = pidOf(msg.from);
  const idx = findInvite(st, fromId, me.id);
  if (idx < 0) {
    pushTxt(world, me, MSG.expired());
    return;
  }
  st.invites = st.invites.filter((_, i) => i !== idx);
  const q = world.players.get(fromId);
  if (q) pushTxt(world, q, MSG.declined(nameOf(me)));
  pushTxt(world, me, MSG.declined(q ? nameOf(q) : 'Trainer'));
}

function doCancel(world, st, me) {
  dropInvites(st, r => r.from === me.id);
}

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
    i: st.invites.slice(0, MAX_PENDING).map(r => [
      r.from | 0,
      r.to | 0,
      r.stake | 0,
      Math.ceil(Math.max(0, r.expiresAt - now)),
    ]),
    r: [...st.rec.entries()].slice(0, REC_MAX).map(([id, v]) => [id | 0, v.w | 0, v.l | 0, v.s | 0]),
    h: st.hist.slice(-HIST_MAX).map(row => [row[0] | 0, row[1] | 0, row[2] | 0]),
  };
}

export default { id: 'spar-circuit', on: true, init, tick, input, snapshot };
