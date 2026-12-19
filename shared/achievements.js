// Achievements, titles, region completion badges, activity milestones and cosmetics
// (user_requirement.md item 25 / BR-ACHIEVEMENTS and BR-ACHIEVEMENTS-S2).
// Pure module: no DOM, clocks or world RNG. The ledger is a sanitized browser-profile object
// `{ earned: { [achievementId]: 1 }, at: { [achievementId]: epochMs }, title: '<earned title id>',
//    cosmetic: '<unlocked cosmetic id>', regionAt: { [regionIndex]: epochMs } }`.
import { REGIONS } from './regions.js';
import { SITE_COUNT_PER_REGION } from './sites.js';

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
  // BR-ACHIEVEMENTS-S2: side-activity milestones (races and world events are wired now; fishing and contests
  // read the profile counters future activity slices bump with profile.bump('fish' | 'contests')).
  Object.freeze({ id: 'circuit-runner', n: 'Circuit Runner', desc: 'Finish a Town Circuit race.', metric: 'races', need: 1, title: false, titleName: '' }),
  Object.freeze({ id: 'circuit-ace', n: 'Circuit Ace', desc: 'Finish 10 Town Circuit races.', metric: 'races', need: 10, title: true, titleName: 'Circuit Ace' }),
  Object.freeze({ id: 'event-goer', n: 'Event Goer', desc: 'Be in a region during a world event.', metric: 'events', need: 1, title: false, titleName: '' }),
  Object.freeze({ id: 'event-chaser', n: 'Event Chaser', desc: 'Witness 10 world events.', metric: 'events', need: 10, title: true, titleName: 'Event Chaser' }),
  Object.freeze({ id: 'first-cast', n: 'First Cast', desc: 'Land a fishing catch.', metric: 'fish', need: 1, title: false, titleName: '' }),
  Object.freeze({ id: 'master-angler', n: 'Master Angler', desc: 'Land 20 fishing catches.', metric: 'fish', need: 20, title: true, titleName: 'Master Angler' }),
  Object.freeze({ id: 'stage-debut', n: 'Stage Debut', desc: 'Enter a Contest.', metric: 'contests', need: 1, title: false, titleName: '' }),
  Object.freeze({ id: 'ribbon-collector', n: 'Ribbon Collector', desc: 'Enter 5 Contests.', metric: 'contests', need: 5, title: true, titleName: 'Ribbon Collector' }),
  // BR-ACHIEVEMENTS-S2: per-region completion badges (all gyms, league, Trail Chapter, regional relic and both
  // regional exploration sites) are counted by regionProgress and tracked in this metric.
  Object.freeze({ id: 'regional-ace', n: 'Regional Ace', desc: 'Complete a region.', metric: 'regionBadges', need: 1, title: false, titleName: '' }),
  Object.freeze({ id: 'grand-tour', n: 'Grand Tour', desc: 'Complete 5 regions.', metric: 'regionBadges', need: 5, title: true, titleName: 'Grand Tour' }),
  Object.freeze({ id: 'world-tour', n: 'World Tour', desc: 'Complete all 25 regions.', metric: 'regionBadges', need: 25, title: true, titleName: 'World Tour' }),
]);

export const METRICS = Object.freeze([
  'badges',
  'champs',
  'trails',
  'relics',
  'sites',
  'catches',
  'shinies',
  'best',
  'kos',
  'wins',
  'raids',
  'games',
  'wanderWins',
  'campDecor',
  'regionBadges',
  'races',
  'events',
  'fish',
  'contests',
]);

export const TITLES = Object.freeze(ACHIEVEMENTS.filter(a => a.title).map(a => Object.freeze({ id: a.id, n: a.titleName, achievement: a.n })));

