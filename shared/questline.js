// Region-specific trail questlines (user_requirement.md item 22 / BR-QUESTLINE).
// Each region has one three-step chapter: visit two towns, discover a regional site and earn a badge or league title.
// Pure module: no DOM, clocks or randomness; the ledger is a plain sanitized object saved in the browser profile.
import { REGIONS } from './regions.js';
import { SITE_COUNT_PER_REGION } from './sites.js';

export const QUESTLINE = Object.freeze({ steps: 3, towns: 2, sites: 1, badges: 1, reward: 'candy' });

export const QUESTLINE_RULE = 'Each region has a three-step trail: visit 2 towns, discover 1 regional site, and earn 1 badge or the league title. Finish it once for a Rare Candy.';

// Four original epilogue lines; the theme is picked by hashing the region index, never by world RNG.
export const QUESTLINE_EPILOGUES = Object.freeze([
  (region, town) => `The lantern keepers of ${region} still tell of the trainer who walked every road from ${town} to the far gate.`,
  (region, town) => `In ${region}, the trail you walked beside ${town} is now marked on local maps as the Quiet Route.`,
  (region, town) => `Travellers leaving ${town} say ${region} feels a little smaller now that someone has seen all of it.`,
  (region, town) => `A plaque near ${town} records only the date and a line: ${region} was walked, not rushed.`,
]);

export const QUESTLINE_FEED = Object.freeze({
  step(regionName, label, have, need) {
    return `${regionName} Trail: ${label} ${Math.min(have, need)}/${need}`;
  },
  done(regionName, epilogue) {
    const tail = epilogue ? ` ${epilogue}` : '';
    return `Trail complete in ${regionName}!${tail}`;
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

function cleanEntry(raw, region) {
  const src = isPlainObject(raw) ? raw : {};
  return {
    towns: cleanTowns(src.towns, QUESTLINE.towns),
    sites: cleanSites(src.sites, region),
    claimed: src.claimed === 1 || src.claimed === true ? 1 : 0,
  };
}

/** The questline chapter for a region index, or null for an invalid region. */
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

/** Sanitize a saved ledger into own integer region keys (0..24) with capped towns, sites and claimed bits. */
export function questlineDefaults(saved) {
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

function ensureEntry(state, region) {
  if (!isPlainObject(state)) return null;
  const cur = state[region];
  if (isPlainObject(cur)) {
    cur.towns = cleanTowns(cur.towns, QUESTLINE.towns);
    cur.sites = cleanSites(cur.sites, region);
    cur.claimed = cur.claimed === 1 || cur.claimed === true ? 1 : 0;
    return cur;
  }
  const entry = { towns: [], sites: 0, claimed: 0 };
  state[region] = entry;
  return entry;
}

/**
 * Record a town visit or site discovery for a region.
 * Towns cap at two unique names; sites cap at one own-region site id.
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
  return denied;
}

/** Read-only progress for a region given the player's badge list and champion count. */
export function questlineProgress(state, region, { badges = [], champs = 0 } = {}) {
  const row = questlineFor(region);
  if (!row) return null;
  const ledger = isPlainObject(state) ? state : {};
  const e = isPlainObject(ledger[region]) ? cleanEntry(ledger[region], region) : { towns: [], sites: 0, claimed: 0 };
  const badgeHave = (Array.isArray(badges) && badges.length > 0) || (typeof champs === 'number' && champs > 0) ? QUESTLINE.badges : 0;
  const raw = [
    { k: 'town', have: Math.min(e.towns.length, QUESTLINE.towns), need: QUESTLINE.towns },
    { k: 'site', have: Math.min(e.sites, QUESTLINE.sites), need: QUESTLINE.sites },
    { k: 'badge', have: badgeHave, need: QUESTLINE.badges },
  ];
  const steps = row.steps.map((s, i) => ({ k: s.k, have: raw[i].have, need: s.need, done: raw[i].have >= s.need }));
  const done = steps.filter(s => s.done).length;
  const complete = done >= QUESTLINE.steps;
  return {
    region,
    title: row.title,
    steps,
    done,
    total: QUESTLINE.steps,
    complete,
    claimed: e.claimed === 1,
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
