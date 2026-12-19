// Fossil digs: seeded finds on rock, cave, sand and ash tiles.
// Per-world state lives in a WeakMap; no world RNG, wall clock, DOM or Node APIs.
import { T } from '../map.js';

export const DIG_CD = 5;
export const MAX_FOSSILS = 6;
export const DRY_PITY = 2;
export const HUMANS_MAX = 4;
export const NAME_MAX = 14;
export const DIG_TILES = Object.freeze([T.ROCK, T.CAVE, T.SAND, T.ASH]);

const TXT_TILE = 'Only rock, cave, sand or ash lets you dig.';
const TXT_FULL = `Your fossil pouch is full (${MAX_FOSSILS}).`;

const states = new WeakMap();
const EMPTY_ROW = Object.freeze({
  digs: 0,
  dry: 0,
  found: 0,
  cdUntil: 0,
  last: null,
});

function isObjectLike(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function');
}

function freshRow() {
  return {
    digs: 0,
    dry: 0,
    found: 0,
    cdUntil: 0,
    last: null,
  };
}

function freshState() {
  return {
    rows: new Map(),
    anyFound: false,
  };
}

function stateOf(world) {
  if (!isObjectLike(world)) return null;
  let st = states.get(world);
  if (!st) {
    st = freshState();
    states.set(world, st);
  }
  return st;
}

function existingState(world) {
  if (!isObjectLike(world)) return null;
  return states.get(world) || null;
}

export function rowOf(world, p) {
  if (!p || p.id == null) return null;
  const st = stateOf(world);
  if (!st) return null;
  let row = st.rows.get(p.id);
  if (!row) {
    row = freshRow();
    st.rows.set(p.id, row);
  }
  return row;
}

// Local FNV-1a hash, same shape as shared/features/bond-gifts.js.
export function hash32(...parts) {
  let h = 0x811c9dc5;
  for (let i = 0; i < parts.length; i++) {
    const s = String(parts[i]);
    for (let j = 0; j < s.length; j++) {
      h ^= s.charCodeAt(j);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x1f;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function human(p) {
  return !!p && p.id != null && !p.wild && !p.npc && !p.bot;
}

function finiteTime(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

function blockedWorld(world) {
  return !!world.over || world.mode === 'br';
}

function acceptRequest(world, p, msg) {
  if (!msg || msg.op !== 'dig') return false;
  if (!isObjectLike(world) || !human(p) || p.id == null) return false;
  if (blockedWorld(world)) return false;
  return true;
}

function tileAt(world, p) {
  if (!world || typeof world.tile !== 'function') return -1;
  try {
    return world.tile(p.x, p.y);
  } catch {
    return -1;
  }
}

function isDigTile(tile) {
  return DIG_TILES.includes(tile);
}

function pushTxt(world, p, text) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s: text });
}

function pushFeed(world, text) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s: text });
}

function pouchOf(p) {
  return Array.isArray(p.fossils) ? p.fossils : [];
}

function pouchCount(p) {
  return Array.isArray(p.fossils) ? p.fossils.length : 0;
}

function speciesTable(world) {
  const d = world && world.d;
  const species = d && d.species;
  return species && typeof species === 'object' ? species : null;
}

function isBaseEntry(species, key) {
  const entry = species[key];
  return !!entry && entry.base === key && !entry.leg;
}

function sortedSpeciesKeys(species) {
  const keys = Object.keys(species).filter(sp => isBaseEntry(species, sp)).sort();
  if (keys.length) return keys;
  return Object.keys(species).sort();
}

export function fossilSpecies(world, ...parts) {
  const species = speciesTable(world);
  if (!species) return null;
  const keys = sortedSpeciesKeys(species);
  if (!keys.length) return null;
  return keys[hash32(...parts) % keys.length];
}

function displayName(world, id) {
  const species = speciesTable(world);
  const entry = species ? species[id] : null;
  const raw = entry && entry.n ? entry.n : id;
  return String(raw).slice(0, NAME_MAX);
}

