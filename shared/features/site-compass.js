// Site compass feature: nearest undiscovered exploration site for every living human.
// - Snapshot rows are [playerId, siteId, dx, dy, dist, typeIndex], capped at ROW_CAP players,
//   derived from world.sites minus the player's discovered ids (p.disc).
// - { f: 'site-compass', op: 'ping' } narrates the nearest undiscovered site's 8-way compass
//   direction, distance in paces and site name in a personal txt line, on a 3 s per-player cooldown.
// - When every site is discovered the player's row is omitted and ping answers MSG.none().
// - Zero RNG, zero Date, no DOM, no writes to players or world rows: only per-world WeakMap state
//   (ping cooldowns) and world.fx text-only pushes.
// - Client card 43-2b draws the HUD compass arrow and panel row from snap.f['site-compass'].

const C = new WeakMap();

export const TYPES = Object.freeze(['cave', 'ruin', 'underwater', 'island']);
export const NAMES = Object.freeze({
  cave: 'Hidden Cave',
  ruin: 'Ancient Ruin',
  underwater: 'Underwater Grotto',
  island: 'Secret Island',
});
export const DIRS = Object.freeze([
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
  'north',
  'north-east',
]);
export const PING_CD = 3;
export const ROW_CAP = 8;
export const PACE = 4;
const FALLBACK_NAME = 'Hidden Site';

export const MSG = Object.freeze({
  none: () => 'All hidden sites discovered.',
  cool: (sec) => `Compass recalibrating (${sec}s).`,
  ping: (dir, paces, name) => `Nearest ${name}: ${dir}, ${paces} paces.`,
  bad: () => 'The site compass cannot read right now.',
});

// --- small guards -----------------------------------------------------------

function isObj(v) {
  return (typeof v === 'object' && v !== null) || typeof v === 'function';
}

export function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

export function alive(world, p) {
  return (
    isHuman(p) &&
    !p.dead &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y) &&
    p.id != null
  );
}

// Resolve the authoritative player row when possible; fall back to the passed object.
export function actor(world, p) {
  if (
    p &&
    p.id != null &&
    isObj(world) &&
    world.players &&
    typeof world.players.get === 'function'
  ) {
    const live = world.players.get(p.id);
    if (live) return live;
  }
  return p;
}

function fxLike(world) {
  return isObj(world) && Array.isArray(world.fx) && typeof world.fx.push === 'function';
}

function pushTxt(world, id, s) {
  world.fx.push({ k: 'txt', id, s });
}

function timeOf(world) {
  return isObj(world) && Number.isFinite(world.time) ? world.time : 0;
}

function isBusy(world, me) {
  return !!world.over || world.mode === 'br' || !!me.duel || !!me.race;
}

// --- per-world state --------------------------------------------------------

function stateOf(world) {
  if (!isObj(world)) return null;
  let st = C.get(world);
  if (!st) {
    st = { cd: new Map() };
    C.set(world, st);
  }
  return st;
}

// Read-only lookup: never creates state for a world that has not pinged yet.
function readState(world) {
  if (!isObj(world)) return null;
  return C.get(world) || null;
}

function coolingLeft(now, last) {
  return Math.ceil((PING_CD - (now - last)) * 10) / 10;
}

function isCooling(last, now) {
  return last != null && now - last < PING_CD;
}

function cooldownLine(st, pid, now) {
  const last = st && st.cd ? st.cd.get(pid) : undefined;
  if (!isCooling(last, now)) return null;
  return MSG.cool(coolingLeft(now, last));
}

function armCooldown(st, pid, now) {
  if (st && st.cd) st.cd.set(pid, now);
}

// --- site geometry ----------------------------------------------------------

function siteList(world) {
  return isObj(world) && Array.isArray(world.sites) ? world.sites : [];
}

function haveSet(p) {
  return new Set(Array.isArray(p && p.disc) ? p.disc : []);
}

function siteUsable(row, have) {
  return (
    isObj(row) &&
    Number.isFinite(row.x) &&
    Number.isFinite(row.y) &&
    !have.has(row.id)
  );
}

/**
 * Nearest site whose id is not in p.disc. Ties keep the first site in world.sites order.
 * Returns { site, dx, dy, dist } or null when no undiscovered site remains.
 *
 * @param {object} world authoritative world
 * @param {object} p player row with finite x/y and optional disc array
 * @returns {{ site: object, dx: number, dy: number, dist: number } | null}
 */
