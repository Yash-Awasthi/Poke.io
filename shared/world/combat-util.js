import { hitCap } from '../features/fight-rhythm.js';
import { TRAITS } from '../personality.js';

export { hitCap };

// BR-PERSONALITY: readonly string view of TRAITS so includes() takes a plain string under checkJs.
export const TRAIT_LIST = /** @type {readonly string[]} */ (TRAITS);

// Single-target ally heals pick the most-injured living own-side member; party heals touch the whole own side.
export const HEAL_ONE = new Set(['heal-pulse', 'floral-healing', 'purify']);
export const HEAL_ALL = new Set(['life-dew', 'jungle-healing']);
