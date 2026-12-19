// Daily draft feature (27-2a): one deterministic three-species partner draft per UTC day, shared by every
// trainer in a world. Each human trainer may open the draft panel and pick one of the three starter cards once
// per day; the pick builds a level-5 partner through world.makeMon with day-hashed IVs/nature (zero world RNG
// draws) and delivers it through world.giveMon (party first, PC when full). No Date/Math.random/world.rand,
// no DOM, no network. Per-world state lives in a WeakMap keyed by the world object.
import { dayKey, dailySeed } from '../../../daily.js';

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
export function stateOf(world) {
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
export function normPid(id) {
  const n = Number(id);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

// Clamp a value to an integer within [lo, hi].
export function clampInt(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.trunc(n)));
}

// Whether the world carries species data for an id.
export function isSpecies(world, sp) {
  if (typeof sp !== 'string' || !sp) return false;
  const species = world && world.d && world.d.species;
  return !!(species && typeof species === 'object' && Object.hasOwn(species, sp) && species[sp]);
}

// Display name for a species id, truncated to the draft name limit.
export function speciesName(world, sp) {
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
export function ensureDay(world, st) {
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
export function ensureRow(st, pid) {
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
