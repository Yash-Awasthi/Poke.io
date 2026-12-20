// Damage fx event validation, split from the battle-props parent shell.
import { DMG_FX } from './math.js';

// Validates a combat damage fx { k: 'dmg', id, by, v, e, c }. Returns null when
// valid, else a short reason string: 'ev' (not a damage event), 'v' (damage not
// a finite non-negative integer), 'e' (effectiveness outside 0..8), 'c' (crit
// flag not 0/1/undefined) or 'cap' (damage exceeds ceil(targetMh * 1.5), which
// tolerates the per-hit overkill/cap used by combat).
export function checkDamageEvent(ev, targetMh = Infinity) {
  if (!ev || typeof ev !== 'object' || ev.k !== DMG_FX) return 'ev';
  if (!Number.isFinite(ev.v) || ev.v < 0 || Math.floor(ev.v) !== ev.v) return 'v';
  if (!Number.isFinite(ev.e) || ev.e < 0 || ev.e > 8) return 'e';
  if (!(ev.c === 0 || ev.c === 1 || ev.c === undefined)) return 'c';
  if (Number.isFinite(targetMh) && targetMh > 0 && ev.v > Math.ceil(targetMh * 1.5)) return 'cap';
  return null;
}
