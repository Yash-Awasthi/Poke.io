// Bond gifts and keepsakes (requirement 15, second slice).
// Players can gift the held item in hand to their active partner for bond, and a Friendly or
// better partner drops a deterministic keepsake orb while walking. Shared by client and server:
// zero world.rand(), zero Math.random, zero Date, no DOM, no Node APIs. Per-world state lives in
// a WeakMap keyed by the world so feature snapshots never touch world.featureState.

import { BOND, clampBond, bondTier } from '../../../friendship.js';
import { HELD_NAMES } from '../../../items.js';

export const FEATURE_ID = 'bond-gifts';

// Gift tuning.
export const GIFT_BOND = 12;
export const GIFT_CD = 20;

// Keepsake walking tuning.
export const KEEP_FRIENDLY = BOND.friendly;
export const KEEP_BONDED = BOND.bonded;
export const KEEP_STEP_FRIENDLY = 500;
export const KEEP_STEP_BONDED = 350;
export const KEEP_OFFSET_X = 36;
export const KEEP_WINDOW = 60;
export const KEEP_WINDOW_MAX = 3;
export const KEEP_LIVE_MAX = 6;
export const KEEP_DROP_GATE = 1;
export const KEEP_LIVE_ROW_CAP = 16;
export const KEEP_TELEPORT_GUARD = 300;
export const SEPARATE_OFFSET_X = -30;
export const SEPARATE_ORB = 'rare-candy';

// Frozen keepsake treat table: mostly EXP orbs, one mystery orb slot, a rare candy, then the
// first six held items so bonded partners occasionally hand back useful gear.
const HELD_KEYS = Object.freeze((Array.isArray(HELD_NAMES) ? HELD_NAMES : Object.keys(HELD_NAMES || {})).slice(0, 6));
export const KEEPSAKES = Object.freeze(['e', 'e', 'e', 'x', 'e', 'rare-candy', ...HELD_KEYS]);

// Frozen narration strings.
export const TXT_NO_GIFT = 'is still happy about the last gift.';
export const TXT_EMPTY = 'You have nothing to give';
export const TXT_LOVED = 'loved the';
export const TXT_BOND_GAIN = '(+12 bond)';
export const TXT_PEAK = 'could not be closer to you.';
export const TXT_SEPARATE = 'are inseparable!';
export const TXT_KEEPSAKE = 'brought you a keepsake!';
export const TXT_INSPECT = 'Bond with';

// Locate the live player row for hooks that receive a message or per-player tick. Fake players
// used by the smoke harness (not present in world.players, or bots/npcs/wild/dead) are ignored.
export function activePlayer(world, p) {
  if (!world || typeof world !== 'object' || !p || typeof p !== 'object') return null;
  const map = world.players;
  if (!map || typeof map.get !== 'function') return null;
  const me = map.get(p.id);
  if (!me || me !== p) return null;
  if (p.bot || p.wild || p.npc || p.dead) return null;
  return me;
}

// Per-world state: Map of player id -> row. Kept in a WeakMap, never on the world object.
export const S = new WeakMap();

export function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

export function freshRow(p) {
  const x = Number.isFinite(p.x) ? p.x : 0;
  const y = Number.isFinite(p.y) ? p.y : 0;
  return {
    lx: x,
    ly: y,
    dist: 0,
    drops: 0,
    gT: 0,
    cd: 0,
    ribbon: false,
    gifts: 0,
    keep: [],
    dropT: 0,
    winT: 0,
    winN: 0,
  };
}

export function rowOf(world, p) {
  const rows = stateOf(world).rows;
  let row = rows.get(p.id);
  if (!row) {
    row = freshRow(p);
    rows.set(p.id, row);
  }
  return row;
}

// Local FNV-1a hash, same shape as shared/worldevents.js hash32. Deterministic across hosts.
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

export function nowOf(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

export function pxOf(p) {
  return Number.isFinite(p.x) ? p.x : 0;
}

export function pyOf(p) {
  return Number.isFinite(p.y) ? p.y : 0;
}

// Display species name for the active partner, with safe fallbacks for minimal test worlds.
export function monName(world, p) {
  let name = '';
  if (world && typeof world.spName === 'function') {
    try {
      name = world.spName(p);
    } catch {
      name = '';
    }
  }
  if (!name && p && typeof p.name === 'string' && p.name) name = p.name;
  return String(name || 'Partner');
}

export function trainerName(p) {
  return p && typeof p.name === 'string' && p.name ? p.name : 'Trainer';
}

export function itemName(id) {
  if (HELD_NAMES && !Array.isArray(HELD_NAMES) && typeof HELD_NAMES === 'object') {
    const n = HELD_NAMES[id];
    if (typeof n === 'string' && n) return n;
  }
  return String(id);
}

export function pushTxt(world, p, s) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

export function pushFeed(world, s) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s });
}

// Spawn one orb through the world helper and return its id, if the world tracks one.
export function spawnTracked(world, kind, x, y) {
  if (!world || typeof world.spawnOrb !== 'function') return null;
  let spawned = null;
  try {
    spawned = world.spawnOrb(kind, x, y);
  } catch {
    return null;
  }
  if (spawned && typeof spawned === 'object' && Number.isFinite(spawned.id)) return spawned.id;
  // Orb ids come from world.oid++ and land as keys in world.orbs; pick the newest key.
  const orbs = world.orbs;
  if (!orbs || typeof orbs.keys !== 'function') return null;
  let best = null;
  for (const k of orbs.keys()) {
    const n = Number(k);
    if (Number.isFinite(n) && (best === null || n > best)) best = n;
  }
  return best;
}

// Remove keepsake ids whose orbs have already been picked up or expired.
