// Stalemate pressure (user_requirement.md item 6 / BR-FUN-FS): in a two-trainer bout with no living wilds, 32 s without
// a knockout starts pressure: every attack gains +30% damage every 6 s (capped) and healing moves are halved, and bots
// hunt each other across the bout instead of drifting apart.
export const STALEMATE = Object.freeze({ start: 32, step: 6, ramp: 0.3, healMul: 0.5, maxStacks: 12 });
export const STALEMATE_RULE = 'In a two-trainer bout with no wilds, 32 s without a knockout starts stalemate pressure: damage rises 30% every 6 s, healing is halved and rolls no longer negate hits.';

// Arena grammar (user_requirement.md item 30): adopted from the 7 reference repos' arena ideas, softened against
// pokeio's current rules. 3 dash charges recharging every 3 s with 0.35 s i-frames, 4 s swap cooldown (was 1.5 s),
// softened effectiveness multipliers, 180 s sudden-death trial, 4 AI tiers and 25 tower stages.
export const ARENA = Object.freeze({ dashCharges: 3, dashRecharge: 3, iframe: 0.35, swapCd: 4, suddenDeath: 180, towerStages: 25, tiers: 4, soft: Object.freeze({ immune: 0.33, resist2: 0.5, super: 1.33, stab: 1.25 }), compared: Object.freeze({ pokeioSwapCd: 1.5, pokeioDash: 1, pokeioCrit: [1/24, 1/8, 1/2, 1], pokeioStalemateStart: 32 }) });
export function arenaSoftMul(mul, stab = 1) { const m = Number.isFinite(mul) ? mul : 1, s = Number.isFinite(stab) ? stab : 1; if (m <= 0) return ARENA.soft.immune; if (m < 1) return ARENA.soft.resist2; if (m > 1) return ARENA.soft.super; return s > 1 ? ARENA.soft.stab : 1; }
export const ARENA_RULE = 'Arena grammar: 3 dash charges (3 s recharge, 0.35 s i-frames), 4 s swap cooldown, softened multipliers (0.33 immunity, 0.5 double resist, 1.33 super, 1.25 STAB), 180 s sudden-death trial, 4 AI tiers and a 25-stage tower structure.';
