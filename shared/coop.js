// Co-op legendary raids and dungeon expeditions (user_requirement.md item 26 / BR-COOP).
// First slice: dungeon expeditions at hidden exploration sites - seeded multi-wave co-op fights with
// shared progress and contribution-based rewards. Pure module: no DOM, clocks or world RNG.

export const COOP = Object.freeze({
  radius: 300,
  siteRange: 140,
  waves: 3,
  time: 150,
  clearExp: 8,
  lvlPad: 2,
  waveStep: 2,
  crewCandy: 1,
  maxFoes: 5,
  joinFeed: true,
});

// Original themes keyed by site type; each lists the defender types the seeded wave draws from.
export const COOP_THEMES = Object.freeze([
  Object.freeze({ id: 'cavern', site: 'cave', n: 'Cavern Delve', types: Object.freeze(['rock', 'ground', 'steel']), desc: 'A winding cavern crawl through rock and dust.' }),
  Object.freeze({ id: 'ruin', site: 'ruin', n: 'Ruin Descent', types: Object.freeze(['ghost', 'psychic', 'dark']), desc: 'Old stone halls where the air hums.' }),
  Object.freeze({ id: 'grotto', site: 'underwater', n: 'Grotto Sweep', types: Object.freeze(['water', 'ice', 'flying']), desc: 'A tidal grotto where currents carry strange Pokemon.' }),
  Object.freeze({ id: 'isle', site: 'island', n: 'Isle Ambush', types: Object.freeze(['grass', 'bug', 'electric']), desc: 'A hidden isle whose ambushers guard its cache.' }),
]);

export const COOP_RULE =
  'Stand at a hidden exploration site and press E to start a three-wave expedition. Everyone near the site joins the crew; each cleared wave spawns the next, and clearing all three pays EXP to every contributor (and a Rare Candy to each when two or more contributed). The timer is 150 seconds; a timeout or an empty crew ends the expedition with no reward.';

export const COOP_FEED = Object.freeze({
  start(theme, site) {
    return `${theme} expedition started at ${site}! Clear ${COOP.waves} waves together.`;
  },
  join(name) {
    return `${name} joined the expedition!`;
  },
  wave(n, total, foes) {
    return `Expedition wave ${n}/${total}: ${foes} foes!`;
  },
  clear(theme, names) {
    return names ? `Expedition cleared! ${names} conquered the ${theme}.` : `Expedition cleared: ${theme}.`;
  },
  timeout(theme) {
    return `The ${theme} expedition ran out of time.`;
  },
  left(theme) {
    return `The ${theme} expedition ended with no one left.`;
  },
  noSite() {
    return 'Stand at a hidden exploration site to start an expedition.';
  },
  busy() {
    return 'An expedition is already underway!';
  },
});

/** FNV-1a 32-bit hash over string parts joined by '|'. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** Pick the expedition theme for a site: its site type when known, else a hash pick over the themes. */
export function expeditionTheme(site, seed = 0) {
  if (!site || typeof site !== 'object') return COOP_THEMES[0];
  const bySite = COOP_THEMES.find(t => t.site === site.type);
  if (bySite) return bySite;
  const id = Number.isFinite(site.id) ? site.id : 0;
  return COOP_THEMES[hash32(seed, 'exp-theme', id) % COOP_THEMES.length];
}

/** Foes in a wave: the wave number, plus one when the crew has at least two living members, capped. */
export function expeditionFoeCount(wave, crew = 1) {
  const w = Number.isInteger(wave) ? Math.max(1, wave) : 1;
  const bonus = Number.isFinite(crew) && crew >= 2 ? 1 : 0;
  return Math.min(COOP.maxFoes, w + bonus);
}

/** Foe level for a wave from the starting reference level (clamped to level 5..100). */
export function expeditionFoeLevel(refLvl, wave) {
  const ref = Number.isFinite(refLvl) ? Math.max(5, Math.floor(refLvl)) : 5;
  const w = Number.isInteger(wave) ? Math.max(1, wave) : 1;
  return Math.min(100, Math.max(5, ref + COOP.lvlPad + (w - 1) * COOP.waveStep));
}
