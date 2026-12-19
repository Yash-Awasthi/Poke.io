// Daily draft feature (27-2a): one deterministic three-species partner draft per UTC day, shared by every
// trainer in a world. Each human trainer may open the draft panel and pick one of the three starter cards once
// per day; the pick builds a level-5 partner through world.makeMon with day-hashed IVs/nature (zero world RNG
// draws) and delivers it through world.giveMon (party first, PC when full). No Date/Math.random/world.rand,
// no DOM, no network. Per-world state lives in a WeakMap keyed by the world object.
import { dayKey, dailySeed } from '../daily.js';

export const DRAFT = Object.freeze({
  offers: 3,
  lvl: 5,
  rowCap: 16,
  nameMax: 20,
  maxAttempts: 24,
});

export const MSG = Object.freeze({
  open: (a, b, c) => `Daily draft: 1) ${a} 2) ${b} 3) ${c} - choose a card in the panel.`,
  pick: (sp, to) => `Drafted ${sp}! ${to === 'pc' ? 'Sent to PC.' : 'Joined your party.'}`,
  feed: (who, sp) => `${who} drafted ${sp} from today's daily draft!`,
  already: sp => `Daily draft already claimed today: ${sp}.`,
  closed: () => 'Daily draft closed.',
  bad: () => 'Not now.',
  badPick: () => 'Open the daily draft and choose a card first.',
  noSpecies: () => 'No daily draft species available today.',
});

// Per-world state, kept out of world.featureState so this module never touches registry internals.
const S = new WeakMap();

// FNV-1a 32-bit hash over parts; stable across machines and independent of world RNG.
export function hash32(...parts) {
  const text = parts.map(v => (v === null || v === undefined ? '' : String(v))).join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// Return the per-world draft state, creating or repairing it as needed.
function stateOf(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) {
    return { day: '', offers: [], rows: new Map() };
  }
  let st = S.get(world);
  if (!st || typeof st !== 'object') {
    st = { day: '', offers: [], rows: new Map() };
    S.set(world, st);
  }
  if (typeof st.day !== 'string') st.day = '';
  if (!Array.isArray(st.offers)) st.offers = [];
  if (!(st.rows instanceof Map)) st.rows = new Map();
  return st;
}

// Normalise a player id to an integer for map keys and snapshot rows.
function normPid(id) {
  const n = Number(id);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

// Clamp a value to an integer within [lo, hi].
function clampInt(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.trunc(n)));
}

// Whether the world carries species data for an id.
function isSpecies(world, sp) {
  if (typeof sp !== 'string' || !sp) return false;
  const species = world && world.d && world.d.species;
  return !!(species && typeof species === 'object' && Object.hasOwn(species, sp) && species[sp]);
}

// Display name for a species id, truncated to the draft name limit.
function speciesName(world, sp) {
  if (typeof sp !== 'string' || !sp) return '';
  const rec = world && world.d && world.d.species ? world.d.species[sp] : null;
  const raw = rec && typeof rec === 'object' && rec.n ? rec.n : sp;
  return String(raw).slice(0, DRAFT.nameMax);
}

// Unique world starter species ids that also have species data; never falls back to the full species table.
function starterPool(world) {
  const starters = world && Array.isArray(world.starters) ? world.starters : null;
  const species = world && world.d && world.d.species;
  if (!starters || !species || typeof species !== 'object') return [];
  const out = [];
  const seen = new Set();
  for (const raw of starters) {
    if (typeof raw !== 'string' || !raw || seen.has(raw)) continue;
    if (!Object.hasOwn(species, raw) || !species[raw]) continue;
    seen.add(raw);
    out.push(raw);
  }
  return out;
}

// Deterministically choose up to DRAFT.offers distinct species for a UTC day. Each slot probes up to
// DRAFT.maxAttempts day-hashed indices, then falls back to the first unchosen pool entry. Zero RNG draws.
function chooseOffers(day, pool, baseSeed) {
  const out = [];
  if (!Array.isArray(pool) || !pool.length) return out;
  const limit = Math.min(DRAFT.offers, pool.length);
  for (let slot = 0; slot < DRAFT.offers && out.length < limit; slot++) {
    let chosen = null;
    for (let a = 0; a < DRAFT.maxAttempts; a++) {
      const idx = hash32(day, 'draft', slot, a, baseSeed) % pool.length;
      const sp = pool[idx];
      if (typeof sp === 'string' && sp && !out.includes(sp)) {
        chosen = sp;
        break;
      }
    }
    if (chosen === null) {
      for (let j = 0; j < pool.length; j++) {
        const sp = pool[j];
        if (typeof sp === 'string' && sp && !out.includes(sp)) {
          chosen = sp;
          break;
        }
      }
    }
    if (chosen === null) break;
    out.push(chosen);
  }
  return out;
}

