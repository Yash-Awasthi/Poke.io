// Region-specific trail questlines (user_requirement.md item 22 / BR-QUESTLINE and BR-QUESTLINE-S2).
// Each region has one chapter: the core three steps (visit two towns, discover a regional site, earn a badge or the
// league title) plus the two depth steps (uncover the regional relic, defeat a wandering trainer). A complete chapter
// pays one Rare Candy, an egg, an epilogue journal page and a share stamp. Hosted Shared Survey clears also record a
// per-region hosted goal in the same ledger.
// Pure module: no DOM, clocks or randomness; the ledger is a plain sanitized object saved in the browser profile.
import { REGIONS } from './regions.js';
import { SITE_COUNT_PER_REGION } from './sites.js';

export const QUESTLINE = Object.freeze({ steps: 3, towns: 2, sites: 1, badges: 1, reward: 'candy' });

// Depth slice constants: the full chapter has five steps; a claimed chapter writes one three-paragraph journal page.
export const QUESTLINE_S2 = Object.freeze({ steps: 5, relics: 1, trainers: 1, hosted: 1, story: 3, reward: 'candy' });

export const QUESTLINE_RULE =
  'Each region has a five-step Trail Chapter: visit 2 towns, discover 1 regional site, earn 1 badge or the league title, uncover the regional relic and defeat a wandering trainer. Finish it once for a Rare Candy, an egg, a journal page and a share stamp.';

// Four original epilogue lines; the theme is picked by hashing the region index, never by world RNG.
export const QUESTLINE_EPILOGUES = Object.freeze([
  (region, town) => `The lantern keepers of ${region} still tell of the trainer who walked every road from ${town} to the far gate.`,
  (region, town) => `In ${region}, the trail you walked beside ${town} is now marked on local maps as the Quiet Route.`,
  (region, town) => `Travellers leaving ${town} say ${region} feels a little smaller now that someone has seen all of it.`,
  (region, town) => `A plaque near ${town} records only the date and a line: ${region} was walked, not rushed.`,
]);

// Original long-form chapter story fragments, one pick per paragraph by hashing salt + region index (never world RNG).
export const QUESTLINE_STORY_OPEN = Object.freeze([
  region =>
    `Every road in ${region} starts the same way: one cautious step past a fence, then a second one before doubt can catch up. The first bend hides the rest of the journey, which is exactly how the old walkers liked it.`,
  region =>
    `Long before the trail maps were drawn, the people of ${region} marked their routes with lanterns, one for each bend the road refused to forget. Some of those lanterns still stand, and on quiet evenings they seem to lean toward the next town.`,
  region =>
    `Rain had washed the dust from the stones of ${region} on the morning the first walkers set out, as if the land had decided to look its best. The gate was open, the bread was warm, and nobody had yet counted how many miles lay ahead.`,
  region =>
    `There is an old habit in ${region}: whoever walks the whole width of it leaves a small mark somewhere, so the next traveller knows the way is open. Most marks are only a notch in a fence post, but the road remembers every one of them.`,
]);

export const QUESTLINE_STORY_TURN = Object.freeze([
  region =>
    `The middle of the journey through ${region} was the quiet part. Between the towns the path narrowed, crossed old bridges and passed shrines no one tended, and every mile asked for patience rather than speed.`,
  region =>
    `At the halfway house the keeper of ${region} poured tea and asked no questions. Walkers learn early that the road rewards attention: crumbs of bread for the birds, a steady pace on the hills, and a hand kept near the map.`,
  region =>
    `Somewhere past the second town of ${region} the weather changed its mind twice before noon. A cloak was borrowed, a hat was lost, and a story was traded with a shepherd who knew every shortcut in the region.`,
  region =>
    `The route doubled back through the market squares and orchard lanes of ${region}, and each stop added a small thing to remember: a bell, a painted sign, the smell of woodsmoke from a chimney shaped like a boot.`,
]);

export const QUESTLINE_STORY_CLOSE = Object.freeze([
  region => `At the far gate of ${region} the road simply ended, as roads do, and the walker stood a while before turning back. The region had not changed, but the way it was seen had.`,
  region =>
    `The last mile climbed a ridge where the whole of ${region} could be seen at once. Nothing was left to discover, only to revisit, and that felt like a different kind of discovery entirely.`,
  region =>
    `By the time the lanterns came on in ${region}, the walk was finished. The keeper of the gate wrote the walker's name in a ledger, blew on the ink and said the same words to every traveller: welcome back, for the first time.`,
  region =>
    `Back at the first fence, the walker finally understood what the quiet route meant. It was not the path that made ${region} worth walking; it was walking all of it that made the path worth keeping.`,
]);

