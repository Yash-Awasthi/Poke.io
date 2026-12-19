// Regional mystery echoes (requirement 21 / BR-STORY-S2 follow-up).
// After a region's three-step mystery chain is complete, a living human can
// call a fourth "echo" deed at that region's relic in its matching season or
// after winning a travelling-trainer challenge. State is kept per world in a
// WeakMap; story.js data is only read, never edited.

import { RELIC, RELICS, STORY, MYSTERIES, hash32 } from '../story.js';
import { seasonPhase } from '../climates.js';

export const ECHO_RANGE = 90;
export const ECHO_ORB = 'rare-candy';
export const ECHO_ORB_OFFSET = 28;
export const ECHO_EXP_MUL = 3;
export const ECHO_BOND = 2;
export const ECHO_SEASONS = 4;
export const MAX_SNAPSHOT_PLAYERS = 4;
export const MAX_SNAPSHOT_CANDIDATES = 3;
export const MAX_SNAPSHOT_ROWS = 8;
export const MAX_TITLE = 32;
export const MAX_SNAPSHOT_BYTES = 2048;

const REGION_COUNT = Number.isInteger(RELIC.count) && RELIC.count > 0 ? RELIC.count : RELICS.length;

export const MSG = Object.freeze({
  noHuman: 'Only a living human trainer can hear a relic echo.',
  busy: () => 'The relic is quiet while you are busy - finish your duel, race or battle first.',
  notReady: r => r >= 0 && MYSTERIES[r]?.title ? `Finish the ${MYSTERIES[r].title} chain before calling its echo.` : "Complete a region's three-step mystery chain before calling its echo.",
  far: () => "Move within 90 px of a completed region's relic to call its echo.",
  proof: () => 'The echo needs proof: return in its matching season, or win a travelling-trainer challenge first.',
  done: () => "This region's relic echo is already complete.",
  ok: epilogue => String(epilogue || 'The relic echo settles into the land.'),
  feed: (name, title) => `${name} completed the ${title} echo.`,
});

const M = new WeakMap();

function isWorldKey(world) {
  return !!world && (typeof world === 'object' || typeof world === 'function');
}

/** Return the per-world echo state, creating it lazily for valid world objects. */
export function stateOf(world) {
  if (!isWorldKey(world)) return null;
  let st = M.get(world);
  if (!st) {
    st = { done: new Map() };
    M.set(world, st);
  }
  return st;
}

/** Read the per-world state without creating it (used by pure snapshot reads). */
export function peekState(world) {
  if (!isWorldKey(world)) return null;
  return M.get(world) || null;
}

function zeroRow() {
  const size = Number.isInteger(RELIC.count) && RELIC.count > 0 ? RELIC.count : REGION_COUNT;
  return typeof Uint8Array === 'function' ? new Uint8Array(size) : new Array(size).fill(0);
}

/** Return (and lazily create) one player's fixed-size echo completion row. */
export function doneArr(st, pid) {
  if (!st || !st.done) return zeroRow();
  let row = st.done.get(pid);
  if (!row) {
    row = zeroRow();
    st.done.set(pid, row);
  }
  return row;
}

function doneAt(st, pid, r) {
  const row = st && st.done ? st.done.get(pid) : null;
  return !!(row && row[r]);
}

/** Count a player's completed regional echoes (0..RELIC.count). */
export function doneCount(st, pid) {
  const row = st && st.done ? st.done.get(pid) : null;
  if (!row) return 0;
  const len = Math.min(RELIC.count, row.length || 0);
  let total = 0;
  for (let i = 0; i < len; i++) {
    if (row[i]) total++;
  }
  return total;
}

/** True for a real player entity, regardless of living state. */
export function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

function livingHuman(p) {
  return isHuman(p) && !p.dead;
}

/** Resolve a message sender to the authoritative player object when possible. */
export function actor(world, p) {
  return world?.players?.get?.(p?.id) || p;
}

function validRegion(r) {
  return Number.isInteger(r) && r >= 0 && r < REGION_COUNT;
}

function finitePoint(x, y) {
  return Number.isFinite(x) && Number.isFinite(y);
}

