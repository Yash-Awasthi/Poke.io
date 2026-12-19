// Tourney board: timed registration window, bond entry fee and shared purse.
// Feature module for the shared registry. Pure world state lives in a WeakMap keyed by world.
// No world.rand(), Math.random, Date or DOM access; all randomness is hash based and pure.

import { hash32, bracketSeeds, hostedSeed } from '../hosted.js';
import { sparScore } from '../social.js';
import { clampBond } from '../friendship.js';

export const WINDOW = 30;
export const RANGE = 320;
export const COOLDOWN = 60;
export const MIN_ENTRANTS = 4;
export const MAX_ENTRANTS = 8;
export const FEES = Object.freeze([1, 2]);
export const HIST_MAX = 3;
export const EXP_MUL = 2;

export const MSG = Object.freeze({
  open(host, fee, secs) {
    return `${host} opened a tournament board: ${secs} s to enter (${fee} bond entry).`;
  },
  joined(name, fee, count) {
    return `${name} entered the tournament (${fee} bond, ${count}/${MAX_ENTRANTS} entrants).`;
  },
  full() {
    return 'The tournament board is full.';
  },
  closed() {
    return 'No tournament board is open.';
  },
  far() {
    return `Move within ${RANGE} px of the tournament board to enter.`;
  },
  cool(left) {
    return `Tournament board cooldown: ${left}s left.`;
  },
  already() {
    return 'You are already entered in this tournament.';
  },
  poor() {
    return 'You need enough bond to enter this tournament.';
  },
  cancel(need) {
    return `Tournament cancelled: fewer than ${need} entrants; entry bonds refunded.`;
  },
  champ(name, purse, count) {
    return `${name} won the tournament, beating ${count} entrants and claiming the ${purse} bond purse!`;
  },
  refund(fee) {
    return `Tournament cancelled: refunded ${fee} bond.`;
  },
  feedOpen(host, fee) {
    return `${host} opened a tournament board: ${WINDOW} s to enter (${fee} bond entry).`;
  },
  feedChamp(name, purse) {
    return `${name} won the tournament and the ${purse} bond purse!`;
  },
  feedCancel() {
    return MSG.cancel(MIN_ENTRANTS);
  },
});

// Per-world feature state. Never stored on world.featureState.
const S = new WeakMap();

function blankState() {
  return { board: null, cd: 0, seq: 0, hist: [] };
}

