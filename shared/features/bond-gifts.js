// Bond gifts and keepsakes (requirement 15, second slice).
// Players can gift the held item in hand to their active partner for bond, and a Friendly or
// better partner drops a deterministic keepsake orb while walking. Shared by client and server:
// zero world.rand(), zero Math.random, zero Date, no DOM, no Node APIs. Per-world state lives in
// a WeakMap keyed by the world so feature snapshots never touch world.featureState.

import { BOND, clampBond, bondTier } from '../friendship.js';
import { HELD_NAMES } from '../items.js';

const FEATURE_ID = 'bond-gifts';

// Gift tuning.
const GIFT_BOND = 12;
const GIFT_CD = 20;

// Keepsake walking tuning.
const KEEP_FRIENDLY = BOND.friendly;
const KEEP_BONDED = BOND.bonded;
const KEEP_STEP_FRIENDLY = 500;
const KEEP_STEP_BONDED = 350;
const KEEP_OFFSET_X = 36;
const KEEP_WINDOW = 60;
const KEEP_WINDOW_MAX = 3;
const KEEP_LIVE_MAX = 6;
const KEEP_DROP_GATE = 1;
const KEEP_LIVE_ROW_CAP = 16;
const KEEP_TELEPORT_GUARD = 300;
const SEPARATE_OFFSET_X = -30;
const SEPARATE_ORB = 'rare-candy';

// Frozen keepsake treat table: mostly EXP orbs, one mystery orb slot, a rare candy, then the
// first six held items so bonded partners occasionally hand back useful gear.
const HELD_KEYS = Object.freeze(
  (Array.isArray(HELD_NAMES) ? HELD_NAMES : Object.keys(HELD_NAMES || {})).slice(0, 6)
);
const KEEPSAKES = Object.freeze(['e', 'e', 'e', 'x', 'e', 'rare-candy', ...HELD_KEYS]);

// Frozen narration strings.
const TXT_NO_GIFT = 'is still happy about the last gift.';
const TXT_EMPTY = 'You have nothing to give';
const TXT_LOVED = 'loved the';
const TXT_BOND_GAIN = '(+12 bond)';
const TXT_PEAK = 'could not be closer to you.';
const TXT_SEPARATE = 'are inseparable!';
const TXT_KEEPSAKE = 'brought you a keepsake!';
const TXT_INSPECT = 'Bond with';

// Locate the live player row for hooks that receive a message or per-player tick. Fake players
// used by the smoke harness (not present in world.players, or bots/npcs/wild/dead) are ignored.
function activePlayer(world, p) {
  if (!world || typeof world !== 'object' || !p || typeof p !== 'object') return null;
  const map = world.players;
  if (!map || typeof map.get !== 'function') return null;
  const me = map.get(p.id);
  if (!me || me !== p) return null;
  if (p.bot || p.wild || p.npc || p.dead) return null;
  return me;
}

// Per-world state: Map of player id -> row. Kept in a WeakMap, never on the world object.
const S = new WeakMap();

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st;
}

