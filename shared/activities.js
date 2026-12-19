// Non-battle activities (user_requirement.md item 23 / BR-ACTIVITIES).
// S1: Town Circuit time-trial race. S2: multi-town Grand Circuit, fishing competitions, move-appeal contests,
// battle bracket tournaments, medals and route hints. Pure module: no DOM, clocks or world RNG.

export const RACE = Object.freeze({
  gates: 3,
  time: 60,
  gateR: 80,
  cd: 60,
  calm: 2,
  r0: 240,
  r1: 560,
  minGap: 140,
  maxGapDeg: 20,
  expMul: 4,
  rewardPts: 1,
});

export const RACE_RULE =
  'Stand calm in a town and press T to start the Town Circuit. Pass 3 seeded gates in order within 60 s; finishing pays 4x level-chunk EXP and 1 upgrade point once, while timeouts and cancels pay nothing. Every race ends with a 60 s cooldown, and flying or catch duels are refused while racing.';

export const RACE_FEED = Object.freeze({
  start(town) {
    return `Town Circuit started in ${town}! Reach all ${RACE.gates} gates in ${RACE.time} s.`;
  },
  gate(n, total) {
    return `Gate ${n}/${total}!`;
  },
  done(town) {
    return `Town Circuit complete in ${town}!`;
  },
  timeout(town) {
    return `Town Circuit timed out in ${town}.`;
  },
  left() {
    return 'Town Circuit cancelled.';
  },
  cool(s) {
    return `Race cooldown: ${Math.max(0, Math.ceil(s))}s left.`;
  },
  busy() {
    return 'Finish the current race first.';
  },
  noCalm() {
    return 'Wait a moment before starting a race.';
  },
  noTown() {
    return 'Start a race inside a town.';
  },
  noRoute() {
    return 'No clear gate route here.';
  },
  noFly() {
    return "Can't fly during a race!";
  },
  noDuel() {
    return "Can't start a catch duel during a race!";
  },
});

export const CIRCUIT = Object.freeze({
  towns: 3,
  gatesPerTown: 2,
  time: 120,
  gateR: 90,
  cd: 60,
  calm: 2,
  r0: 200,
  r1: 440,
  minGap: 120,
  maxGapDeg: 25,
  expMul: 8,
  rewardPts: 2,
});

export const CIRCUIT_RULE =
  'Stand calm in a town and press Shift+T to start the multi-town Grand Circuit: visit 3 nearby towns in the same region with 2 seeded gates each inside 120 s; passing a town leg shuttles you to the next town. Finishing pays 8x level-chunk EXP, 2 upgrade points and a Grand Circuit medal once, while timeouts and cancels pay nothing. Every circuit shares the 60 s race cooldown.';

export const CIRCUIT_FEED = Object.freeze({
  start(names) {
    return `Grand Circuit started: ${names.join(' -> ')}! Reach every gate in ${CIRCUIT.time} s.`;
  },
  leg(name) {
    return `Grand Circuit: ${name} leg!`;
  },
  hint(town, dist, dir) {
    return `Next gate: ${town} - ${dist} px ${dir}`;
  },
  done(name) {
    return `Grand Circuit complete from ${name}!`;
  },
  timeout(name) {
    return `Grand Circuit timed out near ${name}.`;
  },
  left() {
    return 'Grand Circuit cancelled.';
  },
  busy() {
    return RACE_FEED.busy();
  },
  cool(s) {
    return RACE_FEED.cool(s);
  },
  noCalm() {
    return RACE_FEED.noCalm();
  },
  noTown() {
    return 'Start a circuit inside a town.';
  },
  noRoute() {
    return 'No clear circuit route here.';
  },
});

export const FISHING = Object.freeze({
  time: 30,
  casts: 5,
  firstBite: 2,
  biteEvery: 4,
  biteWindow: 2,
  range: 180,
  calm: 2,
  cd: 60,
  minPts: 2,
  spreadPts: 3,
  minRival: 12,
  spreadRival: 7,
  expMul: 3,
  rewardPts: 1,
});

export const FISHING_RULE =
  'Stand calm near water and press L to start a fishing competition: 5 casts in 30 s, each bite opens a 2 s window where L or a move reels in a seeded catch worth 2-4 points. Beat the seeded rival total to win 3x level-chunk EXP, 1 upgrade point and a Fishing Cup medal; missed bites, losses, timeouts and leaving the water pay nothing. Every competition sets a 60 s activity cooldown.';

