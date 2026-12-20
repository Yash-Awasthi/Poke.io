import { RUN, MSG, roomName, offerFor, clampInt, isObj } from './path.js';
import { stateOf, stateIf, ready, say, resetActive, startNode, clearNode } from './state.js';

function init(world) {
  stateOf(world);
}

function input(world, p, msg) {
  const players = world && world.players;
  const me = players && typeof players.get === 'function' ? players.get(p && p.id) || null : null;
  if (!ready(world, me)) {
    say(world, me || p || null, MSG.busy());
    return;
  }
  const op = msg && typeof msg === 'object' ? msg.op : null;
  if (typeof op !== 'string') return;
  const st = stateOf(world);

  if (op === 'start') {
    const prev = st.rows.get(me.id) || null;
    if (prev && prev.active) {
      say(world, me, MSG.notActive('start'), prev);
      return;
    }
    st.seq = (st.seq | 0) + 1;
    const runId = st.seq;
    const offer = offerFor(world, me, 0, runId);
    const row = {
      active: true,
      depth: 0,
      room: null,
      offer,
      have: 0,
      need: 0,
      wins: prev ? prev.wins | 0 : 0,
      fails: prev ? prev.fails | 0 : 0,
      runId,
      lastTxt: '',
    };
    st.rows.set(me.id, row);
    say(world, me, MSG.start, row);
    if (Array.isArray(offer) && offer.length >= 2) {
      say(world, me, MSG.choose(roomName(offer[0]), roomName(offer[1])), row);
    }
    return;
  }

  if (op === 'choose') {
    const row = st.rows.get(me.id) || null;
    const i = msg.i;
    if (
      !row ||
      !row.active ||
      row.room != null ||
      !Array.isArray(row.offer) ||
      row.offer.length < 2 ||
      !Number.isInteger(i) ||
      (i !== 0 && i !== 1)
    ) {
      say(world, me, MSG.badChoice(), row);
      return;
    }
    if (!startNode(world, row, me, row.depth, i)) say(world, me, MSG.badChoice(), row);
    return;
  }

  if (op === 'abandon') {
    const row = st.rows.get(me.id) || null;
    if (row && row.active) {
      resetActive(row);
      row.depth = 0;
      say(world, me, MSG.abandoned((me && me.name) || 'A trainer'), row);
    } else {
      say(world, me, MSG.notActive('abandon'), row);
    }
    return;
  }

  if (op === 'inspect') {
    const row = st.rows.get(me.id) || null;
    say(world, me, MSG.inspect(row), row);
  }
  // Unknown ops are ignored silently.
}

function onEvent(world, ev) {
  if (!ev || typeof ev !== 'object') return;
  const st = stateIf(world);
  if (!st || !st.rows || st.rows.size === 0) return;
  const players = world && world.players;
  if (!players || typeof players.get !== 'function') return;
  for (const [pid, row] of st.rows) {
    if (!row || !row.active || row.room == null) continue;
    const p = players.get(pid);
    if (!p || p.dead || p.wild || p.npc || p.bot) continue;
    const room = row.room | 0;
    let hit = false;
    if (room === 0 || room === 4) hit = ev.k === 'ko' && ev.by === pid && ev.w === 1;
    else if (room === 1) hit = ev.k === 'pick' && ev.id === pid;
    else if (room === 2) hit = ev.k === 'disc' && ev.id === pid;
    else if (room === 3) hit = ev.k === 'catch' && ev.id === pid;
    if (!hit) continue;
    row.have = (row.have | 0) + 1;
    if (row.have >= (row.need | 0)) {
      clearNode(world, row, p);
    } else {
      say(world, p, MSG.progress(roomName(room), row.have, row.need), row);
    }
  }
}

function playerTick(world, p, dt) {
  if (!isObj(world) || !p || typeof p !== 'object') return;
  const players = world.players;
  if (!players || typeof players.get !== 'function' || players.get(p.id) !== p) return;
  if (p.wild || p.npc || p.bot) return;
  const st = stateIf(world);
  if (!st || !st.rows) return;
  const row = st.rows.get(p.id);
  if (!row || !row.active) return;
  if (world.over || world.mode === 'br') {
    resetActive(row);
    row.depth = 0;
    return;
  }
  if (p.dead && (row.room != null || Array.isArray(row.offer))) {
    const depth = Math.max(0, row.depth | 0);
    resetActive(row);
    row.depth = 0;
    row.fails = (row.fails | 0) + 1;
    say(world, p, MSG.failed(depth), row);
  }
}

function snapshot(world) {
  if (!isObj(world)) return undefined;
  const st = stateIf(world);
  if (!st || !st.rows || st.rows.size === 0) return undefined;
  const players = world.players;
  const hasMap = !!players && typeof players.get === 'function' && typeof players.has === 'function';
  if (hasMap) {
    for (const pid of Array.from(st.rows.keys())) {
      if (!players.has(pid)) st.rows.delete(pid);
    }
  }
  const rows = [];
  for (const [pid, row] of st.rows) {
    if (!row || typeof row !== 'object') continue;
    if (hasMap) {
      const p = players.get(pid);
      if (!p) continue;
      if (p.wild || p.npc || p.bot) continue;
    }
    const active = !!row.active;
    const wins = Math.max(0, row.wins | 0);
    const fails = Math.max(0, row.fails | 0);
    if (!active && wins === 0 && fails === 0) continue;
    const depth = clampInt(row.depth, 0, RUN.depths);
    const room = row.room == null ? -1 : clampInt(row.room, 0, 4);
    const offer = Array.isArray(row.offer) && row.offer.length >= 2 ? row.offer : null;
    const offerA = offer ? clampInt(offer[0], 0, 3) : -1;
    const offerB = offer ? clampInt(offer[1], 0, 3) : -1;
    const have = clampInt(row.have, 0, 999);
    const need = clampInt(row.need, 0, 999);
    const waiting = active && row.room == null && !!offer;
    const flags = (active ? 1 : 0) | (waiting ? 2 : 0) | (room === 4 ? 4 : 0);
    rows.push([pid | 0, flags, depth, room, offerA, offerB, have, need, wins, fails]);
  }
  if (!rows.length) return undefined;
  rows.sort((a, b) => a[0] - b[0]);
  return { r: rows.slice(0, RUN.rowCap) };
}

export { init, input, onEvent, playerTick, snapshot };
export default { init, input, onEvent, playerTick, snapshot };
