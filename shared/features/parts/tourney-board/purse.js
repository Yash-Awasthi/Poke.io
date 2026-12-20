import { hash32, bracketSeeds, hostedSeed } from '../../../hosted.js';
import { clampBond } from '../../../friendship.js';
import { COOLDOWN, MIN_ENTRANTS, HIST_MAX, EXP_MUL, MSG } from './table.js';
import { playerMap, aliveHuman, pushTxt, pushFeed, playerPower, refundAll, cancelBoard } from './board.js';

function tieWinner(salt, round, a, b) {
  return hash32(salt, 'tb-tie', round, a.id, b.id) % 2 === 0 ? a : b;
}

function matchWinner(salt, round, a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.p > b.p) return a;
  if (b.p > a.p) return b;
  return tieWinner(salt, round, a, b);
}

function nextRound(salt, round, rows) {
  const out = [];
  if (round === 0 && rows.length === 4) {
    // Optional first-round seed pairing; for other sizes adjacent pairs are used.
    const pairs = bracketSeeds(4);
    for (const pair of pairs) {
      const a = rows[pair[0]];
      const b = rows[pair[1]];
      out.push(matchWinner(salt, round, a, b));
    }
    return out;
  }
  for (let i = 0; i < rows.length; i += 2) {
    const a = rows[i];
    const b = rows[i + 1];
    if (!b) {
      out.push(a);
      continue;
    }
    out.push(matchWinner(salt, round, a, b));
  }
  return out;
}

function runLadder(salt, ents, power) {
  let rows = ents.map((q, i) => ({
    id: q.id,
    p: power(q),
    seed: hash32(salt, 'tb-seed', i, q.id),
    player: q,
  }));
  rows.sort((a, b) => b.p - a.p || b.seed - a.seed);
  let round = 0;
  while (rows.length > 1 && round < 4) {
    rows = nextRound(salt, round, rows);
    round += 1;
  }
  return rows[0] ? rows[0].player : null;
}

function totalPurse(board) {
  let purse = 0;
  if (board && board.paid instanceof Map) {
    for (const fee of board.paid.values()) {
      if (Number.isFinite(fee)) purse += fee;
    }
  }
  return Math.max(0, Math.round(purse));
}

function awardWinner(world, st, board, w, ents) {
  const purse = totalPurse(board);
  w.bd = clampBond((w.bd ?? 0) + purse);
  if (typeof world.gain === 'function' && typeof world.lvlChunk === 'function') {
    world.gain(w, world.lvlChunk(w) * EXP_MUL);
  }
  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb('rare-candy', Math.round(w.x) + 24, Math.round(w.y) + 8);
  }
  const name = w.name || 'Champion';
  const line = MSG.champ(name, purse, board.ents.length);
  for (const q of ents) {
    if (q === w) continue;
    pushTxt(world, q, line);
  }
  pushTxt(world, w, line);
  pushFeed(world, MSG.feedChamp(name, purse), Math.round(w.x), Math.round(w.y));
  st.hist.push([w.id | 0, purse | 0, board.ents.length | 0]);
  while (st.hist.length > HIST_MAX) st.hist.shift();
  st.seq += 1;
  st.board = null;
  st.cd = COOLDOWN;
}

export function resolve(world, st, board) {
  const map = playerMap(world);
  const ents = [];
  if (map && board && Array.isArray(board.ents)) {
    for (const id of board.ents) {
      const q = map.get(id);
      if (q && aliveHuman(q)) ents.push(q);
    }
  }
  if (ents.length < MIN_ENTRANTS) {
    refundAll(world, board);
    pushFeed(world, MSG.feedCancel(), board.x, board.y);
    st.board = null;
    st.cd = COOLDOWN;
    return;
  }
  const salt = hostedSeed(world.seed, st.seq);
  const winner = runLadder(salt, ents, q => playerPower(world, q));
  if (!winner) {
    cancelBoard(world, st, board);
    return;
  }
  awardWinner(world, st, board, winner, ents);
}
