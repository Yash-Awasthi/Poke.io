// Non-battle activities (user_requirement.md item 23 / BR-ACTIVITIES).
// First slice: Town Circuit time-trial race. Pure module: no DOM, clocks or world RNG.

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
