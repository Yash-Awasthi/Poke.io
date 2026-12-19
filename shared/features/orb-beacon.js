// shared/features/orb-beacon.js
// Shared feature: orb beacon.
//
// Publishes the nearest orbs around every living human as compact rows
// `[x, y, kind]`, merged into `snap.f['orb-beacon']` as `{ p: { [playerId]: rows } }`.
// The client feature reads these rows to paint warm pickup light pools and clear
// discs around orbs in night and dark biomes without touching render.js or
// reading authoritative world state on the client.
//
// Properties:
// - Read-only: reads world.players, world.orbs, world.orbsNear. Never mutates.
// - Deterministic: zero RNG draws, zero Date/DOM access. Output does not depend
//   on Map insertion order or on the orb grid bucket iteration order.
// - Bounded: at most HUMANS_MAX humans, NEAR_MAX orbs each, and the encoded
//   fragment is trimmed if it would exceed BUDGET_MAX UTF-8 bytes.

export const ID = 'orb-beacon';
export const RADIUS = 420;
export const NEAR_MAX = 8;
export const HUMANS_MAX = 4;
export const KIND_MAX = 12;
export const BUDGET_MAX = 2048;
export const DEFAULT_KIND = 'e';

// Squared search radius so the distance comparison avoids a square root per orb.
const RADIUS_SQ = RADIUS * RADIUS;

// Per-world debug/stats cache. WeakMap so worlds can be collected freely.
// `tick` discards the entry each world step so a world never pins stale stats.
const STATE = new WeakMap();

// ---------------------------------------------------------------------------
// Player predicates
// ---------------------------------------------------------------------------

export function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

export function livingHuman(p) {
  if (!isHuman(p)) return false;
  if (p.dead) return false;
  if (p.id == null) return false;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  return true;
}

function idNumber(id) {
  const n = Number(id);
  return Number.isFinite(n) ? n : 0;
}

