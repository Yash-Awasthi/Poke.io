// Courier tales: a travelling parcel-post side-story chain between towns of one region.
//
// A player standing in a town can accept a parcel from the courier board. The board sends
// them to another town in the same region; reaching it pays an EXP chunk, drops an orb and
// narrates one original story line. Three legs complete a chain and drop a Rare Candy orb;
// letting a leg expire or abandoning it returns the parcel to the board after a short cooldown.
//
// Per-world state lives in a WeakMap keyed by the world. Every destination, story line and
// board flavour is chosen by hash32 over stable inputs, so the feature draws zero world RNG
// and never mutates world.towns, p.town or player stats directly.

import { hash32 } from '../worldevents.js';

export const LEGS = 3;
export const LEG_TIME = 150;
export const DONE_CD = 60;
export const FAIL_CD = 15;
export const EXP_MUL = 3;
export const COURIER_RANGE = 170;

// Original one-line story snippets printed when a leg arrives. Each is a single short line.
export const LEG_LINES = Object.freeze([
  'The parcel hums softly, wrapped in oilcloth and twine.',
  'A scribbled note asks for fresh bread and a warm greeting.',
  "The sender's seal is a crescent moon pressed in green wax.",
  'Rain spots the label, but the address still reads clearly.',
  'A curious passerby tips a hat and points down the lane.',
  'The parcel smells faintly of cedar and summer berries.',
  "Somewhere a bell rings twice, the courier's old signal.",
  'The twine is knotted in a pattern only couriers know.',
  'A folded map inside lists three towns and one secret.',
  'The road winds past quiet fields toward the next stop.',
]);

// Short town-board flavour lines for the inspect op when no errand is active.
export const BOARD_LINES = Object.freeze([
  'Courier board: parcels waiting for steady hands.',
  'Courier board: three towns, one parcel, no shortcuts.',
  'Courier board: the road remembers every delivery.',
  'Courier board: fresh twine, fresh stamps, fresh errands.',
]);

const SNAPSHOT_CAP = 12;
const NAME_CAP = 24;

// Per-world state: { rows: Map<pid, row> }.
const S = new WeakMap();

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

function newRow() {
  return {
    active: null,
    chains: 0,
    totalLegs: 0,
    cd: 0,
    failed: 0,
  };
}

function rowOf(world, pid, create) {
  const st = stateOf(world);
  let row = st.rows.get(pid);
  if (!row && create) {
    row = newRow();
    st.rows.set(pid, row);
  }
  return row;
}

// Only a connected, living, non-scripted human player may drive the courier board.
function realPlayer(world, p) {
  if (!world || !p || !world.players) return null;
  const me = world.players.get(p.id);
  if (!me || me !== p) return null;
  if (me.bot || me.wild || me.npc || me.dead) return null;
  return me;
}

function pushTxt(world, p, s, pos) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  const ev = { k: 'txt', id: p.id, s };
  if (pos) {
    ev.x = pos.x;
    ev.y = pos.y;
  }
  world.fx.push(ev);
}

function pushFeed(world, s, x, y) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  world.fx.push({ k: 'feed', s, x, y });
}

function townById(world, id) {
  if (!world || !Array.isArray(world.towns)) return null;
  return world.towns[id] || null;
}

function townName(world, id) {
  const t = townById(world, id);
  if (!t || !t.n) return '';
  return String(t.n).slice(0, NAME_CAP);
}

// Pick the next town to deliver to: another town in the same region, chosen purely by hash.
export function nextTarget(world, town, step, pid) {
  if (!world || !town || !Array.isArray(world.towns)) return null;
  const pool = world.towns.filter(t => t.region === town.region && t.id !== town.id);
  if (pool.length === 0) return null;
  const idx = hash32(world.seed, 'courier', town.id, step, pid) % pool.length;
  return pool[idx];
}

function legLine(world, p, row, step) {
  const idx = hash32(world.seed, 'courier-line', p.id, row.chains, step) % LEG_LINES.length;
  return LEG_LINES[idx];
}

function finishChain(world, p, row, town) {
  row.chains++;
  row.active = null;
  row.cd = DONE_CD;
  const px = Math.round(p.x);
  const py = Math.round(p.y);
  world.spawnOrb('rare-candy', px - 28, py);
  pushTxt(world, p, 'Parcel chain complete! ' + row.chains + ' chains delivered.', { x: px, y: py });
  pushFeed(world, (p.name || 'A trainer') + ' delivered a full courier chain around ' + town.n + '!', px, py);
}

function startLeg(row, town, target, step) {
  row.active = {
    step,
    fromId: town.id,
    targetId: target.id,
    t: 0,
    lim: LEG_TIME,
  };
}

function doAccept(world, me, row) {
  if (world.over || world.mode === 'br' || me.duel || me.race) {
    pushTxt(world, me, 'The courier board is closed right now.');
    return;
  }
  if (row.active) {
    pushTxt(world, me, 'Finish your current parcel first.');
    return;
  }
  if (row.cd > 0) {
    pushTxt(world, me, 'Courier board ready in ' + Math.ceil(row.cd) + 's.');
    return;
  }
  const town = world.nearTown(me.x, me.y, COURIER_RANGE);
  if (!town) {
    pushTxt(world, me, 'Stand in a town to check the courier board.');
    return;
  }
  const target = nextTarget(world, town, 0, me.id);
  if (!target) {
    pushTxt(world, me, 'No courier routes leave this town.');
    return;
  }
  startLeg(row, town, target, 0);
  pushTxt(
    world,
    me,
    'Parcel accepted: deliver to ' + target.n + ' within ' + LEG_TIME + 's. Leg 1/' + LEGS + '.',
  );
}

