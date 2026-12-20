// Declarative move traits: revive dead status moves from move-data fields.
//
// A status move is inert when the engine has no branch for it: no heal amount,
// ailment or stat script, and no handled archetype. Inert moves that match a
// trait row get one deterministic effect applied through world methods. The
// table is code schema over move fields only; no RNG, Date, DOM or world state.
import { moveKind } from './rules-core.js';

const SELF_TG = Object.freeze(['user', 'user-or-ally', 'ally', 'user-and-allies', 'all-allies', 'fainting-pokemon']);
const FIELD_TG = Object.freeze(['entire-field', 'opponents-field', 'all-pokemon', 'all-other-pokemon']);
const TEMPO_TG = Object.freeze(['selected-pokemon', 'all-opponents', 'specific-move', 'selected-pokemon-me-first']);
const CLEANSE_TYPES = Object.freeze(['grass', 'fire', 'poison', 'ice']);
const HANDLED_KINDS = new Set(['shield', 'weather', 'zone']);
const RESERVED = new Set(['__proto__', 'constructor', 'prototype']);
const HEAL_PERCENT = 12;

function validName(name) {
  return typeof name === 'string' && !RESERVED.has(name);
}

function kindOf(m, name) {
  if (typeof m.k === 'string' && m.k) return m.k;
  return moveKind(m, validName(name) ? name : '');
}

function hasAilment(ail) {
  return typeof ail === 'string' && ail.length > 0 && ail !== 'none';
}

function deadStatusShape(m, k) {
  if (!m || typeof m !== 'object' || m.c !== 'status') return false;
  if (HANDLED_KINDS.has(k)) return false;
  if ((Number(m.hl) || 0) > 0) return false;
  if (hasAilment(m.ail)) return false;
  if (Array.isArray(m.sc) && m.sc.length > 0) return false;
  if ((Number(m.p) || 0) > 0) return false;
  return true;
}

function applyHeal(world, p, q, m) {
  if (!world || typeof world.applyHot !== 'function') return false;
  const target = q && typeof q === 'object' ? q : p;
  const mv = typeof m.id === 'string' && m.id ? m.id : 'move-trait';
  return !!world.applyHot(target, mv, HEAL_PERCENT, p);
}

function applyCleanse(world, p, q) {
  const target = q && typeof q === 'object' ? q : p;
  if (!target || typeof target !== 'object') return false;
  if (target.status) {
    target.status = null;
    target.statusT = 0;
  }
  const st = target.st;
  if (Array.isArray(st) && typeof world.stage === 'function') {
    for (let i = 0; i < st.length && i < 7; i++) {
      const v = Number(st[i]) || 0;
      if (v < 0) world.stage(target, i, -v, target !== p, p);
    }
  }
  return true;
}

function applyGuard(world, p) {
  if (!world || typeof world.stage !== 'function') return false;
  world.stage(p, 1, 1, false, p);
  return true;
}

function applyTempo(world, p, q) {
  if (!world || typeof world.stage !== 'function') return false;
  if (q && typeof q === 'object' && q !== p) world.stage(q, 4, -1, true, p);
  else world.stage(p, 4, 1, false, p);
  return true;
}

function applyField(world, p) {
  if (!world || typeof world.stage !== 'function') return false;
  world.stage(p, 3, 1, false, p);
  return true;
}

// Ordered classification: field, guard, cleanse, heal, tempo. Row keys are the
// trait ids; the map has a null prototype so reserved keys never resolve.
export const MOVE_TRAITS = Object.freeze(
  Object.assign(Object.create(null), {
    field: Object.freeze({ id: 'field', needs: m => FIELD_TG.includes(m.tg), apply: applyField }),
    guard: Object.freeze({ id: 'guard', needs: m => m.tg === 'users-field', apply: applyGuard }),
    cleanse: Object.freeze({
      id: 'cleanse',
      needs: m => SELF_TG.includes(m.tg) && CLEANSE_TYPES.includes(m.t),
      apply: applyCleanse,
    }),
    heal: Object.freeze({ id: 'heal', needs: m => SELF_TG.includes(m.tg) && !CLEANSE_TYPES.includes(m.t), apply: applyHeal }),
    tempo: Object.freeze({ id: 'tempo', needs: m => TEMPO_TG.includes(m.tg), apply: applyTempo }),
  }),
);

export const TRAIT_ORDER = Object.freeze(['field', 'guard', 'cleanse', 'heal', 'tempo']);

function rowFor(id) {
  if (typeof id !== 'string' || RESERVED.has(id)) return null;
  return Object.prototype.hasOwnProperty.call(MOVE_TRAITS, id) ? MOVE_TRAITS[id] : null;
}

// Pure classifier: returns a trait id or null from move fields only.
export function classifyMove(m, name) {
  if (!m || typeof m !== 'object') return null;
  if (typeof name === 'string' && RESERVED.has(name)) return null;
  const k = kindOf(m, name);
  if (!deadStatusShape(m, k)) return null;
  for (let i = 0; i < TRAIT_ORDER.length; i++) {
    const row = rowFor(TRAIT_ORDER[i]);
    if (row && row.needs(m, k)) return row.id;
  }
  return null;
}

// Trait row for a move, or null for unknown/reserved keys and missing data.
export function traitFor(m, name) {
  return rowFor(classifyMove(m, name));
}

// Run one trait row (or trait id) through world methods. Returns true when the
// effect was applied; never throws.
export function runMoveTrait(world, p, q, m, trait) {
  const row = typeof trait === 'string' ? rowFor(trait) : trait;
  if (!row || typeof row !== 'object' || typeof row.apply !== 'function') return false;
  if (!world || typeof world !== 'object' || !p || typeof p !== 'object') return false;
  const target = q && typeof q === 'object' ? q : p;
  const rec = m && typeof m === 'object' ? m : {};
  try {
    return row.apply(world, p, target, rec) === true;
  } catch {
    return false;
  }
}

function engineHooked(world) {
  const A = world.A;
  if (!A) return false;
  if (A instanceof Map || A instanceof Set) return A.size > 0;
  if (Array.isArray(A)) return A.length > 0;
  return typeof A === 'object' && Object.keys(A).length > 0;
}

function kindOfWorld(world, m) {
  if (typeof m.k === 'string' && m.k) return m.k;
  const moves = world.d && typeof world.d === 'object' ? world.d.moves : null;
  if (moves && typeof moves === 'object') {
    for (const name of Object.keys(moves)) {
      if (moves[name] === m) return moveKind(m, validName(name) ? name : '');
    }
  }
  return moveKind(m, '');
}

// True when a status move is inert for this world (engine would do nothing).
export function isInertStatus(world, p, m) {
  if (!world || typeof world !== 'object') return false;
  if (!m || typeof m !== 'object' || m.c !== 'status') return false;
  if (engineHooked(world)) return false;
  return deadStatusShape(m, kindOfWorld(world, m));
}
