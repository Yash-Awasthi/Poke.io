/*
 * First trail: per-player firsts timeline with world-time timestamps.
 *
 * Five one-time milestones are tracked for every living human trainer:
 *   0 First KO     - wild knockout credited by a ko fx with w: 1
 *   1 First Catch  - catch credited to the catcher id
 *   2 First Site   - first growth of p.disc
 *   3 First Relic  - first growth of p.relics
 *   4 First Medal  - first growth of the p.act.medals total
 *
 * Each new first pays +1 bond via world.gainBond, pushes a personal txt line
 * stamped with world.time, appends [pid, kindIndex, seconds] to the trimmed
 * timeline, and the first trainer in the world to earn that kind posts the
 * positioned feed line. Earning all five posts an all-firsts feed line.
 *
 * State is kept in a WeakMap keyed by world: zero world.rand / Math.random /
 * Date / DOM use, and no direct player mutation. Duels are deliberately not
 * excluded by isHuman: world steps pause site and relic discovery in duels,
 * but medal progress and catch credit can still finish a player's firsts.
 */

export const KINDS = Object.freeze(['ko', 'catch', 'site', 'relic', 'medal']);
export const LABELS = Object.freeze([
  'First KO',
  'First Catch',
  'First Site',
  'First Relic',
  'First Medal',
]);
export const BOND = 1;
export const HIST_MAX = 6;
export const ROW_MAX = 8;
export const BOND_WAIT = '';
const MEDAL_KEYS = Object.freeze(['race', 'circuit', 'fish', 'contest', 'bracket']);
const ALL_MASK = (1 << KINDS.length) - 1;
const FALLBACK_NAME = 'Trainer';

/** Format whole seconds as m:ss for personal timeline lines. */
export function fmtTime(sec) {
  const total = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  const tail = rem < 10 ? `0${rem}` : `${rem}`;
  return `${mins}:${tail}`;
}

export const MSG = Object.freeze({
  txt(label, secs) {
    return `${label} first at ${fmtTime(secs)}! +${BOND} bond`;
  },
  worldFirst(who, label) {
    return `World first: ${who} earned ${label}!`;
  },
  allFirsts(who) {
    return `${who} earned all five firsts!`;
  },
  small() {
    return 'Timeline';
  },
});

const S = new WeakMap();

function blankState() {
  return {
    seen: new Map(),
    base: new Map(),
    globals: 0,
    timeline: [],
  };
}

function stateHost(world) {
  return !!world && (typeof world === 'object' || typeof world === 'function');
}

