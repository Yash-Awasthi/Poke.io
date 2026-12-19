// Player-hosted tournaments and shared exploration events (user_requirement.md item 28 / BR-HOSTED).
// Pure module: no DOM, clocks or world RNG.

export const HOSTED = Object.freeze({
  hostRange: 320,
  surveyRange: 300,
  siteRange: 140,
  tourneySize: 4,
  tourneyCooldown: 90,
  surveyTime: 60,
  surveyNeed: 2,
  surveyCooldown: 90,
  tourneyExp: 6,
  tourneyBond: 3,
  runnerBond: 1,
  surveyExp: 6,
  surveyBond: 2,
});

export const HOSTED_RULE =
  'Any living trainer can host. Press H to run a four-entrant arena tournament among nearby trainers and bots: the two highest-scoring semifinal winners meet in the final; the champion gains 6x level-chunk EXP and 3 bond, the runner-up 1 bond. Press N at a hidden exploration site to start a 60-second Shared Survey Rally: nearby humans join automatically, discovering 2 new sites or relics between the crew clears it for 6x level-chunk EXP and 2 bond per finder. Hosting has a 90-second cooldown.';

export const HOSTED_FEED = Object.freeze({
  tourneyStart(host, count) {
    return `${host} hosted a ${count}-trainer tournament!`;
  },
  tourneyWin(champ, runner) {
    return `${champ} won the hosted tournament, beating ${runner} in the final!`;
  },
  tourneyFinal() {
    return 'Tournament: reached the final.';
  },
  tourneySemi() {
    return 'Tournament: eliminated in the semifinal.';
  },
  tourneyChamp() {
    return 'Tournament: you are the champion!';
  },
  needFour() {
    return `A hosted tournament needs ${HOSTED.tourneySize} trainers nearby.`;
  },
  cool(s) {
    return `Hosting cooldown: ${Math.max(0, Math.ceil(s))}s left.`;
  },
  busy() {
    return 'A hosted event is already running.';
  },
  surveyNoSite() {
    return 'Stand at a hidden exploration site to host a survey rally.';
  },
  surveyStart(host, site) {
    return `${host} started a Shared Survey at ${site}! Discover ${HOSTED.surveyNeed} sites or relics in ${HOSTED.surveyTime} s.`;
  },
  surveyJoin(name) {
    return `${name} joined the survey!`;
  },
  surveyFound(name, have, need) {
    return `Survey find ${have}/${need} by ${name}!`;
  },
  surveyClear(names, site) {
    return `Shared survey cleared near ${site}! ${names} found every spot.`;
  },
  surveyTimeout(site) {
    return `The Shared Survey near ${site} ran out of time.`;
  },
  surveyLeft(site) {
    return `The Shared Survey near ${site} ended with no one exploring.`;
  },
  surveyReward() {
    return 'Survey Rally reward: party empowered!';
  },
});

/** FNV-1a 32-bit hash over string parts joined by '|'. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** Seed pairing for a single-elimination bracket: 4 entrants -> two semifinals, 2 -> one match; else empty. */
export function bracketSeeds(size = HOSTED.tourneySize) {
  if (size === 4) return Object.freeze([Object.freeze([0, 1]), Object.freeze([2, 3])]);
  if (size === 2) return Object.freeze([Object.freeze([0, 1])]);
  return Object.freeze([]);
}

/** Deterministic arena salt for a hosted tournament sequence number. */
export function hostedSeed(seed, seq) {
  return ((Number(seed) >>> 0) ^ Math.imul((Number(seq) >>> 0) + 1, 0x9e3779b1)) >>> 0;
}
