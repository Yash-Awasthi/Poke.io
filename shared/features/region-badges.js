// Region completion badges (requirement 25 / BR-ACHIEVEMENTS-S2).
// One badge per region for a living human: discover every hidden site in the
// region (world.sites rows whose region matches, tracked through p.disc) and
// find that region's relic (world.relics row, tracked through p.relics).
// First completion sets bit r in the player's 25-bit mask, posts a feed line
// and personal line, pays 2x level-chunk EXP and drops a rare-candy orb at
// the trainer's feet. Completing every region adds a second world notice.
// Pure derivation from world data and per-player progress; no RNG/clock/DOM.

import { REGIONS } from '../regions.js';

/** Number of regions tracked in the badge mask (5x5 grid). */
export const REGION_COUNT = 25;
/** Maximum number of player rows exposed in the snapshot. */
export const ROW_MAX = 8;
/** EXP multiplier applied to one level chunk when a region badge lands. */
export const EXP_MUL = 2;
/** Orb kind dropped at the trainer's feet on award. */
export const ORB = 'rare-candy';
/** Deterministic salt identifying this feature's feed/personal lines. */
export const SALT = 'region-badges';

/** Bit mask with all REGION_COUNT badge bits set. */
const FULL_MASK = (1 << REGION_COUNT) - 1;

/** Frozen player-facing strings. */
export const MSG = Object.freeze({
  badge: (who, region) => `${who} earned the ${region} Region Badge!`,
  txt: region => `${region} Region Badge earned! +2x EXP, Rare Candy dropped.`,
  all: who => `World notice: ${who} collected all 25 Region Badges!`,
  small: () => 'Region badges: complete every hidden site and find the relic.',
});

/** Per-world feature state, keyed by the live world object. */
const S = new WeakMap();

// Fresh state: byPid = last observed mask per player id; unlocked = region
// indices already awarded per player id (prevents repeat awards if a mask
// drops and later returns).
function blankState() {
  return {
    tables: null,
    byPid: new Map(),
    unlocked: new Map(),
  };
}

/** True when world can be a WeakMap key. */
function isObject(world) {
  return !!world && typeof world === 'object';
}

/**
 * Look up or lazily create the per-world state.
 * Non-object inputs receive a throwaway blank state so callers never throw.
 * @param {any} world
 */