function freshRow(p) {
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

function rowOf(world, p) {
  const rows = stateOf(world).rows;
  let row = rows.get(p.id);
  if (!row) {
    row = freshRow(p);
    rows.set(p.id, row);
  }
  return row;
}

// Local FNV-1a hash, same shape as shared/worldevents.js hash32. Deterministic across hosts.
function hash32(...parts) {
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

function nowOf(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

function pxOf(p) {
  return Number.isFinite(p.x) ? p.x : 0;
}

function pyOf(p) {
  return Number.isFinite(p.y) ? p.y : 0;
}

// Display species name for the active partner, with safe fallbacks for minimal test worlds.
function monName(world, p) {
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

function trainerName(p) {
  return p && typeof p.name === 'string' && p.name ? p.name : 'Trainer';
}

function itemName(id) {
  if (HELD_NAMES && !Array.isArray(HELD_NAMES) && typeof HELD_NAMES === 'object') {
    const n = HELD_NAMES[id];
    if (typeof n === 'string' && n) return n;
  }
  return String(id);
}

function pushTxt(world, p, s) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

function pushFeed(world, s) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'feed', s });
}

// Spawn one orb through the world helper and return its id, if the world tracks one.
function spawnTracked(world, kind, x, y) {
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
function pruneKeep(world, row) {
  const orbs = world && world.orbs;
  if (!row.keep || !row.keep.length) return;
  if (!orbs || typeof orbs.has !== 'function') {
    row.keep = [];
    return;
  }
  row.keep = row.keep.filter(id => orbs.has(id));
}

// Drop one deterministic keepsake orb beside the player and narrate it once.
function dropKeepsake(world, p, row) {
  const h = hash32(world.seed, 'keepsake', p.id, row.drops);
  const kind = KEEPSAKES[h % KEEPSAKES.length];
  const ox = Math.round(pxOf(p)) + KEEP_OFFSET_X;
  const oy = Math.round(pyOf(p));
  const orbId = spawnTracked(world, kind, ox, oy);
  if (orbId !== null) row.keep.push(orbId);
  row.drops++;
  row.winN++;
  pushTxt(world, p, `${monName(world, p)} ${TXT_KEEPSAKE}`);
}

function gift(world, p, row) {
  const now = nowOf(world);
  const mon = monName(world, p);
  if (now < row.cd) {
    pushTxt(world, p, `${mon} ${TXT_NO_GIFT}`);
    return;
  }
  if (typeof p.item !== 'string' || !p.item) {
    pushTxt(world, p, `${TXT_EMPTY} ${mon}.`);
    return;
  }
  const before = clampBond(p.bd);
  if (before >= BOND.max) {
    pushTxt(world, p, `${mon} ${TXT_PEAK}`);
    return;
  }
  const gave = p.item;
  p.item = null;
  row.gT = now;
  row.gifts++;
  row.cd = now + GIFT_CD;
  world.gainBond(p, GIFT_BOND);
  pushTxt(world, p, `${mon} ${TXT_LOVED} ${itemName(gave)}! ${TXT_BOND_GAIN}`);
  if (clampBond(p.bd) >= BOND.max && !row.ribbon) {
    row.ribbon = true;
    pushFeed(world, `${trainerName(p)} and ${mon} ${TXT_SEPARATE}`);
    spawnTracked(
      world,
      SEPARATE_ORB,
      Math.round(pxOf(p)) + SEPARATE_OFFSET_X,
      Math.round(pyOf(p))
    );
  }
}

function inspect(world, p, row) {
  const bd = clampBond(p.bd);
  const tier = bondTier(bd);
  pushTxt(
    world,
    p,
    `${TXT_INSPECT} ${monName(world, p)}: ${bd}/${BOND.max} (${tier.n}). Gifts: ${row.gifts}. Keepsakes: ${row.drops}.`
  );
}

function init(world) {
  if (world && typeof world === 'object') stateOf(world);
}

function tick(world) {
  if (!world || typeof world !== 'object') return;
  const st = S.get(world);
  if (!st) return;
  const players = world.players;
  for (const pid of Array.from(st.rows.keys())) {
    if (!players || typeof players.has !== 'function' || !players.has(pid)) st.rows.delete(pid);
  }
}

function playerTick(world, p, dt) {
  const me = activePlayer(world, p);
  if (!me) return;
  const row = rowOf(world, p);
  const x = pxOf(p);
  const y = pyOf(p);
  const d = Math.hypot(x - row.lx, y - row.ly);
  row.lx = x;
  row.ly = y;
  // Teleports (fly, fast travel, respawn) and inactive activities do not earn walk credit.
  if (!(d > 0) || d > KEEP_TELEPORT_GUARD) return;
  if (p.duel || p.race || world.over || world.mode === 'br') return;
  const bd = clampBond(p.bd);
  if (bd < KEEP_FRIENDLY) return;
  row.dist += d;
  const interval = bd >= KEEP_BONDED ? KEEP_STEP_BONDED : KEEP_STEP_FRIENDLY;
  if (row.dist < interval) return;
  const now = nowOf(world);
  if (now - row.winT >= KEEP_WINDOW) {
    row.winT = now;
    row.winN = 0;
  }
  if (row.winN >= KEEP_WINDOW_MAX) return;
  pruneKeep(world, row);
  if (row.keep.length >= KEEP_LIVE_MAX) return;
  if (now < row.dropT) return;
  row.dist -= interval;
  row.dropT = now + KEEP_DROP_GATE;
  dropKeepsake(world, p, row);
}

function input(world, p, msg) {
  const me = activePlayer(world, p);
  if (!me) return;
  if (!msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (op === 'gift') {
    gift(world, p, rowOf(world, p));
  } else if (op === 'inspect') {
    inspect(world, p, rowOf(world, p));
  }
}

function snapshot(world) {
  if (!world || typeof world !== 'object') return undefined;
  const st = S.get(world);
  if (!st || !st.rows.size) return undefined;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return undefined;
  const rows = [];
  for (const [pid, row] of st.rows) {
    if (rows.length >= KEEP_LIVE_ROW_CAP) break;
    const pl = players.get(pid);
    if (!pl) continue;
    if (!(row.drops || row.gifts || row.ribbon)) continue;
    rows.push([pid, clampBond(pl.bd), row.drops, row.gifts, row.ribbon ? 1 : 0]);
  }
  if (!rows.length) return undefined;
  return { g: rows };
}

export default {
  id: FEATURE_ID,
  on: true,
  init,
  tick,
  playerTick,
  input,
  snapshot,
};
