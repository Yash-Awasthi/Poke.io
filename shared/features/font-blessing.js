// 50-2a Font blessing: type resonance on credited KOs and catches from attuned fonts.
//
// Card 50-1a writes the regional font mask to `p.fonts` (bit `r` = region index `r`
// attuned). This feature reads that mask, re-derives the same region-to-type mapping
// from `world.seed` and the frozen TYPE_KEYS order, and pays resonance orbs whenever
// a living human earns credit for a wild KO or catch whose species types include an
// attuned font type. Pure function of the seed: no RNG, clocks, DOM or Node APIs.

import { TYPE_COLORS } from '../rules.js';
import { REGIONS } from '../regions.js';

const TYPE_KEYS = Object.freeze(Object.keys(TYPE_COLORS));
const RES_NEED = 4;
const RARE_EVERY = 12;
const ORB_DX = 24;
const HUMANS_MAX = 4;
const TYPE_NAME_MAX = 8;
const REGION_CAP = 25;

const TXT = Object.freeze({
  none: 'none',
  matched: (type, n, next) => `${type} font resonance ${n} (next at ${next}).`,
  milestone: (type, n, kind) => `${type} font resonance x${n}: ${kind === 'rare-candy' ? 'Rare Candy' : 'EXP orb'} dropped!`,
  inspect: (count, left, last) => `Font resonance: ${count} hits, last ${last} — next orb in ${left}.`,
});

/**
 * Local FNV-1a hash, identical to shared/features/bond-gifts.js lines 100-115.
 * Kept local so the seed-to-type mapping is isolated from shared helper changes
 * and stays byte-for-byte compatible with type-font.js buildFonts.
 *
 * @param {...*} parts Values stringified in order and folded into the hash.
 * @returns {number} Unsigned 32-bit hash.
 */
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

/**
 * Real human trainer predicate: not a wild mon, NPC or bot, and has an id.
 *
 * @param {object|null|undefined} p Candidate player row.
 * @returns {boolean} True when the row belongs to a human trainer.
 */
function human(p) {
  return !!p && !p.wild && !p.npc && !p.bot && p.id != null;
}

/**
 * Finite number or 0; prevents NaN/Infinity from poisoning persisted counters
 * or orb coordinates.
 *
 * @param {*} v Candidate numeric value.
 * @returns {number} `v` when finite, otherwise 0.
 */
function finite(v) {
  return Number.isFinite(v) ? v : 0;
}

/**
 * Region index -> type key. Uses the exact hash strings and TYPE_KEYS order
 * shared with type-font.js buildFonts so both features agree on every region.
 *
 * @param {number} seed World seed.
 * @param {number} r Region index in `0..REGIONS.length-1`.
 * @returns {string|null} Type key, or null when no types are available.
 */
function fontTypeFor(seed, r) {
  if (!TYPE_KEYS.length) return null;
  return TYPE_KEYS[hash32(seed, 'font-type', r) % TYPE_KEYS.length];
}

/**
 * Expand a player's `p.fonts` bitmask into the ordered list of attuned type
 * keys. Bits outside the 25-region range are ignored; duplicate type keys are
 * folded while preserving first-seen order.
 *
 * @param {number} seed World seed.
 * @param {number} mask Unsigned 32-bit font attunement mask.
 * @returns {string[]} Ordered unique attuned type keys.
 */
function attunedTypes(seed, mask) {
  if (!mask) return [];
  const out = [];
  const cap = Math.min(REGIONS.length, REGION_CAP);
  for (let r = 0; r < cap; r++) {
    if (!(mask & (1 << r))) continue;
    const type = fontTypeFor(seed, r);
    if (type && !out.includes(type)) out.push(type);
  }
  return out;
}

/**
 * Safe species-type lookup: resolve a dex alias via species[sp].base, then
 * read pokemon[base].t. Mirrors seasonal-bounty.js speciesTypes without
 * throwing on missing data rows or malformed events.
 *
 * @param {object} world World object holding `d.species` and `d.pokemon`.
 * @param {object} ev KO or catch event carrying `sp`.
 * @returns {string[]} Species type array, or an empty array.
 */
function speciesTypes(world, ev) {
  if (!ev || typeof ev.sp !== 'string' || !ev.sp) return [];
  const row = world?.d?.species?.[ev.sp];
  const base = row && typeof row.base === 'string' && row.base ? row.base : ev.sp;
  const pk = world?.d?.pokemon?.[base];
  return Array.isArray(pk?.t) ? pk.t : [];
}

// Per-world narration state keyed by the world object. Only `hits` is kept per
// player; persistent progression lives on the player (`fontRes`, `fontResType`).
const states = new WeakMap();

/**
 * Fetch or lazily create the state for an object world.
 *
 * @param {object} world World object used as WeakMap key.
 * @returns {{ rows: Map }|null} Per-world state, or null for invalid worlds.
 */
function stateFor(world) {
  if (!world || typeof world !== 'object') return null;
  let st = states.get(world);
  if (!st) {
    st = { rows: new Map() };
    states.set(world, st);
  }
  return st;
}

/**
 * Fetch or lazily create the per-player narration row.
 *
 * @param {object} world World object.
 * @param {object} p Human player row with an id.
 * @returns {{ hits: number }} Row whose `hits` counts narration lines paid.
 */
function rowOf(world, p) {
  const st = stateFor(world);
  if (!st) return { hits: 0 };
  let row = st.rows.get(p.id);
  if (!row) {
    row = { hits: 0 };
    st.rows.set(p.id, row);
  }
  return row;
}

/**
 * Append a personal text line directed at player `p` through `world.fx`.
 *
 * @param {object} world World object whose `fx` array receives the line.
 * @param {object} p Recipient player row.
 * @param {string} s Short message text.
 * @returns {void}
 */