export function compareHumans(a, b) {
  const d = idNumber(a.id) - idNumber(b.id);
  if (d !== 0) return d;
  const sa = String(a.id);
  const sb = String(b.id);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

export function distanceSq(ax, ay, bx, by) {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

// Sorts living humans by numeric id, then string id as a deterministic
// tiebreaker. Does not cap the list.
function sortedHumans(players) {
  const list = [];
  for (const p of players.values()) {
    if (livingHuman(p)) list.push(p);
  }
  list.sort(compareHumans);
  return list;
}

function capHumans(list) {
  if (list.length <= HUMANS_MAX) return list;
  return list.slice(0, HUMANS_MAX);
}

// ---------------------------------------------------------------------------
// Orb candidate handling
// ---------------------------------------------------------------------------

export function kindOf(o) {
  const raw = o && o.k ? o.k : DEFAULT_KIND;
  return String(raw).slice(0, KIND_MAX);
}

function candidateOf(o, p) {
  if (!o) return null;
  const ox = o.x;
  const oy = o.y;
  if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
  const d2 = distanceSq(ox, oy, p.x, p.y);
  if (!(d2 <= RADIUS_SQ)) return null;
  return {
    x: Math.round(ox),
    y: Math.round(oy),
    k: kindOf(o),
    d2,
    id: o.id | 0,
  };
}

export function compareCandidates(a, b) {
  if (a.d2 !== b.d2) return a.d2 - b.d2;
  if (a.id !== b.id) return a.id - b.id;
  if (a.x !== b.x) return a.x - b.x;
  if (a.y !== b.y) return a.y - b.y;
  return a.k < b.k ? -1 : a.k > b.k ? 1 : 0;
}

function rowOf(c) {
  return [c.x, c.y, c.k];
}

// Validates a published row: `[x, y, kind]` with finite coordinates and a
// bounded kind string. Returns a normalized copy, or null when malformed.
export function normalizeRow(row) {
  if (!Array.isArray(row) || row.length < 3) return null;
  const x = Number(row[0]);
  const y = Number(row[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const k = String(row[2] || DEFAULT_KIND).slice(0, KIND_MAX);
  return [Math.round(x), Math.round(y), k];
}

// True when a published row lies within `rad` px of (x, y), boundary inclusive.
export function rowInRange(row, x, y, rad = RADIUS) {
  if (!Array.isArray(row) || row.length < 2) return false;
  const rx = Number(row[0]);
  const ry = Number(row[1]);
  if (!Number.isFinite(rx) || !Number.isFinite(ry)) return false;
  return distanceSq(rx, ry, x, y) <= rad * rad;
}

// Yields candidate orbs for one player. Uses the authoritative coarse-grid
// lookup when available and falls back to a full scan of world.orbs.values()
// for fake worlds or worlds without the grid helper. Never throws on missing
// structures: yields nothing instead.
function* nearbyOrbs(world, p) {
  if (!world || typeof world !== 'object') return;
  if (typeof world.orbsNear !== 'function' || !world.orbs) {
    const orbs = world.orbs;
    if (!orbs || typeof orbs.values !== 'function') return;
    yield* orbs.values();
    return;
  }
  yield* world.orbsNear(p.x, p.y, RADIUS);
}

// Collects up to NEAR_MAX nearest orb rows for one living player, sorted by
// distance ascending, then orb id ascending, then rounded coordinates and kind
// as final deterministic tiebreakers.
export function collect(world, p) {
  if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return [];
  const cands = [];
  // Dedupe by orb object reference: a world is expected to yield each orb once,
  // but a custom orbsNear implementation could surface the same orb from two
  // grid buckets. Object identity works even when orb ids are missing.
  const seen = new Set();
  for (const o of nearbyOrbs(world, p)) {
    if (!o || seen.has(o)) continue;
    seen.add(o);
    const c = candidateOf(o, p);
    if (c) cands.push(c);
  }
  if (cands.length === 0) return [];
  cands.sort(compareCandidates);
  const n = Math.min(cands.length, NEAR_MAX);
  const rows = new Array(n);
  for (let i = 0; i < n; i++) rows[i] = rowOf(cands[i]);
  return rows;
}

// ---------------------------------------------------------------------------
// Encoding budget
// ---------------------------------------------------------------------------

export function utf8Length(text) {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) {
      n += 1;
    } else if (c < 0x800) {
      n += 2;
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        n += 4;
        i++;
      } else {
        n += 3;
      }
    } else {
      n += 3;
    }
  }
  return n;
}

export function beaconBytes(fragment) {
  const text = JSON.stringify(fragment);
  return text ? utf8Length(text) : 0;
}

// Encoded size of a fragment at the contract caps: HUMANS_MAX humans, NEAR_MAX
// orbs each, KIND_MAX-char kinds, 4-digit coordinates, 6-digit player ids.
export function worstCaseBytes() {
  const kind = 'k'.repeat(KIND_MAX);
  const out = {};
  for (let h = 0; h < HUMANS_MAX; h++) {
    const rows = [];
    for (let i = 0; i < NEAR_MAX; i++) rows.push([9999, 9999, kind]);
    out[String(999999 + h)] = rows;
  }
  return beaconBytes({ p: out });
}

export function budgetReport(fragment) {
  const bytes = beaconBytes(fragment);
  return {
    bytes,
    limit: BUDGET_MAX,
    ok: bytes <= BUDGET_MAX,
    remaining: BUDGET_MAX - bytes,
  };
}

// The worst-case shape (4 humans x 8 orbs x 12-char kind) is about 850 bytes,
// well under BUDGET_MAX. This trimmer is a hard guard in case a future change
// raises the caps or orb kinds grow: drop the furthest orb from the last
// human, then drop humans, until the encoded fragment fits.
function trimToBudget(out, order) {
  let total = beaconBytes({ p: out });
  while (total > BUDGET_MAX) {
    let trimmed = false;
    for (let i = order.length - 1; i >= 0; i--) {
      const rows = out[order[i]];
      if (rows && rows.length) {
        rows.pop();
        trimmed = true;
        break;
      }
    }
    if (!trimmed) {
      if (order.length === 0) break;
      const last = order.pop();
      delete out[last];
    }
    total = beaconBytes({ p: out });
  }
  return total;
}

// ---------------------------------------------------------------------------
// Per-world cache and hooks
// ---------------------------------------------------------------------------

function remember(world, total, published, bytes) {
  if (!world || typeof world !== 'object') return;
  STATE.set(world, {
    total,
    published,
    bytes,
    remaining: BUDGET_MAX - bytes,
    at: Number.isFinite(world.time) ? world.time : 0,
  });
}

export function cachedBeacon(world) {
  if (!world || typeof world !== 'object') return null;
  return STATE.get(world) || null;
}

// tick clears the per-world cache entry. It draws no RNG and mutates no world
// state; the snapshot is recomputed fresh from world.orbsNear on every call.
export function tick(world, dt) {
  void dt;
  if (world && typeof world === 'object') STATE.delete(world);
}

// Returns `{ p: { [playerId]: rows } }` for up to HUMANS_MAX living humans
// sorted by id. Non-living humans (dead, bot, npc, wild, invalid coords) are
// skipped. Returns an empty map when the world has no readable players.
export function snapshot(world) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return { p: {} };
  const all = sortedHumans(players);
  const humans = capHumans(all);
  const out = {};
  const order = [];
  for (const q of humans) {
    const key = String(q.id);
    if (Object.prototype.hasOwnProperty.call(out, key)) continue;
    out[key] = collect(world, q);
    order.push(key);
  }
  const bytes = trimToBudget(out, order);
  remember(world, all.length, order.length, bytes);
  return { p: out };
}

// Convenience lookup for one living human by id, reading the same rows that
// snapshot publishes for that player. Returns [] when the player is absent,
// not living, or the world is unreadable.
export function beaconFor(world, id) {
  const players = world && world.players;
  if (!players) return [];
  if (typeof players.get === 'function') {
    const p = players.get(id);
    return livingHuman(p) ? collect(world, p) : [];
  }
  if (typeof players.values === 'function') {
    for (const p of players.values()) {
      if (livingHuman(p) && String(p.id) === String(id)) return collect(world, p);
    }
  }
  return [];
}

export default { id: ID, on: true, tick, snapshot };