// Vanity flair unlocked by an achievement and worn on the Info card and Showcase. Cosmetic only.
export const COSMETICS = Object.freeze([
  Object.freeze({ id: 'ember-pin', n: 'Ember Pin', achievement: 'monster-slayer', desc: 'A warm pin for heavy hitters.' }),
  Object.freeze({ id: 'league-crown', n: 'League Crown', achievement: 'league-champion', desc: 'A crown for a regional league conqueror.' }),
  Object.freeze({ id: 'trail-compass', n: 'Trail Compass', achievement: 'trailblazer', desc: 'A compass that points to every finished chapter.' }),
  Object.freeze({ id: 'lore-lantern', n: 'Lore Lantern', achievement: 'keeper-of-lore', desc: 'A lantern lit by every regional relic.' }),
  Object.freeze({ id: 'camp-flag', n: 'Camp Flag', achievement: 'camp-host', desc: 'A flag for a fully decorated camp.' }),
  Object.freeze({ id: 'circuit-medal', n: 'Circuit Medal', achievement: 'circuit-ace', desc: 'A medal for a veteran Town Circuit runner.' }),
  Object.freeze({ id: 'storm-glass', n: 'Storm Glass', achievement: 'event-chaser', desc: 'A glass that clouds when rare events stir.' }),
  Object.freeze({ id: 'angler-crest', n: 'Angler Crest', achievement: 'master-angler', desc: 'A crest for a patient line and a steady catch.' }),
  Object.freeze({ id: 'ribbon-sash', n: 'Ribbon Sash', achievement: 'ribbon-collector', desc: 'A sash for a familiar face on the Contest stage.' }),
  Object.freeze({ id: 'grand-banner', n: 'Grand Banner', achievement: 'grand-tour', desc: 'A banner stitched from five completed regions.' }),
  Object.freeze({ id: 'world-wreath', n: 'World Wreath', achievement: 'world-tour', desc: 'A wreath for finishing every region in the world.' }),
]);

export const ACHIEVEMENT_RULE =
  'Unlock achievements by catching, battling, exploring regions, finishing Trail Chapters, uncovering relics, decorating your camp, racing Town Circuits, witnessing world events, fishing and entering Contests. Title achievements unlock a selectable LAN-visible title; some also unlock wearable flair. Complete every gym, league, Trail Chapter, relic and site in a region to earn its completion badge.';

export const ACHIEVEMENT_FEED = Object.freeze({
  unlocked(name) {
    return `Achievement unlocked: ${name}!`;
  },
  equipped(name) {
    return `Title equipped: ${name}.`;
  },
  flair(name) {
    return `Flair equipped: ${name}.`;
  },
  region(name) {
    return `Region completion badge earned: ${name}!`;
  },
});

const isPlain = v => !!v && typeof v === 'object' && !Array.isArray(v) && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);
const num = v => (Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0);
const stamp = v => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
const regionKey = key => /^(0|[1-9][0-9]*)$/.test(key);
const claimedTrail = q => isPlain(q) && q.claimed === 1;

/** Display info for a cosmetic id, or null when unknown. */
export function cosmeticFor(id) {
  if (typeof id !== 'string' || !id) return null;
  return COSMETICS.find(c => c.id === id) || null;
}