// Refresh the day state when the UTC day changed (or offers are missing), resetting offers and player rows.
// Mutates only the per-world state object; never touches players or world RNG.
function ensureDay(world, st) {
  const day = String(dayKey());
  if (st.day === day && Array.isArray(st.offers) && st.offers.length) return st;
  st.day = day;
  if (st.rows && typeof st.rows.clear === 'function') st.rows.clear();
  const pool = starterPool(world);
  st.offers = pool.length ? chooseOffers(day, pool, dailySeed()) : [];
  return st;
}

// Snapshot-friendly view of today's offers with display names.
export function offersFor(world, st) {
  const offers = [];
  const list = st && Array.isArray(st.offers) ? st.offers : [];
  for (let i = 0; i < list.length && offers.length < DRAFT.offers; i++) {
    const sp = list[i];
    if (typeof sp !== 'string' || !sp) continue;
    offers.push({ sp, n: speciesName(world, sp) });
  }
  return { day: st && typeof st.day === 'string' ? st.day : '', offers };
}

/**
 * Get or create the draft row for a player on the current day. Stale rows from a prior day are replaced.
 * @param {any} st Per-world state.
 * @param {any} pid Player id.
 * @returns {{ day: string, open: boolean, claimed: boolean, pick: number, sp: string|null }} Row object.
 */
function ensureRow(st, pid) {
  const key = normPid(pid);
  let row = st.rows.get(key);
  if (!row || typeof row !== 'object' || row.day !== st.day) {
    row = { day: st.day, open: false, claimed: false, pick: -1, sp: null };
    st.rows.set(key, row);
  }
  return row;
}

// Whether a player is a living human trainer allowed to use the draft in this world.
export function ready(world, p) {
  if (!world || !p) return false;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return false;
  if (players.get(p.id) !== p) return false;
  if (p.dead || p.wild || p.npc || p.bot) return false;
  if (world.over) return false;
  if (world.mode === 'br') return false;
  return true;
}

// Push a personal text line to the world fx queue when available.
function pushTxt(world, id, s) {
  if (!world || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: id ?? 0, s: String(s) });
}

/**
 * Push a public feed line announcing a successful draft, positioned at the player.
 * @param {any} world World object.
 * @param {any} me Player object.
 * @param {string} spName Drafted species display name.
 */
function pushFeed(world, me, spName) {
  if (!world || !Array.isArray(world.fx)) return;
  const x = me && Number.isFinite(Number(me.x)) ? Math.round(Number(me.x)) : 0;
  const y = me && Number.isFinite(Number(me.y)) ? Math.round(Number(me.y)) : 0;
  const who = me && me.name ? String(me.name) : 'A trainer';
  world.fx.push({ k: 'feed', s: MSG.feed(who, spName), x, y });
}

// Deterministic level-5 partner stats for a player and species on a day: six IVs 0..31 and nature 0..24.
// Supplying both to world.makeMon avoids every world RNG draw inside mon creation.
function draftExtras(day, pid, sp) {
  const iv = [];
  for (let k = 0; k < 6; k++) iv.push(hash32(day, 'iv', pid, sp, k) % 32);
  const nat = hash32(day, 'nat', pid, sp) % 25;
  return { iv, nat };
}

// Open op: refuse after a claim, otherwise open the panel row and narrate the three cards.
function doOpen(world, me, st, row) {
  if (row.claimed) {
    pushTxt(world, me.id, MSG.already(speciesName(world, row.sp)));
    return;
  }
  row.open = true;
  const info = offersFor(world, st);
  const n = i => (info.offers[i] && info.offers[i].n) || '-';
  pushTxt(world, me.id, MSG.open(n(0), n(1), n(2)));
}

// Close op: close the panel row and acknowledge only when it was open.
function doClose(world, me, row) {
  const was = row.open === true;
  row.open = false;
  if (was) pushTxt(world, me.id, MSG.closed());
}

// Pick op: validate, build the partner deterministically, deliver via world.giveMon, and record the
// claimed row. Any failure before delivery leaves the row untouched.
function doPick(world, me, st, row, msg) {
  if (row.claimed) {
    pushTxt(world, me.id, MSG.already(speciesName(world, row.sp)));
    return;
  }
  if (!row.open) {
    pushTxt(world, me.id, MSG.badPick());
    return;
  }
  const i = msg ? msg.i : undefined;
  if (!Number.isInteger(i) || i < 0 || i >= DRAFT.offers || i >= st.offers.length) {
    pushTxt(world, me.id, MSG.badPick());
    return;
  }
  const sp = st.offers[i];
  if (!isSpecies(world, sp)) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }
  if (typeof world.makeMon !== 'function' || typeof world.giveMon !== 'function') {
    pushTxt(world, me.id, MSG.bad());
    return;
  }
  const extras = draftExtras(st.day, me.id, sp);
  const mon = world.makeMon(sp, DRAFT.lvl, { iv: extras.iv, nat: extras.nat });
  if (!mon || typeof mon !== 'object') {
    pushTxt(world, me.id, MSG.bad());
    return;
  }
  const to = world.giveMon(me, mon);
  if (!to || typeof to !== 'object' || !to.to) {
    pushTxt(world, me.id, MSG.bad());
    return;
  }
  row.claimed = true;
  row.open = false;
  row.pick = i;
  row.sp = sp;
  const spName = speciesName(world, sp);
  pushTxt(world, me.id, MSG.pick(spName, to.to));
  pushFeed(world, me, spName);
}