// Badge glyphs and labels used by the world map badges line and the Journey journal header.
export const QUESTLINE_BADGES = Object.freeze({
  trail: Object.freeze({ mark: '★', label: 'Trail core steps done' }),
  chapter: Object.freeze({ mark: '✦', label: 'Full chapter complete' }),
  journal: Object.freeze({ mark: '▣', label: 'Journal page written' }),
  hosted: Object.freeze({ mark: '◆', label: 'Hosted region goal' }),
});

// The Shared Survey clear feed prefix (shared/hosted.js HOSTED_FEED.surveyClear); a match records the hosted region goal.
export const QUESTLINE_HOSTED_CLEAR = 'Shared survey cleared near ';

export const QUESTLINE_FEED = Object.freeze({
  step(regionName, label, have, need) {
    return `${regionName} Trail: ${label} ${Math.min(have, need)}/${need}`;
  },
  done(regionName, epilogue) {
    const tail = epilogue ? ` ${epilogue}` : '';
    return `Trail complete in ${regionName}!${tail}`;
  },
  journal(regionName) {
    return `Journal page added: ${regionName} Trail.`;
  },
  hosted(regionName) {
    return `Hosted region goal complete: Shared Survey cleared in ${regionName}!`;
  },
});

/** FNV-1a 32-bit hash over string parts joined by '|'. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

const validRegion = r => Number.isInteger(r) && r >= 0 && r < REGIONS.length;
const isPlainObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/**
 * @typedef {{ towns: string[], sites: number, claimed: number, relic?: number, trainer?: number, hosted?: number }} QuestlineEntry
 */

function cleanTowns(list, cap) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const t of list) {
    if (typeof t !== 'string') continue;
    const s = t.trim();
    if (!s || s.length > 64 || out.includes(s)) continue;
    out.push(s);
    if (out.length >= cap) break;
  }
  return out;
}

function cleanSites(value, region) {
  let count = 0;
  if (Array.isArray(value)) {
    for (const id of value) {
      if (Number.isInteger(id) && id >= 0 && Math.floor(id / SITE_COUNT_PER_REGION) === region) {
        count = 1;
        break;
      }
    }
  } else if (typeof value === 'number' && Number.isFinite(value)) {
    count = value > 0 ? 1 : 0;
  }
  return count;
}

const flagBit = v => (v === 1 || v === true ? 1 : 0);

/** Clean an entry in place: base keys always exist, depth flags exist only when set so legacy entries keep their shape. */
function normalizeEntry(e, region) {
  e.towns = cleanTowns(e.towns, QUESTLINE.towns);
  e.sites = cleanSites(e.sites, region);
  e.claimed = flagBit(e.claimed);
  for (const k of ['relic', 'trainer', 'hosted']) {
    if (own(e, k) && flagBit(e[k]) === 1) e[k] = 1;
    else delete e[k];
  }
  return e;
}

/** @returns {QuestlineEntry} */
function cleanEntry(raw, region) {
  const src = isPlainObject(raw) ? raw : {};
  /** @type {QuestlineEntry} */
  const e = { towns: [], sites: 0, claimed: 0 };
  e.towns = cleanTowns(own(src, 'towns') ? src.towns : null, QUESTLINE.towns);
  e.sites = cleanSites(own(src, 'sites') ? src.sites : 0, region);
  e.claimed = flagBit(own(src, 'claimed') ? src.claimed : 0);
  for (const k of ['relic', 'trainer', 'hosted']) {
    if (own(src, k) && flagBit(src[k]) === 1) e[k] = 1;
  }
  return normalizeEntry(e, region);
}

/** The core questline chapter for a region index, or null for an invalid region. */
export function questlineFor(region) {
  if (!validRegion(region)) return null;
  const name = REGIONS[region].n;
  const fn = QUESTLINE_EPILOGUES[hash32('questline', region) % QUESTLINE_EPILOGUES.length];
  const epilogue = fn(name, 'its town squares');
  return {
    region,
    title: `${name} Trail`,
    epilogue,
    steps: [
      Object.freeze({ k: 'town', need: QUESTLINE.towns, text: `Visit ${QUESTLINE.towns} towns in ${name}` }),
      Object.freeze({ k: 'site', need: QUESTLINE.sites, text: `Discover ${QUESTLINE.sites} regional site in ${name}` }),
      Object.freeze({ k: 'badge', need: QUESTLINE.badges, text: `Earn a badge or the league title in ${name}` }),
    ],
  };
}

/**
 * The full five-step chapter for a region index: core steps plus relic and trainer, the epilogue and the
 * three-paragraph long-form story picked by hash. Returns null for an invalid region.
 */
