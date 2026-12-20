export const DM = Object.freeze({
  count: 3,
  jumpMax: 800,
  expMul: 6,
  bond: 2,
  orb: 'rare-candy',
  orbDx: 28,
  rowCap: 16,
  goalNeed: Object.freeze({ ko: 4, orb: 8, walk: 1200 }),
});

// Bit order 0..5: scavenger, hunter, trail, ration, light, scholar.
export const MODS = Object.freeze([
  Object.freeze({ id: 'scavenger', name: 'Scavenger', desc: 'orb pickups grant +0.25 level-chunk EXP' }),
  Object.freeze({ id: 'hunter', name: 'Hunter', desc: 'wild KOs grant +0.75 level-chunk EXP' }),
  Object.freeze({ id: 'trail', name: 'Trail Bond', desc: 'every 4th pickup grants +1 bond' }),
  Object.freeze({ id: 'ration', name: 'Field Ration', desc: 'regenerate 1% max HP/s after 3 s calm' }),
  Object.freeze({ id: 'light', name: 'Light Step', desc: 'dodge roll cooldown x0.85' }),
  Object.freeze({ id: 'scholar', name: 'Scholar', desc: 'level-up grants +1 bond' }),
]);

export const GOAL_KINDS = Object.freeze(['ko', 'orb', 'walk']);
export const MOD_SCAVENGER = 0;
export const MOD_HUNTER = 1;
export const MOD_TRAIL = 2;
export const MOD_RATION = 3;
export const MOD_LIGHT = 4;
export const MOD_SCHOLAR = 5;
export const TEXT = Object.freeze({
  notNow: 'Not now.',
  done: 'Daily contract already complete today.',
  none: 'No contract accepted today.',
  complete: 'Daily contract complete! Rare Candy reward.',
  feed: p => (p.name || 'A trainer') + ' completed the daily contract!',
});

function hash32(...parts) {
  let h = 0x811c9dc5;
  for (const part of parts) {
    const s = String(part);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function dayKey() {
  return new Date(Date.now()).toISOString().slice(0, 10);
}

/** Today's UTC day string, the only date source used by this module. */
export function today() {
  return dayKey();
}

/** Map a goal kind to its snapshot index (0 ko / 1 orb / 2 walk). */
export function goalIndex(k) {
  if (k === 'orb') return 1;
  if (k === 'walk') return 2;
  return 0;
}

/** Short human goal description for a contract row. */
export function goalText(row) {
  if (!row || typeof row !== 'object') return '';
  const need = Number.isFinite(row.need) ? Math.max(0, Math.round(row.need)) : 0;
  if (row.goalK === 'orb') return `Collect ${need} orbs`;
  if (row.goalK === 'walk') return `Walk ${need} px`;
  return `Knock out ${need} wilds`;
}

/**
 * Deterministic contract plan for a UTC day string.
 * Picks DM.count distinct modifier indices in draw order using hash32(day, 'dm', i, attempt) % 6
 * with up to 24 retries per slot, then folds the goal kind from hash32(day, 'dm-goal', 0) % 3.
 * Pure and stable for a day string.
 */
export function planFor(day) {
  const key = typeof day === 'string' && day ? day : today();
  const r = hash32(key, 'dm', 0) >>> 0;
  const mods = [];
  for (let i = 0; i < DM.count; i++) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const idx = hash32(key, 'dm', i, attempt) % MODS.length;
      if (!mods.includes(idx)) {
        mods.push(idx);
        break;
      }
    }
  }
  // Deterministic fallback if the retry budget above ever ran out.
  for (let step = 0; mods.length < DM.count && step < MODS.length; step++) {
    const idx = (r + step) % MODS.length;
    if (!mods.includes(idx)) mods.push(idx);
  }
  const goalK = GOAL_KINDS[hash32(key, 'dm-goal', 0) % GOAL_KINDS.length];
  return { day: key, mods, goalK, need: DM.goalNeed[goalK] };
}

/** A real human player still in the world, alive and not in a BR/over match. */
export function ready(world, p) {
  return (
    !!p &&
    !!world &&
    world.players?.get?.(p.id) === p &&
    !p.dead &&
    !p.wild &&
    !p.npc &&
    !p.bot &&
    !world.over &&
    world.mode !== 'br'
  );
}
