// Shared AI tier profiles: one frozen table derived from BOT_TIERS and BOT_FEEL.
// Every tier record carries the same react/aim knobs the bot brain reads plus derived feel constants.
// Pure module: no RNG, clocks, DOM or world imports; callers always receive the cached frozen record.
import { BOT_FEEL, BOT_TIERS } from './rules.js';
import { hash32 } from './chunkgen.js';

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

// Wanderer doctrines: four frozen behaviour profiles chosen deterministically from seed and entity id.
export const DOCTRINE_ORDER = Object.freeze(['closer', 'bulwark', 'harrier', 'duelist']);
export const DOCTRINE_DEFAULT = 'closer';

const DOCTRINE_LABELS = Object.freeze({ closer: 'Closer', bulwark: 'Bulwark', harrier: 'Harrier', duelist: 'Duelist' });
const DOCTRINE_ROWS = [
  { id: 'closer', engage: 1.0, hold: 0, commit: 1.0, aim: 0, retreatHp: 0 },
  { id: 'bulwark', engage: 0.8, hold: 24, commit: 1.15, aim: 0, retreatHp: 0.35 },
  { id: 'harrier', engage: 1.25, hold: 0, commit: 0.8, aim: 0.01, retreatHp: 0 },
  { id: 'duelist', engage: 0.95, hold: 0, commit: 0.95, aim: -0.005, retreatHp: 0 },
];

export const DOCTRINES = Object.freeze(
  Object.fromEntries(
    DOCTRINE_ROWS.map(r => [
      r.id,
      Object.freeze({
        id: r.id,
        label: DOCTRINE_LABELS[r.id],
        engage: r.engage,
        hold: r.hold,
        commit: r.commit,
        aim: r.aim,
        retreatHp: r.retreatHp,
      }),
    ]),
  ),
);

export function doctrineFor(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(DOCTRINES, id) ? DOCTRINES[id] : DOCTRINES[DOCTRINE_DEFAULT];
}

function doctrineId(id) {
  if (typeof id === 'number') return Number.isFinite(id) ? id | 0 : null;
  if (typeof id === 'string' && id.trim() !== '' && Number.isFinite(Number(id))) return Number(id) | 0;
  return null;
}

export function pickDoctrine(seed, id) {
  const n = doctrineId(id);
  if (n === null) return DOCTRINE_DEFAULT;
  return DOCTRINE_ORDER[hash32(seed, 'doctrine', n) % DOCTRINE_ORDER.length];
}
