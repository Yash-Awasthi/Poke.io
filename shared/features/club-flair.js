// Club-only flair cosmetics (user_requirement.md item 29 / BR-CLUBS-S2).
// Each club has two personal flair rows unlocked by club tokens earned from the
// player's own world events: site discovery +1, relic find +2, any orb pickup +1,
// wild knockout +1. State is per world and never touches profiles or world RNG.

import { CLUBS } from '../clubs.js';

// ---------------------------------------------------------------------------
// Frozen tables: two flair rows per club, index-aligned with CLUBS
// ---------------------------------------------------------------------------

export const CLUB_FLAIR = Object.freeze([
  Object.freeze({
    tint: 'green',
    rows: Object.freeze([
      Object.freeze({ id: 'tb-trail', n: 'Trail Pennant', need: 3, glyph: '▲' }),
      Object.freeze({ id: 'tb-summit', n: 'Summit Banner', need: 8, glyph: '★' }),
    ]),
  }),
  Object.freeze({
    tint: 'amber',
    rows: Object.freeze([
      Object.freeze({ id: 'cc-pouch', n: 'Keepsake Pouch', need: 3, glyph: '◆' }),
      Object.freeze({ id: 'cc-vault', n: 'Vault Crest', need: 8, glyph: '✦' }),
    ]),
  }),
  Object.freeze({
    tint: 'info',
    rows: Object.freeze([
      Object.freeze({ id: 'il-gauntlet', n: 'Iron Gauntlet', need: 3, glyph: '✚' }),
      Object.freeze({ id: 'il-crown', n: 'League Crown', need: 8, glyph: '♛' }),
    ]),
  }),
  Object.freeze({
    tint: 'gold',
    rows: Object.freeze([
      Object.freeze({ id: 'hz-ridge', n: 'Ridge Flag', need: 3, glyph: '➤' }),
      Object.freeze({ id: 'hz-horizon', n: 'Horizon Star', need: 8, glyph: '✧' }),
    ]),
  }),
]);

// Frozen one-line message table.
const TXT = Object.freeze({
  unknownClub: 'Unknown club.',
  notHuman: 'Club flair is for human trainers only.',
  pick: (c) => `Club flair set: ${c.n}.`,
  tokenUnlock: (name) => `Club flair unlocked: ${name}.`,
  equip: (row) => `Equipped ${row.n}.`,
  locked: (row) => `Locked: needs ${row.need} tokens.`,
  cleared: 'Flair cleared.',
  inspect: (c, tok, count, row) =>
    `${c.n} flair: ${tok} tokens, unlocked ${count}/2${row ? `, wearing ${row.n}` : ', none equipped'}.`,
  inspectNone: 'No club flair chosen.',
  feedUnlock: (who, row) => `${who} unlocked the club flair ${row.n}!`,
  unknownFlair: 'Unknown flair.',
});

const MAX_TOKENS = 10000;
const MAX_ROWS = 8;
const EV_GAIN = Object.freeze({ disc: 1, relic: 2, pick: 1, ko: 1 });

// ---------------------------------------------------------------------------
// Per-world state
// ---------------------------------------------------------------------------

// WeakMap keyed by world; world.featureState is intentionally never touched.
const F = new WeakMap();

/** Return (creating if needed) the per-world flair state. */
function stateOf(world) {
  let st = F.get(world);
  if (!st) {
    st = {
      // pid -> { ci: 0..3, tok: number, eq: -1 | 0 | 1, unlocked: 2-bit mask }
      P: new Map(),
    };
    F.set(world, st);
  }
  return st;
}

/** True when p is a living human trainer record (not bot, wild or npc). */
export function isHuman(p) {
  return !!(p && !p.bot && !p.wild && !p.npc);
}

/**
 * Resolve the authoritative player entry in world.players for p.
 * Mirrors the card 9-2a guard: p must be the live entry, not a copy.
 */
