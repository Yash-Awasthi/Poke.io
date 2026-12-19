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

// BR-COOP-S2 (item 26 depth): raid charters beyond seeded world events, multi-room dungeon layouts,
// boss-wave leaders, damage-based contribution, expedition medals, invites and coop action replay log.
// COOP stays untouched so the first-slice contract holds.

export const COOP_S2 = Object.freeze({
  rooms: 3,
  roomDrift: 120,
  inviteRange: 640,
  raidTime: 240,
  raidExp: 12,
  raidCandy: 2,
  bossLvlPad: 6,
  logCap: 240,
  replayV: 1,
});

// Dungeon rooms: every wave takes place in the next room; room 1 sits on the site, later rooms drift outward.
export const COOP_ROOMS = Object.freeze([
  Object.freeze({ i: 1, id: 'outer', n: 'Outer Chamber', drift: 0 }),
  Object.freeze({ i: 2, id: 'inner', n: 'Inner Hall', drift: COOP_S2.roomDrift }),
  Object.freeze({ i: 3, id: 'sanctum', n: 'Inner Sanctum', drift: COOP_S2.roomDrift * 2 - 40 }),
]);

// Original legendary raid charters: a longer three-room raid with a boss leader on the final wave.
export const COOP_CHARTERS = Object.freeze([
  Object.freeze({
    id: 'cinder-throne',
    n: 'Cinder Throne',
    site: 'cave',
    types: Object.freeze(['fire', 'dragon', 'rock']),
    bossLvl: 6,
    time: COOP_S2.raidTime,
    exp: COOP_S2.raidExp,
    candy: COOP_S2.raidCandy,
    desc: 'A molten hall guarded by a crowned wyrm.',
  }),
  Object.freeze({
    id: 'abyss-gate',
    n: 'Abyss Gate',
    site: 'underwater',
    types: Object.freeze(['water', 'dark', 'ice']),
    bossLvl: 6,
    time: COOP_S2.raidTime,
    exp: COOP_S2.raidExp,
    candy: COOP_S2.raidCandy,
    desc: 'A drowned gate where the tide carries a leviathan.',
  }),
  Object.freeze({
    id: 'storm-spire',
    n: 'Storm Spire',
    site: 'island',
    types: Object.freeze(['electric', 'flying', 'psychic']),
    bossLvl: 6,
    time: COOP_S2.raidTime,
    exp: COOP_S2.raidExp,
    candy: COOP_S2.raidCandy,
    desc: 'A wind-scoured spire ruled by a storm sovereign.',
  }),
  Object.freeze({
    id: 'thorn-crypt',
    n: 'Thorn Crypt',
    site: 'ruin',
    types: Object.freeze(['grass', 'ghost', 'bug']),
    bossLvl: 6,
    time: COOP_S2.raidTime,
    exp: COOP_S2.raidExp,
    candy: COOP_S2.raidCandy,
    desc: 'A bramble-choked crypt watched by a blooming spectre.',
  }),
]);

// Expedition medals: earned from clear events recorded in the profile ledger, with two title medals.
export const COOP_MEDALS = Object.freeze([
  Object.freeze({ id: 'first-expedition', n: 'Expeditioner', desc: 'Clear your first expedition.', metric: 'clears', need: 1, titleName: '' }),
  Object.freeze({ id: 'crew-medal', n: 'Crew of Two', desc: 'Clear an expedition with two or more credited crew.', metric: 'crewClears', need: 1, titleName: '' }),
  Object.freeze({ id: 'charter-runner', n: 'Charter Runner', desc: 'Clear a legendary raid charter.', metric: 'raids', need: 1, titleName: 'Charter Runner' }),
  Object.freeze({ id: 'boss-breaker', n: 'Boss Breaker', desc: 'Defeat an expedition boss leader.', metric: 'bosses', need: 1, titleName: '' }),
  Object.freeze({ id: 'clean-sweep', n: 'Clean Sweep', desc: 'Clear an expedition with no crew member falling.', metric: 'flawless', need: 1, titleName: '' }),
  Object.freeze({ id: 'dungeon-delver', n: 'Dungeon Delver', desc: 'Clear five expeditions.', metric: 'clears', need: 5, titleName: 'Dungeon Delver' }),
]);

export const COOP_MEDAL_METRICS = Object.freeze(['clears', 'crewClears', 'raids', 'bosses', 'flawless']);

