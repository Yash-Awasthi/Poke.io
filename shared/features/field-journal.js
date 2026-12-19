// BR-8-1a Field journal: a per-player wildlife sketch album filled by observing wild creatures.
//
// Shared session state is keyed on the world via a WeakMap; zero world RNG, no DOM, no Date.
// Observing a living wild (never a boss) within 220 px sketches its form once per player: the
// first sketch of any form pays one level chunk of EXP and narrates the sighting. Each region
// counts distinct forms sketched there, and reaching 5 distinct forms awards that region's field
// stamp: bond +1 and one Rare Candy orb 30 px to the right, once per region per player.

import { REGIONS } from '../regions.js';

// Frozen gameplay constants.
const SKETCH_R = 220;
const STAMP_NEED = 5;
const REGION_COUNT = REGIONS.length;
const SNAPSHOT_CAP = 16;
const TOTAL_CAP = 999;
const COMBO_MIN = 3;
const STAMP_ORB_DX = 30;
const OP_INSPECT = 'inspect';
const OP_STAMP = 'stamp';
const MAX_STAMP_BIT = 30;

// Per-world state: WeakMap keyed by the world object. Never stored on world.featureState.
const S = new WeakMap();

/**
 * Return the per-world state container, creating it lazily when `create` is true.
 * Non-object worlds are ignored so stray hook calls never throw.
 */
function stateOf(world, create) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  let st = S.get(world);
  if (!st && create) {
    st = { rows: new Map() };
    S.set(world, st);
  }
  return st || null;
}

/** Build a fresh per-player journal row. */
function newRow() {
  return {
    forms: new Set(),
    regions: new Map(),
    stamps: 0,
    total: 0,
    lx: 0,
    ly: 0,
    lastTxtT: 0,
  };
}

/** Fetch or lazily create the journal row for a real player id. */
function rowFor(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = newRow();
    st.rows.set(pid, row);
  }
  return row;
}

/** Resolve `p` to the live human player entry owned by `world`, or null. */
function realPlayer(world, p) {
  if (!world || !world.players || !p) return null;
  const me = world.players.get(p.id);
  if (!me || me !== p) return null;
  if (p.bot || p.wild || p.npc || p.dead) return null;
  return me;
}

/** True when `region` is a valid 0-based region index. */
function validRegion(region) {
  return Number.isInteger(region) && region >= 0 && region < REGION_COUNT;
}

/** Region display name with a deterministic fallback when REGIONS has no entry. */
function stampName(region) {
  const r = REGIONS[region];
  return (r && r.n) || 'Region ' + region;
}

/** Single-bit mask for a valid region index, or 0 when out of range. */
function stampBit(region) {
  if (!validRegion(region) || region > MAX_STAMP_BIT) return 0;
  return 1 << region;
}

/** True when the row already carries the stamp bit for `region`. */
function hasStamp(row, region) {
  const bit = stampBit(region);
  return !!(row && bit && (row.stamps & bit));
}

/** Count set bits in the non-negative stamp mask. */
function countBits(mask) {
  let n = 0;
  let v = mask | 0;
  while (v) {
    v &= v - 1;
    n++;
  }
  return n;
}

/** Push an unpositioned narration line for the player and advance its text clock. */
function say(world, row, me, text) {
  if (row) row.lastTxtT = typeof world.time === 'number' ? world.time : 0;
  if (!Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: me.id, s: text });
}

/** Push a positioned narration line for the player and advance its text clock. */
function sayAt(world, row, me, x, y, text) {
  if (row) row.lastTxtT = typeof world.time === 'number' ? world.time : 0;
  if (!Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: me.id, x, y, s: text });
}

/** Lazily obtain the region's distinct-form set inside a row. */
function regionSet(row, region) {
  let set = row.regions.get(region);
  if (!set) {
    set = new Set();
    row.regions.set(region, set);
  }
  return set;
}