export function questlineChapter(region) {
  if (!validRegion(region)) return null;
  const base = questlineFor(region);
  const name = REGIONS[region].n;
  const pick = (salt, list) => list[hash32(salt, region) % list.length](name);
  const story = Object.freeze([pick('chapter-open', QUESTLINE_STORY_OPEN), pick('chapter-turn', QUESTLINE_STORY_TURN), pick('chapter-close', QUESTLINE_STORY_CLOSE)]);
  return Object.freeze({
    region,
    title: base.title,
    epilogue: base.epilogue,
    story,
    steps: Object.freeze([
      ...base.steps,
      Object.freeze({ k: 'relic', need: QUESTLINE_S2.relics, text: `Uncover the regional relic of ${name}` }),
      Object.freeze({ k: 'trainer', need: QUESTLINE_S2.trainers, text: `Defeat a wandering trainer in ${name}` }),
    ]),
  });
}

/** Sanitize a saved ledger into own integer region keys (0..24) with capped towns, sites, claimed and depth flags. */
export function questlineDefaults(saved) {
  /** @type {Record<number, QuestlineEntry>} */
  const out = {};
  if (!isPlainObject(saved)) return out;
  for (const key of Object.keys(saved)) {
    if (!/^(0|[1-9]\d*)$/.test(key)) continue;
    const region = Number(key);
    if (!validRegion(region)) continue;
    out[region] = cleanEntry(saved[key], region);
  }
  return out;
}

/** @returns {QuestlineEntry | null} */
function ensureEntry(state, region) {
  if (!isPlainObject(state)) return null;
  const cur = state[region];
  if (isPlainObject(cur)) return normalizeEntry(cur, region);
  /** @type {QuestlineEntry} */
  const entry = { towns: [], sites: 0, claimed: 0 };
  state[region] = entry;
  return entry;
}

/**
 * Record a town visit, site discovery, regional relic, wandering-trainer win or hosted goal for a region.
 * Towns cap at two unique names; sites, relics, trainers and hosted goals cap at one own-region entry each.
 */
export function questlineRecord(state, region, kind, value) {
  const denied = { added: false, region, kind, have: 0, need: 0 };
  if (!validRegion(region) || !isPlainObject(state)) return denied;
  if (kind === 'town') {
    if (typeof value !== 'string') return { ...denied, need: QUESTLINE.towns };
    const s = value.trim();
    if (!s || s.length > 64) return { ...denied, need: QUESTLINE.towns };
    const e = ensureEntry(state, region);
    if (e.towns.includes(s) || e.towns.length >= QUESTLINE.towns) return { added: false, region, kind, have: e.towns.length, need: QUESTLINE.towns };
    e.towns.push(s);
    return { added: true, region, kind, have: e.towns.length, need: QUESTLINE.towns };
  }
  if (kind === 'site') {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return { ...denied, need: QUESTLINE.sites };
    if (Math.floor(value / SITE_COUNT_PER_REGION) !== region) return { ...denied, need: QUESTLINE.sites };
    const e = ensureEntry(state, region);
    if (e.sites >= QUESTLINE.sites) return { added: false, region, kind, have: e.sites, need: QUESTLINE.sites };
    e.sites = 1;
    return { added: true, region, kind, have: e.sites, need: QUESTLINE.sites };
  }
  if (kind === 'relic') {
    if (value !== region) return { ...denied, need: QUESTLINE_S2.relics };
    const e = ensureEntry(state, region);
    if ((e.relic | 0) >= QUESTLINE_S2.relics) return { added: false, region, kind, have: 1, need: QUESTLINE_S2.relics };
    e.relic = 1;
    return { added: true, region, kind, have: 1, need: QUESTLINE_S2.relics };
  }
  if (kind === 'trainer') {
    let ok = value === true;
    if (typeof value === 'string') {
      const s = value.trim();
      ok = !!s && s.length <= 64;
    }
    if (!ok) return { ...denied, need: QUESTLINE_S2.trainers };
    const e = ensureEntry(state, region);
    if ((e.trainer | 0) >= QUESTLINE_S2.trainers) return { added: false, region, kind, have: 1, need: QUESTLINE_S2.trainers };
    e.trainer = 1;
    return { added: true, region, kind, have: 1, need: QUESTLINE_S2.trainers };
  }
  if (kind === 'hosted') {
    let ok = value === true || value === 1;
    if (typeof value === 'string') {
      const s = value.trim();
      ok = !!s && s.length <= 64;
    }
    if (!ok) return { ...denied, need: QUESTLINE_S2.hosted };
    const e = ensureEntry(state, region);
    if ((e.hosted | 0) >= QUESTLINE_S2.hosted) return { added: false, region, kind, have: 1, need: QUESTLINE_S2.hosted };
    e.hosted = 1;
    return { added: true, region, kind, have: 1, need: QUESTLINE_S2.hosted };
  }
  return denied;
}