/** Sanitize a saved achievements ledger: only known ids from own keys are kept; timestamps and selections must be earned. */
export function achievementDefaults(saved) {
  const out = { earned: {}, at: {}, title: '', cosmetic: '', regionAt: {} };
  if (!isPlain(saved)) return out;
  const src = isPlain(saved.earned) ? saved.earned : {};
  for (const a of ACHIEVEMENTS) {
    if (Object.hasOwn(src, a.id) && (src[a.id] === 1 || src[a.id] === true)) out.earned[a.id] = 1;
  }
  const times = isPlain(saved.at) ? saved.at : {};
  for (const a of ACHIEVEMENTS) {
    if (!out.earned[a.id] || !Object.hasOwn(times, a.id)) continue;
    const t = stamp(times[a.id]);
    if (t !== null) out.at[a.id] = t;
  }
  const t = typeof saved.title === 'string' ? saved.title : '';
  if (t && out.earned[t]) {
    const row = ACHIEVEMENTS.find(a => a.id === t && a.title);
    if (row) out.title = t;
  }
  const c = typeof saved.cosmetic === 'string' ? saved.cosmetic : '';
  const cos = cosmeticFor(c);
  if (cos && out.earned[cos.achievement]) out.cosmetic = c;
  if (isPlain(saved.regionAt)) {
    for (const key of Object.keys(saved.regionAt)) {
      if (!regionKey(key)) continue;
      const r = Number(key);
      if (!Number.isInteger(r) || r < 0 || r >= REGIONS.length) continue;
      const at = stamp(saved.regionAt[key]);
      if (at !== null) out.regionAt[r] = at;
    }
  }
  return out;
}

/**
 * Per-region completion progress for all 25 regions. A region is complete when every gym badge is earned, the
 * league is conquered, its Trail Chapter is claimed, its regional relic is uncovered and both regional sites are
 * discovered. Reads profile ledgers plus mine()-like relics/sites; never mutates its inputs.
 */
export function regionProgress(profile, me) {
  const p = isPlain(profile) ? profile : {};
  const m = isPlain(me) ? me : {};
  const relicList = Array.isArray(m.relics) ? m.relics : Array.isArray(m.rs) ? m.rs : [];
  const siteList = Array.isArray(m.disc) ? m.disc : Array.isArray(m.ds) ? m.ds : [];
  const relics = new Set(relicList.filter(id => Number.isInteger(id)));
  const sites = new Set(siteList.filter(id => Number.isInteger(id)));
  return REGIONS.map((reg, region) => {
    const gyms = Array.isArray(reg.gyms) ? reg.gyms.length : 0;
    const got = isPlain(p.badges) && Object.hasOwn(p.badges, region) && Array.isArray(p.badges[region]) ? p.badges[region] : [];
    const unique = new Set(got.filter(n => Number.isInteger(n) && n >= 0 && n < gyms));
    const champs = isPlain(p.champs) && Object.hasOwn(p.champs, region) ? num(p.champs[region]) : 0;
    const trail = isPlain(p.questlines) && Object.hasOwn(p.questlines, region) ? claimedTrail(p.questlines[region]) : false;
    const relic = relics.has(region);
    const siteBase = region * SITE_COUNT_PER_REGION;
    let foundSites = 0;
    for (let j = 0; j < SITE_COUNT_PER_REGION; j++) if (sites.has(siteBase + j)) foundSites++;
    const badge = unique.size;
    return {
      region,
      n: reg.n,
      gyms: badge,
      gymNeed: gyms,
      champ: champs > 0 ? 1 : 0,
      trail: trail ? 1 : 0,
      relic: relic ? 1 : 0,
      sites: foundSites,
      siteNeed: SITE_COUNT_PER_REGION,
      complete: badge >= gyms && gyms > 0 && champs > 0 && trail && relic && foundSites >= SITE_COUNT_PER_REGION,
    };
  });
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
      if (claimedTrail(p.questlines[k])) trails++;
    }
  }
  if (isPlain(p.caught)) for (const k of Object.keys(p.caught)) catches += num(p.caught[k]);
  if (isPlain(p.shiny)) for (const k of Object.keys(p.shiny)) if (p.shiny[k]) shinies++;
  const relics = Array.isArray(m.relics) ? m.relics.length : Array.isArray(m.rs) ? m.rs.length : num(m.relics);
  const sites = Array.isArray(m.disc) ? m.disc.length : Array.isArray(m.ds) ? m.ds.length : num(m.disc);
  const campDecor = isPlain(m.camp) && Array.isArray(m.camp.decor) ? m.camp.decor.length : 0;
  const regionBadges = regionProgress(p, m).filter(r => r.complete).length;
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
    regionBadges,
    races: num(p.races),
    events: num(p.events),
    fish: num(p.fish),
    contests: num(p.contests),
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