function pushTxt(world, id, text) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return false;
  world.fx.push({ k: 'txt', id, s: String(text ?? '') });
  return true;
}

function pushFeed(world, text) {
  if (!world || !world.fx || typeof world.fx.push !== 'function') return false;
  world.fx.push({ k: 'feed', s: String(text ?? '') });
  return true;
}

/** Current climate season index (0..3) for the world clock. */
export function seasonIdx(world) {
  try {
    const time = Number.isFinite(world?.time) ? world.time : 0;
    return Math.floor(seasonPhase(time) * 4) % ECHO_SEASONS;
  } catch {
    return 0;
  }
}

/** Return 'season', 'trainer' or '' for whether the echo proof holds. */
export function proof(world, p, r) {
  if (!validRegion(r)) return '';
  if (seasonIdx(world) === hash32('echo', r) % ECHO_SEASONS) return 'season';
  if ((p?.wanderWins | 0) > 0) return 'trainer';
  return '';
}

/** First relic row belonging to region r, or null. */
export function relicOf(world, r) {
  const rows = world && Array.isArray(world.relics) ? world.relics : null;
  if (!rows) return null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row && row.region === r) return row;
  }
  return null;
}

function rowDistance(row, x, y) {
  if (!row || !finitePoint(row.x, row.y)) return Infinity;
  return Math.hypot(row.x - x, row.y - y);
}

/** True when region r has a completed mystery, a relic row, and no echo yet. */
export function candidate(world, p, r, st) {
  if (!validRegion(r) || !p) return false;
  if (!Array.isArray(p.myst) || (p.myst[r] | 0) < STORY.steps) return false;
  const row = relicOf(world, r);
  if (!row) return false;
  return !doneAt(st, p.id, r);
}

function completedRegions(world, p) {
  const out = [];
  if (!p || !Array.isArray(p.myst)) return out;
  for (let r = 0; r < REGION_COUNT; r++) {
    if ((p.myst[r] | 0) < STORY.steps) continue;
    if (relicOf(world, r)) out.push(r);
  }
  return out;
}

function performEcho(world, me, st, r) {
  doneArr(st, me.id)[r] = 1;
  if (typeof world.lvlChunk === 'function' && typeof world.gain === 'function') {
    world.gain(me, world.lvlChunk(me) * ECHO_EXP_MUL);
  }
  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb(ECHO_ORB, Math.round(me.x) + ECHO_ORB_OFFSET, Math.round(me.y));
  }
  if (typeof world.gainBond === 'function') {
    world.gainBond(me, ECHO_BOND);
  }
  const info = MYSTERIES[r];
  pushTxt(world, me.id, MSG.ok(info?.epilogue || ''));
  pushFeed(world, MSG.feed(me.name || 'A trainer', info?.title || 'Mystery'));
}

function resolveEcho(world, me, st) {
  const regions = completedRegions(world, me);
  if (!regions.length) {
    pushTxt(world, me.id, MSG.notReady(-1));
    return;
  }

  let nearDone = null;
  let nearOpen = null;
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i];
    const row = relicOf(world, r);
    const dist = rowDistance(row, me.x, me.y);
    if (!Number.isFinite(dist)) continue;
    const entry = { r, row, dist };
    if (doneAt(st, me.id, r)) {
      if (!nearDone || dist < nearDone.dist) nearDone = entry;
    } else if (!nearOpen || dist < nearOpen.dist) {
      nearOpen = entry;
    }
  }

  if (nearDone && nearDone.dist <= ECHO_RANGE && (!nearOpen || nearDone.dist <= nearOpen.dist)) {
    pushTxt(world, me.id, MSG.done());
    return;
  }
  if (!nearOpen) {
    pushTxt(world, me.id, MSG.done());
    return;
  }
  if (nearOpen.dist > ECHO_RANGE) {
    pushTxt(world, me.id, MSG.far());
    return;
  }
  const r = nearOpen.r;
  if (!proof(world, me, r)) {
    pushTxt(world, me.id, MSG.proof());
    return;
  }
  performEcho(world, me, st, r);
}

