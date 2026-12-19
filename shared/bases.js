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

// BR-BASES-S2: camp depth beyond the four-craft shelf. Crafted decor occupy their own four slots (so a camp can
// hold up to eight crafts), recipes consume held items, and the constants cover storage, party play, visiting,
// fast travel and camp defense waves. Pure data only: no DOM, clocks or RNG.
export const CAMP = Object.freeze({
  craftSlots: 4,
  storeMax: 8,
  playCd: 20,
  playBond: 1,
  playHeal: 0.03,
  visitCd: 15,
  visitHeal: 0.08,
  visitBenchHeal: 0.04,
  visitBond: 1,
  travelCd: 60,
  travelCalm: 2,
  hearthCut: 30,
  defenseCd: 90,
  defenseTime: 90,
  defenseRadius: 190,
  waves: 3,
  defenseFoeMax: 6,
  defenseLvlPad: 1,
  defenseWaveStep: 1,
  defenseExp: 3,
  defenseBond: 2,
  gardenBonus: 0.05,
  postBond: 2,
  bellFoes: 1,
});

// Four original crafted decorations. Each recipe consumes one held item (active partner first, then bench order).
export const BASE_CRAFTS = Object.freeze([
  Object.freeze({
    id: 'herb-garden',
    n: 'Herb Garden',
    need: 'leftovers',
    desc: 'Camp huddles and visits restore an extra 5% max HP to the active partner and every benched partner.',
  }),
  Object.freeze({ id: 'training-post', n: 'Training Post', need: 'choice-band', desc: 'Camp huddles build 2 extra bond on top of the Team Banner.' }),
  Object.freeze({
    id: 'hearth-stone',
    n: 'Hearth Stone',
    need: 'lucky-egg',
    desc: `Fast travel to camp recharges ${CAMP.hearthCut} seconds faster (${CAMP.travelCd} s to ${CAMP.travelCd - CAMP.hearthCut} s).`,
  }),
  Object.freeze({ id: 'watch-bell', n: 'Watch Bell', need: 'shell-bell', desc: `Each camp defense wave arrives with ${CAMP.bellFoes} fewer foe.` }),
]);

export const BASE_S2_RULE =
  "Craft up to four extra camp decorations from held items (Herb Garden from Leftovers, Training Post from Choice Band, Hearth Stone from Lucky Egg, Watch Bell from Shell Bell). Store or take held items in the camp chest and use the camp PC to deposit or withdraw party Pokemon. Play with the party, visit another trainer's camp for shared rest, fast-travel to camp (K), and defend camp (L) against three seeded waves for EXP and bond.";

export const BASE_S2_FEED = Object.freeze({
  crafted(name) {
    return `Crafted ${name} at camp!`;
  },
  noItem(name, item) {
    return `Crafting ${name} needs a held ${item}.`;
  },
  hasCraft() {
    return 'That craft is already at camp.';
  },
  craftFull() {
    return `Crafted camp slots are full (${CAMP.craftSlots}).`;
  },
  stored(name) {
    return `Stored ${name} in the camp chest.`;
  },
  took(name) {
    return `Took ${name} from the camp chest.`;
  },
  chestFull() {
    return `Camp chest is full (${CAMP.storeMax}).`;
  },
  chestEmpty() {
    return 'Camp chest is empty.';
  },
  noHold() {
    return 'You are not holding a held item.';
  },
  pcStored(name) {
    return `${name} was sent to the camp PC.`;
  },
  pcFull() {
    return 'Camp PC storage is full.';
  },
  pcTook(name) {
    return `Withdrew ${name} from the camp PC.`;
  },
  pcNoRoom() {
    return 'Party is full; deposit a bench partner first.';
  },
  batchNoRoom() {
    return 'Nothing to store or withdraw there.';
  },
  play() {
    return 'Camp play: the party bonds a little closer!';
  },
  playCool(s) {
    return `Camp play ready in ${Math.max(0, Math.ceil(s))}s.`;
  },
  visited(name) {
    return `Visited ${name}'s camp: party restored!`;
  },
  visitCool(s) {
    return `Camp visit ready in ${Math.max(0, Math.ceil(s))}s.`;
  },
  noHost() {
    return "Stand inside another trainer's camp to visit.";
  },
  travel() {
    return 'Travelled to camp!';
  },
  travelCool(s) {
    return `Camp travel ready in ${Math.max(0, Math.ceil(s))}s.`;
  },
  travelCalm() {
    return `Camp travel needs ${CAMP.travelCalm} calm seconds.`;
  },
  travelBusy() {
    return 'You cannot travel to camp right now.';
  },
  defStart() {
    return `Camp defense started! Hold the camp for ${CAMP.waves} waves.`;
  },
  defWave(n, total, foes) {
    return `Camp defense wave ${n}/${total}: ${foes} foes!`;
  },
  defClear() {
    return 'Camp defended! All waves repelled.';
  },
  defTimeout() {
    return 'Camp defense ran out of time.';
  },
  defLeft() {
    return 'Camp defense ended with the camp undefended.';
  },
  defBusy() {
    return 'A camp defense is already underway!';
  },
  defCool(s) {
    return `Camp defense ready in ${Math.max(0, Math.ceil(s))}s.`;
  },
});

/** Look up a crafted decoration row by id string or numeric index; returns null when unknown. */
export function baseCraft(k) {
  if (typeof k === 'string') return BASE_CRAFTS.find(d => d.id === k) || null;
  if (Number.isInteger(k) && k >= 0 && k < BASE_CRAFTS.length) return BASE_CRAFTS[k];
  return null;
}

/** True when the craft id is already in the crafted list; malformed lists count as empty. */
export function campHasCraft(crafts, id) {
  return Array.isArray(crafts) && crafts.includes(id);
}

/** Foes in one camp defense wave: 1 + wave, capped, minus the Watch Bell reduction (never below 1). */
export function defenseFoeCount(wave, bell = false) {
  const w = Number.isInteger(wave) ? Math.max(1, wave) : 1;
  const base = Math.min(CAMP.defenseFoeMax, 1 + w);
  return Math.max(1, base - (bell ? CAMP.bellFoes : 0));
}

/** Level of a camp defense wave foe from the owner's level (clamped to 5..100). */
export function defenseFoeLevel(refLvl, wave) {
  const ref = Number.isFinite(refLvl) ? Math.max(5, Math.floor(refLvl)) : 5;
  const w = Number.isInteger(wave) ? Math.max(1, wave) : 1;
  return Math.min(100, Math.max(5, ref + CAMP.defenseLvlPad + (w - 1) * CAMP.defenseWaveStep));
}

/** Fast-travel cooldown: 60 s normally, 30 s with a Hearth Stone at camp. */
export function travelCooldown(hasHearth = false) {
  return CAMP.travelCd - (hasHearth ? CAMP.hearthCut : 0);
}
