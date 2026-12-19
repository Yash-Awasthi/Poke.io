// Server-validated restore of a returning trainer's discovery ledger.
// Restores discovered sites, regional relics and regional mystery steps from a
// client-supplied list after validating every id against the live world tables.
// Never pays discovery rewards again and never trusts client coordinates/seed.
import { RELIC, STORY } from '../story.js';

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
  restored: (discN, relicN, mystN) =>
    `Discovery ledger restored: ${discN} site(s), ${relicN} relic(s), ${mystN} mystery step(s).`,
  none: () => 'Nothing new to restore.',
  already: () => 'Discovery ledger already restored this session.',
});

// Region mapping matches shared/sites.js: two exploration sites per region.
const SITE_PER_REGION = 2;

// Per-world restore state, keyed by the world object. Never stored on the world.
const S = new WeakMap();

/** Build a fresh state record for a world. */
function blankState() {
  return { applied: new Set() };
}

/** Return the per-world state, creating it lazily when the world is an object. */
function stateOf(world) {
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
function clampInt(v, lo, hi) {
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
function clampStep(v) {
  if (!Number.isInteger(v) || v <= 0) return 0;
  return v > KEEP.mystMax ? KEEP.mystMax : v;
}

/** Region index for a site id; returns -1 when the id is outside the table. */
function regionOfSite(id) {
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

/**
 * A trainer may restore only while alive, human, in a non-BR world that is not
 * over, and only when the player object is the one registered in world.players.
 */
export function ready(world, p) {
  if (!world || typeof world !== 'object' || !p) return false;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return false;
  if (players.get(p.id) !== p) return false;
  if (p.dead || p.wild || p.npc || p.bot) return false;
  if (world.over) return false;
  if (world.mode === 'br') return false;
  return true;
}

/** Push a personal text cue to the world fx queue when it exists. */
function say(world, me, text) {
  if (!Array.isArray(world?.fx)) return;
  const id = me?.id ?? 0;
  world.fx.push({ k: 'txt', id, s: text });
}

/**
 * Union validated ids into me[key] without disturbing existing entries or
 * order. Returns the number of newly added ids. Only writes the array field.
 */
function applyIds(me, key, incoming) {
  const cur = me[key];
  const had = Array.isArray(cur);
  const list = had ? cur.filter(Number.isInteger) : [];
  const have = new Set(list);
  let added = 0;
  for (const id of incoming) {
    if (have.has(id)) continue;
    have.add(id);
    list.push(id);
    added++;
  }
  if (!had || added > 0 || list.length !== cur.length) me[key] = list;
  return added;
}

/**
 * Merge mystery steps element-wise with max, preserving existing progress.
 * Returns the number of entries that increased.
 */
function applyMyst(me, mystIn) {
  const cur = me.myst;
  if (!Array.isArray(cur) || cur.length !== KEEP.mystLen) {
    me.myst = cleanMyst(cur);
  }
  let added = 0;
  for (let i = 0; i < KEEP.mystLen; i++) {
    const prev = me.myst[i];
    const old = clampStep(prev | 0);
    const want = clampStep(mystIn[i] | 0);
    const v = Math.max(old, want);
    if (v !== old) {
      me.myst[i] = v;
      added++;
    } else if (prev !== v) {
      me.myst[i] = v;
    }
  }
  return added;
}

/**
 * Advance any step-2 mystery to the final step when a site in that region is
 * already discovered, matching stepMysteries so it will not pay again.
 */
function settleMysteries(me) {
  if (!Array.isArray(me.disc) || !me.disc.length) return 0;
  if (!Array.isArray(me.myst) || me.myst.length !== KEEP.mystLen) return 0;
  const regions = new Set();
  for (const id of me.disc) {
    const r = regionOfSite(id);
    if (r >= 0) regions.add(r);
  }
  let promoted = 0;
  for (const r of regions) {
    if (me.myst[r] === 2) {
      me.myst[r] = KEEP.mystMax;
      promoted++;
    }
  }
  return promoted;
}

/**
 * Merge a validated ledger into a player record. Writes only the disc, relics
 * and myst fields and returns how many items were newly restored.
 */
export function mergeLedger(me, ledger) {
  const disc = Array.isArray(ledger?.disc) ? ledger.disc : [];
  const relics = Array.isArray(ledger?.relics) ? ledger.relics : [];
  const myst = cleanMyst(ledger?.myst);
  const newDisc = applyIds(me, 'disc', disc);
  const newRelic = applyIds(me, 'relics', relics);
  const newMyst = applyMyst(me, myst);
  settleMysteries(me);
  return { disc: newDisc, relic: newRelic, myst: newMyst };
}

/** Count integer entries in an array, clamped to [0, max]. */
function countIds(list, max) {
  if (!Array.isArray(list)) return 0;
  let n = 0;
  for (const v of list) {
    if (Number.isInteger(v)) n++;
  }
  return clampInt(n, 0, max);
}

/** Count positive mystery-step entries, clamped to [0, KEEP.mystLen]. */
function countMyst(list) {
  if (!Array.isArray(list)) return 0;
  let n = 0;
  for (const v of list) {
    if (Number.isFinite(v) && v > 0) n++;
  }
  return clampInt(n, 0, KEEP.mystLen);
}

/** Build the compact snapshot row for one human player. */
function rowFor(p, appliedSet) {
  const pid = p.id | 0;
  const flag = appliedSet && appliedSet.has(p.id) ? 1 : 0;
  return [
    pid,
    flag,
    countIds(p.disc, KEEP.maxDisc),
    countIds(p.relics, KEEP.maxRelic),
    countMyst(p.myst),
  ];
}

/**
 * Handle a `{ f: 'discovery-keep', op: 'restore', disc, relics, myst }` message.
 * Only server-known site/relic ids are accepted; client coordinates and seed
 * fields are ignored entirely.
 */
export function input(world, p, msg) {
  if (!world || typeof world !== 'object') return;
  if (!msg || typeof msg !== 'object' || msg.op !== 'restore') return;
  const me = findPlayer(world, p);
  if (!ready(world, me)) {
    if (me) say(world, me, MSG.bad());
    return;
  }
  const st = stateOf(world);
  if (st.applied.has(me.id)) {
    say(world, me, MSG.already());
    return;
  }

  const ledger = parseLedger(world, msg);
  const gained = mergeLedger(me, ledger);

  // Mark after the first well-formed restore, even when nothing was new, so
  // repeated sends are answered with the already-restored message.
  st.applied.add(me.id);

  const total = gained.disc + gained.relic + gained.myst;
  if (total > 0) say(world, me, MSG.restored(gained.disc, gained.relic, gained.myst));
  else say(world, me, MSG.none());
}

/**
 * World-level fragment merged at snap.f['discovery-keep']. Reports the world
 * seed and compact per-player restored counts, sorted by player id and capped.
 * Never mutates players and never relies on the p argument.
 */
export function snapshot(world) {
  const sd = Number.isFinite(world?.seed) ? world.seed >>> 0 : 0;
  const st = world && typeof world === 'object' ? S.get(world) : null;
  const appliedSet = st?.applied || null;
  const rows = [];
  const players = world?.players;
  if (players && typeof players.values === 'function') {
    for (const p of players.values()) {
      if (!p || typeof p !== 'object') continue;
      if (p.wild || p.npc || p.bot) continue;
      rows.push(rowFor(p, appliedSet));
    }
  }
  rows.sort((a, b) => a[0] - b[0]);
  if (rows.length > KEEP.rowCap) rows.length = KEEP.rowCap;
  return { sd, r: rows };
}

export default { id: 'discovery-keep', on: true, init, input, snapshot };