/** Cheap axis reject plus exact radius test against the sketch range. */
function inSketchRange(q, me) {
  const dx = q.x - me.x;
  const dy = q.y - me.y;
  if (Math.abs(dx) > SKETCH_R || Math.abs(dy) > SKETCH_R) return false;
  return Math.hypot(dx, dy) <= SKETCH_R;
}

/** True for a living wild creature that is not a boss. */
function isSketchable(q) {
  return !!(q && q.wild && !q.boss && !q.dead);
}

/** Canonical form key for a wild creature: its form when present, otherwise its species. */
function formKey(q) {
  return String(q.form || q.sp);
}

/** Current region index of a player entity, or -1 when coordinates are unusable. */
function playerRegion(world, p) {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return -1;
  const region = world.regionOf(p.x, p.y);
  return validRegion(region) ? region : -1;
}

/** Distinct forms sketched in one region, capped at the stamp threshold. */
function haveInRegion(row, region) {
  const set = row ? row.regions.get(region) : null;
  return Math.min(STAMP_NEED, set ? set.size : 0);
}

/** Region used to file one sketched wild: its own region, falling back to the observer's. */
function sketchRegion(world, q, fallback) {
  if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return fallback;
  const qr = world.regionOf(q.x, q.y);
  return validRegion(qr) ? qr : fallback;
}

/**
 * Record one newly observed wild form on the player's row, pay its EXP chunk, and return
 * the narration line for that sketch.
 */
function recordSketch(world, me, row, q, fallbackRegion) {
  const key = formKey(q);
  row.forms.add(key);
  row.total++;
  const qr = sketchRegion(world, q, fallbackRegion);
  if (qr >= 0) regionSet(row, qr).add(key);
  world.gain(me, world.lvlChunk(me));
  return 'Sketched ' + world.spName(q) + '! (' + row.total + ' sketches)';
}

/**
 * Emit narration for the sketches recorded in one tick. One or two sketches each narrate
 * individually; three or more coalesce into the last line with a "+N more" suffix.
 */
function flushSketchNarration(world, row, me, count, first, last) {
  if (count === 1) {
    say(world, row, me, first);
  } else if (count === 2) {
    say(world, row, me, first);
    say(world, row, me, last);
  } else if (count >= COMBO_MIN) {
    say(world, row, me, last + ' +' + (count - 1) + ' more');
  }
}

/**
 * Sketch every newly seen wild form around `me`, pay one level chunk per new form,
 * and narrate the sightings. Returns the number of new sketches recorded this tick.
 */
function scanWilds(world, me, row, myRegion) {
  let count = 0;
  let first = '';
  let last = '';
  for (const q of world.players.values()) {
    if (!isSketchable(q)) continue;
    if (!inSketchRange(q, me)) continue;
    if (row.forms.has(formKey(q))) continue;
    const msg = recordSketch(world, me, row, q, myRegion);
    count++;
    if (count === 1) first = msg;
    last = msg;
  }
  flushSketchNarration(world, row, me, count, first, last);
  return count;
}

/** Run one observation pass for a verified human: scan nearby wilds, then check the stamp. */
function observe(world, me, st) {
  const row = rowFor(st, me.id);
  row.lx = me.x;
  row.ly = me.y;
  const myRegion = playerRegion(world, me);
  if (myRegion < 0) return;
  scanWilds(world, me, row, myRegion);
  checkStamp(world, me, row, myRegion);
}

/**
 * Award the region stamp when the row holds enough distinct forms there and the bit is not
 * yet set: set the bit, bond +1, one Rare Candy orb 30 px right, and a positioned txt.
 */
function checkStamp(world, me, row, region) {
  if (!validRegion(region)) return false;
  const set = row.regions.get(region);
  if (!set || set.size < STAMP_NEED) return false;
  const bit = stampBit(region);
  if (!bit || (row.stamps & bit)) return false;
  row.stamps |= bit;
  world.gainBond(me, 1);
  const sx = Math.round(me.x);
  const sy = Math.round(me.y);
  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb('rare-candy', sx + STAMP_ORB_DX, sy);
  }
  const text = stampName(region) + ' field stamp earned! +' + STAMP_NEED + ' sketches, bond +1';
  sayAt(world, row, me, sx, sy, text);
  return true;
}

