// Social chronicle: wraps tradeWith, friendlyDuelWith and finishTeamChallenge
// once per world to keep trade, duel and team-challenge history for living
// humans, award four one-time social milestones and expose a compact snapshot
// fragment. No RNG, timers, DOM or existing-file edits.

const CHRON = Object.freeze({
  histMax: 3,
  pairCap: 6,
  rowCap: 6,
  otherMax: 12,
  extraMax: 18,
});

const MILESTONES = Object.freeze([
  Object.freeze({ bit: 1, id: 'first-trade', label: 'First Trade', need: 1, of: 'trades' }),
  Object.freeze({ bit: 2, id: 'trader', label: 'Trader x5', need: 5, of: 'trades' }),
  Object.freeze({ bit: 4, id: 'duelist', label: 'Duelist x3', need: 3, of: 'duelWins' }),
  Object.freeze({ bit: 8, id: 'team-spirit', label: 'Team Spirit', need: 1, of: 'teamWins' }),
]);

const MSG = Object.freeze({
  line: label => `Social milestone: ${label}.`,
  summary: (t, w, l, tw) =>
    `Social record: ${t} trade(s), ${w}W/${l}L duel(s), ${tw} team win(s).`,
  bad: () => 'Not now.',
});

function feed(name, label) {
  return `${name} earned ${label}!`;
}

const CODE = Object.freeze({
  trade: 'T',
  duelWin: 'W',
  duelLoss: 'L',
  teamWin: 'C',
});

const COUNTER = Object.freeze({
  trade: 'trades',
  duelWin: 'duelWins',
  duelLoss: 'duelLosses',
  teamWin: 'teamWins',
});

const WRAP = Symbol('social-chronicle-wrapped');
const S = new WeakMap();

function isObject(value) {
  return !!value && (typeof value === 'object' || typeof value === 'function');
}

function stateFor(world) {
  if (!isObject(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = { wrapped: false, rows: new Map(), hist: new Map() };
    S.set(world, st);
  }
  return st;
}

function rowOf(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = { trades: 0, duelWins: 0, duelLosses: 0, teamWins: 0, mask: 0 };
    st.rows.set(pid, row);
  }
  return row;
}

function histOf(st, pid) {
  let hist = st.hist.get(pid);
  if (!hist) {
    hist = [];
    st.hist.set(pid, hist);
  }
  return hist;
}

function pushHist(st, pid, code, other, extra) {
  const hist = histOf(st, pid);
  const entry = {
    c: code,
    o: String(other || 'Trainer').slice(0, CHRON.otherMax),
    x: String(extra || '').slice(0, CHRON.extraMax),
  };
  hist.push(entry);
  while (hist.length > CHRON.histMax) hist.shift();
}

function human(p) {
  return (
    !!p &&
    !p.dead &&
    !p.wild &&
    !p.npc &&
    !p.bot &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y)
  );
}

export function socialMilestones(row) {
  const earned = [];
  for (const milestone of MILESTONES) {
    const count = row && row[milestone.of] ? row[milestone.of] : 0;
    if (count >= milestone.need) {
      earned.push({
        bit: milestone.bit,
        id: milestone.id,
        label: milestone.label,
      });
    }
  }
  return earned;
}

function speciesName(world, sp) {
  if (sp === undefined || sp === null || sp === '') return 'Partner';
  const name = world && world.d && world.d.species && world.d.species[sp]
    ? world.d.species[sp].n
    : '';
  if (typeof name === 'string' && name) return name;
  return String(sp);
}

function pushFx(world, item) {
  const fx = world && world.fx;
  if (fx && typeof fx.push === 'function') fx.push(item);
}

function announce(world, player, milestone) {
  const x = Math.round(player.x);
  const y = Math.round(player.y);
  const name = player.name || 'A trainer';
  pushFx(world, {
    k: 'txt',
    id: player.id,
    x,
    y,
    s: MSG.line(milestone.label),
  });
  pushFx(world, {
    k: 'feed',
    s: feed(name, milestone.label),
    x,
    y,
  });
  if (world && typeof world.gainBond === 'function') {
    world.gainBond(player, 1);
  }
}

function record(world, st, player, kind, other, extra) {
  if (!player || player.wild || player.npc || player.bot) return;
  const counter = COUNTER[kind];
  const code = CODE[kind];
  if (!counter || !code) return;
  const pid = player.id;
  const row = rowOf(st, pid);
  row[counter] = (row[counter] || 0) + 1;
  const otherName = other && other.name ? other.name : other;
  pushHist(st, pid, code, otherName, extra);
  const earned = socialMilestones(row);
  for (const milestone of earned) {
    if ((row.mask & milestone.bit) !== 0) continue;
    row.mask = (row.mask | milestone.bit) & 15;
    announce(world, player, milestone);
  }
}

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

export function input(world, p, msg) {
  const st = stateFor(world);
  if (!st) return;
  const me = p && world && world.players && world.players.get
    ? world.players.get(p.id)
    : null;
  if (!me || me !== p) return;
  if (!msg || typeof msg !== 'object') return;
  if (msg.op !== 'summary') return;
  if (!human(me)) {
    pushFx(world, { k: 'txt', id: me.id, s: MSG.bad() });
    return;
  }
  const row = rowOf(st, me.id);
  pushFx(world, {
    k: 'txt',
    id: me.id,
    s: MSG.summary(row.trades, row.duelWins, row.duelLosses, row.teamWins),
  });
}

function comparePlayers(a, b) {
  const aNum = Number(a && a.id);
  const bNum = Number(b && b.id);
  if (Number.isFinite(aNum) && Number.isFinite(bNum) && aNum !== bNum) {
    return aNum - bNum;
  }
  const aStr = String(a && a.id);
  const bStr = String(b && b.id);
  if (aStr < bStr) return -1;
  if (aStr > bStr) return 1;
  return 0;
}

function livingHumans(world) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return [];
  let list;
  try {
    list = [...players.values()];
  } catch (err) {
    return [];
  }
  return list.filter(human).sort(comparePlayers);
}

function hasRecord(row, hist) {
  if (hist && hist.length > 0) return true;
  if (!row) return false;
  return (
    row.trades > 0 ||
    row.duelWins > 0 ||
    row.duelLosses > 0 ||
    row.teamWins > 0 ||
    row.mask > 0
  );
}

function snapshotRow(row) {
  if (!row) return [0, 0, 0, 0, 0];
  return [
    row.trades || 0,
    row.duelWins || 0,
    row.duelLosses || 0,
    row.teamWins || 0,
    row.mask || 0,
  ];
}

function pushHistory(out, pid, hist) {
  if (!hist || !hist.length) return;
  const from = Math.max(0, hist.length - CHRON.histMax);
  for (let i = from; i < hist.length; i++) {
    const entry = hist[i];
    if (!entry) continue;
    out.push([pid, entry.c, entry.o, entry.x]);
  }
}

export function snapshot(world, _p = null) {
  const st = stateFor(world);
  if (!st) return undefined;
  const players = livingHumans(world);
  const p = {};
  const h = [];
  let count = 0;
  for (const me of players) {
    if (count >= CHRON.rowCap) break;
    const pid = me.id;
    const row = st.rows.get(pid);
    const hist = st.hist.get(pid);
    if (!hasRecord(row, hist)) continue;
    p[String(pid)] = snapshotRow(row);
    pushHistory(h, pid, hist);
    count++;
  }
  if (!count) return undefined;
  return { p, h };
}

export default {
  id: 'social-chronicle',
  on: true,
  init,
  input,
  snapshot,
};