function stateOf(world) {
  if (!isObject(world)) return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

/**
 * Registry init hook: start every world with a clean blank state.
 * @param {any} world
 */
export function init(world) {
  if (!isObject(world)) return;
  S.set(world, blankState());
}

/** Read world.sites defensively. */
function sitesOf(world) {
  return Array.isArray(world.sites) ? world.sites : [];
}

/** Read world.relics defensively. */
function relicsOf(world) {
  return Array.isArray(world.relics) ? world.relics : [];
}

/**
 * Collect the integer ids of all hidden sites belonging to region r.
 * Rows with a missing region coerce to region 0; null rows are skipped.
 * @param {Array<any>} sites
 * @param {number} r
 * @returns {Array<number>}
 */
function sitesForRegion(sites, r) {
  const ids = [];
  for (const s of sites) {
    if (!s) continue;
    if ((s.region | 0) !== r) continue;
    ids.push(s.id | 0);
  }
  return ids;
}

/**
 * Find the first relic row belonging to region r, or null.
 * @param {Array<any>} relics
 * @param {number} r
 * @returns {any | null}
 */
function relicForRegion(relics, r) {
  for (const x of relics) {
    if (!x) continue;
    if ((x.region | 0) === r) return x;
  }
  return null;
}

/**
 * Build one region table row from a region index, its site ids and relic.
 * Coordinates are kept only when finite; missing coordinates fall back to the
 * trainer's position at award time.
 * @param {number} r
 * @param {Array<number>} siteIds
 * @param {any | null} relic
 */
function tableRow(r, siteIds, relic) {
  const region = REGIONS[r];
  const name = String(region && region.n ? region.n : 'Region ' + r);
  const relicId = relic ? relic.id | 0 : null;
  const x = relic && Number.isFinite(relic.x) ? relic.x : null;
  const y = relic && Number.isFinite(relic.y) ? relic.y : null;
  return {
    r,
    name,
    sites: siteIds,
    relicId,
    x,
    y,
    total: siteIds.length + (relic ? 1 : 0),
  };
}

/**
 * Lazily build the per-world region table.
 * Regions with no hidden sites and no relic are skipped (total === 0).
 * An empty cached table is rebuilt so a world whose sites/relics arrive after
 * the first observation still gets tables once the data exists.
 * @param {any} world
 * @param {{ tables: Array<any> | null }} st
 * @returns {Array<any>}
 */
export function ensureTables(world, st) {
  if (Array.isArray(st.tables) && st.tables.length) return st.tables;
  const rows = [];
  const sites = sitesOf(world);
  const relics = relicsOf(world);
  for (let r = 0; r < REGION_COUNT; r++) {
    const siteIds = sitesForRegion(sites, r);
    const relic = relicForRegion(relics, r);
    const row = tableRow(r, siteIds, relic);
    if (row.total === 0) continue;
    rows.push(row);
  }
  st.tables = rows;
  return rows;
}

/**
 * Living human trainer filter used by ticks: excludes wilds, NPCs, bots,
 * dead players and duelists.
 * @param {any} p
 * @returns {boolean}
 */
function isHuman(p) {
  return !!(p && !p.wild && !p.npc && !p.bot && !p.dead && !p.duel);
}

/**
 * Living trainer filter used by the snapshot: excludes wilds, NPCs, bots
 * and dead players.
 * @param {any} p
 * @returns {boolean}
 */
function isListed(p) {
  return !!(p && !p.wild && !p.npc && !p.bot && !p.dead);
}

/** True when both coordinates are finite numbers. */
function finitePoint(p) {
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

/**
 * Build the discovered-site id set for a player without mutating p.disc.
 * @param {any} q
 * @returns {Set<any>}
 */
function discoveredSet(q) {
  return new Set(Array.isArray(q.disc) ? q.disc : []);
}

/**
 * Build the found-relic id set for a player without mutating p.relics.
 * @param {any} q
 * @returns {Set<any>}
 */
function foundSet(q) {
  return new Set(Array.isArray(q.relics) ? q.relics : []);
}

/**
 * Compute the 25-bit completion mask for a player from the region tables.
 * A region bit is set only when every site id in the region row is in q.disc
 * and the region's relic id (when present) is in q.relics.
 * @param {any} world
 * @param {{ tables: Array<any> }} st
 * @param {any} q
 * @returns {number}
 */
export function completedMask(world, st, q) {
  const disc = discoveredSet(q);
  const found = foundSet(q);
  let mask = 0;
  const tables = Array.isArray(st.tables) ? st.tables : [];
  for (const row of tables) {
    let have = 0;
    for (const id of row.sites) {
      if (disc.has(id)) have += 1;
    }
    if (row.relicId != null && found.has(row.relicId)) have += 1;
    if (row.total > 0 && have >= row.total) mask |= 1 << row.r;
  }
  return mask | 0;
}

/**
 * Count the set bits among bit positions 0..24 of a badge mask.
 * @param {number} mask
 * @returns {number}
 */
export function popcount25(mask) {
  let c = 0;
  for (let i = 0; i < REGION_COUNT; i++) c += (mask >>> i) & 1;
  return c;
}

/**
 * Push one fx event onto world.fx when the array exists.
 * @param {any} world
 * @param {any} ev
 */
function pushFx(world, ev) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push(ev);
}

/**
 * Award one region badge to trainer q:
 * - positioned feed line at the relic (or the trainer when no relic coords),
 * - personal txt line at the trainer,
 * - 2x level-chunk EXP through world.gain,
 * - one rare-candy orb 20px right and 6px below the trainer,
 * - optional all-regions world notice feed line at the trainer.
 * @param {any} world
 * @param {any} st
 * @param {any} q
 * @param {{ r: number, name: string, x: number | null, y: number | null }} row
 * @param {boolean} [announceAll]
 */
export function award(world, st, q, row, announceAll) {
  const who = q.name || 'Trainer';
  const px = Math.round(q.x);
  const py = Math.round(q.y);
  const fx = row.x != null ? Math.round(row.x) : px;
  const fy = row.y != null ? Math.round(row.y) : py;
  pushFx(world, {
    k: 'feed',
    s: MSG.badge(who, row.name),
    x: fx,
    y: fy,
  });
  pushFx(world, {
    k: 'txt',
    id: q.id,
    x: px,
    y: py,
    s: MSG.txt(row.name),
  });
  if (typeof world.gain === 'function' && typeof world.lvlChunk === 'function') {
    const chunk = world.lvlChunk(q);
    if (Number.isFinite(chunk)) world.gain(q, chunk * EXP_MUL);
  }
  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb(ORB, px + 20, py + 6);
  }
  if (announceAll) {
    pushFx(world, {
      k: 'feed',
      s: MSG.all(who),
      x: px,
      y: py,
    });
  }
}

