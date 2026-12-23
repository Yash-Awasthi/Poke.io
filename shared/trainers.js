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
  minLevel: 7,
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

// Persistent wanderer stables: rivals remember human wins and grow their roster. Pure helpers only.
export const STABLE = Object.freeze({ growEvery: 2, levelStep: 1, maxTier: 3, maxWins: 99, size: 3 });

const STABLE_LEVEL_ADD = 6;
const STABLE_LEVEL_CAP = 60;

export function stableKey(region, idx) {
  const r = Number.isFinite(Number(region)) ? Math.trunc(Number(region)) : 0;
  const i = Number.isFinite(Number(idx)) ? Math.trunc(Number(idx)) : 0;
  return `${r}:${i}`;
}

export function stableBase() {
  return Object.freeze({ wins: 0, tier: 0, roster: 1 });
}

export function stableStep(row) {
  const cur = row && typeof row === 'object' ? row : {};
  const wins0 = Number.isFinite(Number(cur.wins)) ? Math.max(0, Math.min(STABLE.maxWins, Math.trunc(Number(cur.wins)))) : 0;
  const tier0 = Number.isFinite(Number(cur.tier)) ? Math.max(0, Math.min(STABLE.maxTier, Math.trunc(Number(cur.tier)))) : 0;
  const roster0 = Number.isFinite(Number(cur.roster)) ? Math.max(1, Math.min(STABLE.size, Math.trunc(Number(cur.roster)))) : 1;
  const wins = Math.min(STABLE.maxWins, wins0 + 1);
  const up = wins % STABLE.growEvery === 0 ? 1 : 0;
  return {
    wins,
    tier: Math.min(STABLE.maxTier, tier0 + up),
    roster: Math.min(STABLE.size, roster0 + up),
  };
}

// Grown copies of the base party: bounded level gain and one deterministic evolution once wins >= growEvery.
export function stableRoster(row, baseParty, species, hash) {
  const src = Array.isArray(baseParty) ? baseParty : [];
  const fn = typeof hash === 'function' ? hash : hash32;
  const table = species && typeof species === 'object' ? species : null;
  const rawWins = row && typeof row === 'object' ? Number(row.wins) : 0;
  const wins = Number.isFinite(rawWins) ? Math.max(0, Math.min(STABLE.maxWins, Math.trunc(rawWins))) : 0;
  const add = Math.min(STABLE_LEVEL_ADD, Math.max(0, wins));
  return src.map((mon, i) => {
    if (!mon || typeof mon !== 'object') return mon;
    const out = { ...mon };
    const lvl0 = Number.isFinite(Number(mon.lvl)) ? Math.max(1, Math.trunc(Number(mon.lvl))) : 1;
    const lvl = Math.min(STABLE_LEVEL_CAP, lvl0 + add);
    out.lvl = lvl;
    if (!table || typeof mon.sp !== 'string') return out;
    const spRow = Object.hasOwn(table, mon.sp) ? table[mon.sp] : null;
    const evo = spRow && Array.isArray(spRow.evo) ? spRow.evo : null;
    if (!evo || wins < STABLE.growEvery) return out;
    const ok = evo.filter(e => e && typeof e.to === 'string' && Object.hasOwn(table, e.to) && (e.lvl ?? 0) <= lvl);
    if (!ok.length) return out;
    const h = fn(mon.sp, i, wins, 'stable') >>> 0;
    out.sp = ok[h % ok.length].to;
    return out;
  });
}
