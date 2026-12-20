// Pure battle-prop math helpers: damage roll factor, accuracy bounds and
// deterministic action ordering. Mirrors shared/rules.js calcDamage without
// drawing RNG or touching world state.
import { calcDamage } from '../../../rules.js';

export const MAX_N = 1e9;
export const DMG_FX = 'dmg';

export function clamp01(v) {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

export function num(v, fallback) {
  return Number.isFinite(v) ? v : fallback;
}

// Damage roll using the combat 0.85..1.0 factor: mul is scaled by
// (0.85 + 0.15 * roll) before calcDamage so the result matches a real hit at
// roll 1. Inputs are sanitized (level 1..100, power/atk/def/mul non-negative
// defaults, roll clamped to [0, 1]). Always returns an integer >= 1.
export function damageRoll(lvl, power, atk, def, mul = 1, roll = 0.85) {
  const L = Math.max(1, Math.min(100, Math.floor(num(lvl, 5))));
  const pw = Math.max(0, num(power, 50));
  const a = Math.max(1, num(atk, 50));
  const d = Math.max(1, num(def, 50));
  const m = Math.max(0, num(mul, 1));
  const factor = 0.85 + 0.15 * clamp01(roll);
  return calcDamage(L, pw, a, d, m * factor);
}

// Accuracy check: acc <= 0 always hits (matches combat data where ac: 0 means
// always hits); otherwise compares clamp01(roll) * 100 < acc. With roll uniform
// on [0, 1) the hit probability for acc in (0, 100] equals acc / 100. Strict
// '<' means acc 100 still misses at roll = 1 (outside the [0, 1) roll range).
export function accuracyHit(acc, roll = 0.5) {
  const ac = num(acc, 0);
  if (ac <= 0) return true;
  return clamp01(roll) * 100 < ac;
}

// Returns a new array ordered by prio desc, speed desc, seq asc, id asc.
// Missing keys default to 0; ties are fully broken by seq then id, and the
// underlying sort is stable for rows with identical keys. Input is not mutated.
export function orderActions(actions) {
  const rows = Array.isArray(actions) ? actions : [];
  return rows
    .map(row => {
      const o = row && typeof row === 'object' ? row : {};
      const rawId = o.id === undefined || o.id === null ? 0 : o.id;
      return {
        row,
        prio: num(o.prio, 0),
        speed: num(o.speed, 0),
        seq: num(o.seq, 0),
        id: String(rawId),
      };
    })
    .sort((a, b) => b.prio - a.prio || b.speed - a.speed || a.seq - b.seq || a.id.localeCompare(b.id))
    .map(x => x.row);
}
