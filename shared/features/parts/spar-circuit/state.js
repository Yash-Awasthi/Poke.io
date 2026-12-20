// Spar circuit: wagered friendly duels with invites (shared feature, requirement 27 / BR-SOCIAL).
// Pure per-world feature state in a WeakMap; deterministic (no world RNG, no Math.random, no Date, no DOM).
// The one-key world.friendlyDuelWith path stays untouched; this feature adds invite/accept/decline prompts
// and a bond wager on top of the shared spar scoring helpers.

import { sparScore } from '../../../social.js';

export const RANGE = 240;
export const INVITE_TIME = 15;
export const CD = 15;
export const HIST_MAX = 4;
export const REC_MAX = 12;
const HEAL = 0.15;
export const STAKES = Object.freeze([1, 2]);

export const MAX_PENDING = 16;
export const MAX_PER_PLAYER = 3;
export const REC_KEEP = 32;
export const ACCEPT_SLACK = 60;

export const MSG = Object.freeze({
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
  feed: (winner, loser, stake, ws, ls) => `Spar circuit: ${winner} beat ${loser} for ${stake} bond (${ws}W-${ls}L).`,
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
export function nameOf(p) {
  return (p && p.name) || 'Trainer';
}

/** Safe integer id coercion for wire messages. */
export function pidOf(v) {
  return v | 0;
}

/** Push a personal text line through the world fx queue. */
export function pushTxt(world, target, s) {
  if (!world || !Array.isArray(world.fx) || !target) return;
  const x = Number.isFinite(target.x) ? Math.round(target.x) : 0;
  const y = Number.isFinite(target.y) ? Math.round(target.y) : 0;
  world.fx.push({ k: 'txt', id: target.id, s, x, y });
}

/** Push a text line to a pid even when the player object is already gone. */
export function pushTxtId(world, id, s, x, y) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, s, x: Math.round(x || 0), y: Math.round(y || 0) });
}

/** Push a world feed line. */
export function pushFeed(world, s, x, y) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s, x: Math.round(x || 0), y: Math.round(y || 0) });
}

/** Cooldown remaining in seconds (<= 0 means ready). */
export function cdLeft(st, world, id) {
  const until = st.cds.get(id) ?? 0;
  return until - world.time;
}

/** Record row for a player id; created lazily with zeros. */
export function recOf(st, id) {
  let r = st.rec.get(id);
  if (!r) {
    r = { w: 0, l: 0, s: 0 };
    st.rec.set(id, r);
  }
  return r;
}

/** Remove every invite matching a predicate, returning how many were removed. */
export function dropInvites(st, pred) {
  const before = st.invites.length;
  st.invites = st.invites.filter(r => !pred(r));
  return before - st.invites.length;
}

/** Find the invite row from one player to another. */
export function findInvite(st, fromId, toId) {
  for (let i = 0; i < st.invites.length; i++) {
    const r = st.invites[i];
    if (r.from === fromId && r.to === toId) return i;
  }
  return -1;
}

/** Drop the oldest invites for a player matching pred until at most max remain. */
export function capInvites(st, pred, max) {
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
export function capPending(st) {
  while (st.invites.length > MAX_PENDING) st.invites.shift();
}

/** Score a fighter with the shared friendly-duel formula. */
export function scoreOf(p) {
  return sparScore({
    lvl: p.lvl,
    bench: Array.isArray(p.party) ? p.party.length : 0,
    bond: p.bd ?? 0,
    hpRatio: p.mh > 0 ? p.hp / p.mh : 1,
    kos: p.kills || 0,
  });
}

/** Distance between two players in world units (NaN when coordinates are missing). */
export function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Heal a fighter by HEAL of max HP, but never above max and never revive the dead. */
export function heal(p) {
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
