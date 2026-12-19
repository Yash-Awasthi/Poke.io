// BR-EGGS-a (user_requirement.md item 16): eggs, incubator and hatching.
// Pure constants + pure pool selection: no DOM, no clocks, no RNG, no stored grids, no mutation.
export const EGG = Object.freeze({
  max: 3, // waiting eggs in p.eggs (plus one active incubator egg)
  daycareTime: 20, // seconds standing in a Poke Center town
  daycareCooldown: 60, // seconds before the Day-Care offers another egg
  bumpChance: 0.03, // tree-bump egg chance
  need: 1200, // world pixels of walked distance to hatch
  hatchLvl: 5,
  jumpMax: 800, // distance jumps above this are ignored and reset the walk tracker
});

export const EGG_RULE = 'Stand in a Pokemon Center for 20 s (60 s cooldown), shake trees (3%) or clear quests and raid bosses for eggs; walk to hatch them at level 5.';

export const EGG_SRC = Object.freeze({ daycare: 'Day-Care', tree: 'tree', quest: 'quest', raid: 'raid' });

export const EGG_FEED = Object.freeze({
  got: src => `Received a Pokemon Egg from ${EGG_SRC[src] || 'the wild'}!`,
  hatch: name => `Your egg hatched into ${name}!`,
  full: 'Your egg pouch is full.',
  daycare: 'A Day-Care egg is ready!',
});

/**
 * Choose an egg species pool from base-stage candidates (in order) using the environment ladder:
 * native region gen + biome types + climate types -> biome types -> climate types -> native gen -> any.
 * Returns a fresh array of species ids (empty only for an empty candidate list). Pure, no RNG.
 * @param {readonly {sp: string, types: readonly string[]}[]} candidates
 * @param {{biomeTypes?: readonly string[], climateTypes?: readonly string[], native?: (sp: string) => boolean}} [env]
 */
export function eggPool(candidates, env = {}) {
  if (!Array.isArray(candidates) || !candidates.length) return [];
  const biomeTypes = Array.isArray(env.biomeTypes) ? env.biomeTypes : [];
  const climateTypes = Array.isArray(env.climateTypes) ? env.climateTypes : [];
  const native = typeof env.native === 'function' ? env.native : () => true;
  const hit = (c, types) => !types.length || (Array.isArray(c.types) && c.types.some(t => types.includes(t)));
  const tiers = [c => native(c.sp) && hit(c, biomeTypes) && hit(c, climateTypes), c => hit(c, biomeTypes), c => hit(c, climateTypes), c => native(c.sp), () => true];
  for (const ok of tiers) {
    const picked = [];
    const seen = new Set();
    for (const c of candidates) {
      if (!c || typeof c.sp !== 'string' || seen.has(c.sp) || !ok(c)) continue;
      seen.add(c.sp);
      picked.push(c.sp);
    }
    if (picked.length) return picked;
  }
  return [];
}

/** Fraction of an incubator egg's walking need completed in [0, 1]; non-numeric input reads as 0. */
export function eggProgress(inc) {
  if (!inc || typeof inc !== 'object') return 0;
  const need = Number.isFinite(inc.need) && inc.need > 0 ? inc.need : EGG.need;
  const walked = Number.isFinite(inc.walked) ? Math.max(0, inc.walked) : 0;
  return Math.max(0, Math.min(1, walked / need));
}
