// Damage preview hooks: init/tick/input/snapshot plus the single D cooldown WeakMap and cooldown helpers.

import { SCAN_CD, MAX_PLAYERS, MSG, finite, sendText, isHuman, alive, actor, nearestTarget } from './model.js';
import { busy, fmtCool, slotRows, scanLine, snapshotRow, livingHumans, oddsSlotRows, oddsScanLine } from './intel.js';

// WeakMap<world, Map<playerId, lastScanTime>>; scan cooldowns only.
const D = new WeakMap();

function cooldownMap(world, create) {
  let cd = D.get(world);
  if (!cd && create) {
    cd = new Map();
    D.set(world, cd);
  }
  return cd || null;
}

function cooling(world, me, now) {
  const cd = cooldownMap(world, true);
  const last = cd.get(me.id);
  if (last != null && now - last < SCAN_CD) {
    const left = SCAN_CD - (now - last);
    sendText(world, me, MSG.cool(fmtCool(left)));
    return true;
  }
  cd.set(me.id, now);
  return false;
}

function exactRowOk(row) {
  if (!Array.isArray(row) || row.length < 11) return false;
  return (
    Number.isFinite(row[0]) &&
    Number.isFinite(row[4]) &&
    Number.isFinite(row[5]) &&
    Number.isFinite(row[6]) &&
    Number.isFinite(row[7]) &&
    Number.isFinite(row[8]) &&
    Number.isFinite(row[9]) &&
    Number.isFinite(row[10])
  );
}

function exactScanText(world, me, q) {
  try {
    const rows = oddsSlotRows(world, me, q);
    if (!Array.isArray(rows)) return '';
    let best = null;
    let bestSlot = Infinity;
    let bestMin = -Infinity;
    let bestMax = -Infinity;
    for (const row of rows) {
      if (!exactRowOk(row)) continue;
      const slot = row[0];
      const min = row[8];
      const max = row[9];
      if (!best || max > bestMax || (max === bestMax && (min > bestMin || (min === bestMin && slot < bestSlot)))) {
        best = row;
        bestSlot = slot;
        bestMin = min;
        bestMax = max;
      }
    }
    if (!best) return '';
    return oddsScanLine(q, best);
  } catch (err) {
    return '';
  }
}

export function init(world) {
  if (!world) return;
  if (typeof world !== 'object' && typeof world !== 'function') return;
  D.delete(world);
}

export function tick(world, dt) {
  if (!world) return;
  const cd = cooldownMap(world, false);
  if (!cd) return;
  const players = world.players;
  if (!players || typeof players.has !== 'function') {
    cd.clear();
    return;
  }
  for (const id of cd.keys()) {
    if (!players.has(id)) cd.delete(id);
  }
}

export function input(world, p, msg) {
  if (!msg || msg.op !== 'scan') return;
  const me = actor(world, p);
  if (!isHuman(me) || !alive(me) || me.id == null) return;
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  if (busy(world, me)) {
    sendText(world, me, MSG.busy());
    return;
  }
  const now = finite(world.time, 0);
  if (cooling(world, me, now)) return;
  const q = nearestTarget(world, me);
  if (!q) {
    sendText(world, me, MSG.none());
    return;
  }
  if (msg.exact === true) {
    const exact = exactScanText(world, me, q);
    if (exact) {
      sendText(world, me, exact);
      return;
    }
  }
  const rows = slotRows(world, me, q);
  sendText(world, me, scanLine(q, rows));
}

export function snapshot(world) {
  const P = [];
  const humans = livingHumans(world);
  for (const p of humans) {
    if (P.length >= MAX_PLAYERS) break;
    const row = snapshotRow(world, p);
    if (!row) continue;
    P.push(row);
  }
  return { P };
}