export function nearest(world, p) {
  if (!isObj(p) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const have = haveSet(p);
  const sites = siteList(world);
  let best = null;
  let bestDist = Infinity;
  for (let i = 0; i < sites.length; i++) {
    const row = sites[i];
    if (!siteUsable(row, have)) continue;
    const d = Math.hypot(row.x - p.x, row.y - p.y);
    if (d < bestDist) {
      bestDist = d;
      best = row;
    }
  }
  if (!best) return null;
  const dx = Math.round(best.x - p.x);
  const dy = Math.round(best.y - p.y);
  return { site: best, dx, dy, dist: bestDist };
}

/**
 * 8-way compass direction for a screen-space delta (+x east, +y south).
 * Rounded to the nearest octant; zero delta answers 'here'.
 *
 * @param {number} dx
 * @param {number} dy
 * @returns {string}
 */
export function dirOf(dx, dy) {
  if (dx === 0 && dy === 0) return 'here';
  const ang = Math.atan2(dy, dx);
  const k = Math.round(ang / (Math.PI / 4));
  const i = ((k % 8) + 8) % 8;
  return DIRS[i];
}

export function typeIdx(type) {
  const i = TYPES.indexOf(type);
  return i >= 0 ? i : 0;
}

function siteName(site) {
  return (site && NAMES[site.type]) || FALLBACK_NAME;
}

function paceCount(dist) {
  return Math.max(1, Math.round(dist / PACE));
}

// --- snapshot helpers -------------------------------------------------------

function playersOf(world) {
  const pl = isObj(world) ? world.players : null;
  if (!pl) return [];
  const out = [];
  if (typeof pl.values === 'function') {
    for (const p of pl.values()) {
      if (alive(world, p)) out.push(p);
    }
  } else if (Array.isArray(pl)) {
    for (const p of pl) {
      if (alive(world, p)) out.push(p);
    }
  }
  out.sort((a, b) => Number(a.id) - Number(b.id));
  return out;
}

function rowOf(p, near) {
  return [
    p.id,
    near.site.id | 0,
    near.dx | 0,
    near.dy | 0,
    Math.round(near.dist) | 0,
    typeIdx(near.site.type),
  ];
}

// --- input hook -------------------------------------------------------------

/**
 * Handle a routed feature message. Only { op: 'ping' } acts; other ops are silent.
 * Non-living actors and busy states answer with MSG.bad() when an fx sink exists.
 * A successful ping arms the player cooldown and pushes one personal txt line.
 *
 * @param {object} world authoritative world
 * @param {object} p player row (or actor-shaped object)
 * @param {{ op?: string }} msg routed input message
 * @returns {void}
 */
export function input(world, p, msg) {
  if (!isObj(world)) return;
  if (!msg || typeof msg !== 'object' || msg.op !== 'ping') return;
  const me = actor(world, p);
  if (!fxLike(world)) return;
  if (!alive(world, me)) {
    if (me && me.id != null) pushTxt(world, me.id, MSG.bad());
    return;
  }
  const st = stateOf(world);
  if (!st) return;

  if (isBusy(world, me)) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }

  const now = timeOf(world);
  const cooling = cooldownLine(st, me.id, now);
  if (cooling) {
    pushTxt(world, me.id, cooling);
    return;
  }

  armCooldown(st, me.id, now);
  const near = nearest(world, me);
  if (!near) {
    pushTxt(world, me.id, MSG.none());
    return;
  }
  pushTxt(
    world,
    me.id,
    MSG.ping(
      dirOf(near.dx, near.dy),
      paceCount(near.dist),
      siteName(near.site),
    ),
  );
}

// --- init and tick hooks ----------------------------------------------------

/**
 * Ensure per-world state exists. No player, world row or RNG is touched.
 *
 * @param {object} world authoritative world
 * @returns {void}
 */
export function init(world) {
  stateOf(world);
}

function playersLike(world) {
  const pl = isObj(world) ? world.players : null;
  if (!pl || typeof pl.has !== 'function') return null;
  return pl;
}

function pruneCooldowns(st, players) {
  if (!st || !st.cd || !players) return;
  for (const pid of st.cd.keys()) {
    if (!players.has(pid)) st.cd.delete(pid);
  }
}

/**
 * Prune cooldown rows for departed players. dt is unused; cooldown reads world.time.
 *
 * @param {object} world authoritative world
 * @param {number} dt unused step delta
 * @returns {void}
 */
export function tick(world, dt) {
  void dt;
  if (!isObj(world)) return;
  const st = readState(world);
  if (!st) return;
  const players = playersLike(world);
  if (players) pruneCooldowns(st, players);
}

// --- snapshot hook ----------------------------------------------------------

/**
 * Snapshot fragment merged at snap.f['site-compass'].
 * Rows are [playerId, siteId, dx, dy, dist, typeIndex] for living humans sorted by id,
 * capped at ROW_CAP; players with every site discovered are omitted.
 *
 * @param {object} world authoritative world
 * @returns {{ n: number[][] }}
 */
export function snapshot(world) {
  const empty = { n: [] };
  if (!isObj(world)) return empty;
  const humans = playersOf(world);
  if (!humans.length) return empty;

  const rows = [];
  const limit = Math.min(humans.length, ROW_CAP);
  for (let i = 0; i < limit; i++) {
    const p = humans[i];
    const near = nearest(world, p);
    if (!near) continue;
    rows.push(rowOf(p, near));
  }
  return { n: rows };
}

// --- default export ---------------------------------------------------------

export default {
  id: 'site-compass',
  on: true,
  init,
  tick,
  input,
  snapshot,
};