function isObject(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function stateOf(world) {
  if (!isObject(world)) return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

function playerMap(world) {
  return isObject(world) && world.players && typeof world.players.get === 'function' ? world.players : null;
}

function isFiniteCoord(x, y) {
  return Number.isFinite(x) && Number.isFinite(y);
}

/** A living human trainer allowed to drive the board (host or pay an entry fee). */
function isDriver(p) {
  return !!p && !p.wild && !p.npc && !p.bot && !p.dead && !p.duel;
}

/** A living human trainer allowed to hold a bracket slot (bots, wilds, NPCs and dead excluded). */
function aliveHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot && !p.dead;
}

function pushTxt(world, p, s) {
  if (!p || !isObject(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

function pushFeed(world, s, x, y) {
  if (!isObject(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s, x, y });
}

function actorOf(world, p) {
  const map = playerMap(world);
  if (map && p && p.id !== undefined) {
    const live = map.get(p.id);
    if (live) return live;
  }
  return p;
}

function feeOf(msg) {
  return msg.fee === 2 ? 2 : msg.fee === 1 ? 1 : 0;
}

function hasBoard(st) {
  return !!st.board;
}

function inRange(me, board) {
  if (!isFiniteCoord(me.x, me.y)) return false;
  return Math.hypot(me.x - board.x, me.y - board.y) <= RANGE;
}

function canHost(world) {
  return !world.over && world.mode !== 'br';
}

function playerPower(world, q) {
  if (typeof world.bracketPower === 'function') {
    try {
      return Number(world.bracketPower(q)) || 0;
    } catch {
      // fall through to the deterministic spar score
    }
  }
  return sparScore({
    lvl: q.lvl,
    bench: Array.isArray(q.party) ? q.party.length : 0,
    bond: q.bd ?? 0,
    hpRatio: q.mh > 0 ? q.hp / q.mh : 1,
    kos: q.kills || 0,
  });
}

function openBoard(world, st, me, msg) {
  if (hasBoard(st)) {
    pushTxt(world, me, MSG.closed());
    return;
  }
  if (st.cd > 0) {
    pushTxt(world, me, MSG.cool(Math.ceil(st.cd)));
    return;
  }
  const fee = feeOf(msg);
  if (fee !== FEES[0] && fee !== FEES[1]) {
    pushTxt(world, me, MSG.poor());
    return;
  }
  const name = me.name || 'Host';
  const x = Math.round(me.x);
  const y = Math.round(me.y);
  st.board = {
    host: me.id,
    x,
    y,
    fee,
    t: WINDOW,
    ents: [me.id],
    paid: new Map(),
    closed: false,
  };
  pushTxt(world, me, MSG.open(name, fee, WINDOW));
  pushFeed(world, MSG.feedOpen(name, fee), x, y);
}

function joinBoard(world, st, me) {
  const board = st.board;
  if (!board) {
    pushTxt(world, me, MSG.closed());
    return;
  }
  if (!inRange(me, board)) {
    pushTxt(world, me, MSG.far());
    return;
  }
  if (board.ents.includes(me.id)) {
    pushTxt(world, me, MSG.already());
    return;
  }
  if (board.ents.length >= MAX_ENTRANTS) {
    pushTxt(world, me, MSG.full());
    return;
  }
  const have = me.bd ?? 0;
  if (have < board.fee) {
    pushTxt(world, me, MSG.poor());
    return;
  }
  me.bd = clampBond(have - board.fee);
  board.ents.push(me.id);
  board.paid.set(me.id, board.fee);
  const name = me.name || 'Trainer';
  const line = MSG.joined(name, board.fee, board.ents.length);
  pushTxt(world, me, line);
  pushFeed(world, line, board.x, board.y);
}

function refundAll(world, board) {
  if (!board || !(board.paid instanceof Map)) return;
  const map = playerMap(world);
  if (!map) return;
  for (const [pid, fee] of board.paid) {
    const q = map.get(pid);
    if (!q) continue;
    q.bd = clampBond((q.bd ?? 0) + fee);
    pushTxt(world, q, MSG.refund(fee));
  }
}

function cancelBoard(world, st, board) {
  refundAll(world, board);
  pushFeed(world, MSG.feedCancel(), board.x, board.y);
  st.board = null;
  st.cd = COOLDOWN;
}

function tieWinner(salt, round, a, b) {
  return hash32(salt, 'tb-tie', round, a.id, b.id) % 2 === 0 ? a : b;
}

function matchWinner(salt, round, a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.p > b.p) return a;
  if (b.p > a.p) return b;
  return tieWinner(salt, round, a, b);
}

function nextRound(salt, round, rows) {
  const out = [];
  if (round === 0 && rows.length === 4) {
    // Optional first-round seed pairing; for other sizes adjacent pairs are used.
    const pairs = bracketSeeds(4);
    for (const pair of pairs) {
      const a = rows[pair[0]];
      const b = rows[pair[1]];
      out.push(matchWinner(salt, round, a, b));
    }
    return out;
  }
  for (let i = 0; i < rows.length; i += 2) {
    const a = rows[i];
    const b = rows[i + 1];
    if (!b) {
      out.push(a);
      continue;
    }
    out.push(matchWinner(salt, round, a, b));
  }
  return out;
}

function runLadder(salt, ents, power) {
  let rows = ents.map((q, i) => ({
    id: q.id,
    p: power(q),
    seed: hash32(salt, 'tb-seed', i, q.id),
    player: q,
  }));
  rows.sort((a, b) => b.p - a.p || b.seed - a.seed);
  let round = 0;
  while (rows.length > 1 && round < 4) {
    rows = nextRound(salt, round, rows);
    round += 1;
  }
  return rows[0] ? rows[0].player : null;
}

function totalPurse(board) {
  let purse = 0;
  if (board && board.paid instanceof Map) {
    for (const fee of board.paid.values()) {
      if (Number.isFinite(fee)) purse += fee;
    }
  }
  return Math.max(0, Math.round(purse));
}

function awardWinner(world, st, board, w, ents) {
  const purse = totalPurse(board);
  w.bd = clampBond((w.bd ?? 0) + purse);
  if (typeof world.gain === 'function' && typeof world.lvlChunk === 'function') {
    world.gain(w, world.lvlChunk(w) * EXP_MUL);
  }
  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb('rare-candy', Math.round(w.x) + 24, Math.round(w.y) + 8);
  }
  const name = w.name || 'Champion';
  const line = MSG.champ(name, purse, board.ents.length);
  for (const q of ents) {
    if (q === w) continue;
    pushTxt(world, q, line);
  }
  pushTxt(world, w, line);
  pushFeed(world, MSG.feedChamp(name, purse), Math.round(w.x), Math.round(w.y));
  st.hist.push([w.id | 0, purse | 0, board.ents.length | 0]);
  while (st.hist.length > HIST_MAX) st.hist.shift();
  st.seq += 1;
  st.board = null;
  st.cd = COOLDOWN;
}

function resolve(world, st, board) {
  const map = playerMap(world);
  const ents = [];
  if (map && board && Array.isArray(board.ents)) {
    for (const id of board.ents) {
      const q = map.get(id);
      if (q && aliveHuman(q)) ents.push(q);
    }
  }
  if (ents.length < MIN_ENTRANTS) {
    refundAll(world, board);
    pushFeed(world, MSG.feedCancel(), board.x, board.y);
    st.board = null;
    st.cd = COOLDOWN;
    return;
  }
  const salt = hostedSeed(world.seed, st.seq);
  const winner = runLadder(salt, ents, q => playerPower(world, q));
  if (!winner) {
    cancelBoard(world, st, board);
    return;
  }
  awardWinner(world, st, board, winner, ents);
}

export function init(world) {
  if (!isObject(world)) return;
  S.set(world, blankState());
}

export function tick(world, dt) {
  const st = stateOf(world);
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  // Cooldown ticks down independently of an open board.
  if (st.cd > 0) st.cd = Math.max(0, st.cd - step);
  const board = st.board;
  if (!board) return;
  // Leaving the playable world cancels the board and refunds every paying entrant.
  if (world.over || world.mode === 'br') {
    cancelBoard(world, st, board);
    return;
  }
  board.t -= step;
  if (board.t <= 0) resolve(world, st, board);
}

export function input(world, p, msg) {
  // Malformed messages and unknown ops are ignored silently.
  if (!isObject(world) || !msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (op !== 'open' && op !== 'join') return;
  const st = stateOf(world);
  const me = actorOf(world, p) || p;
  // Only living human drivers can host or enter; bots, wilds, NPCs and duellists are rejected.
  if (!isDriver(me) || !canHost(world)) {
    pushTxt(world, me || p, MSG.closed());
    return;
  }
  if (op === 'open') {
    openBoard(world, st, me, msg);
    return;
  }
  joinBoard(world, st, me);
}

export function snapshot(world) {
  const st = stateOf(world);
  const b = st.board;
  let w = null;
  if (b) {
    w = [
      b.host | 0,
      b.x | 0,
      b.y | 0,
      Math.ceil(Math.max(0, b.t)),
      b.fee | 0,
      b.ents.slice(0, MAX_ENTRANTS).map(v => v | 0),
    ];
  }
  const c = Math.ceil(Math.max(0, st.cd));
  const h = st.hist.slice(-HIST_MAX).map(r => [r[0] | 0, r[1] | 0, r[2] | 0]);
  return { w, c, h };
}

export default { id: 'tourney-board', on: true, init, tick, input, snapshot };