function cooldownText(row, now) {
  const secs = Math.ceil(row.cdUntil - now);
  return `Dig cooldown: ${secs}s`;
}

function dryText(row) {
  return `Dust and pebbles... (${row.dry}/${DRY_PITY + 1})`;
}

function foundText(name) {
  return `Found a fossil: ${name}!`;
}

function firstFeedText(name) {
  return `First fossil unearthed: ${name}!`;
}

function startCooldown(row, now) {
  row.cdUntil = now + DIG_CD;
  row.digs++;
}

function rollDig(world, tx, ty, digs) {
  return hash32(world.seed, 'fossil-dig', tx, ty, digs);
}

function isFound(h, row) {
  return h % 2 === 0 || row.dry >= DRY_PITY;
}

function drawFossil(world, tx, ty, digs) {
  return fossilSpecies(world, world.seed, 'fossil-sp', tx, ty, digs);
}

function settleFind(world, p, st, row, list, sp) {
  list.push(sp);
  p.fossils = list.slice(-MAX_FOSSILS);
  row.dry = 0;
  row.found++;
  row.last = sp;
  const name = displayName(world, sp);
  pushTxt(world, p, foundText(name));
  if (!st.anyFound) {
    st.anyFound = true;
    pushFeed(world, firstFeedText(name));
  }
}

function settleMiss(world, p, row) {
  row.dry++;
  pushTxt(world, p, dryText(row));
}

function applyDig(world, p, st, row, list) {
  const tx = Math.floor(p.x);
  const ty = Math.floor(p.y);
  const h = rollDig(world, tx, ty, row.digs);
  const found = isFound(h, row);
  const sp = found ? drawFossil(world, tx, ty, row.digs) : null;
  if (sp) {
    settleFind(world, p, st, row, list, sp);
  } else {
    settleMiss(world, p, row);
  }
}

export function init(world) {
  if (!isObjectLike(world)) return;
  stateOf(world);
}

export function input(world, p, msg) {
  if (!acceptRequest(world, p, msg)) return;
  const st = stateOf(world);
  if (!st) return;

  const tile = tileAt(world, p);
  if (!isDigTile(tile)) {
    pushTxt(world, p, TXT_TILE);
    return;
  }

  const row = rowOf(world, p);
  if (!row) return;
  const now = finiteTime(world);
  if (now < row.cdUntil) {
    pushTxt(world, p, cooldownText(row, now));
    return;
  }

  const list = pouchOf(p);
  if (list.length >= MAX_FOSSILS) {
    pushTxt(world, p, TXT_FULL);
    return;
  }

  row.cdUntil = now + DIG_CD;
  row.digs++;
  applyDig(world, p, st, row, list);
}

function comparePlayerIds(a, b) {
  return Number(a.id) - Number(b.id);
}

function livingHumans(world) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return null;
  const found = [];
  for (const q of players.values()) {
    if (!human(q) || q.dead) continue;
    found.push(q);
  }
  found.sort(comparePlayerIds);
  return found.slice(0, HUMANS_MAX);
}

function cooldownLeft(row, now) {
  return Math.max(0, Math.ceil(row.cdUntil - now));
}

function rowAt(st, pid) {
  return st.rows.get(pid) || EMPTY_ROW;
}

function lastLabel(world, row) {
  if (!row || !row.last) return '';
  return displayName(world, row.last);
}

function snapshotRow(world, st, q, now) {
  const row = rowAt(st, q.id);
  const pouch = pouchCount(q);
  const last = lastLabel(world, row);
  return [
    q.id,
    row.digs,
    pouch,
    row.dry,
    cooldownLeft(row, now),
    last,
  ];
}

export function snapshot(world) {
  const st = existingState(world);
  if (!st) return undefined;
  const living = livingHumans(world);
  if (!living || !living.length) return undefined;
  const now = finiteTime(world);
  const rows = [];
  for (const q of living) {
    rows.push(snapshotRow(world, st, q, now));
  }
  if (!rows.length) return undefined;
  return { r: rows };
}

export default { id: 'fossil-dig', on: true, init, input, snapshot };