/**
 * True when a player's newly gained mask bits include region bit r.
 * @param {number} gained
 * @param {number} r
 * @returns {boolean}
 */
function bitSet(gained, r) {
  return (gained & (1 << r)) !== 0;
}

/**
 * Collect the table rows newly completed by the gained bit set and record
 * them in the player's unlocked set. Rows already unlocked are skipped so
 * awards can never repeat for the same player id.
 * @param {any} st
 * @param {any} q
 * @param {number} gained
 * @param {Array<any>} tables
 * @returns {Array<any>}
 */
function collectFresh(st, q, gained, tables) {
  const fresh = [];
  let set = st.unlocked.get(q.id);
  for (const row of tables) {
    if (!bitSet(gained, row.r)) continue;
    if (!set) {
      set = new Set();
      st.unlocked.set(q.id, set);
    }
    if (set.has(row.r)) continue;
    set.add(row.r);
    fresh.push(row);
  }
  return fresh;
}

/**
 * Drop byPid and unlocked entries for player ids no longer in world.players.
 * Only runs when world.players behaves like a Map (has + values).
 * @param {any} world
 * @param {any} st
 */
function prune(world, st) {
  const players = world && world.players;
  if (!players || typeof players.has !== 'function' || typeof players.values !== 'function') return;
  for (const pid of st.byPid.keys()) {
    if (!players.has(pid)) st.byPid.delete(pid);
  }
  for (const pid of st.unlocked.keys()) {
    if (!players.has(pid)) st.unlocked.delete(pid);
  }
}

/**
 * Registry tick hook: watch every living human, award newly completed regions.
 * Pauses while the world is over or in battle-royale mode.
 * @param {any} world
 * @param {number} dt
 */
export function tick(world, dt) {
  if (!isObject(world)) return;
  if (world.over || world.mode === 'br') return;
  const st = stateOf(world);
  const tables = ensureTables(world, st);
  if (!tables.length) return;
  const players = world.players;
  if (!players || typeof players.values !== 'function') return;
  for (const q of players.values()) {
    if (!isHuman(q)) continue;
    if (!finitePoint(q)) continue;
    const mask = completedMask(world, st, q);
    const prev = st.byPid.get(q.id) | 0;
    if (mask === prev) continue;
    const gained = mask & ~prev;
    if (gained) {
      const fresh = collectFresh(st, q, gained, tables);
      const announceAll = mask === FULL_MASK && prev !== FULL_MASK;
      for (let i = 0; i < fresh.length; i++) {
        award(world, st, q, fresh[i], announceAll && i === 0);
      }
    }
    st.byPid.set(q.id, mask);
  }
  prune(world, st);
}

/**
 * Registry snapshot hook: expose each living human's badge mask and count as
 * compact [pid, mask, count] rows, capped at ROW_MAX, plus the region total.
 * @param {any} world
 * @param {any} [p]
 * @returns {{ p: Array<Array<number>>, n: number }}
 */
export function snapshot(world, p) {
  const rows = [];
  if (!isObject(world)) return { p: rows, n: REGION_COUNT };
  const st = stateOf(world);
  ensureTables(world, st);
  const players = world.players;
  if (!players || typeof players.values !== 'function') return { p: rows, n: REGION_COUNT };
  for (const q of players.values()) {
    if (rows.length >= ROW_MAX) break;
    if (!isListed(q)) continue;
    const mask = st.byPid.get(q.id) | 0;
    rows.push([q.id | 0, mask | 0, popcount25(mask)]);
  }
  return { p: rows, n: REGION_COUNT };
}

export default { id: 'region-badges', on: true, init, tick, snapshot };