function actor(world, p) {
  const me = p && world && world.players ? world.players.get(p.id) : null;
  if (!me || me !== p || me.bot || me.wild || me.npc) return null;
  return me;
}

function hasFx(world) {
  return !!(world && world.fx && typeof world.fx.push === 'function');
}

function pushTxt(world, id, s) {
  world.fx.push({ k: 'txt', id, s });
}

function pushFeed(world, s) {
  world.fx.push({ k: 'feed', s });
}

/** Valid club table row for a state entry, or null when out of range. */
function flairOf(e) {
  if (!e || !Number.isInteger(e.ci) || e.ci < 0 || e.ci >= CLUB_FLAIR.length) return null;
  return CLUB_FLAIR[e.ci];
}

/** Keep token totals in the 0..MAX_TOKENS integer range. */
function clampTokens(v) {
  if (!Number.isFinite(v) || v <= 0) return 0;
  const n = Math.floor(v);
  return n > MAX_TOKENS ? MAX_TOKENS : n;
}

/** Number of unlocked flair bits in the 2-bit mask. */
function unlockedCount(mask) {
  let count = 0;
  if (mask & 1) count++;
  if (mask & 2) count++;
  return count;
}

/** Row record for an equipped index (0 or 1), or null when nothing is worn. */
function equippedRow(table, eq) {
  if (!table) return null;
  if (eq !== 0 && eq !== 1) return null;
  return table.rows[eq] || null;
}

/** Display name for the player owning pid, falling back to an anonymous trainer. */
function ownerName(world, pid) {
  const owner =
    world && world.players && typeof world.players.get === 'function'
      ? world.players.get(pid)
      : null;
  return owner && typeof owner.name === 'string' && owner.name ? owner.name : 'A trainer';
}

/** Defaults/init hook: make sure the per-world state exists. */
export function init(world) {
  if (!world || typeof world !== 'object') return;
  stateOf(world);
}

// ---------------------------------------------------------------------------
// Input operations: pick, equip, inspect
// ---------------------------------------------------------------------------

function opPick(world, me, msg, st) {
  const ci = CLUBS.findIndex((c) => c.id === msg.club);
  if (ci < 0) {
    pushTxt(world, me.id, TXT.unknownClub);
    return;
  }
  let e = st.P.get(me.id);
  if (!e) {
    e = { ci, tok: 0, eq: -1, unlocked: 0 };
    st.P.set(me.id, e);
  } else if (e.ci !== ci) {
    // Changing club resets unlocked flair, equipped slot and tokens.
    e.ci = ci;
    e.eq = -1;
    e.unlocked = 0;
    e.tok = 0;
  } else if (e.ci < 0 || e.ci >= CLUBS.length) {
    e.ci = ci;
  }
  pushTxt(world, me.id, TXT.pick(CLUBS[ci]));
}

function opEquip(world, me, msg, st) {
  const e = st.P.get(me.id);
  const table = flairOf(e);
  if (!table) {
    pushTxt(world, me.id, TXT.inspectNone);
    return;
  }
  const idx = msg.index;
  if (idx === -1) {
    e.eq = -1;
    pushTxt(world, me.id, TXT.cleared);
    return;
  }
  if (idx === 0 || idx === 1) {
    const row = table.rows[idx];
    if (!row) {
      pushTxt(world, me.id, TXT.unknownFlair);
      return;
    }
    const bit = 1 << idx;
    if (!(e.unlocked & bit)) {
      pushTxt(world, me.id, TXT.locked(row));
      return;
    }
    e.eq = idx;
    pushTxt(world, me.id, TXT.equip(row));
    return;
  }
  pushTxt(world, me.id, TXT.unknownFlair);
}

function opInspect(world, me, st) {
  const e = st.P.get(me.id);
  const table = flairOf(e);
  if (!table) {
    pushTxt(world, me.id, TXT.inspectNone);
    return;
  }
  const club = CLUBS[e.ci];
  if (!club) {
    pushTxt(world, me.id, TXT.inspectNone);
    return;
  }
  const count = unlockedCount(e.unlocked);
  const row = equippedRow(table, e.eq);
  pushTxt(world, me.id, TXT.inspect(club, e.tok, count, row));
}