// Inspect op: narrate today's cards and the player's claimed species or pending status.
function doInspect(world, me, st, row) {
  const info = offersFor(world, st);
  const n = i => (info.offers[i] && info.offers[i].n) || '-';
  const status = row.claimed ? speciesName(world, row.sp) : 'not yet picked';
  pushTxt(world, me.id, `Daily draft ${info.day}: 1) ${n(0)} 2) ${n(1)} 3) ${n(2)} - ${status}.`);
}

// Dispatch a draft op message. Unknown ops are ignored silently.
function handleOp(world, me, st, row, msg) {
  const op = msg ? msg.op : undefined;
  if (op === 'open') doOpen(world, me, st, row);
  else if (op === 'close') doClose(world, me, row);
  else if (op === 'pick') doPick(world, me, st, row, msg);
  else if (op === 'inspect') doInspect(world, me, st, row);
}

/**
 * Registry init hook: reserve the per-world state and compute today's offers once the world exists.
 * @param {any} world World object.
 */
export function init(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  const st = stateOf(world);
  ensureDay(world, st);
}

// Registry input hook for messages with f === 'daily-draft'. Only living human players already in
// world.players are served; mutations happen solely through world.giveMon and world.fx pushes.
export function input(world, p, msg) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return;
  const players = world.players;
  const me = players && typeof players.get === 'function' ? players.get(p ? p.id : undefined) || null : null;
  if (!me || !ready(world, me)) {
    if (me) pushTxt(world, me.id, MSG.bad());
    return;
  }
  const st = stateOf(world);
  ensureDay(world, st);
  if (!Array.isArray(st.offers) || !st.offers.length) {
    pushTxt(world, me.id, MSG.noSpecies());
    return;
  }
  const row = ensureRow(st, me.id);
  handleOp(world, me, st, row, msg);
}

// Compact snapshot rows for human players, sorted by pid ascending and capped at DRAFT.rowCap.
// Each row is [pid|0, flags, pick] with bit0 open, bit1 claimed, pick -1..2. Reads only; no mutation.
function snapshotRows(world, st) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return [];
  const humans = [];
  for (const p of players.values()) {
    if (!p || p.wild || p.npc || p.bot) continue;
    humans.push({ pid: normPid(p.id), p });
  }
  humans.sort((a, b) => a.pid - b.pid);
  const out = [];
  for (let i = 0; i < humans.length && out.length < DRAFT.rowCap; i++) {
    const pid = humans[i].pid;
    const row = st.rows.get(pid);
    let flags = 0;
    let pick = -1;
    if (row && typeof row === 'object' && row.day === st.day) {
      flags = (row.open ? 1 : 0) | (row.claimed ? 2 : 0);
      if (row.claimed && Number.isInteger(row.pick)) pick = clampInt(row.pick, -1, DRAFT.offers - 1);
    }
    out.push([pid | 0, flags | 0, pick | 0]);
  }
  return out;
}

// Ensure the day and return the state with today's named offers, or null when no starters exist.
export function todayOffers(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  const st = stateOf(world);
  ensureDay(world, st);
  if (!Array.isArray(st.offers) || !st.offers.length) return null;
  return { st, ...offersFor(world, st) };
}

// Registry snapshot hook (called with p = null). Lazily ensures today's offers and returns the shared
// draft fragment { d, o, r? }; undefined when no starter species are available. Names truncated, numbers clamped.
export function snapshot(world) {
  const today = todayOffers(world);
  if (!today) return undefined;
  const o = [];
  for (let i = 0; i < today.offers.length && o.length < DRAFT.offers; i++) {
    const card = today.offers[i];
    o.push([String(card.sp).slice(0, 24), String(card.n).slice(0, DRAFT.nameMax)]);
  }
  const r = snapshotRows(world, today.st);
  const out = { d: String(today.day).slice(0, 10), o };
  if (r.length) out.r = r;
  return out;
}

export default { id: 'daily-draft', on: true, init, input, snapshot };
