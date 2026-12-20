// Boss bounty reward table: deterministic payout when a legendary boss is defeated.
// Hooks the shared `ko` fx event; no RNG draws, no timers other than world.time.

export const BOUNTY = Object.freeze({
  tiers: Object.freeze([
    Object.freeze({ tier: 0, maxLvl: 29, expMul: 2, orbs: Object.freeze(['e', 'e']) }),
    Object.freeze({ tier: 1, maxLvl: 59, expMul: 3, orbs: Object.freeze(['rare-candy', 'x']) }),
    Object.freeze({ tier: 2, maxLvl: 100, expMul: 4, orbs: Object.freeze(['rare-candy', 'e', 'e']) }),
  ]),
  rowCap: 8,
  seenCap: 64,
});

export const MSG = Object.freeze({
  line: (tier, exp, n) => `Boss bounty tier ${tier + 1}: +${exp} EXP, ${n} orb(s).`,
  feed: (name, boss) => `${name} claimed the ${boss} bounty.`,
  bad: () => 'Not now.',
});

export const S = new WeakMap();

export const FALLBACK_LVL = 60;
export const FALLBACK_CHUNK = 50;
export const ORB_X_STEP = 22;
export const ORB_Y_UP = -10;
export const ORB_Y_DOWN = 12;
export const DEFAULT_BOSS_NAME = 'legendary';
export const DEFAULT_KILLER_NAME = 'A trainer';

function clampLevel(lvl) {
  if (!Number.isFinite(lvl)) return FALLBACK_LVL;
  const floored = Math.floor(lvl);
  if (floored < 1) return 1;
  if (floored > 100) return 100;
  return floored;
}

function tierForLevel(L) {
  const tiers = BOUNTY.tiers;
  for (let i = 0; i < tiers.length; i++) {
    if (L <= tiers[i].maxLvl) return tiers[i];
  }
  return tiers[tiers.length - 1];
}

export function bountyTier(lvl) {
  const L = clampLevel(lvl);
  return tierForLevel(L);
}

export function bountyFor(lvl) {
  const tier = bountyTier(lvl);
  return {
    tier: tier.tier,
    expMul: tier.expMul,
    orbs: [...tier.orbs],
  };
}
