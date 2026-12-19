export const CHRON = Object.freeze({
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

export const MSG = Object.freeze({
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

export const WRAP = Symbol('social-chronicle-wrapped');
const S = new WeakMap();

function isObject(value) {
  return !!value && (typeof value === 'object' || typeof value === 'function');
}

export function stateFor(world) {
  if (!isObject(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = { wrapped: false, rows: new Map(), hist: new Map() };
    S.set(world, st);
  }
  return st;
}

export function rowOf(st, pid) {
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

export function human(p) {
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

export function speciesName(world, sp) {
  if (sp === undefined || sp === null || sp === '') return 'Partner';
  const name = world && world.d && world.d.species && world.d.species[sp]
    ? world.d.species[sp].n
    : '';
  if (typeof name === 'string' && name) return name;
  return String(sp);
}

export function pushFx(world, item) {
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

export function record(world, st, player, kind, other, extra) {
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
