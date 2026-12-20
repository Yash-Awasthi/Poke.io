import { RUN, ROOMS, MSG, roomName, isObj, offerFor, chunkFor } from './path.js';

const S = new WeakMap();

function blankState() {
  return { seq: 0, rows: new Map() };
}

export function stateOf(world) {
  if (!isObj(world)) return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

export function stateIf(world) {
  return isObj(world) ? S.get(world) || null : null;
}

export function ready(world, p) {
  if (!world || !p || typeof p !== 'object') return false;
  const players = world.players;
  if (!players || typeof players.get !== 'function' || players.get(p.id) !== p) return false;
  return !p.dead && !p.wild && !p.npc && !p.bot && !world.over && world.mode !== 'br';
}

export function say(world, p, text, row) {
  if (row && typeof row === 'object') row.lastTxt = text;
  const fx = world && world.fx;
  if (!fx || typeof fx.push !== 'function') return;
  const id = p && p.id != null ? p.id : 0;
  fx.push({ k: 'txt', id, s: text });
}

function feed(world, p, text) {
  const fx = world && world.fx;
  if (!fx || typeof fx.push !== 'function') return;
  const x = Math.round(Number.isFinite(p && p.x) ? p.x : 0);
  const y = Math.round(Number.isFinite(p && p.y) ? p.y : 0);
  fx.push({ k: 'feed', s: text, x, y });
}

function payExp(world, p, amt) {
  const v = Number.isFinite(amt) && amt > 0 ? amt : 0;
  if (v > 0 && world && typeof world.gain === 'function') world.gain(p, v);
  return v;
}

function payBond(world, p, amt) {
  if (world && typeof world.gainBond === 'function') world.gainBond(p, amt);
}

export function resetActive(row) {
  row.active = false;
  row.room = null;
  row.offer = null;
  row.have = 0;
  row.need = 0;
}

export function startNode(world, row, p, depth, choiceIndex) {
  if (!row) return false;
  let room;
  let need;
  if ((depth | 0) >= RUN.chooseDepth) {
    room = 4;
    need = RUN.bossNeed;
  } else {
    if (choiceIndex !== 0 && choiceIndex !== 1) return false;
    if (!Array.isArray(row.offer) || row.offer.length < 2) return false;
    room = row.offer[choiceIndex] | 0;
    if (!Number.isInteger(row.offer[choiceIndex]) || room < 0 || room > 3) return false;
    need = ROOMS[room].need;
  }
  row.active = true;
  row.depth = depth | 0;
  row.room = room;
  row.have = 0;
  row.need = need;
  row.offer = null;
  say(world, p, MSG.picked(roomName(room), need), row);
  return true;
}

function completeRun(world, row, p) {
  row.active = false;
  row.room = null;
  row.offer = null;
  row.have = 0;
  row.need = 0;
  row.wins = (row.wins | 0) + 1;
  row.depth = 0;
  const exp = chunkFor(world, p) * RUN.bossExpMul;
  payExp(world, p, exp);
  payBond(world, p, RUN.bondFinal);
  if (world && typeof world.spawnOrb === 'function') {
    const px = Math.round(Number.isFinite(p && p.x) ? p.x : 0);
    const py = Math.round(Number.isFinite(p && p.y) ? p.y : 0);
    world.spawnOrb(RUN.orbFinal, px + RUN.orbDx, py, 1);
  }
  say(world, p, MSG.complete(exp), row);
  const who = (p && p.name) || 'A trainer';
  feed(world, p, MSG.feedWin(who, row.wins));
}

export function clearNode(world, row, p) {
  if (!row || !row.active || row.room == null) return;
  const room = row.room | 0;
  if (room === 4) {
    completeRun(world, row, p);
    return;
  }
  const info = ROOMS[room];
  if (!info) {
    resetActive(row);
    row.depth = 0;
    return;
  }
  const depth = Math.max(0, row.depth | 0);
  const exp = chunkFor(world, p) * (RUN.expBase + RUN.expStep * depth);
  payExp(world, p, exp);
  payBond(world, p, RUN.bondNode);
  say(world, p, MSG.cleared(info.n, exp), row);
  row.depth = depth + 1;
  if (row.depth >= RUN.chooseDepth) {
    row.room = 4;
    row.need = RUN.bossNeed;
    row.have = 0;
    row.offer = null;
    say(world, p, MSG.finale(), row);
    return;
  }
  row.room = null;
  row.have = 0;
  row.need = 0;
  row.offer = offerFor(world, p, row.depth, row.runId);
  const offer = row.offer;
  if (Array.isArray(offer) && offer.length >= 2) {
    say(world, p, MSG.choose(roomName(offer[0]), roomName(offer[1])), row);
  }
}
