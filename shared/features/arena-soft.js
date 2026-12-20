// Arena soft-wire feature (P2-A-1a): opt-in arena damage softening behind world.opts.arenaSoft.
// The multipliers live read-only in shared/rules-arena.js (ARENA.soft / arenaSoftMul); combat-hit.js
// reads world.opts.arenaSoft === true. This module only owns the per-world state and the on/off input,
// so it never touches RNG, ticks, DOM, snapshots of other features or the world beyond world.opts.
const ID = 'arena-soft';
const states = new WeakMap();

export function stateOf(world) {
  if (!world || typeof world !== 'object') return { on: 0 };
  let st = states.get(world);
  if (!st) {
    st = { on: 0 };
    states.set(world, st);
  }
  // Arena trials or other modules may flip world.opts.arenaSoft directly; keep the cached state in sync.
  st.on = world.opts?.arenaSoft === true ? 1 : 0;
  return st;
}

export function isHuman(p) {
  return !!p && typeof p === 'object' && !p.bot && !p.wild && !p.npc && !p.dead && !(typeof p.hp === 'number' && p.hp <= 0);
}

export function init(world) {
  if (!world || typeof world !== 'object') return;
  states.set(world, { on: world.opts?.arenaSoft === true ? 1 : 0 });
}

export function input(world, p, msg) {
  if (!world || typeof world !== 'object' || !msg || msg.f !== ID) return;
  if (!isHuman(p)) return;
  if (msg.op !== 'on' && msg.op !== 'off') return;
  if (!world.opts || typeof world.opts !== 'object') world.opts = {};
  if (msg.op === 'on') world.opts.arenaSoft = true;
  else delete world.opts.arenaSoft;
  const st = states.get(world);
  if (st) st.on = msg.op === 'on' ? 1 : 0;
  else states.set(world, { on: msg.op === 'on' ? 1 : 0 });
}

export function snapshot(world, _p = null) {
  return { on: stateOf(world).on ? 1 : 0 };
}

export default { id: ID, on: true, init, input, snapshot };
