// Per-species signature moves (BR-SIGNATURE, user_requirement.md item 5).
// Pure ESM lookup: no imports beyond ./rules.js and ./typedMoves.js, no DOM, no Node builtins, no side effects,
// no randomness or clocks. The data object is never mutated; results are cached per data object in a WeakMap.
//
// A signature move belongs to a base species line, not to an individual form:
// - a species resolves through species[sp].base (or species[form].base when the form has its own species entry);
// - mega, gigantamax, regional and costume forms resolve through pokemon[form].sp -> species[sp].base, so
//   charizard-mega-x, charizard-gmax and raichu-alola all use the signature of their base line (charizard, raichu).
//
// Candidates are all learnset rows in pk.m (any level) plus the TYPE_TUTOR ladders for each type in pk.t. A candidate
// is kept only when the move exists, is damaging (physical/special), is an own type of the base line, is not a
// Max/G-Max/Z move, and has raw power <= 200. The winner is the highest raw power; ties go to the earliest deduped
// learnset/tutor level, then to the lexicographically smaller move id (UTF-16 code-unit order via < / >), so the
// result is deterministic and independent of iteration order.
//
// Cached values are frozen primitives { id, type, power } (or null) keyed by base line. signatureInfo builds a fresh
// frozen wrapper around a frozen shallow copy of the live move object, so later prep() stamps (k, st, id) are
// reflected without exposing the data's own move object to mutation.
import { SIGNATURE, SIGNATURE_RULE } from './rules.js';
import { TYPE_TUTOR } from './typedMoves.js';

export { SIGNATURE, SIGNATURE_RULE };

/**
 * @typedef {{ id: string, type: string, power: number }} SignatureEntry
 * @typedef {{ id: string, move: Readonly<Record<string, any>>, type: string, power: number }} SignatureInfo
 */

// Typed Z-moves ship as <base>--physical / <base>--special; crystal Z-moves and alternate spellings are listed
// explicitly so every Z-move id in any dataset spelling is excluded. Normal legendary signatures stay eligible.
const Z_MOVE_IDS = new Set([
  'breakneck-blitz',
  'all-out-pummeling',
  'supersonic-skystrike',
  'acid-downpour',
  'tectonic-rage',
  'continental-crush',
  'savage-spin-out',
  'never-ending-nightmare',
  'corkscrew-crash',
  'inferno-overdrive',
  'hydro-vortex',
  'bloom-doom',
  'gigavolt-havoc',
  'shattered-psyche',
  'subzero-slammer',
  'devastating-drake',
  'black-hole-eclipse',
  'twinkle-tackle',
  'catastropika',
  'sinister-arrow-raid',
  'malicious-moonsault',
  'oceanic-operetta',
  'guardian-of-alola',
  'stoked-sparksurfer',
  'soul-stealing-7-star-strike',
  'pulverizing-pancake',
  'genesis-supernova',
  '10-000-000-volt-thunderbolt',
  'light-that-burns-the-sky',
  'searing-sunraze-smash',
  'menacing-moonraze-maelstrom',
  'splintered-stormshards',
  'clangorous-soulblaze',
  'lets-snuggle-forever',
  'extreme-evovoost',
  'extreme-evoon',
  'ten-million-volt-thunderbolt',
  '10000000-volt-thunderbolt',
]);

/** @param {unknown} v @returns {boolean} */
const isObj = v => v !== null && typeof v === 'object';

/** @param {any} o @param {string} k @returns {boolean} */
const own = (o, k) => isObj(o) && Object.hasOwn(o, k);

/** @param {string} id @returns {boolean} */
const isExcludedMoveId = id => /^max-/.test(id) || /^gmax-/.test(id) || /--(?:physical|special)$/.test(id) || Z_MOVE_IDS.has(id) || Z_MOVE_IDS.has(id.replace(/--(?:physical|special)$/, ''));

/**
 * Resolve a form id to its base species line and the Pokémon entry whose learnset/types represent that line.
 * @param {any} data
 * @param {string} form
 * @returns {{ base: string, pk: any }}
 */
function resolveLine(data, form) {
  const formPk = own(data.pokemon, form) ? data.pokemon[form] : null;
  const sp = (isObj(formPk) && typeof formPk.sp === 'string' && formPk.sp) || form;
  /** @param {string} key @returns {string | null} */
  const speciesBase = key => {
    if (!own(data.species, key)) return null;
    const s = data.species[key];
    return isObj(s) && typeof s.base === 'string' && s.base ? s.base : null;
  };
  const base = speciesBase(form) || speciesBase(sp) || form;
  const pkRaw = (own(data.pokemon, base) ? data.pokemon[base] : null) || formPk;
  return { base, pk: isObj(pkRaw) ? pkRaw : null };
}