export const COOP_MEDAL_RULE =
  'Clearing expeditions earns expedition medals: first clear, a two-trainer crew clear, a legendary raid charter clear, a boss leader KO, a clean sweep and five clears. Raid charters and the five-clear Delver medal grant titles.';

export const COOP_MEDAL_FEED = Object.freeze({
  unlocked(name) {
    return `Expedition medal earned: ${name}!`;
  },
});

export const COOP_S2_FEED = Object.freeze({
  raidStart(charter, site) {
    return `Raid charter: ${charter} at ${site}! Clear ${COOP_ROOMS.length} rooms and defeat the boss leader.`;
  },
  room(n, name, total) {
    return `Room ${n}/${total}: ${name}.`;
  },
  boss(name) {
    return `Boss wave! ${name} leads the final room!`;
  },
  bossDown(name) {
    return `${name} has fallen!`;
  },
  invite(name, theme) {
    return `${name} invited nearby trainers to the ${theme} expedition!`;
  },
  invited(by, theme, room, rooms) {
    return `${by} invited you to the ${theme} expedition (room ${room}/${rooms}) - head to the ring!`;
  },
  noSite() {
    return 'Stand at a hidden exploration site to start a raid charter or invite trainers.';
  },
});

const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const whole = v => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);

/** Pick the legendary raid charter for a site: the charter keyed to the site type, else a hash pick. */
export function raidCharter(site, seed = 0) {
  if (!site || typeof site !== 'object') return COOP_CHARTERS[0];
  const bySite = COOP_CHARTERS.find(c => c.site === site.type);
  if (bySite) return bySite;
  const id = Number.isFinite(site.id) ? site.id : 0;
  return COOP_CHARTERS[hash32(seed, 'raid-charter', id) % COOP_CHARTERS.length];
}

/** Sanitize a saved expedition-medal ledger: own keys only, known ids only, non-negative integer stats. */
export function coopMedalDefaults(saved) {
  const stats = {};
  for (const k of COOP_MEDAL_METRICS) stats[k] = 0;
  const out = { earned: {}, stats };
  if (!isPlain(saved)) return out;
  if (isPlain(saved.stats)) for (const k of COOP_MEDAL_METRICS) if (Object.hasOwn(saved.stats, k)) stats[k] = whole(saved.stats[k]);
  if (isPlain(saved.earned)) for (const m of COOP_MEDALS) if (Object.hasOwn(saved.earned, m.id) && (saved.earned[m.id] === 1 || saved.earned[m.id] === true)) out.earned[m.id] = 1;
  return out;
}

/** Read-only medal progress rows clamped to [0, need]. */
export function coopMedalProgress(ledger) {
  const stats = isPlain(ledger) && isPlain(ledger.stats) ? ledger.stats : {};
  const earned = isPlain(ledger) && isPlain(ledger.earned) ? ledger.earned : {};
  return COOP_MEDALS.map(m => {
    const have = Math.min(m.need, whole(stats[m.metric]));
    return { id: m.id, n: m.n, desc: m.desc, metric: m.metric, have, need: m.need, done: have >= m.need, earned: !!earned[m.id], titleName: m.titleName || '' };
  });
}

/** Record one cleared expedition in the ledger and return the newly earned medal definitions in list order. */
export function coopMedalRecord(ledger, ev) {
  if (!isPlain(ledger)) return [];
  if (!isPlain(ledger.stats)) ledger.stats = {};
  if (!isPlain(ledger.earned)) ledger.earned = {};
  for (const k of COOP_MEDAL_METRICS) ledger.stats[k] = whole(ledger.stats[k]);
  const e = isPlain(ev) ? ev : {};
  ledger.stats.clears += 1;
  if (whole(e.crew) >= 2) ledger.stats.crewClears += 1;
  if (e.raid) ledger.stats.raids += 1;
  if (e.boss) ledger.stats.bosses += 1;
  if (e.flawless) ledger.stats.flawless += 1;
  const newly = [];
  for (const m of COOP_MEDALS) {
    if (ledger.stats[m.metric] < m.need) continue;
    if (Object.hasOwn(ledger.earned, m.id) && ledger.earned[m.id]) continue;
    ledger.earned[m.id] = 1;
    newly.push(m);
  }
  return newly;
}

/** Serializable replay record of the coop actions logged so far (seed + mode + action log). */
export function coopReplay(seed, mode, log) {
  return { v: COOP_S2.replayV, seed, mode, log: Array.isArray(log) ? log.map(e => ({ ...e })) : [] };
}