export const FISHING_FEED = Object.freeze({
  start(rival, time = FISHING.time) {
    return `Fishing competition started! Beat ${rival} points in ${time} s - press L or a move to reel when a bite appears.`;
  },
  bite() {
    return 'A bite! Press L or a move to reel it in!';
  },
  catch(name, pts, total) {
    return `Reeled in a ${name} (+${pts})! Total ${total}.`;
  },
  miss() {
    return 'The catch got away!';
  },
  win(pts, rival) {
    return `Fishing competition won ${pts}-${rival}!`;
  },
  lose(pts, rival) {
    return `Fishing competition lost ${pts}-${rival}.`;
  },
  timeout() {
    return 'Fishing competition timed out.';
  },
  left() {
    return 'Fishing competition cancelled.';
  },
  busy() {
    return 'Finish the current activity first.';
  },
  cool(s) {
    return `Activity cooldown: ${Math.max(0, Math.ceil(s))}s left.`;
  },
  noCalm() {
    return 'Wait a moment before fishing.';
  },
  noWater() {
    return 'Stand near water to start a fishing competition.';
  },
});

export const CONTEST = Object.freeze({
  rounds: 3,
  time: 30,
  gap: 0.25,
  calm: 2,
  cd: 60,
  minRival: 9,
  spreadRival: 7,
  minAppeal: 1,
  maxAppeal: 10,
  repeatPts: 1,
  expMul: 3,
  rewardPts: 1,
});

export const CONTEST_RULE =
  'Stand calm in a town and press K to enter a move-appeal contest: perform 3 seeded-judge appeals in 30 s by using moves 1-4. Each move scores 1-10 appeal from its kind, power, PP and extras, but repeating the same move in a row scores only 1. Beat the seeded rival total to win 3x level-chunk EXP, 1 upgrade point and an Appeal Ribbon medal; timeouts and losses pay nothing. Every contest sets a 60 s activity cooldown.';

export const CONTEST_FEED = Object.freeze({
  start(rival, rounds = CONTEST.rounds, time = CONTEST.time) {
    return `Move-appeal contest started! Score ${rounds} appeals in ${time} s to beat ${rival} - use your moves 1-4.`;
  },
  appeal(name, pts, total) {
    return `${name}: +${pts} appeal (total ${total}).`;
  },
  repeat(name, pts, total) {
    return `${name} repeated: +${pts} appeal (total ${total}).`;
  },
  win(pts, rival) {
    return `Move-appeal contest won ${pts}-${rival}!`;
  },
  lose(pts, rival) {
    return `Move-appeal contest lost ${pts}-${rival}.`;
  },
  timeout() {
    return 'Move-appeal contest timed out.';
  },
  left() {
    return 'Move-appeal contest cancelled.';
  },
  busy() {
    return 'Finish the current activity first.';
  },
  cool(s) {
    return `Activity cooldown: ${Math.max(0, Math.ceil(s))}s left.`;
  },
  noCalm() {
    return 'Wait a moment before entering a contest.';
  },
  noTown() {
    return 'Start a contest inside a town.';
  },
  noMoves() {
    return 'No moves to appeal with.';
  },
});

export const BRACKET = Object.freeze({
  size: 8,
  rounds: 3,
  roundEvery: 4,
  calm: 2,
  cd: 90,
  winExp: 2,
  champExp: 8,
  rewardPts: 1,
});

export const BRACKET_RULE =
  'Stand calm in a town and press Z to enter an 8-trainer single-elimination battle bracket: seeded rivals and matches resolve one round every 4 s (quarterfinal, semifinal, final). Winning the bracket pays 8x level-chunk EXP, 1 upgrade point and a Bracket Crown medal; eliminated entrants keep 2x level-chunk EXP per round won. Every bracket sets a 90 s activity cooldown.';

export const BRACKET_FEED = Object.freeze({
  /** @param {string} name @param {string} town @param {number} [size] */
  start(name, town, size = BRACKET.size) {
    return `${name} entered the ${town} bracket with ${size} trainers!`;
  },
  roundWin(label, opp) {
    return `Bracket ${label}: beat ${opp}!`;
  },
  roundLose(label, opp) {
    return `Bracket ${label}: lost to ${opp}.`;
  },
  eliminated(wins, label) {
    return `Bracket: eliminated in the ${label} with ${wins} win${wins === 1 ? '' : 's'}.`;
  },
  champ(town, name) {
    return `${name} won the ${town} bracket!`;
  },
  champYou(town) {
    return `Bracket champion of ${town}!`;
  },
  timeout() {
    return 'Bracket tournament timed out.';
  },
  left() {
    return 'Bracket tournament cancelled.';
  },
  busy() {
    return 'Finish the current activity first.';
  },
  cool(s) {
    return `Activity cooldown: ${Math.max(0, Math.ceil(s))}s left.`;
  },
  noCalm() {
    return 'Wait a moment before entering a bracket.';
  },
  noTown() {
    return 'Start a bracket tournament inside a town.';
  },
});

