// Wild herds (user_requirement.md item 17 / BR-HERDS): migrating wild packs with an alpha leader.
// Pure module: no DOM, no clocks, no RNG. The spawn schedule and size are FNV-1a hashes of the
// world seed and cycle, so a seed always produces the same herd sequence; the living herd itself
// (migration, following, pack defence, succession) is simulated in shared/world/ai.js.
export const HERD = Object.freeze({
  first: 50,
  cycle: 170,
  chance: 0.6,
  dur: 130,
  sizeMin: 4,
  sizeMax: 7,
  alphaBonus: 6,
  alphaRange: 420,
  joinRange: 680,
  followSlack: 36,
  slot0: 70,
  slotStep: 48,
  migrateR0: 520,
  migrateR1: 1150,
  waypointSlack: 150,
  migrateEvery: 26,
  hudRange: 1000,
  hashSalt: 0x27d4eb2f,
});

export const HERD_RULE = 'Wild herds migrate under an alpha leader: pack mates follow the alpha, answer its calls, and a new alpha rises if the leader falls.';

export const HERD_FEED = Object.freeze({
  spawn(name, rn, n) {
    return `A herd of ${n} wild ${name} is migrating through ${rn}, led by an alpha!`;
  },
  disperse(name) {
    return `The wild ${name} herd has scattered into the grass.`;
  },
  succession(name) {
    return `The herd's alpha has fallen — a wild ${name} takes the lead!`;
  },
});

/** FNV-1a 32-bit hash over the string parts joined by '|'; deterministic and prototype-safe. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** Deterministic slot for one cycle: null or { cycle, salt, pick, size }. Pure; zero RNG. */
export function herdFor(seed, cycle) {
  const h = hash32(seed, cycle, HERD.hashSalt);
  if (h % 1000 >= Math.round(HERD.chance * 1000)) return null;
  const span = HERD.sizeMax - HERD.sizeMin + 1;
  return {
    cycle,
    salt: h,
    pick: hash32(seed, cycle, HERD.hashSalt, 'sp'),
    size: HERD.sizeMin + (hash32(seed, cycle, HERD.hashSalt, 'n') % span),
  };
}

/** Walk `stage` evolution steps from `base`, each step picked by the salt hash; stops at a leaf. Pure. */
export function herdSpecies(species, base, stage, salt) {
  let sp = base;
  for (let i = 0; i < stage; i++) {
    const evo = species?.[sp]?.evo;
    if (!Array.isArray(evo) || !evo.length) break;
    const next = evo[(salt >>> (i * 8)) % evo.length]?.to;
    if (!next || !species[next]) break;
    sp = next;
  }
  return sp;
}
