import {
  H,
  MAX_ROWS,
  MSG,
  SCAN_CD,
  actor,
  alive,
  bestEff,
  extraTenths,
  finite,
  fmtSec,
  idOrder,
  isHuman,
  isObject,
  mapPlayers,
  nearest,
  primaryType,
  roundCoord,
  stateOf,
  targetLevel,
  targetName,
} from './read.js';
import { telegraphFor } from '../../aim-model.js';

function telegraphTenths(world, botId) {
  let tg = null;
  try {
    tg = telegraphFor(world, botId);
  } catch {
    tg = null;
  }
  if (!tg) return [0, 0];
  return [extraTenths(tg.lock * 10), extraTenths(tg.wind * 10)];
}

function say(world, p, text) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return;
  if (!p || p.id == null) return;
  world.fx.push({ k: 'txt', id: p.id, s: String(text) });
}

function clockOf(world) {
  const t = world?.time;
  return finite(t) ? t : 0;
}

function waitLeft(st, pid, now) {
  if (!st || !st.scan.has(pid)) return 0;
  const last = st.scan.get(pid);
  if (!finite(last)) return 0;
  const elapsed = now - last;
  if (!finite(elapsed) || elapsed < 0) return 0;
  if (elapsed >= SCAN_CD) return 0;
  return SCAN_CD - elapsed;
}

export function cooldownLeft(world, pid) {
  if (!isObject(world) || pid == null) return 0;
  const st = H.get(world);
  if (!st) return 0;
  return waitLeft(st, pid, clockOf(world));
}

function busy(world, me) {
  if (world?.over) return true;
  if (world?.mode === 'br') return true;
  return !!me?.duel;
}

function scanBlocked(world, me) {
  if (!isHuman(me)) return true;
  if (!alive(me)) return true;
  if (me.id == null) return true;
  if (!world || !world.fx || typeof world.fx.push !== 'function') return true;
  return false;
}

function threatText(world, me, q) {
  return MSG.scan(targetName(q), targetLevel(q), primaryType(world, q), bestEff(world, me, q));
}

export function input(world, p, msg) {
  if (!msg || msg.op !== 'scan') return;
  const me = actor(world, p);
  if (scanBlocked(world, me)) return;
  if (busy(world, me)) {
    say(world, me, MSG.busy());
    return;
  }
  const st = stateOf(world);
  if (!st) return;
  const now = clockOf(world);
  const wait = waitLeft(st, me.id, now);
  if (wait > 0) {
    say(world, me, MSG.cool(fmtSec(wait)));
    return;
  }
  st.scan.set(me.id, now);
  const q = nearest(world, me);
  if (!q) {
    say(world, me, MSG.none());
    return;
  }
  say(world, me, threatText(world, me, q));
}

export function tick(world, dt) {
  if (!isObject(world)) return;
  const st = H.get(world);
  if (!st) return;
  const map = world.players;
  const hasPlayer = map && typeof map.has === 'function';
  for (const id of st.scan.keys()) {
    if (!hasPlayer || !map.has(id)) st.scan.delete(id);
  }
}

function livingHumans(world) {
  const map = mapPlayers(world);
  if (!map) return [];
  const list = [];
  for (const p of map.values()) {
    if (isHuman(p) && alive(p)) list.push(p);
  }
  list.sort((a, b) => {
    const ai = idOrder(a?.id);
    const bi = idOrder(b?.id);
    if (ai < bi) return -1;
    if (ai > bi) return 1;
    return 0;
  });
  return list;
}

export function threatRow(world, p, q) {
  const extra = telegraphTenths(world, q?.id);
  return [p.id, q.id, roundCoord(q.x), roundCoord(q.y), q.lvl | 0, roundCoord(q.hp), roundCoord(q.mh), q.boss ? 1 : 0, bestEff(world, p, q), primaryType(world, q), extra[0], extra[1]];
}

export function snapshot(world) {
  const humans = livingHumans(world);
  const rows = [];
  const cap = Math.min(humans.length, MAX_ROWS);
  for (let i = 0; i < cap; i++) {
    const p = humans[i];
    const q = nearest(world, p);
    if (!q) continue;
    rows.push(threatRow(world, p, q));
  }
  return { t: rows };
}

export function init(world) {
  stateOf(world);
}
