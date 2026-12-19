// Travelling NPC trainers (user_requirement.md item 20 / BR-NPCTRAINERS).
// Pure module: own roster and strings only, no DOM, clocks, RNG or world imports.
export const WANDERERS = Object.freeze([
  Object.freeze({ n: 'Neru', title: 'Wayfarer', type: 'normal', tier: 'normal' }),
  Object.freeze({ n: 'Kaeli', title: 'Ember Scout', type: 'fire', tier: 'easy' }),
  Object.freeze({ n: 'Boru', title: 'Tidewalker', type: 'water', tier: 'normal' }),
  Object.freeze({ n: 'Sena', title: 'Mossbound', type: 'grass', tier: 'easy' }),
  Object.freeze({ n: 'Tarek', title: 'Volt Nomad', type: 'electric', tier: 'hard' }),
  Object.freeze({ n: 'Yuki', title: 'Frost Drifter', type: 'ice', tier: 'normal' }),
  Object.freeze({ n: 'Lio', title: 'Sky Courier', type: 'flying', tier: 'easy' }),
  Object.freeze({ n: 'Orin', title: 'Stone Pilgrim', type: 'rock', tier: 'hard' }),
  Object.freeze({ n: 'Mirelle', title: 'Night Rover', type: 'ghost', tier: 'hard' }),
  Object.freeze({ n: 'Vahn', title: 'Steel Tinker', type: 'steel', tier: 'normal' }),
  Object.freeze({ n: 'Elowen', title: 'Fae Wanderer', type: 'fairy', tier: 'normal' }),
  Object.freeze({ n: 'Sahir', title: 'Dune Ranger', type: 'ground', tier: 'normal' }),
]);

export const WANDER = Object.freeze({
  perRegion: 1,
  maxActive: 4,
  think: 0.4,
  arrive: 72,
  dwellMin: 3,
  dwellSpan: 6,
  wildRange: 360,
  wildLeash: 520,
  wildTime: 18,
  notice: 220,
  graceMul: 1.25,
  telegraph: 2.0,
  declineGrace: 8,
  cooldown: 90,
  withdrawCool: 15,
  chT: 90,
  leash: 900,
  partySize: 2,
  spawnMin: 140,
  spawnMax: 210,
  stuckTime: 8,
  heal: 0.25,
  firstExp: 14,
  rematchExp: 6,
});

export const TIER_PAD = Object.freeze({ easy: 0, normal: 1, hard: 2 });

export const WANDER_RULE = 'Wanderers follow seeded town routes, battle wild Pokemon on the way, and announce a challenge two seconds before it starts.';

export const WANDER_FEED = Object.freeze({
  spotted(t, h) {
    return `${t} has spotted ${h}!`;
  },
  declined(h, t) {
    return `${h} stepped out of ${t}'s way.`;
  },
  challenge(t, ty) {
    return `Wandering ${t} wants to battle! (${String(ty).toUpperCase()})`;
  },
  accepted(h, t) {
    return `${h} was challenged by wandering ${t}!`;
  },
  withdraw(t) {
    return `${t} withdrew from the challenge.`;
  },
  win(h, t) {
    return `${h} defeated wandering ${t}!`;
  },
});

/** FNV-1a 32-bit hash over string parts joined by '|'. Deterministic, prototype-safe. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

export function wandererSlot(seed, region, slot) {
  return hash32(seed, 'wslot', region | 0, slot | 0) % WANDERERS.length;
}

/** Deterministic permutation of town ids for a wanderer route; [] for empty/non-array input. */
export function wandererRoute(seed, region, slot, townIds) {
  const a = Array.isArray(townIds) ? townIds.slice() : [];
  let s = hash32(seed, 'wroute', region | 0, slot | 0) || 1;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

export function wandererDwell(seed, region, slot, wp) {
  return WANDER.dwellMin + (hash32(seed, 'wdwell', region | 0, slot | 0, wp | 0) / 4294967296) * WANDER.dwellSpan;
}
