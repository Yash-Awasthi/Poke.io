// Arena vows: opt-in run clauses enforced on the shared event bus.
//
// Four enforceable clauses: Healing Vow (relay refused), Status Vow (relay refused),
// Crit Vow (crits softened to floor(v / critCut) and un-crit) and Fragile Vow
// (incoming damage raised by fragileMul). Each opted player keeps a row in a per-world
// WeakMap; nothing is written to the world or the player, and no RNG or clock is used.

import { busOn, PRIORITY } from '../event-bus.js';

export const VOWS = Object.freeze({
  noHeal: Object.freeze({ bit: 1, label: 'Healing Vow' }),
  noStatus: Object.freeze({ bit: 2, label: 'Status Vow' }),
  noCrit: Object.freeze({ bit: 4, label: 'Crit Vow' }),
  fragile: Object.freeze({ bit: 8, label: 'Fragile Vow' }),
});

export const VOW = Object.freeze({
  maxPick: 2,
  tierMax: 3,
  kosPerTier: 2,
  payout: 4,
  critCut: 1.5,
  fragileMul: 1.5,
  rowCap: 6,
});

const PAY_CAP = 9999;
const VIOL_CAP = 999;

// Per-world records: { rows: Map<playerId, { mask, tier, kos, pay, viol }>, wired }.
const WORLDS = new WeakMap();

