// WorldAi util: trait and notice helpers shared by the world ai chunks.
import { TRAITS } from '../personality.js';

const BOT_FOE_RANGE = 480;
const BOSS_AGGRO_RANGE = 380;
// Individual trait id for a creature, or null when absent/unknown. Prototype-safe, never throws, no RNG.
const TRAIT_LIST = /** @type {readonly string[]} */ (TRAITS);
function traitOf(p) {
  const t = p?.tr;
  return typeof t === 'string' && TRAIT_LIST.includes(t) ? t : null;
}
// Per-trait notice radius multiplier: aggressive spots foes sooner, calm later.
function noticeMul(trait) {
  if (trait === 'aggressive') return 1.15;
  if (trait === 'calm') return 0.75;
  return 1;
}
// Short field tell for a wild's trait, read by world.traitTell(p) on a kindred-spirit encounter.
const WILD_TELLS = Object.freeze({
  timid: 'It eyes the exits.',
  aggressive: 'It bares its teeth at anything that moves.',
  curious: 'It tilts its head toward every glint.',
  protective: 'It plants itself between you and the tall grass.',
  bold: 'It meets your gaze without flinching.',
  calm: 'It breathes slow and even.',
});

export { BOT_FOE_RANGE, BOSS_AGGRO_RANGE, traitOf, noticeMul, WILD_TELLS };
