// Seasonal climate bounty: a deterministic per-season target climate; a human
// player accepts it and advances it by catching/knocking out wild Pokemon whose
// base types overlap the climate's native types inside that climate. Zero RNG.

import { CLIMATES, CLIMATE_BY_ID, SEASON, seasonPhase, seasonName } from '../climates.js';
import { REGIONS } from '../regions.js';

export const BOUNTY = Object.freeze({
  need: 3, // qualifying events required to complete a bounty
  expMul: 5, // multiplier applied to world.lvlChunk(p) on completion
  bond: 2, // bond points granted on completion
  orb: 'rare-candy', // orb kind spawned at the player's feet
  orbDx: 28, // horizontal offset (px) of the spawned orb from the player
  rowCap: 16, // maximum snapshot rows sent to clients
  nameMax: 20, // maximum feed name length used for display safety
});

export const MSG = Object.freeze({
  bad: () => 'Not now.',
  already: () => 'Season bounty already complete this season.',
  active: (climate, have, need) => `Season bounty active: ${climate} ${have}/${need}.`,
  accept: (season, climate, types) =>
    `${season} bounty: ${climate} - catch or defeat ${BOUNTY.need} ${types} wild Pokemon in that climate.`,
  progress: (climate, have, need) => `Bounty progress: ${climate} ${have}/${need}.`,
  complete: climate => `Season bounty complete: ${climate}! +5x EXP, +2 bond, Rare Candy.`,
  feed: (who, season, climate) => `${who} completed the ${season} ${climate} bounty!`,
  inspect: (season, climate, types, accepted, done, have) =>
    `${season} bounty: ${climate} [${types}] - ${done ? 'complete' : accepted ? have + '/' + BOUNTY.need : 'not accepted'}.`,
  none: () => 'No bounty data here.',
});

// Deterministic FNV-1a 32-bit hash and small value guards.

