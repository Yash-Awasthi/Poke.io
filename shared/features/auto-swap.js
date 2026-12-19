// 28-2a Auto-swap: voluntary party switching for trainers and bots.
// Shared feature module for the registry (id 'auto-swap').
// Reads world state and calls world.swapTo only; no RNG, timers, DOM or network.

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

const ID = 'auto-swap';
const EPS = 1e-9;
const SWAPS_MAX = 9999;
const PCT_MAX = 100;
const PARTNER_FALLBACK = 'Partner';
const OP_TOGGLE = 'toggle';
const OP_ON = 'on';
const OP_OFF = 'off';
const OP_INSPECT = 'inspect';
const DEFAULT_SWAPS = 0;

// Per-world feature state: { rows: Map<pid, { on, swaps, lastTxt }>, botSwaps }.
// Rows exist only for human trainers; bot swaps are counted at world level.
const S = new WeakMap();

function isObj(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function isHuman(p) {
  return !p.bot && !p.wild && !p.npc;
}

function blankState() {
  return { rows: new Map(), botSwaps: 0 };
}

function stateOf(world) {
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

function rowOf(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = { on: false, swaps: DEFAULT_SWAPS, lastTxt: 0 };
    st.rows.set(pid, row);
  }
  return row;
}

function clampInt(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, Math.floor(n)));
}

// Push a text event on the world fx queue using its existing txt shape.
function pushTxt(world, id, s) {
  const fx = world && world.fx;
  if (fx && typeof fx.push === 'function') {
    fx.push({ k: 'txt', id, s });
  }
}

// Resolve the authoritative player object for this id from the world map.
function resolveMe(world, p) {
  if (!world || !p) return null;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  return players.get(p.id) || null;
}