function ensureLedger(ledger) {
  if (!isPlain(ledger.earned)) ledger.earned = {};
  if (!isPlain(ledger.at)) ledger.at = {};
  if (!isPlain(ledger.regionAt)) ledger.regionAt = {};
}

/** Mark newly completed achievements in the ledger with an optional timestamp, returning newly earned definitions in list order. */
export function achievementEarn(ledger, stats, now = 0) {
  if (!isPlain(ledger)) return [];
  ensureLedger(ledger);
  const at = stamp(now);
  const newly = [];
  for (const row of achievementProgress(stats)) {
    if (!row.done) continue;
    if (Object.hasOwn(ledger.earned, row.id) && ledger.earned[row.id]) continue;
    ledger.earned[row.id] = 1;
    if (at !== null) ledger.at[row.id] = at;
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

/** Record newly complete per-region badges in ledger.regionAt once each; returns the freshly stamped region rows. */
export function achievementRegions(ledger, regions, now = 0) {
  if (!isPlain(ledger) || !Array.isArray(regions)) return [];
  ensureLedger(ledger);
  const at = stamp(now);
  const fresh = [];
  for (const row of regions) {
    if (!row || row.complete !== true || !Number.isInteger(row.region) || row.region < 0 || row.region >= REGIONS.length) continue;
    if (Object.hasOwn(ledger.regionAt, row.region)) continue;
    ledger.regionAt[row.region] = at === null ? 0 : at;
    fresh.push({ ...row, at: ledger.regionAt[row.region] });
  }
  return fresh;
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

/** Canonical display name for a LAN-shareable title id or display name, or '' when unknown. */
export function achievementPublicTitle(value) {
  if (typeof value !== 'string') return '';
  const key = value.trim();
  if (!key) return '';
  const row = ACHIEVEMENTS.find(a => a.title && (a.id === key || a.titleName === key));
  return row ? row.titleName || row.n : '';
}

/** Equip an unlocked cosmetic flair, or clear it with '' / null. Returns true when accepted. */
export function achievementEquipCosmetic(ledger, id) {
  if (!isPlain(ledger)) return false;
  if (id === '' || id === null) {
    ledger.cosmetic = '';
    return true;
  }
  if (typeof id !== 'string') return false;
  const c = cosmeticFor(id);
  if (!c) return false;
  if (!isPlain(ledger.earned) || !Object.hasOwn(ledger.earned, c.achievement) || !ledger.earned[c.achievement]) return false;
  ledger.cosmetic = id;
  return true;
}

/** Display info for the currently worn cosmetic, or null when none is worn/unlocked. */
export function achievementCosmetic(ledger) {
  if (!isPlain(ledger) || typeof ledger.cosmetic !== 'string' || !ledger.cosmetic) return null;
  const c = cosmeticFor(ledger.cosmetic);
  if (!c) return null;
  if (!isPlain(ledger.earned) || !Object.hasOwn(ledger.earned, c.achievement) || !ledger.earned[c.achievement]) return null;
  return { id: c.id, n: c.n, achievement: c.achievement };
}

/** Earned achievements in showcase order: newest recorded timestamp first, then ACHIEVEMENTS order. */
export function achievementShowcase(ledger) {
  const clean = achievementDefaults(ledger);
  return ACHIEVEMENTS.map((a, i) => ({ a, i }))
    .filter(({ a }) => !!clean.earned[a.id])
    .map(({ a, i }) => ({
      id: a.id,
      n: a.n,
      desc: a.desc,
      title: !!a.title,
      titleName: a.titleName || '',
      at: Object.hasOwn(clean.at, a.id) ? clean.at[a.id] : 0,
      i,
    }))
    .sort((x, y) => y.at - x.at || x.i - y.i)
    .map(({ i, ...row }) => row);
}