export function hash32(...parts) {
  let h = 0x811c9dc5;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const str = typeof part === 'string' ? part : String(part);
    for (let j = 0; j < str.length; j++) {
      h ^= str.charCodeAt(j);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    // Separator so ('a','bc') and ('ab','c') hash differently.
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function safeInt(v, fallback = 0) {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.trunc(n);
}

function pushFx(world, entry) {
  if (!isObj(world) || !Array.isArray(world.fx)) return false;
  try {
    world.fx.push(entry);
    return true;
  } catch {
    return false;
  }
}

function pushTxt(world, id, s) {
  return pushFx(world, { k: 'txt', id, s });
}

function pushFeed(world, s, x, y) {
  return pushFx(world, { k: 'feed', s, x, y });
}

function cleanName(name) {
  if (typeof name !== 'string') return 'A trainer';
  const trimmed = name.trim();
  if (!trimmed) return 'A trainer';
  return trimmed.length > BOUNTY.nameMax ? trimmed.slice(0, BOUNTY.nameMax) : trimmed;
}

// Player predicates, season index and deterministic target selection.

export function isHuman(p) {
  return !!p && !p.wild && !p.npc && !p.bot;
}

export function ready(world, p) {
  if (!isObj(world) || !p) return false;
  if (typeof world.players?.get !== 'function') return false;
  if (world.players.get(p.id) !== p) return false;
  if (!isHuman(p)) return false;
  if (p.dead) return false;
  if (world.over) return false;
  if (world.mode === 'br') return false;
  return true;
}

export function seasonIdx(world) {
  const time = isObj(world) && Number.isFinite(world.time) ? world.time : 0;
  const phase = seasonPhase(time);
  const idx = Math.min(SEASON.names.length - 1, Math.max(0, Math.floor(phase * 4)));
  return idx >= 0 ? idx : 0;
}

export function seasonLabel(world) {
  const idx = seasonIdx(world);
  const names = SEASON.names;
  return names[idx] || seasonName(isObj(world) ? world.time : 0);
}

export function targetIndexFor(world, season) {
  const seed = isObj(world) ? world.seed : 0;
  const s = safeInt(season, 0) % SEASON.names.length;
  return hash32(seed, 'season-bounty', s) % CLIMATES.length;
}

export function targetFor(world, season) {
  const idx = targetIndexFor(world, season);
  return CLIMATES[idx] || CLIMATES[0];
}

function targetOfIdx(idx) {
  const t = CLIMATES[safeInt(idx, 0)];
  if (t) return t;
  return CLIMATES[0];
}



// Per-world state in a WeakMap; never touch world.featureState.
const S = new WeakMap();

export function stateOf(world) {
  if (!isObj(world)) return null;
  let st = S.get(world);
  if (!st) {
    st = { season: -1, targetIdx: -1, rows: new Map() };
    S.set(world, st);
  }
  if (!(st.rows instanceof Map)) st.rows = new Map();
  return st;
}

export function rowOf(st, pid) {
  if (!st || !(st.rows instanceof Map)) return { accepted: false, done: false, have: 0 };
  let row = st.rows.get(pid);
  if (!row) {
    row = { accepted: false, done: false, have: 0 };
    st.rows.set(pid, row);
  }
  return row;
}

export function ensureSeason(world, st) {
  if (!isObj(world) || !st) return st;
  const s = seasonIdx(world);
  const targetIdx = targetIndexFor(world, s);
  if (st.season !== s || st.targetIdx !== targetIdx) {
    st.season = s;
    st.targetIdx = targetIdx;
    if (!(st.rows instanceof Map)) st.rows = new Map();
    else st.rows.clear();
  }
  return st;
}

function resetState(world) {
  const st = {
    season: -1,
    targetIdx: -1,
    rows: new Map(),
  };
  if (isObj(world)) S.set(world, st);
  return st;
}

// Lifecycle hooks.
export function init(world) {
  if (!isObj(world)) return;
  resetState(world);
}

export function tick(world, dt) {
  if (!isObj(world)) return;
  if (world.over || world.mode === 'br') return;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return;
  const st = stateOf(world);
  if (!st) return;
  ensureSeason(world, st);
  if (!(st.rows instanceof Map) || st.rows.size === 0) return;
  // Prune rows for players who left or became non-human.
  for (const pid of Array.from(st.rows.keys())) {
    const p = players.get(pid);
    if (!p || !isHuman(p)) st.rows.delete(pid);
  }
}

export function playerTick(world, p, dt) {
  if (!isObj(world) || !p) return;
  const st = S.get(world);
  if (!st || !(st.rows instanceof Map) || st.rows.size === 0) return;
  if (p.id === undefined || p.id === null) return;
  if (!st.rows.has(p.id)) return;
  const owner = typeof world.players?.get === 'function' ? world.players.get(p.id) : null;
  if (!owner || owner !== p || !isHuman(p)) st.rows.delete(p.id);
}

// Input handling: 'accept' and 'inspect' (unknown ops ignored silently).
export function input(world, p, msg) {
  if (!isObj(world) || !isObj(msg)) return;
  const players = world.players;
  const me = players && typeof players.get === 'function' && p ? players.get(p.id) : null;
  if (!ready(world, me)) {
    if (me) pushTxt(world, me.id, MSG.bad());
    return;
  }
  const st = stateOf(world);
  if (!st) return;
  ensureSeason(world, st);
  const target = targetOfIdx(st.targetIdx);
  const row = rowOf(st, me.id);
  const op = msg.op;
  if (op === 'accept') {
    if (row.done) {
      pushTxt(world, me.id, MSG.already());
      return;
    }
    if (row.accepted) {
      pushTxt(world, me.id, MSG.active(target.n, row.have | 0, BOUNTY.need));
      return;
    }
    row.accepted = true;
    row.have = 0;
    const season = SEASON.names[st.season] || seasonName(world.time);
    pushTxt(world, me.id, MSG.accept(season, target.n, target.types.join('/')));
    return;
  }
  if (op === 'inspect') {
    const season = SEASON.names[st.season] || seasonName(world.time);
    pushTxt(
      world,
      me.id,
      MSG.inspect(season, target.n, target.types.join('/'), row.accepted, row.done, row.have | 0),
    );
    return;
  }
  // Unknown ops are ignored silently.
}

// Event qualification and completion.
function victimCoords(ev) {
  if (!isFiniteNum(ev.x) || !isFiniteNum(ev.y)) return null;
  return { x: ev.x, y: ev.y };
}

function inTargetClimate(world, target, x, y) {
  if (!target || typeof target.id !== 'string') return null;
  if (typeof world.climateAt !== 'function') return false;
  try {
    return world.climateAt(x, y) === target.id;
  } catch {
    return false;
  }
}

function speciesTypes(world, ev) {
  const sp = typeof ev.sp === 'string' && ev.sp ? ev.sp : null;
  if (!sp) return { sp: null, base: null, types: [] };
  const speciesRow = isObj(world.d) && isObj(world.d.species) ? world.d.species[sp] : null;
  const base = speciesRow && typeof speciesRow.base === 'string' && speciesRow.base ? speciesRow.base : sp;
  const row = isObj(world.d) && isObj(world.d.pokemon) ? world.d.pokemon[base] : null;
  const types = row && Array.isArray(row.t) ? row.t : [];
  return { sp, base, types };
}

function typesOverlap(types, targetTypes) {
  if (!Array.isArray(types) || !Array.isArray(targetTypes)) return false;
  for (let i = 0; i < types.length; i++) {
    if (targetTypes.includes(types[i])) return true;
  }
  return false;
}

function matchesTargetClimate(world, target, ev) {
  const coords = victimCoords(ev);
  if (!coords) return null;
  if (!inTargetClimate(world, target, coords.x, coords.y)) return null;
  const info = speciesTypes(world, ev);
  if (!typesOverlap(info.types, target.types)) return null;
  return info;
}

function qualifies(world, target, ev, pid) {
  if (!isObj(ev)) return null;
  if (ev.k === 'ko') {
    // Wild knockout credited to the accepting player: by === pid, w === 1.
    if (ev.by !== pid || ev.w !== 1) return null;
    return matchesTargetClimate(world, target, ev);
  }
  if (ev.k === 'catch') {
    // Catch credited to the catching player: id === pid.
    if (ev.id !== pid) return null;
    return matchesTargetClimate(world, target, ev);
  }
  return null;
}

function callReward(fn) {
  try { fn(); } catch { /* reward failures must never disable the feature */ }
}

function payRewards(world, p) {
  if (typeof world.lvlChunk === 'function' && typeof world.gain === 'function') {
    callReward(() => {
      const chunk = Number(world.lvlChunk(p));
      if (Number.isFinite(chunk) && chunk > 0) world.gain(p, chunk * BOUNTY.expMul);
    });
  }
  if (typeof world.gainBond === 'function') callReward(() => world.gainBond(p, BOUNTY.bond));
  if (typeof world.spawnOrb === 'function') {
    const px = isFiniteNum(p.x) ? Math.round(p.x) : 0;
    const py = isFiniteNum(p.y) ? Math.round(p.y) : 0;
    callReward(() => world.spawnOrb(BOUNTY.orb, px + BOUNTY.orbDx, py, 1));
  }
}

export function completeBounty(world, st, row, p, target) {
  if (!row || row.done) return;
  row.done = true;
  row.accepted = false;
  row.have = BOUNTY.need;
  payRewards(world, p);
  pushTxt(world, p.id, MSG.complete(target.n));
  const px = isFiniteNum(p.x) ? Math.round(p.x) : 0;
  const py = isFiniteNum(p.y) ? Math.round(p.y) : 0;
  const season = SEASON.names[st.season] || '';
  const who = cleanName(p.name);
  pushFeed(world, MSG.feed(who, season, target.n), px, py);
}

export function onEvent(world, ev) {
  if (!isObj(world) || !isObj(ev)) return;
  if (world.over || world.mode === 'br') return;
  if (ev.k !== 'ko' && ev.k !== 'catch') return;
  const st = S.get(world);
  if (!st || st.season < 0 || st.targetIdx < 0) return;
  if (!(st.rows instanceof Map) || st.rows.size === 0) return;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return;
  const target = CLIMATE_BY_ID[targetOfIdx(st.targetIdx).id] || targetOfIdx(st.targetIdx);
  if (!Array.isArray(target.types)) return;

  // Each fx event matches at most one pid (ko uses by, catch uses id).
  const entries = Array.from(st.rows.entries());
  for (let i = 0; i < entries.length; i++) {
    const pid = entries[i][0];
    const row = entries[i][1];
    if (!row || !row.accepted || row.done) continue;
    const p = players.get(pid);
    if (!p || !isHuman(p) || p.dead) continue;
    const info = qualifies(world, target, ev, pid);
    if (!info) continue;
    row.have = Math.min(BOUNTY.need, (row.have | 0) + 1);
    if (row.have >= BOUNTY.need) {
      completeBounty(world, st, row, p, target);
    } else {
      pushTxt(world, p.id, MSG.progress(target.n, row.have, BOUNTY.need));
    }
  }
}

// Snapshot: compact, deterministic, JSON-safe, always under 2048 bytes.
export function snapshot(world, p) {
  if (!isObj(world)) {
    const t0 = targetIndexFor(null, 0);
    const tg = targetOfIdx(t0);
    return { s: 0, sn: SEASON.names[0], t: t0, n: tg.n, ty: Array.isArray(tg.types) ? tg.types.slice(0, 6) : [], r: [] };
  }
  let st = null;
  try {
    st = stateOf(world);
    const players = world.players;
    if (st && players && typeof players.get === 'function') ensureSeason(world, st);
  } catch {
    st = null;
  }
  const s = st && st.season >= 0 ? st.season : seasonIdx(world);
  const t = st && st.targetIdx >= 0 ? st.targetIdx : targetIndexFor(world, s);
  const target = targetOfIdx(t);
  const ty = Array.isArray(target.types) ? target.types.slice(0, 6) : [];
  const sn = SEASON.names[s] || SEASON.names[0];
  const rows = [];
  const players = world.players;
  if (st && players && typeof players.get === 'function' && st.rows instanceof Map) {
    const pids = [];
    for (const [pid, pl] of players.entries()) {
      if (!pl || !isHuman(pl)) continue;
      if (players.get(pid) !== pl) continue;
      pids.push(pid);
    }
    pids.sort((a, b) => safeInt(a) - safeInt(b) || (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0));
    const cap = Math.min(BOUNTY.rowCap, pids.length);
    for (let i = 0; i < cap; i++) {
      const pid = pids[i];
      const row = st.rows.get(pid) || { accepted: false, done: false, have: 0 };
      rows.push([
        safeInt(pid, 0),
        row.accepted ? 1 : 0,
        row.done ? 1 : 0,
        Math.max(0, Math.min(BOUNTY.need, safeInt(row.have, 0))),
      ]);
    }
  }
  return { s, sn, t, n: target.n, ty, r: rows };
}

export default {
  id: 'seasonal-bounty',
  on: true,
  init,
  tick,
  playerTick,
  input,
  onEvent,
  snapshot,
};