export function input(world, p, msg) {
  if (!world || !p || !msg || typeof msg.op !== 'string') return;
  if (!hasFx(world)) return;
  const me = actor(world, p);
  if (!me) {
    // A real non-human player trying to use the panel gets a single hint.
    const live = world.players ? world.players.get(p.id) : null;
    if (live && live === p && Number.isFinite(p.id) && p.bot) {
      pushTxt(world, p.id, TXT.notHuman);
    }
    return;
  }
  if (me.dead || !Number.isFinite(me.id)) return;
  if (msg.op !== 'pick' && msg.op !== 'equip' && msg.op !== 'inspect') return;
  const st = stateOf(world);
  if (msg.op === 'pick') opPick(world, me, msg, st);
  else if (msg.op === 'equip') opEquip(world, me, msg, st);
  else opInspect(world, me, st);
}

// ---------------------------------------------------------------------------
// Event accumulation and threshold unlocks
// ---------------------------------------------------------------------------

/** Resolve the owning player id for a token-bearing event, or null. */
function eventOwner(ev) {
  const k = ev && ev.k;
  if (k === 'ko') {
    // Only wild knockouts credit the killer.
    if (ev.w !== 1) return null;
    return ev.by;
  }
  if (k === 'disc' || k === 'relic' || k === 'pick') return ev.id;
  return null;
}

/** Publish a personal line to the owner and one feed line per fresh unlock. */
function unlockCrossed(world, st, pid, e, name, table) {
  for (let i = 0; i < table.rows.length; i++) {
    const row = table.rows[i];
    const bit = 1 << i;
    if (e.unlocked & bit) continue;
    if (e.tok < row.need) continue;
    e.unlocked |= bit;
    pushTxt(world, pid, TXT.tokenUnlock(row.n));
    pushFeed(world, TXT.feedUnlock(name || 'A trainer', row));
  }
}

export function onEvent(world, ev) {
  if (!world || !hasFx(world)) return;
  const k = ev && ev.k;
  if (k !== 'disc' && k !== 'relic' && k !== 'pick' && k !== 'ko') return;
  const st = F.get(world);
  if (!st) return;
  const pid = eventOwner(ev);
  if (pid === undefined || pid === null) return;
  const e = st.P.get(pid);
  if (!e || e.ci < 0) return;
  const table = flairOf(e);
  if (!table) return;
  const gain = EV_GAIN[k] || 0;
  if (gain <= 0) return;
  e.tok = clampTokens(e.tok + gain);
  const name = ownerName(world, pid);
  unlockCrossed(world, st, pid, e, name, table);
}

// ---------------------------------------------------------------------------
// Tick pruning and snapshot
// ---------------------------------------------------------------------------

export function tick(world) {
  const st = world ? F.get(world) : null;
  if (!st) return;
  const players = world.players;
  if (!players || typeof players.has !== 'function') return;
  for (const pid of st.P.keys()) {
    if (!players.has(pid)) st.P.delete(pid);
  }
}

export function snapshot(world) {
  const st = world ? F.get(world) : null;
  const rows = [];
  if (!st) return undefined;
  const players = world.players;
  if (!players || typeof players.has !== 'function') return undefined;
  for (const [pid, e] of st.P) {
    if (rows.length >= MAX_ROWS) break;
    if (!players.has(pid)) continue;
    const table = flairOf(e);
    if (!table) continue;
    const ci = e.ci;
    const tok = clampTokens(e.tok);
    const eq = e.eq === 0 || e.eq === 1 ? e.eq : -1;
    rows.push([pid, ci, tok, eq]);
  }
  if (rows.length === 0) return undefined;
  return { f: rows };
}

export default { id: 'club-flair', on: true, init, tick, input, snapshot, onEvent };
