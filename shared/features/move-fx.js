// Move FX: revive dead status moves with declarative move traits.
//
// init(world) wraps world.useMove once per world. After an accepted cast that
// is an inert status move with a matched trait, the trait bundle runs on a
// deterministic target and one short narration line is pushed to the fight
// feed. snapshot exposes the last trait per living human; onEvent records the
// narration. No world.rand, Date, DOM or world.featureState writes here.
import { isInertStatus, traitFor, runMoveTrait } from '../move-traits.js';
import { KIND, sameTeam } from '../rules.js';

export const ID = 'move-fx';
export const HUMANS_MAX = 4;
export const NARR_MAX = 4;
export const NARR_PREFIX = 'Trait ';
const LABEL = Object.freeze({ heal: 'Heal', cleanse: 'Cleanse', guard: 'Guard', tempo: 'Tempo', field: 'Field' });
const SELF_TG = new Set(['user', 'users-field', 'user-and-allies', 'user-or-ally', 'ally', 'all-allies', 'fainting-pokemon']);

// Per-world trait rows, narration map and re-entry flag. A WeakMap keeps two
// worlds isolated without adding keys to the world object.
const STATES = new WeakMap();
const WRAPPED = new WeakSet();

function isObject(v) {
  return !!v && typeof v === 'object';
}

function stateOf(world) {
  let st = STATES.get(world);
  if (!st) {
    st = { rows: new Map(), narr: new Map(), busy: false };
    STATES.set(world, st);
  }
  return st;
}

function isHumanCaster(p) {
  return isObject(p) && !p.wild && !p.npc && !p.bot && p.id != null;
}

function compareIds(a, b) {
  const x = Number(a);
  const y = Number(b);
  if (Number.isFinite(x) && Number.isFinite(y) && x !== y) return x - y;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function narrationFor(traitId, moveName) {
  return NARR_PREFIX + (LABEL[traitId] || traitId) + ': ' + moveName;
}

export function isTraitNarration(ev) {
  return isObject(ev) && ev.k === 'txt' && typeof ev.s === 'string' && ev.s.startsWith(NARR_PREFIX);
}

function rangeFor(m) {
  const kind = KIND[m.k];
  const r = kind ? kind.range : 0;
  return typeof r === 'number' && r > 0 && Number.isFinite(r) ? r : 0;
}

function hostile(world, p, q) {
  if (!isObject(q) || q === p || q.dead || q.id === p.id) return false;
  if (typeof world.duelOkay === 'function' && !world.duelOkay(p, q)) return false;
  return !sameTeam(p, q);
}

// Self for user/ally targets, otherwise the nearest hostile within the move
// kind's range; equal distances break by id (numeric when possible).
export function pickTarget(world, p, m) {
  if (!isObject(p) || !isObject(m)) return p;
  if (SELF_TG.has(m.tg)) return p;
  const players = world && world.players;
  const range = rangeFor(m);
  if (range <= 0 || !players || typeof players.values !== 'function') return p;
  const px = Number(p.x) || 0;
  const py = Number(p.y) || 0;
  let best = null;
  let bestD = Infinity;
  let bestId = '';
  for (const q of players.values()) {
    if (!hostile(world, p, q)) continue;
    const d = Math.hypot((Number(q.x) || 0) - px, (Number(q.y) || 0) - py);
    if (d > range) continue;
    const id = q.id == null ? '' : String(q.id);
    if (d < bestD || (d === bestD && (best === null || compareIds(id, bestId) < 0))) {
      best = q;
      bestD = d;
      bestId = id;
    }
  }
  return best || p;
}

function record(world, p, moveName, traitId) {
  if (!isHumanCaster(p)) return;
  const key = String(p.id);
  const st = stateOf(world);
  const prev = st.rows.get(key);
  st.rows.delete(key);
  st.rows.set(key, { move: moveName, trait: traitId, count: prev ? prev.count + 1 : 1 });
}

function pushNarration(world, p, moveName, traitId) {
  const fx = world && world.fx;
  if (!fx || typeof fx.push !== 'function') return;
  try {
    fx.push({ k: 'txt', id: p.id, s: narrationFor(traitId, moveName) });
  } catch {
    /* feed push failure must not break the cast */
  }
}

function observe(world, p, slot) {
  if (!isObject(p) || p.dead) return;
  if (!Array.isArray(p.moves)) return;
  const name = p.moves[slot];
  if (typeof name !== 'string' || !name) return;
  const moves = world && world.d && world.d.moves;
  if (!isObject(moves) || !Object.prototype.hasOwnProperty.call(moves, name)) return;
  const m = moves[name];
  if (!isObject(m) || !isInertStatus(world, p, m)) return;
  const trait = traitFor(m, name);
  if (!trait) return;
  const q = pickTarget(world, p, m);
  if (!runMoveTrait(world, p, q, m, trait)) return;
  record(world, p, name, trait.id);
  pushNarration(world, p, name, trait.id);
}

// Wrap world.useMove once per world; later casts run the original first and
// only an accepted inert status cast with a trait runs the bundle after it.
export function init(world) {
  if (!isObject(world) || WRAPPED.has(world)) return;
  const orig = world.useMove;
  if (typeof orig !== 'function') return;
  const wrapped = function (p, slot) {
    const cd = p && p.cd && typeof p.cd === 'object' ? p.cd[slot] : undefined;
    const out = orig.call(this, p, slot);
    if (typeof cd === 'number' && cd > 0) return out;
    const st = STATES.get(this) || stateOf(this);
    if (st.busy) return out;
    st.busy = true;
    try {
      observe(this, p, slot);
    } catch {
      /* observer failure must not break a cast */
    } finally {
      st.busy = false;
    }
    return out;
  };
  world.useMove = wrapped;
  WRAPPED.add(world);
}

// `{ p: { [id]: [moveName, traitId, count] } }` sorted by id, capped at four
// humans; undefined when no trait has fired.
export function snapshot(world) {
  if (!isObject(world)) return undefined;
  const st = STATES.get(world);
  if (!st || st.rows.size === 0) return undefined;
  const ids = [...st.rows.keys()].sort(compareIds).slice(0, HUMANS_MAX);
  const out = {};
  for (let i = 0; i < ids.length; i++) {
    const row = st.rows.get(ids[i]);
    if (row) out[ids[i]] = [row.move, row.trait, row.count];
  }
  return { p: out };
}

// Record trait narration as it reaches the fx stream; newest rows win, cap 4.
export function onEvent(world, ev) {
  if (!isObject(world) || !isTraitNarration(ev)) return;
  const st = stateOf(world);
  const key = ev.id != null ? String(ev.id) : '0';
  st.narr.delete(key);
  st.narr.set(key, ev.s);
  while (st.narr.size > NARR_MAX) {
    const first = st.narr.keys().next().value;
    st.narr.delete(first);
  }
}

export function narrationsOf(world) {
  const st = isObject(world) ? STATES.get(world) : null;
  return st ? [...st.narr.entries()].map(([id, s]) => [id, s]) : [];
}

export default { id: ID, on: true, init, snapshot, onEvent };
