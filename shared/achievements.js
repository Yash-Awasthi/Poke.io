// Achievements, titles and collection milestones (user_requirement.md item 25 / BR-ACHIEVEMENTS).
// Pure module: no DOM, clocks or world RNG. The ledger is a sanitized browser-profile object
// `{ earned: { [achievementId]: 1 }, title: '<earned title achievement id>' }`.

export const ACHIEVEMENTS = Object.freeze([
  Object.freeze({ id: 'collector', n: 'Collector', desc: 'Catch 10 Pokemon.', metric: 'catches', need: 10, title: false, titleName: '' }),
  Object.freeze({ id: 'shiny-spotter', n: 'Shiny Spotter', desc: 'Unlock a shiny Pokemon.', metric: 'shinies', need: 1, title: false, titleName: '' }),
  Object.freeze({ id: 'first-badge', n: 'First Badge', desc: 'Earn a gym badge in any region.', metric: 'badges', need: 1, title: false, titleName: '' }),
  Object.freeze({ id: 'monster-slayer', n: 'Monster Slayer', desc: 'Knock out 50 Pokemon.', metric: 'kos', need: 50, title: true, titleName: 'Monster Slayer' }),
  Object.freeze({ id: 'league-champion', n: 'League Champion', desc: 'Conquer a regional league.', metric: 'champs', need: 1, title: true, titleName: 'League Champion' }),
  Object.freeze({ id: 'trailblazer', n: 'Trailblazer', desc: 'Finish a regional Trail Chapter.', metric: 'trails', need: 1, title: true, titleName: 'Trailblazer' }),
  Object.freeze({ id: 'relic-scout', n: 'Relic Scout', desc: 'Uncover 5 regional relics.', metric: 'relics', need: 5, title: false, titleName: '' }),
  Object.freeze({ id: 'keeper-of-lore', n: 'Keeper of Lore', desc: 'Uncover all 25 regional relics.', metric: 'relics', need: 25, title: true, titleName: 'Keeper of Lore' }),
  Object.freeze({ id: 'site-seer', n: 'Site Seer', desc: 'Discover 5 hidden exploration sites.', metric: 'sites', need: 5, title: true, titleName: 'Pathfinder' }),
  Object.freeze({ id: 'camp-host', n: 'Camp Host', desc: 'Place all four decorations at your camp.', metric: 'campDecor', need: 4, title: true, titleName: 'Camp Host' }),
  Object.freeze({ id: 'wanderers-rival', n: "Wanderer's Rival", desc: 'Defeat a travelling trainer.', metric: 'wanderWins', need: 1, title: true, titleName: "Wanderer's Rival" }),
  Object.freeze({ id: 'high-flier', n: 'High Flier', desc: 'Reach level 50.', metric: 'best', need: 50, title: true, titleName: 'High Flier' }),
]);

export const METRICS = Object.freeze(['badges', 'champs', 'trails', 'relics', 'sites', 'catches', 'shinies', 'best', 'kos', 'wins', 'raids', 'games', 'wanderWins', 'campDecor']);

export const TITLES = Object.freeze(ACHIEVEMENTS.filter(a => a.title).map(a => Object.freeze({ id: a.id, n: a.titleName, achievement: a.n })));

export const ACHIEVEMENT_RULE =
  'Unlock achievements by catching, battling, exploring regions, finishing Trail Chapters, uncovering relics and decorating your camp. Title achievements unlock a selectable title that shows on your Info card and Journey.';

export const ACHIEVEMENT_FEED = Object.freeze({
  unlocked(name) {
    return `Achievement unlocked: ${name}!`;
  },
  equipped(name) {
    return `Title equipped: ${name}.`;
  },
});

const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const num = v => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);

/** Sanitize a saved achievements ledger: only known ids from own keys are kept; title must be earned and title-granting. */
export function achievementDefaults(saved) {
  const out = { earned: {}, title: '' };
  if (!isPlain(saved)) return out;
  const src = isPlain(saved.earned) ? saved.earned : {};
  for (const a of ACHIEVEMENTS) {
    if (Object.hasOwn(src, a.id) && (src[a.id] === 1 || src[a.id] === true)) out.earned[a.id] = 1;
  }
  const t = typeof saved.title === 'string' ? saved.title : '';
  if (t && out.earned[t]) {
    const row = ACHIEVEMENTS.find(a => a.id === t && a.title);
    if (row) out.title = t;
  }
  return out;
}