export const MEDALS = Object.freeze([
  Object.freeze({ id: 'race', n: 'Town Circuit Medal', desc: 'Finish a Town Circuit race' }),
  Object.freeze({ id: 'circuit', n: 'Grand Circuit Medal', desc: 'Finish a multi-town Grand Circuit' }),
  Object.freeze({ id: 'fish', n: 'Fishing Cup Medal', desc: 'Win a fishing competition' }),
  Object.freeze({ id: 'contest', n: 'Appeal Ribbon Medal', desc: 'Win a move-appeal contest' }),
  Object.freeze({ id: 'bracket', n: 'Bracket Crown Medal', desc: 'Win a battle bracket tournament' }),
]);

export const MEDAL_PTS = Object.freeze({ race: 1, circuit: 3, fish: 2, contest: 2, bracket: 4 });

export const MEDAL_FEED = Object.freeze({
  earned(name) {
    return `Medal earned: ${name}!`;
  },
  announce(who, name) {
    return `${who} earned the ${name}!`;
  },
});

/** FNV-1a 32-bit hash over string parts joined by '|'. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/**
 * Build the seeded gate course for a town: `gates` points spaced around the town on the r0..r1 px annulus,
 * with one shared base bearing and a small deterministic jitter per gate. Pure: no RNG draws, no walkability check.
 */
export function raceCourse(seed, region, town, { gates = RACE.gates, r0 = RACE.r0, r1 = RACE.r1 } = {}) {
  if (!town || typeof town !== 'object' || !Number.isFinite(town.x) || !Number.isFinite(town.y)) return [];
  if (!Number.isInteger(region) || region < 0 || !(gates > 0)) return [];
  const id = Number.isFinite(town.id) ? town.id : 0;
  const base = hash32(seed, 'race', region, id, 'a') % 360;
  const span = Math.max(0, r1 - r0);
  const out = [];
  for (let i = 0; i < gates; i++) {
    const j = hash32(seed, 'race', region, id, i, 'j') % (RACE.maxGapDeg * 2 + 1);
    const ang = ((base + (i * 360) / gates + j - RACE.maxGapDeg) * Math.PI) / 180;
    const rad = r0 + (hash32(seed, 'race', region, id, i, 'r') % (span + 1));
    out.push(Object.freeze({ i, x: Math.round(town.x + Math.cos(ang) * rad), y: Math.round(town.y + Math.sin(ang) * rad) }));
  }
  return out;
}

/**
 * Pick the multi-town Grand Circuit legs: the start town first, then the nearest other towns in the same region
 * (ties by town id), up to CIRCUIT.towns legs. Returns [] unless at least two valid towns share the region.
 */
export function circuitTowns(towns, startTownId) {
  if (!Array.isArray(towns) || !Number.isFinite(startTownId)) return [];
  const ok = t => t && typeof t === 'object' && Number.isFinite(t.id) && Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isInteger(t.region) && t.region >= 0;
  const start = towns.find(t => ok(t) && t.id === startTownId);
  if (!start) return [];
  const same = towns.filter(t => ok(t) && t.id !== start.id && t.region === start.region);
  same.sort((a, b) => Math.hypot(a.x - start.x, a.y - start.y) - Math.hypot(b.x - start.x, b.y - start.y) || a.id - b.id);
  const out = [start];
  for (const t of same) {
    if (out.length >= CIRCUIT.towns) break;
    out.push(t);
  }
  return out.length >= 2 ? out : [];
}

/**
 * Build the seeded gates for a Grand Circuit across `legs` towns (same region): `gatesPerTown` gates in each town
 * on the CIRCUIT.r0..r1 px annulus with its own base bearing and jitter. Pure: returns frozen { i, x, y, town, tn }.
 */
