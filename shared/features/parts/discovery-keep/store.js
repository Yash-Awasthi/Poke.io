// Server-validated restore of a returning trainer's discovery ledger.
// Restores discovered sites, regional relics and regional mystery steps from a
// client-supplied list after validating every id against the live world tables.
// Never pays discovery rewards again and never trusts client coordinates/seed.
import { RELIC, STORY } from '../../../story.js';

// Frozen limits and table sizes. Row cap keeps the snapshot fragment compact.
export const KEEP = Object.freeze({
  maxDisc: 50,
  maxRelic: RELIC.count,
  mystLen: RELIC.count,
  mystMax: STORY.steps,
  rowCap: 16,
  nameMax: 20,
});

// Frozen player-facing status strings.
export const MSG = Object.freeze({
  bad: () => 'Not now.',
  restored: (discN, relicN, mystN) => `Discovery ledger restored: ${discN} site(s), ${relicN} relic(s), ${mystN} mystery step(s).`,
  none: () => 'Nothing new to restore.',
  already: () => 'Discovery ledger already restored this session.',
});

// Region mapping matches shared/sites.js: two exploration sites per region.
const SITE_PER_REGION = 2;

// Per-world restore state, keyed by the world object. Never stored on the world.
export const S = new WeakMap();

/** Build a fresh state record for a world. */
function blankState() {
  return { applied: new Set() };
}

/** Return the per-world state, creating it lazily when the world is an object. */
export function stateOf(world) {
  if (!world || typeof world !== 'object') return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

/** Reset the restore ledger for a world. Called once per world by the registry. */
export function init(world) {
  if (world && typeof world === 'object') S.set(world, blankState());
}

/** Clamp an integer into [lo, hi]. */
export function clampInt(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  const n = Math.trunc(v);
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

/** Extract the set of finite integer ids from a world table. */
function idSet(table) {
  const out = new Set();
  const rows = Array.isArray(table) ? table : [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const id = row.id;
    if (Number.isInteger(id)) out.add(id);
  }
  return out;
}

/** Set of authoritative site ids from world.sites; empty when unavailable. */
export function validSiteIds(world) {
  if (!world || typeof world !== 'object') return new Set();
  return idSet(world.sites);
}

/** Set of authoritative relic ids from world.relics; empty when unavailable. */
export function validRelicIds(world) {
  if (!world || typeof world !== 'object') return new Set();
  return idSet(world.relics);
}

/**
 * Filter a client id list down to known, deduped integer ids, capped at max.
 * Stops reading once the cap is reached and sorts ascending for determinism.
 */
export function cleanIds(list, validSet, max) {
  if (!Array.isArray(list)) return [];
  const cap = Number.isInteger(max) && max > 0 ? max : 0;
  if (!cap || !validSet || typeof validSet.has !== 'function') return [];
  const seen = new Set();
  const out = [];
  for (let i = 0; i < list.length && out.length < cap; i++) {
    const v = list[i];
    if (!Number.isInteger(v) || seen.has(v) || !validSet.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  out.sort((a, b) => a - b);
  return out;
}

/** Loosen or mask any external value to a non-negative mystery step value. */
export function clampStep(v) {
  if (!Number.isInteger(v) || v <= 0) return 0;
  return v > KEEP.mystMax ? KEEP.mystMax : v;
}

/** Region index for a site id; returns -1 when the id is outside the table. */
export function regionOfSite(id) {
  if (!Number.isInteger(id) || id < 0) return -1;
  const r = Math.floor(id / SITE_PER_REGION);
  return r >= 0 && r < KEEP.mystLen ? r : -1;
}

/**
 * Normalize a client mystery-step list into a fixed-length array of steps
 * clamped to [0, STORY.steps]; malformed or missing input yields all zeros.
 */
export function cleanMyst(list) {
  const out = Array.from({ length: KEEP.mystLen }, () => 0);
  if (!Array.isArray(list)) return out;
  for (let i = 0; i < KEEP.mystLen; i++) out[i] = clampStep(list[i]);
  return out;
}

/** Resolve the registered player instance for an input sender, or null. */
export function findPlayer(world, p) {
  if (!world || typeof world !== 'object') return null;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  const me = players.get(p?.id);
  return me && typeof me === 'object' ? me : null;
}

/**
 * Validate a raw restore message against the live world tables.
 * Returns only authoritative site/relic ids and normalized mystery steps;
 * any client coordinates, seed or extra fields are ignored.
 */
export function parseLedger(world, msg) {
  return {
    disc: cleanIds(msg?.disc, validSiteIds(world), KEEP.maxDisc),
    relics: cleanIds(msg?.relics, validRelicIds(world), KEEP.maxRelic),
    myst: cleanMyst(msg?.myst),
  };
}
