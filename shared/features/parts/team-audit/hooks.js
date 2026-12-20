import {
  AUDIT_CD,
  MSG,
  SNAP_MAX,
  SNAP_COV,
  SNAP_WEAK,
  SNAP_BYTES,
  auditOf,
} from './cover.js';

// ---------------------------------------------------------------------------
// Per-world state
// ---------------------------------------------------------------------------

// WeakMap so the feature never touches world.featureState and never leaks a
// world reference. Each entry holds only the cooldown ledger for that world.
const A = new WeakMap();

function stateOf(world) {
  let st = A.get(world);
  if (!st) {
    st = { cd: new Map() };
    A.set(world, st);
  }
  return st;
}

// ---------------------------------------------------------------------------
// Small read-only guards and value helpers
// ---------------------------------------------------------------------------

// A human trainer: not a bot, not a wild creature and not an NPC.
export function isHuman(p) {
  return !!p && !p.bot && !p.wild && !p.npc;
}

// A human who is alive and addressable by id.
export function livingHuman(p) {
  return isHuman(p) && !p.dead && p.id != null;
}

// Collect the player objects from world.players. Accepts the Map used by the
// host as well as any other iterable of players; missing data yields [].
function playersOf(world) {
  const players = world && world.players;
  if (!players) return [];
  if (typeof players.values === 'function') {
    try {
      return Array.from(players.values());
    } catch {
      return [];
    }
  }
  if (typeof players[Symbol.iterator] === 'function') {
    try {
      return Array.from(players);
    } catch {
      return [];
    }
  }
  return [];
}

// Resolve the acting player row. Prefer the live world row looked up by id so
// stale references cannot act on old state; fall back to the passed object so
// a synthetic smoke player still resolves cleanly.
export function actor(world, p) {
  if (!p || typeof p !== 'object') return null;
  const players = world && world.players;
  if (p.id != null && players && typeof players.get === 'function') {
    const hit = players.get(p.id);
    if (hit) return hit;
  }
  return p;
}

// World clock in seconds, defaulting to zero when absent or malformed.
function nowOf(world) {
  const t = world && world.time;
  return Number.isFinite(t) ? t : 0;
}

// ---------------------------------------------------------------------------
// Input handling
// ---------------------------------------------------------------------------

function say(world, pid, text) {
  world.fx.push({ k: 'txt', id: pid, s: text });
}

// True when the world or player cannot run an audit right now.
function blocked(world, me) {
  return !!(world.over || world.mode === 'br' || me.duel);
}

// Seconds left on the personal audit cooldown, or 0 when ready.
function cooldownLeft(st, pid, now) {
  if (!st.cd.has(pid)) return 0;
  const last = st.cd.get(pid);
  if (!Number.isFinite(last)) return 0;
  const left = AUDIT_CD - (now - last);
  if (left <= 0) return 0;
  return Math.min(AUDIT_CD, left);
}

// Handle `{ f: 'team-audit', op: 'audit' }` from a client. Unknown ops stay
// silent; ineligible senders are ignored without side effects.
export function input(world, p, msg) {
  if (!msg || msg.op !== 'audit') return;
  if (!world || typeof world !== 'object') return;
  const me = actor(world, p);
  if (!isHuman(me) || me.dead || me.id == null) return;
  if (!world.fx || typeof world.fx.push !== 'function') return;
  if (blocked(world, me)) {
    say(world, me.id, MSG.busy());
    return;
  }
  const st = stateOf(world);
  const now = nowOf(world);
  const left = cooldownLeft(st, me.id, now);
  if (left > 0) {
    say(world, me.id, MSG.cool(left));
    return;
  }
  st.cd.set(me.id, now);
  const a = auditOf(world, me);
  if (a.size === 0) {
    say(world, me.id, MSG.none());
    return;
  }
  const weak = a.weak[0] || 'none';
  const list = a.cov.slice(0, 6).join(', ') || 'none';
  say(world, me.id, MSG.audit(a.grade, a.cov.length, weak, a.size, list));
}

// ---------------------------------------------------------------------------
// Lifecycle: init, tick and snapshot
// ---------------------------------------------------------------------------

// Create a fresh cooldown ledger for a newly built world.
export function init(world) {
  if (world && typeof world === 'object') A.set(world, { cd: new Map() });
}

// True when the players collection still contains the given player id.
function hasPlayerId(players, pid) {
  if (!players) return false;
  if (typeof players.has === 'function') return players.has(pid);
  if (typeof players.values === 'function') {
    for (const q of players.values()) {
      if (q && q.id === pid) return true;
    }
  }
  return false;
}

// Drop cooldown entries for players who have left the world. Runs after the
// host step; no RNG and no other state changes.
export function tick(world, _dt = 0) {
  if (!world || typeof world !== 'object') return;
  const st = A.get(world);
  if (!st || !st.cd.size) return;
  const players = world.players;
  for (const pid of st.cd.keys()) {
    if (!hasPlayerId(players, pid)) st.cd.delete(pid);
  }
}

// Living human rows sorted ascending by id, capped for the snapshot.
export function snapshotHumans(world) {
  const out = [];
  for (const q of playersOf(world)) {
    if (livingHuman(q)) out.push(q);
  }
  out.sort((a, b) => {
    const ai = Number(a.id);
    const bi = Number(b.id);
    if (Number.isFinite(ai) && Number.isFinite(bi)) return ai - bi;
    return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
  });
  return out;
}

// Serialised byte estimate of the snapshot payload; Infinity on failure shrinks it.
function payloadBytes(rows) {
  try {
    return JSON.stringify({ a: rows }).length;
  } catch {
    return Infinity;
  }
}

// Fit the snapshot under SNAP_BYTES: trim coverage to eight types, then drop rows.
function fitSnapshot(rows) {
  if (payloadBytes(rows) <= SNAP_BYTES) return rows;
  for (const row of rows) {
    if (row.c.length > 8) row.c = row.c.slice(0, 8);
  }
  if (payloadBytes(rows) <= SNAP_BYTES) return rows;
  while (rows.length && payloadBytes(rows) > SNAP_BYTES) rows.pop();
  return rows;
}

// Publish one compact audit row per living human for the client card.
export function snapshot(world, _p = null) {
  const rows = [];
  const humans = snapshotHumans(world);
  for (const q of humans) {
    if (rows.length >= SNAP_MAX) break;
    if (q.id == null) continue;
    const a = auditOf(world, q);
    rows.push({
      id: q.id,
      g: a.grade,
      c: a.cov.slice(0, SNAP_COV),
      w: a.weak.slice(0, SNAP_WEAK),
      n: a.size,
    });
  }
  return { a: fitSnapshot(rows) };
}
