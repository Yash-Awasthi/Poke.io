// 28-2a Auto-swap: shared constants, message text, state and helpers.

export const SWAP = Object.freeze({
  threshold: 0.35,
  minGain: 0.10,
  rowCap: 16,
  cooldown: 0,
});

export const MSG = Object.freeze({
  on: () => 'Auto-swap ON: low HP swaps to your healthiest partner.',
  off: () => 'Auto-swap OFF.',
  bad: () => 'Not now.',
  none: () => 'No bench partner to swap in.',
  inspect: (on, swaps) => `Auto-swap: ${on ? 'ON' : 'OFF'} - ${swaps} swap(s) this session.`,
  swap: name => `Auto-swap: ${name} steps in!`,
});

export const ID = 'auto-swap';
export const EPS = 1e-9;
export const SWAPS_MAX = 9999;
export const PCT_MAX = 100;
export const PARTNER_FALLBACK = 'Partner';
export const OP_TOGGLE = 'toggle';
export const OP_ON = 'on';
export const OP_OFF = 'off';
export const OP_INSPECT = 'inspect';
const DEFAULT_SWAPS = 0;

// Per-world feature state: { rows: Map<pid, { on, swaps, lastTxt }>, botSwaps }.
// Rows exist only for human trainers; bot swaps are counted at world level.
export const S = new WeakMap();

function isObj(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

export function isHuman(p) {
  return !p.bot && !p.wild && !p.npc;
}

function blankState() {
  return { rows: new Map(), botSwaps: 0 };
}

export function stateOf(world) {
  if (!isObj(world)) return blankState();
  let st = S.get(world);
  if (!st) {
    st = blankState();
    S.set(world, st);
  }
  return st;
}

/**
 * Lazily create the per-world store so init stays idempotent and cheap.
 * @param {object} world
 */
export function init(world) {
  if (!isObj(world)) return;
  if (!S.has(world)) S.set(world, blankState());
}

export function rowOf(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = { on: false, swaps: DEFAULT_SWAPS, lastTxt: 0 };
    st.rows.set(pid, row);
  }
  return row;
}

export function clampInt(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.floor(n)));
}

// Push a text event on the world fx queue using its existing txt shape.
export function pushTxt(world, id, s) {
  const fx = world && world.fx;
  if (fx && typeof fx.push === 'function') {
    fx.push({ k: 'txt', id, s });
  }
}

// Resolve the authoritative player object for this id from the world map.
export function resolveMe(world, p) {
  if (!world || !p) return null;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  return players.get(p.id) || null;
}

// A human trainer who is present in this world and allowed to use the panel.
export function readyHuman(world, p) {
  if (!world || !p) return false;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return false;
  if (players.get(p.id) !== p) return false;
  if (p.dead || p.wild || p.npc || p.bot) return false;
  if (world.over) return false;
  if (world.mode === 'br') return false;
  return true;
}

function inSideActivity(p) {
  return !!(p.duel || p.race || p.fish || p.contest || p.bracket);
}

function hasUsableParty(p) {
  return Array.isArray(p.party) && p.party.length >= 2;
}

// Shared eligibility gate for human and bot auto-swaps.
export function canAct(world, p) {
  if (!world || !p || typeof p !== 'object') return false;
  if (world.over) return false;
  if (p.dead || p.wild || p.npc) return false;
  if (inSideActivity(p)) return false;
  if ((p.catching | 0) > 0) return false;
  if (p.swapCd > 0) return false;
  if (!hasUsableParty(p)) return false;
  if (!(p.mh > 0) || !(p.hp > 0)) return false;
  return true;
}