export function circuitCourse(seed, region, legs, { gatesPerTown = CIRCUIT.gatesPerTown, r0 = CIRCUIT.r0, r1 = CIRCUIT.r1 } = {}) {
  if (!Array.isArray(legs) || !legs.length || !Number.isInteger(region) || region < 0 || !(gatesPerTown > 0)) return [];
  const span = Math.max(0, r1 - r0);
  const out = [];
  let i = 0;
  for (const town of legs) {
    if (!town || typeof town !== 'object' || !Number.isFinite(town.x) || !Number.isFinite(town.y)) return [];
    const id = Number.isFinite(town.id) ? town.id : 0;
    const tn = typeof town.n === 'string' && town.n ? town.n : `Town ${id}`;
    const base = hash32(seed, 'circuit', region, id, 'a') % 360;
    for (let g = 0; g < gatesPerTown; g++, i++) {
      const j = hash32(seed, 'circuit', region, id, g, 'j') % (CIRCUIT.maxGapDeg * 2 + 1);
      const ang = ((base + (g * 360) / gatesPerTown + j - CIRCUIT.maxGapDeg) * Math.PI) / 180;
      const rad = r0 + (hash32(seed, 'circuit', region, id, g, 'r') % (span + 1));
      out.push(Object.freeze({ i, x: Math.round(town.x + Math.cos(ang) * rad), y: Math.round(town.y + Math.sin(ang) * rad), town: id, tn }));
    }
  }
  return out;
}

const COMPASS = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];

/**
 * Route hint for the next gate of an active race: { cp, total, x, y, town, dist, dir } or null when no gate is next.
 * `race` uses the mine()/world shape ({ cp, gates: [{ x, y, t? }] }); town and dir are null when unknown.
 */
export function routeHint(race, px, py) {
  if (!race || typeof race !== 'object' || !Array.isArray(race.gates)) return null;
  const gates = race.gates;
  const cp = Number.isInteger(race.cp) ? race.cp : 0;
  if (cp < 0 || cp >= gates.length) return null;
  const g = gates[cp];
  if (!g || typeof g !== 'object' || !Number.isFinite(g.x) || !Number.isFinite(g.y)) return null;
  const finite = Number.isFinite(px) && Number.isFinite(py);
  const dx = finite ? g.x - px : 0,
    dy = finite ? g.y - py : 0;
  const dist = finite ? Math.round(Math.hypot(dx, dy)) : null;
  let dir = null;
  if (finite) {
    const ang = (Math.atan2(-dy, dx) + Math.PI * 2) % (Math.PI * 2);
    dir = COMPASS[Math.round(ang / (Math.PI / 4)) % 8];
  }
  return Object.freeze({ cp, total: gates.length, x: g.x, y: g.y, town: typeof g.t === 'string' && g.t ? g.t : null, dist, dir });
}

/** Seeded catch for one fishing cast: points in minPts..minPts+spreadPts-1 and the hash used to pick the species. */
export function fishingCatch(seed, region, seq, cast) {
  const h = hash32(seed, 'fish', region, seq, cast, 'c');
  return Object.freeze({ pts: FISHING.minPts + (h % FISHING.spreadPts), h });
}

/** Seeded rival score for a fishing competition: minRival..minRival+spreadRival-1. */
export function fishingRival(seed, region, seq) {
  return FISHING.minRival + (hash32(seed, 'fish', region, seq, 'r') % FISHING.spreadRival);
}

/** Move-appeal score 1..maxAppeal from move data (kind, power, PP, ailment, flinch, stat changes, drain), 0 for junk. */
export function moveAppeal(move) {
  if (!move || typeof move !== 'object') return 0;
  const cat = move.c === 'status' ? 4 : move.c === 'physical' || move.c === 'special' ? 2 : 1;
  const power = Math.min(4, Math.max(0, Math.floor((Number.isFinite(move.p) ? move.p : 0) / 25)));
  const pp = Math.min(2, Math.max(0, Math.floor((Number.isFinite(move.pp) ? move.pp : 0) / 15)));
  const ail = typeof move.ail === 'string' && move.ail !== 'none' ? 1 : 0;
  const fl = Number.isFinite(move.fl) && move.fl > 0 ? 1 : 0;
  const stats = Array.isArray(move.sc) && move.sc.length ? 1 : 0;
  const dr = Number.isFinite(move.dr) && move.dr !== 0 ? 1 : 0;
  return Math.max(CONTEST.minAppeal, Math.min(CONTEST.maxAppeal, cat + power + pp + ail + fl + stats + dr));
}

