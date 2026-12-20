import { WRAP, record, speciesName, stateFor } from './shared.js';

function wrapTrade(st, orig) {
  const wrapper = function (p, id) {
    const q = this && this.players && this.players.get
      ? this.players.get(id)
      : null;
    const pMon = speciesName(this, p && p.party && p.party[0] ? p.party[0].sp : undefined);
    const qMon = speciesName(this, q && q.party && q.party[0] ? q.party[0].sp : undefined);
    const result = orig.call(this, p, id);
    if (result === true) {
      try {
        record(this, st, p, 'trade', q || 'Trainer', pMon + ' > ' + qMon);
        record(this, st, q, 'trade', p || 'Trainer', qMon + ' > ' + pMon);
      } catch (err) {
        // Recording must never disturb the gameplay path.
      }
    }
    return result;
  };
  wrapper[WRAP] = true;
  return wrapper;
}

function wrapDuel(st, orig) {
  const wrapper = function (p, id) {
    const q = this && this.players && this.players.get
      ? this.players.get(id)
      : null;
    const pBefore = p && p.friendlyWins ? p.friendlyWins : 0;
    const qBefore = q && q.friendlyWins ? q.friendlyWins : 0;
    const result = orig.call(this, p, id);
    if (result === true) {
      try {
        const pWon = (p && p.friendlyWins ? p.friendlyWins : 0) > pBefore;
        const qWon = !!q && (q.friendlyWins ? q.friendlyWins : 0) > qBefore;
        if (p && q && pWon !== qWon) {
          const winner = pWon ? p : q;
          const loser = pWon ? q : p;
          record(this, st, winner, 'duelWin', loser, '');
          record(this, st, loser, 'duelLoss', winner, '');
        } else {
          record(this, st, p, pWon ? 'duelWin' : 'duelLoss', q || 'Trainer', '');
        }
      } catch (err) {
        // Recording must never disturb the duel path.
      }
    }
    return result;
  };
  wrapper[WRAP] = true;
  return wrapper;
}

function wrapTeam(st, orig) {
  const wrapper = function (team) {
    const result = orig.call(this, team);
    if (result === true) {
      try {
        const players = this && this.players;
        if (players && typeof players.values === 'function') {
          for (const q of [...players.values()]) {
            if (!q) continue;
            if (q.team !== team) continue;
            if (q.wild || q.npc || q.bot || q.dead) continue;
            record(this, st, q, 'teamWin', 'team ' + team, '');
          }
        }
      } catch (err) {
        // Recording must never disturb the team challenge path.
      }
    }
    return result;
  };
  wrapper[WRAP] = true;
  return wrapper;
}

function install(world, name, wrap) {
  let orig;
  try {
    orig = world[name];
  } catch (err) {
    return;
  }
  if (typeof orig !== 'function' || orig[WRAP]) return;
  try {
    world[name] = wrap(orig);
  } catch (err) {
    // Frozen or locked worlds keep their original methods.
  }
}

export function init(world) {
  const st = stateFor(world);
  if (!st || st.wrapped) return;
  st.wrapped = true;
  install(world, 'tradeWith', orig => wrapTrade(st, orig));
  install(world, 'friendlyDuelWith', orig => wrapDuel(st, orig));
  install(world, 'finishTeamChallenge', orig => wrapTeam(st, orig));
}
