// Compact provenance source codes for a species learnset row.
import { tutorEntries } from './typedMoves.js';

export const SOURCE_CODES = Object.freeze({ level: 'L', tutor: 'T', egg: 'E', event: 'V', transfer: 'R' });
export const CODE_ORDER = Object.freeze(['L', 'T', 'E', 'V', 'R']);
const EMPTY = Object.freeze([]);
const ORDER = new Map(CODE_ORDER.map((c, i) => [c, i]));
const normLv = v => (Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);

function build(data, species, move) {
  if (!data || typeof data !== 'object' || typeof move !== 'string' || !move) return EMPTY;
  if (typeof species !== 'string' || !species) return EMPTY;
  const table = data.species;
  if (!table || typeof table !== 'object') return EMPTY;
  const pk = table[species];
  if (!pk || typeof pk !== 'object') return EMPTY;
  const out = [];
  let idx = 0;
  const push = (c, lv) => out.push({ c, lv: normLv(lv), idx: idx++ });
  const scan = (list, code, useLevel) => {
    if (!Array.isArray(list)) return;
    for (const e of list) {
      if (e === move) push(code, 0);
      else if (Array.isArray(e) && e[1] === move) push(code, useLevel ? e[0] : 0);
    }
  };
  if (Array.isArray(pk.m)) {
    for (const e of pk.m) if (Array.isArray(e) && e[1] === move) push('L', e[0]);
  }
  scan(pk.e, 'E', true);
  scan(pk.egg, 'E', true);
  scan(pk.eggMoves, 'E', true);
  scan(pk.v, 'V', false);
  scan(pk.event, 'V', false);
  scan(pk.r, 'R', false);
  scan(pk.transfer, 'R', false);
  const tutors = tutorEntries(Array.isArray(pk.t) ? pk.t : [], 100);
  for (const e of tutors) if (Array.isArray(e) && e[1] === move) push('T', e[0]);
  const seen = new Set();
  const uniq = [];
  for (const s of out) {
    const k = s.c + ':' + s.lv;
    if (seen.has(k)) continue;
    seen.add(k);
    uniq.push(s);
  }
  uniq.sort((a, b) => ORDER.get(a.c) - ORDER.get(b.c) || a.lv - b.lv || a.idx - b.idx);
  return Object.freeze(uniq.map(s => Object.freeze({ c: s.c, lv: s.lv })));
}

/**
 * Compact source codes for one move on a species: level-up, typed tutor, egg, event and transfer rows.
 * @param {unknown} data
 * @param {unknown} species
 * @param {unknown} move
 * @returns {readonly { c: string, lv: number }[]}
 */
export function sourcesOf(data, species, move) {
  try {
    return build(data, species, move);
  } catch {
    return EMPTY;
  }
}

/**
 * One-line source label, tokens `CODE+level` in CODE_ORDER, capped at 16 characters.
 * @param {unknown} data
 * @param {unknown} species
 * @param {unknown} move
 * @returns {string}
 */
export function sourceLabel(data, species, move) {
  const list = sourcesOf(data, species, move);
  if (!list.length) return '';
  let out = '';
  for (const s of list) {
    const tok = s.c + s.lv;
    const next = out ? out + ' ' + tok : tok;
    if (next.length <= 16) out = next;
    else if (!out) {
      out = tok.slice(0, 16);
      break;
    } else break;
  }
  return out.slice(0, 16).trimEnd();
}

/**
 * Labels for the first four move ids.
 * @param {unknown} data
 * @param {unknown} species
 * @param {unknown} moves
 * @returns {string[]}
 */
export function moveSources(data, species, moves) {
  if (!Array.isArray(moves)) return [];
  return moves.slice(0, 4).map(m => sourceLabel(data, species, m));
}