/** Build the inspect narration text for a row (or zero totals when no row exists yet). */
function inspectText(row) {
  const total = row ? row.total : 0;
  const stamps = row ? row.stamps : 0;
  const line =
    'Field journal: ' + total + ' sketches, ' + countBits(stamps) + '/' + REGION_COUNT + ' region stamps.';
  return line;
}

/** Build the current-region progress narration text for a row. */
function stampText(world, me, row) {
  const region = playerRegion(world, me);
  const have = haveInRegion(row, region);
  const mark = hasStamp(row, region) ? ' (stamped)' : '';
  return stampName(region) + ': ' + have + '/' + STAMP_NEED + ' sketches' + mark + '.';
}

/** Resolve a feature input message to a supported op name, or null when unsupported. */
function resolveOp(msg) {
  if (!msg || typeof msg !== 'object') return null;
  const op = msg.op;
  if (op === OP_INSPECT) return OP_INSPECT;
  if (op === OP_STAMP) return OP_STAMP;
  return null;
}

/** Drop journal rows whose player ids have left the world. */
function pruneRows(world, st) {
  if (!world.players) return;
  for (const pid of st.rows.keys()) {
    if (!world.players.has(pid)) st.rows.delete(pid);
  }
}

/** Collect the capped snapshot rows for all current players with journal progress. */
function collectRows(world, st) {
  const rows = [];
  for (const [pid, row] of st.rows) {
    if (rows.length >= SNAPSHOT_CAP) break;
    const entry = snapshotRow(world, pid, row);
    if (entry) rows.push(entry);
  }
  return rows;
}

/** Build one snapshot row for a current player, or null when it should be omitted. */
function snapshotRow(world, pid, row) {
  if (!row) return null;
  if (!(row.total > 0) && row.stamps === 0) return null;
  const pl = world.players.get(pid);
  if (!pl) return null;
  const region = playerRegion(world, pl);
  const total = Math.min(TOTAL_CAP, row.total);
  return [pid, total, row.stamps, region, haveInRegion(row, region)];
}

export default {
  id: 'field-journal',
  on: true,

  /** Allocate the per-world state container (rows are created lazily per player). */
  init(world) {
    stateOf(world, true);
  },

  /**
   * Passive observation hook, called for each player in the world loop.
   * Bots, wilds, npcs, dead players and unknown player objects are ignored.
   */
  playerTick(world, p, dt) {
    const me = realPlayer(world, p);
    if (!me) return;
    const st = stateOf(world, true);
    if (!st) return;
    observe(world, me, st);
  },

  /** Per-tick maintenance: drop rows for player ids no longer present in the world. */
  tick(world, dt) {
    const st = stateOf(world, false);
    if (!st) return;
    pruneRows(world, st);
  },

  /** Handle `inspect` and `stamp` ops for real human players; everything else is silent. */
  input(world, p, msg) {
    const op = resolveOp(msg);
    if (!op) return;
    const me = realPlayer(world, p);
    if (!me) return;
    const st = stateOf(world, false);
    const row = st ? st.rows.get(me.id) || null : null;
    if (op === OP_INSPECT) {
      say(world, row, me, inspectText(row));
      return;
    }
    say(world, row, me, stampText(world, me, row));
  },

  /**
   * Client-facing album rows: `{ r: [[pid, total, stamps, region, have], ...] }`
   * capped at 16 entries; omitted (undefined) when no player has journal progress.
   */
  snapshot(world, p) {
    const st = stateOf(world, false);
    if (!st || !st.rows.size || !world || !world.players) return undefined;
    const rows = collectRows(world, st);
    return rows.length ? { r: rows } : undefined;
  },
};
