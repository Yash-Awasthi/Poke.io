// Arena League: host-configured tournaments.
// A host opens a 4- or 8-seat arena with a 30 s registration window and an
// optional held-item entry fee that pools into the champion's prize. Humans
// within range join or leave; when seats fill or time runs out a seeded
// single-elimination bracket resolves with sparScore/sparWinner, paying out
// rewards, leaderboard points and a recent-results history.
// Registry module: no DOM, no clocks, no world RNG.
// @source arena-league.js 1-11, 387-418, 449

import { S, ensure, playerAt, cancel } from './parts/arena-league/shared.js';
import { resolve } from './parts/arena-league/bracket.js';
import { openArena, joinArena, leaveArena } from './parts/arena-league/lobby.js';
import { snapshot } from './parts/arena-league/snapshot.js';

function init(world) {
  ensure(world);
}

function tick(world, dt) {
  if (!world || typeof world !== 'object') return;
  const st = S.get(world);
  const cur = st && st.cur;
  if (!cur) return;
  if (!(dt > 0)) return;
  cur.t += dt;
  const host = playerAt(world, cur.host);
  if (world.over || world.mode === 'br' || !host || host.dead || host.npc || host.bot) {
    cancel(world, st, 'host');
    return;
  }
  if (cur.t >= cur.lim) resolve(world, st);
}

function input(world, p, msg) {
  if (!world || typeof world !== 'object') return;
  if (!msg || msg.f !== 'arena-league') return;
  const me = p && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p) return;
  const op = msg.op;
  if (op !== 'open' && op !== 'join' && op !== 'leave') return;
  const st = ensure(world);
  if (!st) return;
  if (op === 'open') openArena(world, st, me, msg);
  else if (op === 'join') joinArena(world, st, me);
  else leaveArena(world, st, me);
}

export default { id: 'arena-league', on: true, init, tick, input, snapshot };
