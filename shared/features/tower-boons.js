// Tower boons: deterministic per-floor boon market paid from the run coin purse. Offers are a
// pure hash of (world seed, floor, slot), so every run with the same seed sees the same market.
// State lives only in a module WeakMap keyed by world; the coin purse is read-only here.
import { hash32 } from '../chunkgen.js';
import { purseOf } from './coin-purse.js';

export const FEATURE_ID = 'tower-boons';

export const TOWER = Object.freeze({
  offers: 3,
  maxFloor: 99,
  maxStacks: 5,
  cap: 6,
  kinds: ['exp', 'heal', 'orb'],
  costs: [6, 10, 14],
  tiers: [1, 2, 3],
  expBase: 12,
  healFrac: 0.3,
  orb: 'rare-candy',
});

export const TXT_BOUGHT = 'Boon bought.';
export const TXT_POOR = 'Not enough coins.';
export const TXT_MAX = 'Boon stacks maxed.';
export const TXT_TAKEN = 'Boon already bought.';
export const TXT_BAD = 'Unknown boon offer.';

const STATES = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isHuman(p) {
  return isObj(p) && p.id != null && !p.bot && !p.wild && !p.npc;
}

function int(v, d = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.floor(n) : d;
}

function seedOf(world) {
  return isObj(world) && world.seed != null ? world.seed : 0;
}

function stateOf(world) {
  if (!isObj(world)) return null;
  let st = STATES.get(world);
  if (!st) {
    st = { rows: new Map(), seen: new WeakSet() };
    STATES.set(world, st);
  }
  return st;
}

/** Deterministic three-slot market for a floor; slot order is 0, 1, 2. */
export function offersFor(world, floor) {
  const f = Math.max(1, Math.min(TOWER.maxFloor, int(floor, 1)));
  const seed = seedOf(world);
  const out = [];
  for (let slot = 0; slot < TOWER.offers; slot++) {
    const h = hash32(seed, f, slot, 18);
    out.push([slot, h % 3, TOWER.costs[(h >>> 2) % 3], TOWER.tiers[(h >>> 4) % 3]]);
  }
  return out;
}

/** Pack three stacks (each 0..5) into one integer. */
export function packStacks(stacks) {
  const s = Array.isArray(stacks) ? stacks : [];
  const a = Math.max(0, Math.min(TOWER.maxStacks, int(s[0])));
  const b = Math.max(0, Math.min(TOWER.maxStacks, int(s[1])));
  const c = Math.max(0, Math.min(TOWER.maxStacks, int(s[2])));
  return a + b * 6 + c * 36;
}

function newRow() {
  return { floor: 1, reserved: 0, stacks: [0, 0, 0], bought: [false, false, false], alive: true };
}

function rowOf(world, p) {
  const st = stateOf(world);
  if (!st) return null;
  const key = String(p.id);
  let row = st.rows.get(key);
  if (!row) {
    row = newRow();
    st.rows.set(key, row);
  }
  return row;
}

function say(world, id, s) {
  if (!isObj(world) || !Array.isArray(world.fx)) return;
  world.fx.push({ k: 'txt', id, s });
}

function coinsOf(world, p) {
  const purse = purseOf(world, p.id);
  if (!purse) return null;
  const c = int(purse.coins, 0);
  return c > 0 ? c : 0;
}

function applyBoon(world, p, kindIdx, tier) {
  const kind = TOWER.kinds[kindIdx];
  if (kind === 'exp') {
    if (typeof world.gain === 'function') world.gain(p, TOWER.expBase * tier);
  } else if (kind === 'heal') {
    if (Number.isFinite(p.hp) && Number.isFinite(p.mh) && p.mh > 0) {
      p.hp = Math.min(p.mh, p.hp + p.mh * TOWER.healFrac * tier);
    }
  } else if (kind === 'orb') {
    if (typeof world.spawnOrb === 'function' && Number.isFinite(p.x) && Number.isFinite(p.y)) {
      world.spawnOrb(TOWER.orb, p.x, p.y);
    }
  }
}

export function init(world) {
  if (!isObj(world)) return;
  STATES.set(world, { rows: new Map(), seen: new WeakSet() });
}

export function playerTick(world, p, dt) {
  if (!isObj(world) || !isHuman(p) || world.over) return;
  const st = STATES.get(world);
  if (p.dead) {
    const dead = st && st.rows.get(String(p.id));
    if (dead) dead.alive = false;
    return;
  }
  if (!purseOf(world, p.id)) return;
  const row = rowOf(world, p);
  if (row) row.alive = true;
}

