// Constants and helpers shared by the world modules. sim.js re-exports the public ones.
import { calcStat, calcDamage, typeMul, stageMul, cooldown, CRIT, KIND, WEATHER, prep, natureMul, UPGRADE_MAX, UPGRADE_STEP } from '../rules.js';
import { ABIL, pickAbility } from '../abilities.js';
import { HELD, HELD_NAMES } from '../items.js';
import { TILE, MAP, WORLD, RS, T, SOLID, TREES, BIOMES, REGIONS, genMap } from '../map.js';
import { rng, randomSeed } from '../rng.js';

export { calcStat, calcDamage, typeMul, stageMul, cooldown, CRIT, KIND, WEATHER, prep, natureMul, UPGRADE_MAX, UPGRADE_STEP } from '../rules.js';
export { ABIL, pickAbility } from '../abilities.js';
export { HELD, HELD_NAMES } from '../items.js';
export { TILE, MAP, WORLD, RS, T, SOLID, TREES, BIOMES, REGIONS, genMap } from '../map.js';
export { rng, randomSeed } from '../rng.js';
export { TYPE_TUTOR, isOwnType, tutorEntries, tutorAtLevel } from '../typedMoves.js';
export const ORBS = 6000,
  WILDS = 200,
  NEAR = 3200,
  FAR = 7500,
  CELL = 512,
  BOSS_EVERY = 150,
  SPAWN_PROT = 3,
  PARTY_MAX = 2,
  PC_MAX = 30,
  BALLS_MAX = 10,
  // Fast travel is paid in upgrade points, so reach always trades against power.
  FLY_COST = 1;
// Per-tick entity budget. A LAN server must not be drownable by one client bursting inputs.
export const BUDGET = { proj: 1200, strike: 200, zone: 120, fx: 600 };
export const STONES = ['fire-stone', 'water-stone', 'thunder-stone', 'leaf-stone', 'moon-stone', 'sun-stone', 'shiny-stone', 'dusk-stone', 'dawn-stone', 'ice-stone'];
export const STAT_KEY = { attack: 0, defense: 1, 'special-attack': 2, 'special-defense': 3, speed: 4 };
export const ABSORB_STAT = { atk: [0, 1], def: [1, 2], spa: [2, 1], spe: [4, 1] };
// Sleep is a full disable and every status move lands (the sim has no accuracy roll), so 2.5 s outlasted most
// fights; 1.2 s keeps the control archetype without letting one hit decide the match.
export const AILMENT_TIME = { burn: 6, poison: 6, paralysis: 5, sleep: 1.2, freeze: 2, confusion: 3, trap: 3, 'leech-seed': 6 };
export const DOT = { burn: 1 / 16, poison: 1 / 10, 'leech-seed': 1 / 16 };
export const MON_KEYS = ['rf', 'sp', 'form', 'lvl', 'exp', 'hp', 'mh', 'moves', 'cd', 'iv', 'nat', 'up', 'pts', 'status', 'statusT', 'st', 'shiny', 'item', 'pending'];
export const DAY = 360;
// Weather each region can roll; snowy/desert/sea-heavy regions bias toward their own.
export const SKIES = ['clear', 'clear', 'rain', 'sun', 'fog'];
export const SKY_BOOST = {
  rain: { water: 1.3, fire: 0.7 },
  sun: { fire: 1.3, water: 0.7, grass: 1.1 },
  sand: { rock: 1.2, ground: 1.2, steel: 1.2 },
  snow: { ice: 1.3 },
  fog: { ghost: 1.2, psychic: 1.1 },
};
export const STREAK_TITLES = { 3: 'on a roll', 5: 'on a rampage', 10: 'unstoppable', 15: 'godlike', 20: 'legendary' };
export const BOT_NAMES = [
  'Youngster Joey',
  'Lass Janice',
  'Bug Catcher Rick',
  'Hiker Marcos',
  'Ace Trainer Lola',
  'Swimmer Luis',
  'Picnicker Kelsey',
  'Camper Liam',
  'Biker Jaren',
  'Gentleman Arthur',
  'Beauty Bridget',
  'Super Nerd Jovan',
  'Juggler Dalton',
  'Psychic Tyron',
  'Black Belt Koichi',
  'Bird Keeper Sebastian',
  'Fisherman Ned',
  'Rocket Grunt',
  'Cooltrainer Mary',
  'Sailor Edmond',
  'Tamer Phil',
  'Burglar Quinn',
  'Engineer Baily',
  'Gambler Hugo',
  'Ruin Maniac Larry',
  'Channeler Hope',
  'Pokémaniac Mark',
  'Blackbelt Hitoshi',
  'Rival Blue',
  'Lass Robin',
];

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const angDiff = (a, b) => Math.abs(((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI);

/**
 * Body radius from a species' real height, independent of level.
 *
 * Requirements:
 * 1. Size never changes with level: the second argument exists only so legacy call sites keep
 *    working, and is ignored (no level factor).
 * 2. Height is the actual species height in decimetres from PokeAPI (`data/game.json pokemon[].h`).
 * 3. Normalized log-like scale: strictly increasing in height, so species preserve their sorted
 *    size order, yet bounded to ~10.95..56 world units so a 14.5 m Wailord stays playable next
 *    to a 0.3 m Joltik and an Eternatus-Eternamax (1000 dm).
 *
 * Sanitisation: non-finite or <= 0 values fall back to 10 dm, then the height is clamped to
 * [1, 1000] dm before applying `10 + 46 * log1p(x / 10) / log1p(100)`.
 *
 * @param {number} h Height in decimetres.
 * @param {number} [_lvl] Legacy level argument; ignored so size cannot depend on level.
 * @returns {number} Body radius in world units.
 */
export const bodySize = (h, _lvl) => {
  void _lvl; // Compatibility arity: level must never affect size.
  const x = clamp(Number.isFinite(h) && h > 0 ? h : 10, 1, 1000);
  return 10 + (46 * Math.log1p(x / 10)) / Math.log1p(100);
};
// Bounds of the normalized scale: min at the smallest species (h=1 dm), max at h=1000 dm.
export const BODY_SIZE_RANGE = Object.freeze({ min: bodySize(1), max: bodySize(1000), logCap: 1000 });

export const starterList = d =>
  Object.keys(d.species).filter(n => {
    const s = d.species[n];
    return d.pokemon[s.base] && !s.from && !s.leg;
  });