function stateOf(world) {
  if (!stateHost(world)) return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

/** Create blank per-world state eagerly; every hook also calls stateOf lazily. */
export function init(world) {
  stateOf(world);
}

/** Living human trainer test; duel participation is intentionally allowed. */
export function isHuman(p) {
  if (!p || typeof p !== 'object') return false;
  if (p.wild || p.npc || p.bot) return false;
  if (p.dead) return false;
  return true;
}

function finiteCoords(p) {
  if (!p) return false;
  return Number.isFinite(p.x) && Number.isFinite(p.y);
}

function roundCoord(v) {
  return Math.round(Number.isFinite(v) ? v : 0);
}

function worldSeconds(world) {
  if (!world) return 0;
  const raw = Number.isFinite(world.time) ? world.time : 0;
  return Math.max(0, Math.floor(raw));
}

function halted(world) {
  if (!world) return true;
  if (world.over) return true;
  if (world.mode === 'br') return true;
  return false;
}

function playersOf(world) {
  if (!world) return null;
  const players = world.players;
  if (!players || typeof players !== 'object') return null;
  return players;
}

function getPlayer(world, id) {
  if (!Number.isFinite(id)) return null;
  const players = playersOf(world);
  if (!players || typeof players.get !== 'function') return null;
  const found = players.get(id);
  return found || null;
}

function countList(value) {
  return Array.isArray(value) ? value.length : 0;
}

function medalValue(medals, key) {
  return Math.max(0, Math.floor(medals[key] | 0));
}

/** Sum clamped activity medals; absent or malformed acts/medals give zero. */
export function medalTotal(p) {
  if (!p || typeof p !== 'object') return 0;
  const act = p.act;
  if (!act || typeof act !== 'object') return 0;
  const medals = act.medals;
  if (!medals || typeof medals !== 'object') return 0;
  let total = 0;
  for (const k of MEDAL_KEYS) {
    total += medalValue(medals, k);
  }
  return total;
}

function pushFx(world, entry) {
  if (!world || !Array.isArray(world.fx)) return false;
  world.fx.push(entry);
  return true;
}

function pushFeedLine(world, text, x, y) {
  return pushFx(world, {
    k: 'feed',
    s: text,
    x,
    y,
  });
}

function pushPersonalLine(world, q, label, sec, x, y) {
  return pushFx(world, {
    k: 'txt',
    id: q.id,
    x,
    y,
    s: MSG.txt(label, sec),
  });
}

function displayName(q) {
  return q && q.name ? q.name : FALLBACK_NAME;
}

function recordTimeline(st, q, kindIdx, sec) {
  const row = [q.id | 0, kindIdx | 0, sec | 0];
  st.timeline.push(row);
  while (st.timeline.length > HIST_MAX) st.timeline.shift();
}

function announceWorldFirst(world, st, q, bit, label, x, y) {
  if (st.globals & bit) return false;
  st.globals |= bit;
  return pushFeedLine(world, MSG.worldFirst(displayName(q), label), x, y);
}

function announceAllFirsts(world, q, prev, bit, x, y) {
  if ((prev | bit) !== ALL_MASK) return false;
  return pushFeedLine(world, MSG.allFirsts(displayName(q)), x, y);
}

function hasKindIndex(kindIdx) {
  if (!Number.isInteger(kindIdx)) return false;
  if (kindIdx < 0) return false;
  return kindIdx < KINDS.length;
}

function markFirst(st, q, kindIdx) {
  const bit = 1 << kindIdx;
  const prev = st.seen.get(q.id) | 0;
  if (prev & bit) return null;
  st.seen.set(q.id, prev | bit);
  return { bit, prev };
}

/** Record one first; repeated kinds return false without paying or posting. */
export function award(world, st, q, kindIdx) {
  if (!world || !st || !q || typeof q !== 'object') return false;
  if (!hasKindIndex(kindIdx)) return false;
  const mark = markFirst(st, q, kindIdx);
  if (!mark) return false;
  const sec = worldSeconds(world);
  const label = LABELS[kindIdx];
  if (typeof world.gainBond === 'function') world.gainBond(q, BOND);
  const x = roundCoord(q.x);
  const y = roundCoord(q.y);
  pushPersonalLine(world, q, label, sec, x, y);
  recordTimeline(st, q, kindIdx, sec);
  announceWorldFirst(world, st, q, mark.bit, label, x, y);
  announceAllFirsts(world, q, mark.prev, mark.bit, x, y);
  return true;
}

function isWildKoEvent(ev) {
  if (ev.k !== 'ko') return false;
  if (ev.w !== 1) return false;
  return Number.isFinite(ev.by);
}

function isCatchEvent(ev) {
  if (ev.k !== 'catch') return false;
  return Number.isFinite(ev.id);
}

function handleKo(world, st, ev) {
  const q = getPlayer(world, ev.by);
  if (!isHuman(q)) return false;
  if (!finiteCoords(q)) return false;
  return award(world, st, q, 0);
}

function handleCatch(world, st, ev) {
  const q = getPlayer(world, ev.id);
  if (!isHuman(q)) return false;
  return award(world, st, q, 1);
}

/** Fx hook: only wild knockout credit and catch credit are consumed. */
export function onEvent(world, ev) {
  if (halted(world)) return;
  if (!ev || typeof ev !== 'object') return;
  const st = stateOf(world);
  if (isWildKoEvent(ev)) {
    handleKo(world, st, ev);
    return;
  }
  if (isCatchEvent(ev)) {
    handleCatch(world, st, ev);
  }
}

function readProgress(q) {
  return {
    disc: countList(q.disc),
    relics: countList(q.relics),
    medals: medalTotal(q),
  };
}

function baselineOf(st, q) {
  return st.base.get(q.id) || null;
}

function setBaseline(st, q, now) {
  st.base.set(q.id, {
    disc: now.disc,
    relics: now.relics,
    medals: now.medals,
  });
}

function updateBaseline(entry, now) {
  entry.disc = now.disc;
  entry.relics = now.relics;
  entry.medals = now.medals;
}

function stepProgress(world, st, q) {
  const now = readProgress(q);
  const base = baselineOf(st, q);
  if (!base) {
    setBaseline(st, q, now);
    return;
  }
  if (now.disc > base.disc) award(world, st, q, 2);
  if (now.relics > base.relics) award(world, st, q, 3);
  if (now.medals > base.medals) award(world, st, q, 4);
  updateBaseline(base, now);
}

function pruneMap(map, players) {
  if (!map || typeof map.keys !== 'function') return;
  if (!players || typeof players.has !== 'function') return;
  for (const pid of map.keys()) {
    if (!players.has(pid)) map.delete(pid);
  }
}

function pruneMissing(st, players) {
  pruneMap(st.seen, players);
  pruneMap(st.base, players);
}

/** Tick after world steps: baseline first sight, then pay array/medal deltas. */
export function tick(world, dt) {
  void dt;
  if (halted(world)) return;
  const players = playersOf(world);
  if (!players || typeof players.values !== 'function') return;
  const st = stateOf(world);
  for (const q of players.values()) {
    if (!isHuman(q)) continue;
    if (!finiteCoords(q)) continue;
    stepProgress(world, st, q);
  }
  pruneMissing(st, players);
}

function snapshotRow(st, q) {
  const id = q.id | 0;
  const mask = (st.seen.get(q.id) | 0) & ALL_MASK;
  return [id, mask];
}

function collectRows(world, st) {
  const rows = [];
  const players = playersOf(world);
  if (!players || typeof players.values !== 'function') return rows;
  for (const q of players.values()) {
    if (!isHuman(q)) continue;
    rows.push(snapshotRow(st, q));
    if (rows.length >= ROW_MAX) break;
  }
  return rows;
}

function normalizeTimelineRow(r) {
  return [r[0] | 0, r[1] | 0, r[2] | 0];
}

function collectTimeline(st) {
  const tail = st.timeline.slice(-HIST_MAX);
  const out = [];
  for (const r of tail) {
    out.push(normalizeTimelineRow(r));
  }
  return out;
}

function emptySnapshot() {
  return { t: [], p: [] };
}

/** Compact snapshot merged under snap.f['first-trail']; p kept for registry parity. */
export function snapshot(world, p) {
  void p;
  if (!world) return emptySnapshot();
  const st = stateOf(world);
  return {
    t: collectTimeline(st),
    p: collectRows(world, st),
  };
}

export default {
  id: 'first-trail',
  on: true,
  init,
  tick,
  onEvent,
  snapshot,
};
