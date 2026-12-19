// Trading, friendly duels and team challenges (user_requirement.md item 27 / BR-SOCIAL).
// Pure module: no DOM, clocks or world RNG.

export const SOCIAL = Object.freeze({
  tradeRange: 220,
  duelRange: 240,
  teamRange: 260,
  tradeCd: 15,
  friendlyCd: 15,
  teamCd: 120,
  teamTime: 90,
  teamNeed: 10,
  friendlyHeal: 0.15,
  winnerBond: 2,
  loserBond: 1,
  teamExp: 4,
  teamBond: 3,
});

export const SOCIAL_RULE =
  'Near another trainer press V to trade your first benched partner, or U for a friendly duel (stronger active team wins; both heal 15% and gain bond; 15 second cooldown). In team mode press Y to start a Team Challenge: the first team to score 10 KOs within 90 seconds wins 4x level-chunk EXP and 3 bond for its living members; the challenge then recharges for 120 seconds.';

export const SOCIAL_FEED = Object.freeze({
  traded(a, b, monA, monB) {
    return `${a} traded ${monA} to ${b} for ${monB}!`;
  },
  tradeDone(monIn, monOut) {
    return `Traded ${monOut} for ${monIn}!`;
  },
  duel(winner, loser, ws, ls) {
    return `Friendly duel: ${winner} (${ws}) edged out ${loser} (${ls})!`;
  },
  duelWin(loser) {
    return `You won the friendly duel against ${loser}!`;
  },
  duelLose(winner) {
    return `You lost the friendly duel against ${winner}.`;
  },
  noTarget() {
    return 'No trainer nearby.';
  },
  needBench() {
    return 'Both trainers need a benched partner to trade.';
  },
  busy() {
    return 'Not now.';
  },
  cool(kind, s) {
    return `${kind === 'trade' ? 'Trade' : 'Friendly duel'} cooldown: ${Math.max(0, Math.ceil(s))}s left.`;
  },
  needTeam() {
    return 'Team Challenge needs team mode.';
  },
  teamStart() {
    return `Team Challenge! First team to ${SOCIAL.teamNeed} KOs in ${SOCIAL.teamTime}s wins.`;
  },
  teamWin(team) {
    return `${teamName(team)} won the Team Challenge!`;
  },
  teamTimeout() {
    return 'The Team Challenge timed out with no winner.';
  },
  teamOdd() {
    return 'Only one team is present.';
  },
  teamCool() {
    return 'Team Challenge cooldown.';
  },
  teamActive() {
    return 'A Team Challenge is already running.';
  },
  teamReward() {
    return 'Team Challenge reward: party empowered!';
  },
});

/** Original display name for a team id ('red' / 'blue'). */
export function teamName(team) {
  return team === 'blue' ? 'Team Blue' : 'Team Red';
}

/** FNV-1a 32-bit hash over string parts joined by '|'. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** Deterministic friendly-duel power from active level, bench size, bond, health ratio and KOs. */
export function sparScore({ lvl = 5, bench = 0, bond = 0, hpRatio = 1, kos = 0 } = {}) {
  const L = Number.isFinite(lvl) ? Math.max(1, Math.floor(lvl)) : 5;
  const b = Number.isFinite(bench) ? Math.max(0, Math.floor(bench)) : 0;
  const bd = Number.isFinite(bond) ? Math.max(0, bond) : 0;
  const hp = Number.isFinite(hpRatio) ? Math.max(0, Math.min(1, hpRatio)) : 1;
  const k = Number.isFinite(kos) ? Math.max(0, Math.floor(kos)) : 0;
  return Math.round((L * 6 + b * 8 + bd / 32 + hp * 12 + k) * 100) / 100;
}

/** Winner side of a friendly duel: 0 = first player, 1 = second player; equal scores use a pure hash tie-break. */
export function sparWinner(seed, idA, idB, scoreA, scoreB) {
  if (scoreA > scoreB) return 0;
  if (scoreB > scoreA) return 1;
  const lo = Math.min(idA, idB),
    hi = Math.max(idA, idB);
  const pick = hash32(seed, 'spar', lo, hi) % 2;
  return idA <= idB ? pick : 1 - pick;
}
