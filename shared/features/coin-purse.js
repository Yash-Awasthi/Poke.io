// Coin purse: per-run soft coin wallet. A living human earns a smooth fractional wage while
// active, the unspent balance earns small interest on a fixed active-time cadence, and coins
// buy a priced heal for the active partner. Wallet state lives only in a module WeakMap keyed
// by the world object, so a fresh world starts empty and nothing persists outside the run.

export const FEATURE_ID = 'coin-purse';

export const PURSE = Object.freeze({
  wage: 0.35,
  activeSpeed: 25,
  interestEvery: 15,
  interestRate: 0.02,
  bankCap: 60,
  healCost: 12,
  healFrac: 0.25,
  rowCap: 6,
});

export const COIN_CAP = 99999;
export const TXT_HEAL = 'Purse heal: 12 coins.';
export const TXT_POOR = 'Not enough coins.';

const FRAC_EPS = 1e-9;
const MAX_INTEREST_STEPS = 4;
const STATES = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isHuman(p) {
  return isObj(p) && p.id != null && !p.bot && !p.wild && !p.npc;
}

function rowsOf(world) {
  if (!isObj(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { rows: new Map() };
    STATES.set(world, st);
  }
  return st.rows;
}

function rowOf(world, p) {
  const rows = rowsOf(world);
  if (!rows) return null;
  const key = String(p.id);
  let row = rows.get(key);
  if (!row) {
    row = { frac: 0, coins: 0, banked: 0, earned: 0, spent: 0, intT: 0 };
    rows.set(key, row);
  }
  return row;
}

function peekRow(world, id) {
  if (!isObj(world) || id == null) return null;
  const st = STATES.get(world);
  if (!st || !st.rows) return null;
  return st.rows.get(String(id)) || null;
}

function say(world, p, s) {
  if (!isObj(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id: p.id, s });
}

export function init(world) {
  if (!isObj(world)) return;
  STATES.set(world, { rows: new Map() });
}

export function purseOf(world, id) {
  const row = peekRow(world, id);
  if (!row) return null;
  return Object.freeze({
    frac: row.frac,
    coins: row.coins,
    banked: row.banked,
    earned: row.earned,
    spent: row.spent,
    intT: row.intT,
  });
}

export function playerTick(world, p, dt) {
  if (!isObj(world) || !isHuman(p) || p.dead || world.over) return;
  const step = Number(dt);
  if (!(step > 0) || !Number.isFinite(step)) return;
  const speed = Math.hypot(p.vx, p.vy);
  const active = speed > PURSE.activeSpeed || !!p.duel || (Number.isFinite(p.faceT) && p.faceT > 0);
  if (!active) return;
  const row = rowOf(world, p);
  if (!row) return;

  // Smooth wage: hold the fractional carry in [0, 1) and credit whole coins.
  row.frac += PURSE.wage * step;
  if (!(row.frac >= 0) || !Number.isFinite(row.frac)) row.frac = 0;
  const whole = Math.floor(row.frac + FRAC_EPS);
  if (whole > 0) {
    row.frac -= whole;
    if (row.frac < 0) row.frac = 0;
    row.coins = Math.min(COIN_CAP, row.coins + whole);
    row.earned = Math.min(COIN_CAP, row.earned + whole);
    row.banked = Math.min(PURSE.bankCap, row.banked + whole);
  }

  // Interest: active-time intervals only, at most four elapsed intervals per tick.
  row.intT += step;
  let fired = 0;
  while (row.intT >= PURSE.interestEvery && fired < MAX_INTEREST_STEPS) {
    row.intT -= PURSE.interestEvery;
    fired++;
    const gain = Math.floor(row.banked * PURSE.interestRate);
    if (gain > 0) {
      row.coins = Math.min(COIN_CAP, row.coins + gain);
      row.banked = Math.min(PURSE.bankCap, row.banked + gain);
    }
  }
  if (row.intT >= PURSE.interestEvery) row.intT %= PURSE.interestEvery;
}

export function input(world, p, msg) {
  if (!isObj(msg) || msg.f !== FEATURE_ID || msg.op !== 'heal') return;
  if (!isObj(world) || !isHuman(p) || p.dead || world.over) return;
  if (!Number.isFinite(p.mh) || !(p.mh > 0) || !Number.isFinite(p.hp)) return;
  const row = peekRow(world, p.id);
  if (!row || row.coins < PURSE.healCost) {
    say(world, p, TXT_POOR);
    return;
  }
  row.coins -= PURSE.healCost;
  row.banked = Math.max(0, row.banked - PURSE.healCost);
  row.spent = Math.min(COIN_CAP, row.spent + PURSE.healCost);
  p.hp = Math.min(p.mh, p.hp + p.mh * PURSE.healFrac);
  say(world, p, TXT_HEAL);
}

export function snapshot(world) {
  if (!isObj(world)) return undefined;
  const st = STATES.get(world);
  if (!st || !st.rows || st.rows.size === 0) return undefined;
  const rows = [];
  for (const [id, row] of st.rows) {
    if (!row) continue;
    const coins = Math.max(0, Math.floor(row.coins) || 0);
    const banked = Math.max(0, Math.floor(row.banked) || 0);
    const earned = Math.max(0, Math.floor(row.earned) || 0);
    const spent = Math.max(0, Math.floor(row.spent) || 0);
    if (coins <= 0 && banked <= 0 && earned <= 0 && spent <= 0) continue;
    rows.push([id, [coins, banked, earned, spent]]);
  }
  if (rows.length === 0) return undefined;
  rows.sort((a, b) => {
    const na = Number(a[0]);
    const nb = Number(b[0]);
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
  });
  const out = {};
  const cap = Math.min(PURSE.rowCap, rows.length);
  for (let i = 0; i < cap; i++) out[rows[i][0]] = rows[i][1];
  return { p: out };
}

export default {
  id: FEATURE_ID,
  on: true,
  init,
  playerTick,
  input,
  snapshot,
};