/**
 * Pick the best signature candidate for one base line and freeze the cached primitives.
 * @param {any} data
 * @param {any} pk
 * @returns {Readonly<SignatureEntry> | null}
 */
function pickSignature(data, pk) {
  if (!isObj(pk) || !Array.isArray(pk.t) || !isObj(data.moves)) return null;
  const types = pk.t;
  /** @type {Map<string, number>} */
  const levels = new Map();
  /** @param {any} row */
  const addRow = row => {
    if (!Array.isArray(row) || typeof row[1] !== 'string') return;
    const id = row[1];
    const level = Number.isFinite(row[0]) ? row[0] : Infinity;
    const prev = levels.get(id);
    if (prev === undefined || level < prev) levels.set(id, level);
  };
  if (Array.isArray(pk.m)) for (const row of pk.m) addRow(row);
  for (const type of types) {
    if (typeof type !== 'string' || !Object.hasOwn(TYPE_TUTOR, type)) continue;
    const rows = TYPE_TUTOR[type];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) addRow(row);
  }
  /** @type {{ id: string, type: string, power: number, score: number, level: number } | null} */
  let best = null;
  for (const [id, level] of levels) {
    if (!Object.hasOwn(data.moves, id)) continue;
    const m = data.moves[id];
    if (!isObj(m)) continue;
    if (m.c !== 'physical' && m.c !== 'special') continue;
    if (!types.includes(m.t)) continue;
    if (isExcludedMoveId(id)) continue;
    const score = m.p || 0;
    if (score > 200) continue;
    if (best === null || score > best.score || (score === best.score && (level < best.level || (level === best.level && id < best.id)))) {
      best = { id, type: m.t, power: m.p, score, level };
    }
  }
  return best ? Object.freeze({ id: best.id, type: best.type, power: best.power }) : null;
}

/** @type {WeakMap<object, Map<string, Readonly<SignatureEntry> | null>>} */
const cache = new WeakMap();

/**
 * Cache lookup and compute for one form.
 * @param {any} data
 * @param {string} form
 * @returns {Readonly<SignatureEntry> | null}
 */
function cachedSignature(data, form) {
  if (!isObj(data) || typeof form !== 'string' || form.length === 0) return null;
  const { base, pk } = resolveLine(data, form);
  /** @type {Map<string, Readonly<SignatureEntry> | null>} */
  let entries = cache.get(data);
  if (!entries) {
    entries = new Map();
    cache.set(data, entries);
  }
  if (entries.has(base)) return entries.get(base) ?? null;
  const entry = pickSignature(data, pk);
  entries.set(base, entry);
  return entry;
}

/**
 * Signature move id for a species line, or null when the line has none (or data/form is malformed).
 * Accepts any form id (base, evolved, mega, gmax, regional, costume); the result depends only on the base line.
 * @param {any} data fetched game data (`data/game.json` or a fixture)
 * @param {string} form species/form id, e.g. 'charmander', 'charizard-mega-x', 'raichu-alola'
 * @returns {string | null}
 */
export function signatureMoveId(data, form) {
  const entry = cachedSignature(data, form);
  return entry ? entry.id : null;
}

/**
 * Signature move details for a species line, or null when the line has none (or data/form is malformed).
 * `move` is a frozen shallow copy of the live `data.moves[id]` object (so prep() stamps are reflected); `type` and
 * `power` are the cached raw `t` and `p`. The returned wrapper is frozen. If a cached move id is no longer present
 * in `data.moves`, returns null.
 * @param {any} data fetched game data (`data/game.json` or a fixture)
 * @param {string} form species/form id, e.g. 'charmander', 'charizard-mega-x', 'raichu-alola'
 * @returns {Readonly<SignatureInfo> | null}
 */
export function signatureInfo(data, form) {
  const entry = cachedSignature(data, form);
  if (!entry) return null;
  if (!isObj(data.moves) || !Object.hasOwn(data.moves, entry.id)) return null;
  const src = data.moves[entry.id];
  if (!isObj(src)) return null;
  const move = Object.freeze({ ...src });
  return Object.freeze({ id: entry.id, move, type: entry.type, power: entry.power });
}
