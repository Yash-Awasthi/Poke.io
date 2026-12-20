import { MAX_ENTRANTS, HIST_MAX, MSG } from './table.js';
import { S, blankState, isObject, stateOf, actorOf, isDriver, canHost, pushTxt, openBoard, joinBoard, cancelBoard } from './board.js';
import { resolve } from './purse.js';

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
    w = [b.host | 0, b.x | 0, b.y | 0, Math.ceil(Math.max(0, b.t)), b.fee | 0, b.ents.slice(0, MAX_ENTRANTS).map(v => v | 0)];
  }
  const c = Math.ceil(Math.max(0, st.cd));
  const h = st.hist.slice(-HIST_MAX).map(r => [r[0] | 0, r[1] | 0, r[2] | 0]);
  return { w, c, h };
}