function isObjectLike(value) {
  return !!value && (typeof value === 'object' || typeof value === 'function');
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function stateOf(world) {
  if (!isObjectLike(world)) return null;
  return WORLDS.get(world) || null;
}

function ensureState(world) {
  if (!isObjectLike(world)) return null;
  let st = WORLDS.get(world);
  if (!st) {
    st = { rows: new Map(), wired: false };
    WORLDS.set(world, st);
  }
  return st;
}

function clampInt(value, lo, hi, fallback) {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

function finiteOr(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function lookupPlayer(world, id) {
  if (!isObjectLike(world) || id == null) return null;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return null;
  const found = players.get(id);
  return isObjectLike(found) ? found : null;
}

function livingHuman(p) {
  return isObjectLike(p) && p.id != null && !p.dead && !p.bot && !p.wild && !p.npc;
}

function actor(world, p) {
  if (!isObjectLike(p)) return null;
  const found = p.id != null ? lookupPlayer(world, p.id) : null;
  return found || p;
}

function pushTxt(world, id, text) {
  if (!isObjectLike(world)) return false;
  const fx = world.fx;
  if (!isObjectLike(fx) || typeof fx.push !== 'function') return false;
  try {
    fx.push({ k: 'txt', id, s: String(text) });
    return true;
  } catch (_) {
    return false;
  }
}

function rowFor(st, id) {
  if (!st || id == null) return null;
  const row = st.rows.get(id);
  return row || null;
}

function isHostileTarget(payload, world) {
  if (payload.wild || payload.boss || payload.npc) return true;
  const target = lookupPlayer(world, payload.id);
  return !!(target && (target.wild || target.boss || target.npc));
}

// Bus handlers: read only the payload and the owning player's row.
function onHeal(payload, world) {
  if (!isObjectLike(payload)) return;
  const st = stateOf(world);
  const row = rowFor(st, payload.id);
  if (!row || !(row.mask & VOWS.noHeal.bit)) return;
  row.viol = Math.min(VIOL_CAP, row.viol + 1);
  return false;
}

function onStatus(payload, world) {
  if (!isObjectLike(payload)) return;
  const st = stateOf(world);
  const row = rowFor(st, payload.id);
  if (!row || !(row.mask & VOWS.noStatus.bit)) return;
  row.viol = Math.min(VIOL_CAP, row.viol + 1);
  return false;
}

function onDmg(payload, world) {
  if (!isObjectLike(payload)) return;
  const st = stateOf(world);
  if (!st) return;
  let next = payload;
  const atkRow = rowFor(st, payload.a);
  if (atkRow && atkRow.mask & VOWS.noCrit.bit && payload.c === 1) {
    const base = finiteOr(payload.v, 0);
    next = { ...next, v: Math.max(1, Math.floor(base / VOW.critCut)), c: 0 };
  }
  const defRow = rowFor(st, next.q);
  if (defRow && defRow.mask & VOWS.fragile.bit) {
    const base = finiteOr(next.v, 0);
    next = { ...next, v: Math.max(1, Math.ceil(base * VOW.fragileMul)) };
  }
  return next === payload ? undefined : next;
}

function onKo(payload, world) {
  if (!isObjectLike(payload)) return;
  const st = stateOf(world);
  if (!st) return;
  const by = payload.by;
  const row = rowFor(st, by);
  if (!row || row.mask === 0) return;
  if (!isHostileTarget(payload, world)) return;
  row.kos += 1;
  if (row.kos % VOW.kosPerTier !== 0 || row.tier >= VOW.tierMax) return;
  row.tier += 1;
  const amount = VOW.payout * row.tier;
  const owner = lookupPlayer(world, by);
  if (owner && !owner.dead && typeof world.gain === 'function') {
    world.gain(owner, amount);
    row.pay = Math.min(PAY_CAP, row.pay + amount);
  }
  pushTxt(world, by, `Vow tier ${row.tier} (+${amount} exp).`);
}

export function init(world) {
  const st = ensureState(world);
  if (!st || st.wired) return;
  st.wired = true;
  busOn(world, 'heal', onHeal, { priority: PRIORITY.early });
  busOn(world, 'status', onStatus, { priority: PRIORITY.early });
  busOn(world, 'dmg', onDmg, { priority: PRIORITY.early });
  busOn(world, 'ko', onKo, { priority: PRIORITY.late });
}

export function input(world, p, msg) {
  if (!isObjectLike(msg) || msg.op !== 'pick') return;
  const me = actor(world, p);
  if (!me || !livingHuman(me)) return;
  const st = ensureState(world);
  if (!st) return;
  const ids = msg.ids;
  if (!Array.isArray(ids)) {
    pushTxt(world, me.id, 'Vows unchanged: pick needs an ids list.');
    return;
  }
  let wantsClear = ids.length === 0;
  const picked = [];
  const seen = new Set();
  for (let i = 0; i < ids.length; i++) {
    const raw = ids[i];
    if (raw === 'none') {
      wantsClear = true;
      continue;
    }
    if (typeof raw !== 'string' || !hasOwn(VOWS, raw)) {
      pushTxt(world, me.id, 'Vows unchanged: unknown vow.');
      return;
    }
    if (seen.has(raw)) continue;
    seen.add(raw);
    picked.push(raw);
  }
  if (wantsClear && picked.length > 0) {
    pushTxt(world, me.id, 'Vows unchanged: pick vows or "none".');
    return;
  }
  if (wantsClear) {
    const row = rowFor(st, me.id);
    if (row) {
      row.mask = 0;
      row.tier = 0;
      row.kos = 0;
      row.viol = 0;
    }
    pushTxt(world, me.id, 'Vows cleared.');
    return;
  }
  if (picked.length > VOW.maxPick) {
    pushTxt(world, me.id, `Vows unchanged: pick at most ${VOW.maxPick}.`);
    return;
  }
  let mask = 0;
  const labels = [];
  for (let i = 0; i < picked.length; i++) {
    mask |= VOWS[picked[i]].bit;
    labels.push(VOWS[picked[i]].label);
  }
  let row = rowFor(st, me.id);
  if (!row) {
    row = { mask: 0, tier: 0, kos: 0, pay: 0, viol: 0 };
    st.rows.set(me.id, row);
  }
  row.mask = mask;
  pushTxt(world, me.id, `Vows: ${labels.join(', ')}.`);
}

function idNumber(id) {
  const n = Number(id);
  return Number.isFinite(n) ? n : null;
}

function compareIds(a, b) {
  const an = idNumber(a);
  const bn = idNumber(b);
  if (an != null && bn != null && an !== bn) return an - bn;
  if (an != null && bn == null) return -1;
  if (an == null && bn != null) return 1;
  const as = String(a);
  const bs = String(b);
  if (as < bs) return -1;
  if (as > bs) return 1;
  return 0;
}

export function snapshot(world) {
  const st = stateOf(world);
  if (!st || st.rows.size === 0) return undefined;
  const rows = [];
  for (const entry of st.rows.entries()) {
    const row = entry[1];
    if (!row || (row.mask === 0 && row.pay === 0)) continue;
    rows.push(entry);
  }
  if (rows.length === 0) return undefined;
  rows.sort((a, b) => compareIds(a[0], b[0]));
  const out = {};
  const count = Math.min(rows.length, VOW.rowCap);
  for (let i = 0; i < count; i++) {
    const id = rows[i][0];
    const row = rows[i][1];
    out[String(id)] = [clampInt(row.mask & 15, 0, 15, 0), clampInt(row.tier, 0, VOW.tierMax, 0), clampInt(row.pay, 0, PAY_CAP, 0), clampInt(row.viol, 0, VIOL_CAP, 0)];
  }
  return { p: out };
}

function findRow(st, id) {
  if (!st || id == null) return null;
  const direct = st.rows.get(id);
  if (direct) return direct;
  if (typeof id === 'string' && id !== '') {
    const asNum = Number(id);
    if (Number.isFinite(asNum)) {
      const byNum = st.rows.get(asNum);
      if (byNum) return byNum;
    }
  } else if (typeof id === 'number' && Number.isFinite(id)) {
    const byStr = st.rows.get(String(id));
    if (byStr) return byStr;
  }
  return null;
}

export function vowsOf(world, id) {
  const st = stateOf(world);
  const row = findRow(st, id);
  if (!row || (row.mask === 0 && row.pay === 0)) return null;
  return Object.freeze({
    mask: clampInt(row.mask & 15, 0, 15, 0),
    tier: clampInt(row.tier, 0, VOW.tierMax, 0),
    kos: typeof row.kos === 'number' && Number.isFinite(row.kos) ? row.kos : 0,
    pay: clampInt(row.pay, 0, PAY_CAP, 0),
    viol: clampInt(row.viol, 0, VIOL_CAP, 0),
  });
}

export default { id: 'arena-vows', on: true, init, input, snapshot };
