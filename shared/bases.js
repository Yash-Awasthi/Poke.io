// Player bases and camps (user_requirement.md item 24 / BR-BASES).
// Pure module: no DOM, clocks or world RNG. A camp is a decorated spot in the open world where the party can
// rest and huddle; decorations are original small crafts with simple deterministic boons.

export const BASE = Object.freeze({
  radius: 150,
  maxDecor: 4,
  moveCd: 15,
  huddleCd: 8,
  huddleMin: 6,
  activeHeal: 0.12,
  benchHeal: 0.08,
  cotBonus: 0.15,
  potBonus: 0.1,
  bondGain: 3,
  bannerBond: 2,
  lanternPct: 0.01,
  signpostRadius: 50,
  windchimeCut: 2,
});

export const BASE_DECOR = Object.freeze([
  Object.freeze({ id: 'lantern', n: 'Camp Lantern', desc: 'Heals the active partner and bench by 1% max HP per second while you stay inside the camp.' }),
  Object.freeze({ id: 'cot', n: 'Folding Cot', desc: 'Camp huddles heal the active partner an extra 15% max HP.' }),
  Object.freeze({ id: 'berry-pot', n: 'Berry Pot', desc: 'Camp huddles also restore 10% max HP to every benched partner.' }),
  Object.freeze({ id: 'banner', n: 'Team Banner', desc: 'Camp huddles build 2 extra bond.' }),
  Object.freeze({ id: 'signpost', n: 'Wayfinder Sign', desc: 'Widens the camp radius by 50 px.' }),
  Object.freeze({ id: 'windchime', n: 'Wind Chime', desc: 'Camp huddles recharge 2 seconds faster (minimum 6 s).' }),
]);

export const BASE_RULE =
  'Press B on open land to pitch a camp; press B at camp to huddle with your party. Huddles heal the active partner and bench, build bond and recharge in 8 seconds. Place up to four decorations from the world map panel: lantern, cot, berry pot, team banner, wayfinder sign and wind chime each add a small camp boon. Moving camp takes a 15 second cooldown.';

export const BASE_FEED = Object.freeze({
  pitch() {
    return 'Camp pitched! Press B at camp to huddle with your party.';
  },
  moved() {
    return 'Camp moved here.';
  },
  near() {
    return "You're already at camp.";
  },
  cool(s) {
    return `Camp move cooldown: ${Math.max(0, Math.ceil(s))}s left.`;
  },
  noSpot() {
    return 'Camp needs open walkable land.';
  },
  noBase() {
    return 'Pitch a camp first (B).';
  },
  far() {
    return 'Stand inside your camp to do that.';
  },
  placed(name) {
    return `Placed ${name} at camp!`;
  },
  duplicate() {
    return 'That decoration is already at camp.';
  },
  full() {
    return `Camp decorations are full (${BASE.maxDecor}).`;
  },
  huddle() {
    return 'Camp huddle: party restored!';
  },
  huddleCool(s) {
    return `Camp huddle ready in ${Math.max(0, Math.ceil(s))}s.`;
  },
});

/** Camp radius for a list of decoration ids: base radius plus the wayfinder sign bonus. */
export function baseRadius(decor) {
  const list = Array.isArray(decor) ? decor : [];
  return BASE.radius + (list.includes('signpost') ? BASE.signpostRadius : 0);
}

/** Look up a decoration row by id string or numeric index; returns null when unknown. */
export function baseDecor(k) {
  if (typeof k === 'string') return BASE_DECOR.find(d => d.id === k) || null;
  if (Number.isInteger(k) && k >= 0 && k < BASE_DECOR.length) return BASE_DECOR[k];
  return null;
}