export function input(world, p, msg) {
  if (!isObj(msg) || msg.f !== FEATURE_ID || msg.op !== 'buy') return;
  if (!isObj(world) || !isHuman(p) || p.dead || world.over) return;
  const st = STATES.get(world);
  const key = String(p.id);
  let row = st ? st.rows.get(key) : null;
  const floor = row ? row.floor : 1;
  const offers = offersFor(world, floor);
  const ix = msg.ix;
  if (typeof ix !== 'number' || !Number.isInteger(ix) || ix < 0 || ix >= offers.length) {
    say(world, p.id, TXT_BAD);
    return;
  }
  const offer = offers[ix];
  const kindIdx = offer[1];
  const cost = offer[2];
  const tier = offer[3];
  if (row && row.bought[ix]) {
    say(world, p.id, TXT_TAKEN);
    return;
  }
  if ((row ? row.stacks[kindIdx] : 0) >= TOWER.maxStacks) {
    say(world, p.id, TXT_MAX);
    return;
  }
  const coins = coinsOf(world, p);
  const reserved = row ? row.reserved : 0;
  const available = coins == null ? 0 : Math.max(0, coins - reserved);
  if (coins == null || available < cost) {
    say(world, p.id, TXT_POOR);
    return;
  }
  if (!row) row = rowOf(world, p);
  if (!row) return;
  row.reserved = Math.max(0, int(row.reserved) + cost);
  row.bought[ix] = true;
  row.stacks[kindIdx] = Math.min(TOWER.maxStacks, int(row.stacks[kindIdx]) + 1);
  applyBoon(world, p, kindIdx, tier);
  say(world, p.id, TXT_BOUGHT);
}

function isHostileVictim(world, st, victimId, scorerId) {
  if (victimId == null || victimId === scorerId) return false;
  if (st.rows.has(String(victimId))) return false;
  const list = world.players;
  let v = null;
  if (list && typeof list.get === 'function') v = list.get(victimId);
  else if (Array.isArray(list)) v = list.find(e => e && e.id === victimId);
  if (v) return !!(v.wild || v.boss || v.bot);
  return true;
}

export function onEvent(world, ev) {
  if (!isObj(world) || !isObj(ev)) return;
  if (ev.k !== 'ko' && ev.k !== 'duelEnd') return;
  const st = STATES.get(world);
  if (!st || st.seen.has(ev)) return;
  let scorerId = null;
  let victimId = null;
  if (ev.k === 'ko') {
    scorerId = ev.by;
    victimId = ev.id;
  } else {
    scorerId = ev.winner ?? ev.by;
    if (scorerId == null) scorerId = ev.id;
    if (ev.id !== scorerId) victimId = ev.id;
    else victimId = ev.loser ?? ev.lost;
    if (victimId == null && ev.by != null && ev.by !== scorerId) victimId = ev.by;
  }
  if (scorerId == null) return;
  const row = st.rows.get(String(scorerId));
  if (!row || row.alive === false) return;
  if (!isHostileVictim(world, st, victimId, scorerId)) return;
  st.seen.add(ev);
  if (row.floor >= TOWER.maxFloor) return;
  row.floor += 1;
  row.bought = [false, false, false];
  say(world, scorerId, `Floor ${row.floor} reached.`);
}

function compareIds(a, b) {
  const na = Number(a);
  const nb = Number(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function snapshot(world) {
  if (!isObj(world)) return undefined;
  const st = STATES.get(world);
  if (!st || !st.rows || st.rows.size === 0) return undefined;
  const list = [];
  for (const [id, row] of st.rows) {
    if (!row) continue;
    const floor = Math.max(1, Math.min(TOWER.maxFloor, int(row.floor, 1)));
    const reserved = Math.max(0, int(row.reserved));
    let boughtCount = 0;
    if (Array.isArray(row.bought)) {
      for (let i = 0; i < TOWER.offers; i++) if (row.bought[i]) boughtCount++;
    }
    list.push({ id, data: [floor, reserved, boughtCount, packStacks(row.stacks)], floor, alive: row.alive !== false });
  }
  if (list.length === 0) return undefined;
  list.sort((a, b) => compareIds(a.id, b.id));
  const out = {};
  const cap = Math.min(TOWER.cap, list.length);
  for (let i = 0; i < cap; i++) out[list[i].id] = list[i].data;
  let offerFloor = list[0].floor;
  for (const entry of list) {
    if (entry.alive) {
      offerFloor = entry.floor;
      break;
    }
  }
  return { p: out, o: offersFor(world, offerFloor) };
}

export default {
  id: FEATURE_ID,
  on: true,
  init,
  playerTick,
  input,
  onEvent,
  snapshot,
};