function doAbandon(world, me, row) {
  if (!row.active) {
    pushTxt(world, me, 'No parcel to return.');
    return;
  }
  row.active = null;
  row.cd = FAIL_CD;
  pushTxt(world, me, 'Parcel returned to the courier board.');
}

function doInspectActive(world, me, a) {
  const target = townById(world, a.targetId);
  const targetName = target && target.n ? target.n : 'an unknown town';
  const left = Math.ceil(Math.max(0, a.lim - a.t));
  pushTxt(
    world,
    me,
    'Parcel for ' + targetName + ': leg ' + (a.step + 1) + '/' + LEGS + ', ' + left + 's left.',
  );
}

function doInspectIdle(world, me, row) {
  const town = world.nearTown(me.x, me.y, COURIER_RANGE);
  if (!town) {
    pushTxt(world, me, 'Courier board: ' + row.chains + ' chains completed.');
    return;
  }
  const id = town.id ?? -1;
  const idx = hash32(world.seed, 'courier-board', id, row.chains) % BOARD_LINES.length;
  pushTxt(world, me, BOARD_LINES[idx]);
}

function doInspect(world, me, row) {
  if (row.active) {
    doInspectActive(world, me, row.active);
    return;
  }
  doInspectIdle(world, me, row);
}

function init(world) {
  if (!world || typeof world !== 'object') return;
  stateOf(world);
}

// Prune rows for players who are no longer in the world; all timers advance in playerTick.
function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  const st = S.get(world);
  if (!st) return;
  if (!world.players) {
    st.rows.clear();
    return;
  }
  for (const pid of st.rows.keys()) {
    if (!world.players.has(pid)) st.rows.delete(pid);
  }
}

function issueNextLeg(world, p, row, town, step) {
  const next = nextTarget(world, town, step, p.id);
  if (!next) {
    finishChain(world, p, row, town);
    return;
  }
  startLeg(row, town, next, step);
  pushTxt(
    world,
    p,
    'Next parcel: deliver to ' + next.n + ' within ' + LEG_TIME + 's. Leg ' + (step + 1) + '/' + LEGS + '.',
  );
}

function stepArrival(world, p, row, a, town, target) {
  const step = a.step;
  world.gain(p, world.lvlChunk(p) * EXP_MUL);
  world.spawnOrb('e', Math.round(p.x) + 28, Math.round(p.y));
  row.totalLegs++;
  const line = legLine(world, p, row, step);
  pushTxt(
    world,
    p,
    target.n + ': ' + line + ' (Leg ' + (step + 1) + '/' + LEGS + ')',
  );
  if (step + 1 >= LEGS) {
    finishChain(world, p, row, town);
    return;
  }
  issueNextLeg(world, p, row, town, step + 1);
}

function cancelActive(world, p, row) {
  row.active = null;
  row.cd = FAIL_CD;
  pushTxt(world, p, 'The parcel was lost.');
}

function expireActive(world, p, row, target) {
  row.active = null;
  row.cd = FAIL_CD;
  row.failed++;
  const name = target && target.n ? target.n : 'its destination';
  pushTxt(world, p, 'The parcel expired before it reached ' + name + '.');
}

function playerTick(world, p, dt) {
  const me = realPlayer(world, p);
  if (!me) return;
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  const row = rowOf(world, p.id, false);
  if (!row) return;
  if (row.cd > 0) row.cd = Math.max(0, row.cd - dt);
  if (!row.active) return;
  const a = row.active;
  if (world.over || world.mode === 'br' || p.dead) {
    cancelActive(world, p, row);
    return;
  }
  a.t += dt;
  const town = world.nearTown(p.x, p.y, COURIER_RANGE);
  const target = townById(world, a.targetId);
  // Arrival is checked before expiry so reaching the town on the last tick counts.
  if (town && target && town.id === target.id && p.town === target.n) {
    stepArrival(world, p, row, a, town, target);
    return;
  }
  if (a.t >= a.lim) {
    expireActive(world, p, row, target);
  }
}

function input(world, p, msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.f !== 'courier-tales') return;
  const op = msg.op;
  if (op !== 'accept' && op !== 'abandon' && op !== 'inspect') return;
  const me = realPlayer(world, p);
  if (!me) return;
  const row = rowOf(world, me.id, true);
  if (op === 'accept') doAccept(world, me, row);
  else if (op === 'abandon') doAbandon(world, me, row);
  else doInspect(world, me, row);
}

function snapshotRow(world, pid, row) {
  const active = row.active;
  const step = active ? active.step : -1;
  const tLeft = active ? Math.ceil(Math.max(0, active.lim - active.t)) : 0;
  const target = active ? townById(world, active.targetId) : null;
  const tx = target ? Math.round(target.x) : 0;
  const ty = target ? Math.round(target.y) : 0;
  const targetName = active ? townName(world, active.targetId) : '';
  const fromName = active ? townName(world, active.fromId) : '';
  return [pid, step, row.chains, tLeft, tx, ty, targetName, fromName];
}

function snapshot(world) {
  if (!world || typeof world !== 'object') return undefined;
  const st = S.get(world);
  if (!st || st.rows.size === 0) return undefined;
  const players = world.players;
  if (!players || typeof players.has !== 'function') return undefined;
  const rows = [];
  for (const [pid, row] of st.rows) {
    if (rows.length >= SNAPSHOT_CAP) break;
    if (!players.has(pid)) continue;
    if (!row.active && !(row.chains > 0)) continue;
    rows.push(snapshotRow(world, pid, row));
  }
  if (rows.length === 0) return undefined;
  return { r: rows };
}

export default {
  id: 'courier-tales',
  on: true,
  init,
  tick,
  playerTick,
  input,
  snapshot,
};