/** Handle { f: 'relic-mystery', op: 'echo' } from the feature registry. */
export function input(world, p, msg) {
  if (!msg || typeof msg !== 'object' || msg.op !== 'echo') return;
  const me = actor(world, p);
  const canEmit = !!(world && world.fx && typeof world.fx.push === 'function');
  if (!canEmit) return;
  if (!isHuman(me) || me.dead || me.id == null || !finitePoint(me.x, me.y)) {
    if (me && me.id != null) pushTxt(world, me.id, MSG.noHuman);
    return;
  }
  if (world.over || world.mode === 'br' || me.duel || me.race) {
    pushTxt(world, me.id, MSG.busy());
    return;
  }
  const st = stateOf(world);
  if (!st) return;
  resolveEcho(world, me, st);
}

/** Drop echo records whose players have left the world. dt is unused. */
export function tick(world, _dt) {
  const st = peekState(world);
  if (!st || !st.done) return;
  const players = world?.players;
  if (!players || typeof players.has !== 'function') return;
  const ids = Array.from(st.done.keys());
  for (let i = 0; i < ids.length; i++) {
    if (!players.has(ids[i])) st.done.delete(ids[i]);
  }
}

function compareIds(a, b) {
  if (a === b) return 0;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

function livingHumans(world) {
  const players = world?.players;
  if (!players || typeof players.values !== 'function') return [];
  const list = [];
  for (const q of players.values()) {
    if (!livingHuman(q) || q.id == null) continue;
    list.push(q);
  }
  list.sort((a, b) => compareIds(a.id, b.id));
  return list.slice(0, MAX_SNAPSHOT_PLAYERS);
}

function publicId(id) {
  return typeof id === 'number' || typeof id === 'string' ? id : String(id);
}

function nearestCandidates(world, p, st) {
  const list = [];
  const px = Number(p?.x);
  const py = Number(p?.y);
  if (!finitePoint(px, py)) return list;
  for (let r = 0; r < REGION_COUNT; r++) {
    if (!candidate(world, p, r, st)) continue;
    const row = relicOf(world, r);
    const dist = rowDistance(row, px, py);
    if (!Number.isFinite(dist)) continue;
    list.push({ r, row, dist });
  }
  list.sort((a, b) => a.dist - b.dist || a.r - b.r);
  return list.slice(0, MAX_SNAPSHOT_CANDIDATES);
}

function echoRow(world, p, r, row, dist, season) {
  const ready = dist <= ECHO_RANGE && proof(world, p, r) ? 1 : 0;
  return [
    r,
    Math.round(row.x),
    Math.round(row.y),
    ready,
    season,
    String(MYSTERIES[r]?.title || 'Mystery').slice(0, MAX_TITLE),
  ];
}

function utf8Bytes(text) {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

function fitSnapshot(out) {
  const size = () => utf8Bytes(JSON.stringify(out));
  while (out.e.length && size() >= MAX_SNAPSHOT_BYTES) out.e.pop();
  while (out.p.length && size() >= MAX_SNAPSHOT_BYTES) out.p.pop();
  return size() >= MAX_SNAPSHOT_BYTES ? { p: [], e: [] } : out;
}

/** Expose per-player echo counts and nearby echo candidates for the client card. */
export function snapshot(world, _p = null) {
  const st = peekState(world);
  if (!st) return { p: [], e: [] };
  const players = livingHumans(world);
  if (!players.length) return { p: [], e: [] };
  const out = { p: [], e: [] };
  const season = seasonIdx(world);
  for (let i = 0; i < players.length; i++) {
    const q = players[i];
    out.p.push([publicId(q.id), doneCount(st, q.id), RELIC.count]);
    if (out.e.length >= MAX_SNAPSHOT_ROWS) continue;
    const list = nearestCandidates(world, q, st);
    for (let j = 0; j < list.length && out.e.length < MAX_SNAPSHOT_ROWS; j++) {
      const c = list[j];
      out.e.push(echoRow(world, q, c.r, c.row, c.dist, season));
    }
  }
  return fitSnapshot(out);
}

/** Ensure per-world state exists. */
export function init(world) {
  if (!isWorldKey(world)) return;
  stateOf(world);
}

export default {
  id: 'relic-mystery',
  on: true,
  init,
  tick,
  input,
  snapshot,
};