/** Build the metric totals from the profile ledger plus the local player's mine() snapshot. Pure and legacy-safe. */
export function achievementStats(profile, me) {
  const p = isPlain(profile) ? profile : {};
  const m = isPlain(me) ? me : {};
  let badges = 0,
    champs = 0,
    trails = 0,
    catches = 0,
    shinies = 0;
  if (isPlain(p.badges)) {
    for (const k of Object.keys(p.badges)) {
      const arr = p.badges[k];
      if (Array.isArray(arr)) badges += arr.length;
    }
  }
  if (isPlain(p.champs)) for (const k of Object.keys(p.champs)) champs += num(p.champs[k]);
  if (isPlain(p.questlines)) {
    for (const k of Object.keys(p.questlines)) {
      const q = p.questlines[k];
      if (isPlain(q) && q.claimed === 1) trails++;
    }
  }
  if (isPlain(p.caught)) for (const k of Object.keys(p.caught)) catches += num(p.caught[k]);
  if (isPlain(p.shiny)) for (const k of Object.keys(p.shiny)) if (p.shiny[k]) shinies++;
  const relics = Array.isArray(m.relics) ? m.relics.length : Array.isArray(m.rs) ? m.rs.length : num(m.relics);
  const sites = Array.isArray(m.disc) ? m.disc.length : Array.isArray(m.ds) ? m.ds.length : num(m.disc);
  const campDecor = isPlain(m.camp) && Array.isArray(m.camp.decor) ? m.camp.decor.length : 0;
  return {
    badges,
    champs,
    trails,
    relics,
    sites,
    catches,
    shinies,
    best: num(p.best),
    kos: num(p.kos),
    wins: num(p.wins),
    raids: num(p.raids),
    games: num(p.games),
    wanderWins: num(m.wanderWins),
    campDecor,
  };
}

/** Read-only progress rows for every achievement, clamped to [0, need]. */
export function achievementProgress(stats) {
  const s = isPlain(stats) ? stats : {};
  return ACHIEVEMENTS.map(a => {
    const raw = s[a.metric];
    const have = Math.min(a.need, Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0);
    return { id: a.id, n: a.n, desc: a.desc, metric: a.metric, have, need: a.need, done: have >= a.need, title: !!a.title, titleName: a.titleName || '' };
  });
}

/** Mark newly completed achievements in the ledger, returning the newly earned definitions in list order. */
export function achievementEarn(ledger, stats) {
  if (!isPlain(ledger)) return [];
  if (!isPlain(ledger.earned)) ledger.earned = {};
  const newly = [];
  for (const row of achievementProgress(stats)) {
    if (!row.done) continue;
    if (Object.hasOwn(ledger.earned, row.id) && ledger.earned[row.id]) continue;
    ledger.earned[row.id] = 1;
    const def = ACHIEVEMENTS.find(a => a.id === row.id);
    if (def) newly.push(def);
  }
  if (newly.length && !ledger.title) {
    const firstTitle = newly.find(a => a.title);
    if (firstTitle) ledger.title = firstTitle.id;
  } else if (newly.length) {
    const valid = ACHIEVEMENTS.find(a => a.id === ledger.title && a.title);
    if (!valid || !Object.hasOwn(ledger.earned, ledger.title) || !ledger.earned[ledger.title]) {
      const firstTitle = newly.find(a => a.title);
      if (firstTitle) ledger.title = firstTitle.id;
    }
  }
  return newly;
}

/** Equip an earned title achievement, or clear the title with '' / null. Returns true when the ledger changed. */
export function achievementEquip(ledger, id) {
  if (!isPlain(ledger)) return false;
  if (id === '' || id === null) {
    ledger.title = '';
    return true;
  }
  if (typeof id !== 'string') return false;
  const row = ACHIEVEMENTS.find(a => a.id === id && a.title);
  if (!row) return false;
  if (!isPlain(ledger.earned) || !Object.hasOwn(ledger.earned, id) || !ledger.earned[id]) return false;
  ledger.title = id;
  return true;
}

/** Display info for the currently equipped title, or null when none is equipped/valid. */
export function achievementTitle(ledger) {
  if (!isPlain(ledger) || typeof ledger.title !== 'string' || !ledger.title) return null;
  const row = ACHIEVEMENTS.find(a => a.id === ledger.title && a.title);
  if (!row) return null;
  if (!isPlain(ledger.earned) || !Object.hasOwn(ledger.earned, row.id) || !ledger.earned[row.id]) return null;
  return { id: row.id, n: row.titleName || row.n };
}
