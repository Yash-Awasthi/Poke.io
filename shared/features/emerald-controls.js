// Emerald controls: directional dodge rolls and hold-to-aim steady shots.
// Input arrives as `{ f: 'emerald-controls', op: 'dodge', dx, dy }` or
// `{ f: 'emerald-controls', op: 'hold', on, slot }`. Movement itself stays
// owned by movement.js: this module only seeds `p.dodgeDir` / `p.wantDodge`
// and lets the existing dodge tick consume them on the next step.
// @source emerald-controls.js 1-6, 272-361

import { DODGE_GUARD, STEADY, MAX_ROWS, MSG, S, stateOf, isHuman, actor, isBusy, pushTxt, playerValues, round1, isLocked } from './parts/emerald-controls/shared.js';
import { doDodge } from './parts/emerald-controls/dodge.js';
import { doHold, doWindup, doRelease, advanceWindup } from './parts/emerald-controls/aim.js';

export { DODGE_GUARD, STEADY, MAX_ROWS, MSG };

// Entry point for `{ f: 'emerald-controls', ... }` messages. Malformed
// envelopes, non-human senders and dead players are ignored without throwing;
// every other rejection answers the sender with a text line in world.fx.
export function input(world, p, msg) {
  if (!world || !msg || typeof msg !== 'object') return;
  const me = actor(world, p);
  if (!isHuman(me) || me.dead || me.id == null) return;

  if (isLocked(world, me)) {
    pushTxt(world, me.id, MSG.busy());
    return;
  }

  const st = stateOf(world);
  if (msg.op === 'dodge') doDodge(world, me, msg, st);
  else if (msg.op === 'hold') doHold(world, me, msg, st);
  else if (msg.op === 'windup') doWindup(world, me, msg, st);
  else if (msg.op === 'release') doRelease(world, me, msg, st);
  else pushTxt(world, me.id, MSG.bad());
}

// Advances hold-to-aim charge up to one second while the holder can act, then
// advances any pending windup/buffer timers for this player.
export function playerTick(world, p, dt) {
  if (!world || !p || p.id == null) return;
  if (!(dt > 0)) return;
  let st = S.get(world);
  if (!st) {
    if (world.opts?.windupInput !== true) return;
    st = stateOf(world);
  }
  const rec = st.aim.get(p.id);
  // Charge only advances while the holder is alive, human and free to act;
  // dying or getting stunned freezes the charge without decaying it.
  if (rec && isHuman(p) && !p.dead && !isBusy(p)) rec.t = Math.min(STEADY.max, rec.t + dt);
  advanceWindup(world, p, dt, st);
}

function pruneKeys(map, players) {
  for (const key of map.keys()) {
    if (!players.has(key)) map.delete(key);
  }
}

// Drops records for players that have left the world so the maps stay bounded.
export function tick(world, dt) {
  if (!world || !(world.players instanceof Map)) return;
  const st = S.get(world);
  if (!st) return;
  pruneKeys(st.aim, world.players);
  pruneKeys(st.guard, world.players);
  if (st.windup instanceof Map) pruneKeys(st.windup, world.players);
  if (st.landing instanceof Map) pruneKeys(st.landing, world.players);
  if (st.prevUse instanceof Map) pruneKeys(st.prevUse, world.players);
}

// One snapshot row: [dodge ready, charge seconds, holding flag, cooldown].
function rowFor(st, q) {
  const rec = st ? st.aim.get(q.id) : null;
  const cd = q.dodgeCd || 0;
  const dodgeReady = q.dodgeCd <= 0 ? 1 : 0;
  const charge = round1(rec?.t || 0);
  const holding = st && st.aim.has(q.id) ? 1 : 0;
  const cooldown = round1(Math.max(0, cd));
  return [dodgeReady, charge, holding, cooldown];
}

// Collects living humans from the world map in deterministic id order so the
// MAX_ROWS cap always keeps the same players.
function collectHumans(world) {
  const rows = [];
  for (const q of playerValues(world)) {
    if (!isHuman(q) || q.dead || q.id == null) continue;
    rows.push(q);
  }
  rows.sort((a, b) => Number(a.id) - Number(b.id));
  return rows;
}

// Emits per-human control rows keyed by player id, sorted by id and capped at
// MAX_ROWS: [dodge ready, charge seconds, holding flag, cooldown seconds].
export function snapshot(world, p) {
  const out = {};
  const players = world?.players;
  if (!players || typeof players.values !== 'function') return { p: out };

  const st = S.get(world);
  const rows = collectHumans(world);
  const cap = Math.min(rows.length, MAX_ROWS);
  for (let i = 0; i < cap; i++) {
    const q = rows[i];
    out[q.id] = rowFor(st, q);
  }
  return { p: out };
}

export default { id: 'emerald-controls', on: true, input, playerTick, tick, snapshot };
