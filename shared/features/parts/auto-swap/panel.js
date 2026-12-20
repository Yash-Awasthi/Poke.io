// 28-2a Auto-swap: panel command handling.
import {
  MSG,
  OP_TOGGLE,
  OP_ON,
  OP_OFF,
  OP_INSPECT,
  rowOf,
  pushTxt,
  resolveMe,
  readyHuman,
  stateOf,
} from './shared.js';

function validOp(op) {
  return op === OP_TOGGLE || op === OP_ON || op === OP_OFF || op === OP_INSPECT;
}

// ---- Input handling -------------------------------------------------------

function inputToggle(world, st, me) {
  const row = rowOf(st, me.id);
  row.on = !row.on;
  pushTxt(world, me.id, row.on ? MSG.on() : MSG.off());
}

function inputSet(world, st, me, next) {
  const row = rowOf(st, me.id);
  if (row.on === next) return;
  row.on = next;
  pushTxt(world, me.id, next ? MSG.on() : MSG.off());
}

function inputInspect(world, st, me) {
  const row = rowOf(st, me.id);
  pushTxt(world, me.id, MSG.inspect(row.on, row.swaps));
}

/**
 * Panel command handler for { f: 'auto-swap', op: toggle|on|off|inspect }.
 * Malformed messages and unknown ops are ignored without side effects.
 */
export function input(world, p, msg) {
  if (!msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (!validOp(op)) return;
  if (!world || typeof world !== 'object') return;
  const me = resolveMe(world, p);
  if (!readyHuman(world, me)) {
    if (me) {
      const id = me.id ?? (p && p.id) ?? 0;
      pushTxt(world, id, MSG.bad());
    }
    return;
  }
  const st = stateOf(world);
  if (op === OP_TOGGLE) {
    inputToggle(world, st, me);
  } else if (op === OP_ON) {
    inputSet(world, st, me, true);
  } else if (op === OP_OFF) {
    inputSet(world, st, me, false);
  } else {
    inputInspect(world, st, me);
  }
}