// A human trainer who is present in this world and allowed to use the panel.
function readyHuman(world, p) {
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
function canAct(world, p) {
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

// Strictly below the configured threshold (35% max HP).
function low(p) {
  return p.hp / p.mh < SWAP.threshold;
}

function benchUsable(m) {
  if (!m || typeof m !== 'object') return false;
  if (m.fainted) return false;
  if (!(m.hp > 0) || !(m.mh > 0)) return false;
  return true;
}

// Ratio of a bench partner when it is usable and meaningfully healthier.
function benchScore(p, i, active) {
  const party = p.party;
  const m = party[i];
  if (!benchUsable(m)) return -1;
  const r = m.hp / m.mh;
  if (r - active < SWAP.minGain - EPS) return -1;
  return r;
}

// Pick the healthiest usable bench partner, index 1..len-1, or -1.
function bestBench(p) {
  const party = p.party;
  if (!Array.isArray(party) || party.length < 2) return -1;
  const active = p.hp / p.mh;
  let best = -1;
  let bestR = -1;
  for (let i = 1; i < party.length; i++) {
    const r = benchScore(p, i, active);
    if (r < 0) continue;
    // Strictly greater keeps the lowest index on a ratio tie.
    if (r > bestR) {
      bestR = r;
      best = i;
    }
  }
  return best;
}

// After swapTo the incoming partner is the active mon at p.sp.
function partnerName(world, p) {
  const species = world && world.d && world.d.species;
  if (!species) return PARTNER_FALLBACK;
  const entry = species[p.sp];
  if (entry && typeof entry.n === 'string' && entry.n) return entry.n;
  return PARTNER_FALLBACK;
}

function validOp(op) {
  return op === OP_TOGGLE || op === OP_ON || op === OP_OFF || op === OP_INSPECT;
}

// ---- Input handling -------------------------------------------------------

// Call the existing world.swapTo only when present; never emulate a swap.
function swapViaWorld(world, p, idx) {
  if (typeof world.swapTo !== 'function') return false;
  const ok = world.swapTo(p, idx);
  return ok === true;
}

function inputToggle(world, st, me) {
  const row = rowOf(st, me.id);
  row.on = !row.on;
  pushTxt(world, me.id, row.on ? MSG.on() : MSG.off());
}

function inputSet(world, st, me, next) {
  const row = rowOf(st, me.id);
  if (row.on === next) return;
  row.on = next;
  pushTxt(world, me.id, next ? MSG.on() : MSG.off());
}

function inputInspect(world, st, me) {
  const row = rowOf(st, me.id);
  pushTxt(world, me.id, MSG.inspect(row.on, row.swaps));
}

/**
 * Panel command handler for { f: 'auto-swap', op: toggle|on|off|inspect }.
 * Malformed messages and unknown ops are ignored without side effects.
 */
export function input(world, p, msg) {
  if (!msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (!validOp(op)) return;
  if (!world || typeof world !== 'object') return;
  const me = resolveMe(world, p);
  if (!readyHuman(world, me)) {
    if (me) {
      const id = me.id ?? (p && p.id) ?? 0;
      pushTxt(world, id, MSG.bad());
    }
    return;
  }
  const st = stateOf(world);
  if (op === OP_TOGGLE) {
    inputToggle(world, st, me);
  } else if (op === OP_ON) {
    inputSet(world, st, me, true);
  } else if (op === OP_OFF) {
    inputSet(world, st, me, false);
  } else {
    inputInspect(world, st, me);
  }
}

// ---- Per-player tick ------------------------------------------------------

/**
 * Per-player tick: humans swap only while enabled; bots with a party always
 * follow the same low-HP rule. world.swapTo enforces its own 1.5 s swapCd,
 * so at most one swap happens per cooldown window without extra timers.
 */
export function playerTick(world, p, dt) {
  if (!world || typeof world !== 'object' || !p || typeof p !== 'object') return;
  if (world.over || world.mode === 'br') return;
  if (!canAct(world, p)) return;
  const human = isHuman(p);
  if (!human && !p.bot) return;
  const st = stateOf(world);
  let row = null;
  if (human) {
    row = rowOf(st, p.id);
    if (!row.on) return;
  }
  if (!low(p)) return;
  const idx = bestBench(p);
  if (idx < 0) return;
  if (!swapViaWorld(world, p, idx)) return;
  if (human) {
    row.swaps = (row.swaps | 0) + 1;
    pushTxt(world, p.id, MSG.swap(partnerName(world, p)));
  } else {
    st.botSwaps = (st.botSwaps | 0) + 1;
  }
}

// ---- Snapshot -------------------------------------------------------------

function pruneRows(st, players) {
  const hasHas = typeof players.has === 'function';
  for (const pid of st.rows.keys()) {
    const present = hasHas ? players.has(pid) : players.get(pid) !== undefined;
    if (!present) st.rows.delete(pid);
  }
}

function collectHumans(players) {
  const humans = [];
  for (const p of players.values()) {
    if (!p || typeof p !== 'object') continue;
    if (!isHuman(p)) continue;
    humans.push(p);
  }
  humans.sort((a, b) => (a.id | 0) - (b.id | 0));
  return humans;
}

function anyHumanRow(st, humans) {
  for (let i = 0; i < humans.length; i++) {
    if (st.rows.has(humans[i].id)) return true;
  }
  return false;
}

function hpPct(p) {
  const hp = Number(p.hp);
  const mh = Number(p.mh);
  if (!(mh > 0) || !Number.isFinite(hp)) return 0;
  const raw = Math.round((hp / mh) * 100);
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(PCT_MAX, raw));
}

// Compact row: [pid, autoSwapOn, swaps, activeHpPercent].
function snapshotRow(st, p) {
  const row = st.rows.get(p.id);
  const on = row && row.on ? 1 : 0;
  const swaps = clampInt(row ? row.swaps : 0, 0, SWAPS_MAX);
  const pct = hpPct(p);
  return [p.id | 0, on, swaps, pct];
}

// Build up to rowCap human rows in pid order.
function humanRows(st, humans) {
  const rows = [];
  const n = Math.min(humans.length, SWAP.rowCap);
  for (let i = 0; i < n; i++) {
    rows.push(snapshotRow(st, humans[i]));
  }
  return rows;
}

/**
 * World-level fragment under snap.f['auto-swap']; undefined when no human
 * row exists so idle snapshots keep their legacy keys. Safe when called
 * with no player or with a fake world lacking a players Map.
 */
export function snapshot(world) {
  if (!world || typeof world !== 'object') return undefined;
  const st = S.get(world);
  if (!st) return undefined;
  const players = world.players;
  if (!players || typeof players.get !== 'function' || typeof players.values !== 'function') {
    return undefined;
  }
  pruneRows(st, players);
  const humans = collectHumans(players);
  if (!anyHumanRow(st, humans)) return undefined;
  return { r: humanRows(st, humans), b: st.botSwaps | 0 };
}

export default { id: ID, on: true, init, playerTick, input, snapshot };
