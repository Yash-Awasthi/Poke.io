import { sparScore } from '../../../social.js';
import { clampBond } from '../../../friendship.js';
import { WINDOW, RANGE, COOLDOWN, FEES, MAX_ENTRANTS, MSG } from './table.js';

// Per-world feature state. Never stored on world.featureState.
export const S = new WeakMap();

export function blankState() {
  return { board: null, cd: 0, seq: 0, hist: [] };
}

export function isObject(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

export function stateOf(world) {
  if (!isObject(world)) return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

export function playerMap(world) {
  return isObject(world) && world.players && typeof world.players.get === 'function' ? world.players : null;
}

function isFiniteCoord(x, y) {
  return Number.isFinite(x) && Number.isFinite(y);
}

/** A living human trainer allowed to drive the board (host or pay an entry fee). */
export function isDriver(p) {
  return !!p && !p.wild && !p.npc && !p.bot && !p.dead && !p.duel;
}

/** A living human trainer allowed to hold a bracket slot (bots, wilds, NPCs and dead excluded). */
export function aliveHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot && !p.dead;
}

export function pushTxt(world, p, s) {
  if (!p || !isObject(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

export function pushFeed(world, s, x, y) {
  if (!isObject(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s, x, y });
}

export function actorOf(world, p) {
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

export function canHost(world) {
  return !world.over && world.mode !== 'br';
}

export function playerPower(world, q) {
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

export function openBoard(world, st, me, msg) {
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

export function joinBoard(world, st, me) {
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

export function refundAll(world, board) {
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

export function cancelBoard(world, st, board) {
  refundAll(world, board);
  pushFeed(world, MSG.feedCancel(), board.x, board.y);
  st.board = null;
  st.cd = COOLDOWN;
}