function pushTxt(world, p, s) {
  if (!Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

/**
 * Derive the credited player id from a wild KO or catch event, or 0 when the
 * event is not one that pays font resonance.
 *
 * @param {object} ev Event with `k` and credit fields.
 * @returns {number} Credited player id, or 0.
 */
function creditedPid(ev) {
  if (ev.k === 'ko' && ev.w === 1 && ev.by > 0) return ev.by;
  if (ev.k === 'catch' && ev.id > 0) return ev.id;
  return 0;
}

/**
 * Normalize the stored fonts mask to an unsigned 32-bit integer.
 *
 * @param {object} p Player row that may carry `fonts`.
 * @returns {number} Unsigned mask, or 0 when missing/invalid.
 */
function maskOf(p) {
  return Number.isFinite(p.fonts) ? (p.fonts >>> 0) : 0;
}

/**
 * Normalized non-negative integer resonance counter for a player.
 *
 * @param {object} p Player row that may carry `fontRes`.
 * @returns {number} Whole-number count, never negative.
 */
function resCount(p) {
  return Math.max(0, Math.floor(finite(p.fontRes)));
}

/**
 * Hits remaining until the next orb drop (RES_NEED when count aligns to 0).
 *
 * @param {number} count Current resonance count.
 * @returns {number} Remaining hits in `1..RES_NEED`.
 */
function nextIn(count) {
  return RES_NEED - (count % RES_NEED);
}

/**
 * First species type present in the attuned type list.
 *
 * @param {string[]} types Species type array.
 * @param {string[]} active Attuned type keys in region order.
 * @returns {string|null} Matched type key, or null when none match.
 */
function firstMatch(types, active) {
  for (const t of types) {
    if (active.includes(t)) return t;
  }
  return null;
}

/**
 * Initialize per-world narration state. Safe on the smoke fake world; calling
 * twice keeps the existing state instead of resetting counters.
 *
 * @param {object} world World object.
 * @returns {void}
 */
function init(world) {
  if (!world || typeof world !== 'object') return;
  if (states.has(world)) return;
  states.set(world, { rows: new Map() });
}

/**
 * Pay one resonance hit when a living human is credited with a wild KO or
 * catch whose species types include an attuned font type. Every RES_NEEDth
 * hit drops an EXP orb beside the player; every RARE_EVERYth hit drops a
 * Rare Candy instead. Other events, non-humans, dead players and players
 * with no attuned fonts are ignored silently.
 *
 * @param {object} world World object.
 * @param {object} ev Game event (`ko` with `w === 1` or `catch`).
 * @returns {void}
 */
function onEvent(world, ev) {
  if (!world || typeof world !== 'object' || !ev || typeof ev !== 'object') return;

  const pid = creditedPid(ev);
  if (!pid) return;

  const p = world.players?.get?.(pid);
  if (!human(p) || p.dead) return;

  const mask = maskOf(p);
  if (!mask) return;

  const active = attunedTypes(world.seed, mask);
  if (!active.length) return;

  const types = speciesTypes(world, ev);
  if (!types.length) return;

  const type = firstMatch(types, active);
  if (!type) return;

  const count = resCount(p) + 1;
  p.fontRes = count;
  p.fontResType = String(type).slice(0, TYPE_NAME_MAX);
  rowOf(world, p).hits++;

  if (count % RES_NEED !== 0) {
    const next = count + nextIn(count);
    pushTxt(world, p, TXT.matched(type, count, next));
    return;
  }

  const kind = count % RARE_EVERY === 0 ? 'rare-candy' : 'e';
  if (typeof world.spawnOrb === 'function') {
    const x = Math.round(finite(p.x)) + ORB_DX;
    const y = Math.round(finite(p.y));
    world.spawnOrb(kind, x, y);
  }
  pushTxt(world, p, TXT.milestone(type, count, kind));
}

/**
 * Inspect request: report cumulative resonance count, last matched type and
 * the remaining hits until the next orb. Unknown ops are silent.
 *
 * @param {object} world World object.
 * @param {object} p Player row issuing the request.
 * @param {object} msg Client message expected to carry `op: 'inspect'`.
 * @returns {void}
 */
function input(world, p, msg) {
  if (!world || typeof world !== 'object') return;
  if (!msg || msg.op !== 'inspect') return;
  if (!human(p)) return;

  const count = resCount(p);
  const left = nextIn(count);
  const last = p.fontResType || TXT.none;
  pushTxt(world, p, TXT.inspect(count, left, last));
}

/**
 * Snapshot rows: `[id, count, nextIn, lastType]` for up to HUMANS_MAX living
 * humans sorted by id. Returns undefined when no living human is present.
 *
 * @param {object} world World object.
 * @returns {{ r: Array<Array<number|string>> }|undefined} Snapshot fragment.
 */
function snapshot(world) {
  if (!world || typeof world !== 'object') return;
  const players = world.players;
  if (!players || typeof players.values !== 'function') return;

  const living = [];
  for (const q of players.values()) {
    if (!human(q) || q.dead) continue;
    living.push(q);
  }
  if (!living.length) return;

  living.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const rows = [];
  for (let i = 0; i < living.length && rows.length < HUMANS_MAX; i++) {
    const q = living[i];
    const count = resCount(q);
    const next = nextIn(count);
    const last = typeof q.fontResType === 'string' ? q.fontResType.slice(0, TYPE_NAME_MAX) : '';
    rows.push([q.id, count, next, last]);
  }
  if (!rows.length) return;
  return { r: rows };
}

export default { id: 'font-blessing', on: true, init, input, onEvent, snapshot };
