// Shared AI tier profiles: one frozen table derived from BOT_TIERS and BOT_FEEL.
// Every tier record carries the same react/aim knobs the bot brain reads plus derived feel constants.
// Pure module: no RNG, clocks, DOM or world imports; callers always receive the cached frozen record.
import { BOT_FEEL, BOT_TIERS } from './rules.js';

export const AI_TIER_ORDER = Object.freeze(['easy', 'normal', 'hard', 'ace']);

// Easy, normal and hard keep the baseline lead; ace leads moving targets a little further ahead.
const LEAD_MULT = Object.freeze({ easy: 1, normal: 1, hard: 1, ace: 1.5 });
const ACE_COMMIT = 2;
const ACE_TELEGRAPH = 0.15;
const LABELS = Object.freeze({ easy: 'Easy', normal: 'Normal', hard: 'Hard', ace: 'Ace' });

function recordFor(tier) {
  const src = BOT_TIERS[tier];
  const ace = tier === 'ace';
  return Object.freeze({
    id: tier,
    tier,
    label: LABELS[tier],
    react: Object.freeze([src.react[0], src.react[1]]),
    aim: src.aim,
    lead: BOT_FEEL.lead * LEAD_MULT[tier],
    commit: ace ? ACE_COMMIT : 1,
    telegraph: ace ? ACE_TELEGRAPH : BOT_FEEL.look,
    pad: BOT_FEEL.pad,
  });
}

export const AI_PROFILES = Object.freeze(Object.fromEntries(AI_TIER_ORDER.map(tier => [tier, recordFor(tier)])));

export function profileFor(tierId) {
  return typeof tierId === 'string' && Object.prototype.hasOwnProperty.call(AI_PROFILES, tierId) ? AI_PROFILES[tierId] : AI_PROFILES.normal;
}

export function isAce(tierId) {
  return profileFor(tierId).id === 'ace';
}