/** Seeded rival total for a move-appeal contest: minRival..minRival+spreadRival-1. */
export function contestRival(seed, region, townId, seq) {
  return CONTEST.minRival + (hash32(seed, 'contest', region, townId, seq, 'r') % CONTEST.spreadRival);
}

/**
 * Seeded 8-seat battle bracket field: one placeholder `me` seat (power null) at a hashed slot, plus seven named
 * rivals with levels near `lvl` and a deterministic power near the friendly-duel score scale. [] without names.
 */
export function bracketField(seed, region, townId, seq, lvl = 5, names = []) {
  const list = Array.isArray(names) ? names.filter(n => typeof n === 'string' && n) : [];
  if (!list.length) return [];
  const L = Number.isFinite(lvl) ? Math.max(2, Math.min(100, Math.floor(lvl))) : 5;
  const slot = hash32(seed, 'bracket-slot', region, townId, seq) % BRACKET.size;
  const off = hash32(seed, 'bracket-names', region, townId, seq) % list.length;
  const out = [];
  for (let i = 0; i < BRACKET.size; i++) {
    if (i === slot) {
      out.push(Object.freeze({ i, me: true, name: '', lvl: L, power: null }));
      continue;
    }
    const s = hash32(seed, 'bracket', region, townId, seq, i);
    const name = list[(off + i * 7) % list.length];
    const rlvl = Math.max(2, Math.min(100, L - 2 + ((s >>> 5) % 5)));
    const power = Math.round((rlvl * 6 + 12 + ((s >>> 10) % 4)) * 100) / 100;
    out.push(Object.freeze({ i, me: false, name, lvl: rlvl, power }));
  }
  return out;
}

/** @type {Map<string, any>} */
const MEDAL_BY_ID = new Map(MEDALS.map(m => [m.id, m]));

/** Medal definition for an id, or null for an unknown/non-string id. */
export function medalOf(id) {
  return typeof id === 'string' && MEDAL_BY_ID.has(id) ? MEDAL_BY_ID.get(id) : null;
}

const isMedalId = id => typeof id === 'string' && Object.hasOwn(MEDAL_PTS, id);

/** Sanitize a saved medal ledger into { count: { race, circuit, fish, contest, bracket } }. Accepts {count:{...}} or a bare map. */
export function medalDefaults(saved) {
  const count = {};
  const src = saved && typeof saved === 'object' ? (saved.count && typeof saved.count === 'object' && !Array.isArray(saved.count) ? saved.count : saved) : null;
  if (!src || Array.isArray(src)) return { count };
  for (const id of Object.keys(MEDAL_PTS)) {
    if (!Object.hasOwn(src, id)) continue;
    const v = src[id];
    if (Number.isFinite(v) && v > 0) count[id] = Math.min(1e6, Math.floor(v));
  }
  return { count };
}

/** Medal count for one id in a ledger, 0 for unknown ids or malformed ledgers. */
export function medalCount(ledger, id) {
  if (!isMedalId(id) || !ledger || typeof ledger !== 'object' || !ledger.count || typeof ledger.count !== 'object' || !Object.hasOwn(ledger.count, id)) return 0;
  const v = ledger.count[id];
  return Number.isFinite(v) && v > 0 ? Math.min(1e6, Math.floor(v)) : 0;
}

/** Total medals across all known ids. */
export function medalTotal(ledger) {
  let n = 0;
  for (const id of Object.keys(MEDAL_PTS)) n += medalCount(ledger, id);
  return n;
}

/** Leaderboard points from a medal ledger (each medal id has a fixed MEDAL_PTS value). */
export function medalPoints(ledger) {
  let n = 0;
  for (const id of Object.keys(MEDAL_PTS)) n += medalCount(ledger, id) * MEDAL_PTS[id];
  return n;
}

/** Add `n` medals of a known id to a ledger, creating `count` when missing; invalid input mutates nothing. */
export function medalAdd(ledger, id, n = 1) {
  if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger) || !isMedalId(id)) return false;
  const add = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  if (!add) return false;
  if (!ledger.count || typeof ledger.count !== 'object' || Array.isArray(ledger.count)) ledger.count = {};
  const cur = Object.hasOwn(ledger.count, id) && Number.isFinite(ledger.count[id]) && ledger.count[id] > 0 ? Math.floor(ledger.count[id]) : 0;
  ledger.count[id] = Math.min(1e6, cur + add);
  return true;
}