/**
 * Read-only progress for a region given the player's badge list and champion count. With `deep: true` the chapter
 * includes the relic and trainer steps (five steps, complete requires all five); default calls stay the core three.
 */
export function questlineProgress(state, region, ctx = {}) {
  const row = questlineFor(region);
  if (!row) return null;
  const { badges = [], champs = 0, deep = false } = isPlainObject(ctx) ? ctx : {};
  const ledger = isPlainObject(state) ? state : {};
  const e = isPlainObject(ledger[region]) ? cleanEntry(ledger[region], region) : { towns: [], sites: 0, claimed: 0 };
  const badgeHave = (Array.isArray(badges) && badges.length > 0) || (typeof champs === 'number' && champs > 0) ? QUESTLINE.badges : 0;
  const raw = [
    { k: 'town', have: Math.min(e.towns.length, QUESTLINE.towns), need: QUESTLINE.towns },
    { k: 'site', have: Math.min(e.sites, QUESTLINE.sites), need: QUESTLINE.sites },
    { k: 'badge', have: badgeHave, need: QUESTLINE.badges },
  ];
  if (deep === true) {
    raw.push({ k: 'relic', have: e.relic === 1 ? 1 : 0, need: QUESTLINE_S2.relics });
    raw.push({ k: 'trainer', have: e.trainer === 1 ? 1 : 0, need: QUESTLINE_S2.trainers });
  }
  const steps = raw.map(s => ({ k: s.k, have: s.have, need: s.need, done: s.have >= s.need }));
  const done = steps.filter(s => s.done).length;
  const total = steps.length;
  const complete = done >= total;
  const coreDone = steps.slice(0, QUESTLINE.steps).filter(s => s.done).length;
  // Map and journal progress badges; named marks (not badges) so the core chapter helpers stay untouched.
  const marks = [];
  if (coreDone >= QUESTLINE.steps) marks.push('trail');
  if (deep === true && complete) marks.push('chapter');
  if (e.claimed === 1) marks.push('journal');
  if (e.hosted === 1) marks.push('hosted');
  return {
    region,
    title: row.title,
    steps,
    done,
    total,
    coreDone,
    complete,
    claimed: e.claimed === 1,
    hosted: e.hosted === 1,
    marks,
    epilogue: row.epilogue,
  };
}

/** Claim the one-time completion reward; returns true only on the first claim of a complete trail. */
export function questlineClaim(state, region, ctx = {}) {
  if (!validRegion(region) || !isPlainObject(state)) return false;
  const p = questlineProgress(state, region, ctx);
  if (!p || !p.complete || p.claimed) return false;
  const e = ensureEntry(state, region);
  if (!e || e.claimed === 1) return false;
  e.claimed = 1;
  return true;
}

/** Journal pages for every claimed region, in region order: epilogue, long-form story paragraphs and goal flags. */
export function questlineJournal(state) {
  const ledger = questlineDefaults(state);
  const pages = [];
  for (let region = 0; region < REGIONS.length; region++) {
    const e = ledger[region];
    if (!e || e.claimed !== 1) continue;
    const ch = questlineChapter(region);
    if (!ch) continue;
    pages.push(
      Object.freeze({
        page: pages.length + 1,
        region,
        title: ch.title,
        epilogue: ch.epilogue,
        story: ch.story,
        relic: e.relic === 1,
        trainer: e.trainer === 1,
        hosted: e.hosted === 1,
      }),
    );
  }
  return Object.freeze(pages);
}

/** Compact share-band stamp for claimed trails, or '' when nothing is claimed yet so fresh share pictures stay unchanged. */
export function questlineStamp(state) {
  const ledger = questlineDefaults(state);
  let claimed = 0,
    hosted = 0;
  for (let r = 0; r < REGIONS.length; r++) {
    const e = ledger[r];
    if (!e) continue;
    if (e.claimed === 1) claimed++;
    if (e.hosted === 1) hosted++;
  }
  if (!claimed) return '';
  return `Trails ${claimed}/${REGIONS.length}${hosted > 0 ? ` · ${hosted} hosted` : ''}`;
}

/** True when a feed line is the Shared Survey clear announcement, which credits the hosted region goal. */
export function questlineHostedClear(line) {
  return typeof line === 'string' && line.startsWith(QUESTLINE_HOSTED_CLEAR);
}
