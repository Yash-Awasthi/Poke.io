// 27-1a Run nodes: deterministic five-depth roguelike node path and finale.
// Offers come from hash32 only (zero world RNG); per-world state lives in S @ WeakMap.
// Player stats are written only through world.gain / world.gainBond / world.spawnOrb.

const RUN = Object.freeze({
  depths: 5,
  chooseDepth: 4,
  bossNeed: 3,
  expBase: 2,
  expStep: 1,
  bossExpMul: 10,
  bondNode: 1,
  bondFinal: 3,
  orbFinal: 'rare-candy',
  orbDx: 28,
  rowCap: 16,
  historyCap: 4,
});

const ROOMS = Object.freeze([
  Object.freeze({ id: 'skirmish', n: 'Skirmish', need: 2, desc: 'KO 2 wild Pokemon' }),
  Object.freeze({ id: 'harvest', n: 'Harvest', need: 4, desc: 'Pick up 4 orbs' }),
  Object.freeze({ id: 'explore', n: 'Explore', need: 1, desc: 'Discover 1 exploration site' }),
  Object.freeze({ id: 'duel', n: 'Duel', need: 1, desc: 'Win 1 catch duel' }),
  Object.freeze({ id: 'boss', n: 'Boss Rush', need: 3, desc: 'KO 3 wild Pokemon' }),
]);

function roomName(i) {
  const r = ROOMS[i];
  return r ? r.n : 'Room';
}

function inspectText(row) {
  if (!row || typeof row !== 'object') return 'Idle. Wins 0, fails 0.';
  const wins = Math.max(0, row.wins | 0);
  const fails = Math.max(0, row.fails | 0);
  if (row.active) {
    const depth = Math.max(0, row.depth | 0);
    if (row.room != null) {
      const info = ROOMS[row.room | 0];
      if (info) {
        return `Depth ${depth + 1}/${RUN.depths}: ${info.n} ${row.have | 0}/${row.need | 0} (${info.desc})`;
      }
    }
    if (Array.isArray(row.offer) && row.offer.length >= 2) {
      const a = ROOMS[row.offer[0] | 0];
      const b = ROOMS[row.offer[1] | 0];
      if (a && b) return `Depth ${depth + 1}/${RUN.depths}: [0] ${a.n} (${a.desc}) or [1] ${b.n} (${b.desc})`;
    }
    return `Depth ${depth + 1}/${RUN.depths}: run active.`;
  }
  return `Idle. Wins ${wins}, fails ${fails}.`;
}

const MSG = Object.freeze({
  start: 'Run started! Pick a room for depth 1.',
  choose: (rowA, rowB) => `Choose a room: [0] ${rowA} or [1] ${rowB}`,
  picked: (name, need) => `${name} selected: ${need} to clear.`,
  progress: (name, have, need) => `${name} ${have}/${need}`,
  cleared: (name, exp) => `${name} cleared! +${Math.round(Number(exp) || 0)} EXP`,
  finale: () => `Boss Rush finale: KO ${RUN.bossNeed} wild Pokemon!`,
  complete: exp => `Run complete! +${Math.round(Number(exp) || 0)} EXP, +${RUN.bondFinal} bond and a Rare Candy!`,
  failed: depth => `Run failed at depth ${(depth | 0) + 1}. No reward.`,
  abandoned: name => `${name} abandoned the run.`,
  busy: () => 'Run unavailable right now.',
  badChoice: () => 'Pick room 0 or 1.',
  notActive: mode => (mode === 'start' ? 'A run is already active; finish or abandon it first.' : 'No active run.'),
  feedWin: (who, n) => `${who} cleared a full run! (${n | 0} run wins)`,
  inspect: row => inspectText(row),
});

function isObj(v) {
  return (typeof v === 'object' && v !== null) || typeof v === 'function';
}

// FNV-1a 32-bit over all parts; no RNG, no Date.
function hash32(...parts) {
  let h = 2166136261 >>> 0;
  for (let k = 0; k < parts.length; k++) {
    const s = String(parts[k]);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    h ^= 31;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function clampInt(v, lo, hi) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return lo;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

const S = new WeakMap();

function blankState() {
  return { seq: 0, rows: new Map() };
}

function stateOf(world) {
  if (!isObj(world)) return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

function stateIf(world) {
  return isObj(world) ? S.get(world) || null : null;
}

function ready(world, p) {
  if (!world || !p || typeof p !== 'object') return false;
  const players = world.players;
  if (!players || typeof players.get !== 'function' || players.get(p.id) !== p) return false;
  return !p.dead && !p.wild && !p.npc && !p.bot && !world.over && world.mode !== 'br';
}

function say(world, p, text, row) {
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

function offerFor(world, p, depth, runId) {
  if ((depth | 0) >= RUN.chooseDepth) return null;
  const seed = world ? world.seed : 0;
  const pid = p ? p.id : 0;
  const a = hash32(seed, 'run', runId, depth, 'a', pid) % 4;
  const b = (a + 1 + (hash32(seed, 'run', runId, depth, 'b', pid) % 3)) % 4;
  return [a, b];
}

function chunkFor(world, p) {
  if (!world || !p || typeof world.lvlChunk !== 'function') return 0;
  const v = world.lvlChunk(p);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

function payExp(world, p, amt) {
  const v = Number.isFinite(amt) && amt > 0 ? amt : 0;
  if (v > 0 && world && typeof world.gain === 'function') world.gain(p, v);
  return v;
}

function payBond(world, p, amt) {
  if (world && typeof world.gainBond === 'function') world.gainBond(p, amt);
}

function resetActive(row) {
  row.active = false;
  row.room = null;
  row.offer = null;
  row.have = 0;
  row.need = 0;
}

function startNode(world, row, p, depth, choiceIndex) {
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

function clearNode(world, row, p) {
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
  const st = S.get(world);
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

export default { id: 'run-nodes', on: true, init, playerTick, input, onEvent, snapshot };
