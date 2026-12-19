// BR-ACTIVITIES-S3: deterministic town Medal Exchange stall.
// Duplicate activity medals (p.act.medals) buy seeded rewards against a per-player spend ledger,
// so p.act.pts and the shared medal ledger are never mutated. Town shelves are derived from
// world.seed and the town id only.
import { hash32, MEDALS, MEDAL_PTS } from '../activities.js';
import { HELD_NAMES } from '../items.js';

export const SLOTS = 3;
export const CD = 4;
export const MAX_SHELF_HUMANS = 8;
export const MAX_ROWS = 16;
export const TOWN_RANGE = 170;

const MEDAL_KINDS = Object.freeze(['race', 'circuit', 'fish', 'contest', 'bracket']);
const MEDAL_SET = new Set(MEDALS.map(m => m.id).filter(id => typeof id === 'string'));

// Reward pool: slot 0 is always 'e', slot 2 is always 'rare-candy', slot 1 is a seeded held item
// (or 'rare-candy' when no held items are available).
const HELD_POOL = Object.freeze(
  Array.isArray(HELD_NAMES) ? HELD_NAMES.filter(id => typeof id === 'string' && id.length) : [],
);
const REWARDS = Object.freeze(['e', 'rare-candy', ...HELD_POOL]);
const REWARD_MAX = 24;
const SPEND_CAP = 1e9;
const SHELF_CACHE_MAX = 64;
const SEED_SALT = 'exchange';
const ITEM_SALT = 'exchange-item';
const NAME_FALLBACK = 'A trainer';

// Frozen player-facing narration strings.
const TXT = Object.freeze({
  noTown: 'Exchange stalls are in towns.',
  cool: s => `Exchange cooldown: ${s}s left.`,
  noMedal: (kind, need, have) => `Need ${need} ${kind} medal(s); you have ${have}.`,
  bought: reward => `Bought ${reward}!`,
  unknownSlot: 'Unknown exchange offer.',
  notNow: 'Not now.',
  busy: 'Finish your current activity first.',
  feed: (name, need, kind, reward) => `${name} traded ${need} ${kind} medal(s) for ${reward}!`,
});

// Per-world state: rows = per-player cooldown/bought counters, spend = per-player medal spend ledger.
const S = new WeakMap();

// Per-world memo for deterministic town shelves, keyed by seed and town id.
const SHELF_CACHE = new WeakMap();

function isObj(v) {
  return !!v && typeof v === 'object';
}

function isFn(v) {
  return typeof v === 'function';
}

function seedOf(world) {
  const n = world && world.seed;
  return Number.isFinite(n) ? n : 0;
}

function townIdOf(town) {
  return isObj(town) && town.id !== undefined ? town.id : 0;
}

function roundPos(v) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function nameOf(p) {
  return (p && p.name) || NAME_FALLBACK;
}

function stateOf(world) {
  let st = S.get(world);
  if (!st) {
    st = { rows: new Map(), spend: new Map() };
    S.set(world, st);
  }
  return st;
}

function shelfCacheOf(world) {
  if (!isObj(world)) return null;
  let cache = SHELF_CACHE.get(world);
  if (!cache) {
    cache = new Map();
    SHELF_CACHE.set(world, cache);
  }
  return cache;
}

function fxList(world) {
  if (!isObj(world) || !isObj(world.fx) || !isFn(world.fx.push)) return null;
  return world.fx;
}

function pushTxt(world, p, s) {
  const fx = fxList(world);
  if (!fx || !isObj(p)) return false;
  fx.push({ k: 'txt', id: p.id, x: roundPos(p.x), y: roundPos(p.y), s });
  return true;
}

function pushFeed(world, p, s) {
  const fx = fxList(world);
  if (!fx || !isObj(p)) return false;
  fx.push({ k: 'feed', s, x: roundPos(p.x), y: roundPos(p.y) });
  return true;
}

function ready(world, p) {
  if (p && isFn(world.activityReady)) {
    try {
      return !!world.activityReady(p);
    } catch {
      return false;
    }
  }
  return !!p && !p.dead && !p.wild && !p.npc && !p.bot && world.mode !== 'br' && !world.over && !p.duel;
}

function isHuman(q) {
  return isObj(q) && !q.wild && !q.npc && !q.bot;
}

function isLivingHuman(q) {
  return isHuman(q) && !q.dead;
}

function inActivity(p) {
  return !!(p && (p.race || p.fish || p.contest || p.bracket));
}

function rowOf(st, pid) {
  let row = st.rows.get(pid);
  if (!row) {
    row = { cd: 0, bought: 0 };
    st.rows.set(pid, row);
  }
  return row;
}

function spendCount(v) {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Math.min(SPEND_CAP, Math.floor(v));
}

function sanitizeSpend(raw) {
  const sp = {};
  if (!isObj(raw)) return sp;
  for (const kind of MEDAL_KINDS) {
    const n = spendCount(raw[kind]);
    if (n > 0) sp[kind] = n;
  }
  return sp;
}

function spentFor(st, pid) {
  const raw = st.spend.get(pid);
  return isObj(raw) ? sanitizeSpend(raw) : {};
}

function have(p, kind) {
  if (!Object.hasOwn(MEDAL_PTS, kind)) return 0;
  const raw = p && p.act && p.act.medals ? p.act.medals[kind] : 0;
  const n = raw | 0;
  return Math.max(0, Math.floor(n));
}

function left(p, sp, kind) {
  return have(p, kind) - spendCount(sp ? sp[kind] : 0);
}

function spentArr(sp) {
  const out = [];
  for (const kind of MEDAL_KINDS) {
    out.push(spendCount(sp ? sp[kind] : 0));
  }
  return out;
}

function findTown(world, x, y) {
  if (!isObj(world) || !isFn(world.nearTown)) return null;
  let town;
  try {
    town = world.nearTown(x, y, TOWN_RANGE);
  } catch {
    return null;
  }
  return isObj(town) ? town : null;
}

function coolSeconds(cd) {
  return Math.max(1, Math.ceil(cd));
}

function rewardFor(seed, tid, slot) {
  if (slot === 0) return REWARDS[0];
  if (slot === 2) return REWARDS[1];
  let pick = REWARDS[1];
  if (HELD_POOL.length) {
    const idx = hash32(seed, ITEM_SALT, tid) % HELD_POOL.length;
    pick = HELD_POOL[idx];
  }
  return String(pick).slice(0, REWARD_MAX);
}

function kindFor(seed, tid, slot) {
  const h = hash32(seed, SEED_SALT, tid, slot);
  const raw = /** @type {"bracket" | "circuit" | "contest" | "fish" | "race"} */ (MEDAL_KINDS[h % MEDAL_KINDS.length]);
  return MEDAL_SET.has(raw) ? raw : MEDAL_KINDS[0];
}

function buildShelf(seed, tid) {
  const rows = [];
  for (let slot = 0; slot < SLOTS; slot++) {
    const kind = kindFor(seed, tid, slot);
    const need = slot === 0 ? 1 : 2;
    const reward = rewardFor(seed, tid, slot).slice(0, REWARD_MAX);
    rows.push(Object.freeze([kind, need, reward]));
  }
  return Object.freeze(rows);
}

/**
 * Deterministic three-offer exchange shelf for a town: array of [kind, need, reward].
 * Slot 0 costs 1 medal, slots 1 and 2 cost 2 medals; every row is derived from world.seed and town.id.
 */
export function shelfFor(world, town) {
  const seed = seedOf(world);
  const tid = townIdOf(town);
  const cache = shelfCacheOf(world);
  if (cache) {
    const hit = cache.get(`${seed}|${tid}`);
    if (hit && hit.seed === seed && hit.tid === tid) return hit.shelf;
  }
  const shelf = buildShelf(seed, tid);
  if (cache) {
    if (cache.size >= SHELF_CACHE_MAX) cache.clear();
    cache.set(`${seed}|${tid}`, { seed, tid, shelf });
  }
  return shelf;
}

export function init(world) {
  if (!isObj(world)) return;
  stateOf(world);
}

function ageRow(row, dt) {
  if (!isObj(row)) return null;
  const cd = row.cd > 0 ? Math.max(0, row.cd - dt) : 0;
  row.cd = cd;
  if ((row.bought | 0) === 0 && cd <= 0) return null;
  return row;
}

function ageRows(st, dt) {
  for (const [pid, row] of st.rows) {
    if (!ageRow(row, dt)) st.rows.delete(pid);
  }
}

function pruneSpend(world, st) {
  const players = world.players;
  if (!players || !isFn(players.has)) return;
  for (const pid of st.spend.keys()) {
    if (!players.has(pid)) st.spend.delete(pid);
  }
}

export function tick(world, dt) {
  if (!isObj(world) || !(dt > 0)) return;
  const st = S.get(world);
  if (!st) return;
  ageRows(st, dt);
  pruneSpend(world, st);
}

function resolveBuyer(world, p) {
  if (!isObj(world) || !isObj(p)) return null;
  const players = world.players;
  if (!isObj(players) || !isFn(players.get)) return null;
  const me = players.get(p.id);
  return me && me === p ? me : null;
}

function refuse(world, me, s) {
  pushTxt(world, me, s);
  return false;
}

function applyPurchase(st, row, pid, kind, need, sp) {
  sp[kind] = spendCount((sp[kind] | 0) + need);
  st.spend.set(pid, sp);
  row.cd = CD;
  row.bought = (row.bought | 0) + 1;
  return sp;
}

function spawnReward(world, reward, x, y) {
  if (!isObj(world) || !isFn(world.spawnOrb)) return false;
  try {
    world.spawnOrb(reward, x + 22, y);
    return true;
  } catch {
    return false;
  }
}

function announcePurchase(world, me, need, kind, reward) {
  const x = roundPos(me.x);
  const y = roundPos(me.y);
  spawnReward(world, reward, x, y);
  pushTxt(world, me, TXT.bought(reward));
  pushFeed(world, me, TXT.feed(nameOf(me), need, kind, reward));
  return { x, y };
}

function buyOffer(world, me, town, slot) {
  const st = stateOf(world);
  const row = rowOf(st, me.id);
  if (row.cd > 0) {
    refuse(world, me, TXT.cool(coolSeconds(row.cd)));
    return;
  }
  const offer = shelfFor(world, town)[slot];
  if (!offer) {
    refuse(world, me, TXT.unknownSlot);
    return;
  }
  const kind = offer[0];
  const need = offer[1];
  const reward = offer[2];
  const sp = spentFor(st, me.id);
  const avail = left(me, sp, kind);
  if (avail < need) {
    refuse(world, me, TXT.noMedal(kind, need, avail));
    return;
  }
  applyPurchase(st, row, me.id, kind, need, sp);
  announcePurchase(world, me, need, kind, reward);
}

export function input(world, p, msg) {
  if (!isObj(world) || !isObj(msg)) return;
  const me = resolveBuyer(world, p);
  if (!me) return;
  if (msg.op !== 'buy') return;
  if (!ready(world, me)) {
    refuse(world, me, TXT.notNow);
    return;
  }
  if (inActivity(me)) {
    refuse(world, me, TXT.busy);
    return;
  }
  const slot = msg.slot;
  if (!Number.isInteger(slot) || slot < 0 || slot >= SLOTS) {
    refuse(world, me, TXT.unknownSlot);
    return;
  }
  const town = findTown(world, me.x, me.y);
  if (!town) {
    refuse(world, me, TXT.noTown);
    return;
  }
  buyOffer(world, me, town, slot);
}

function townView(world, st, q) {
  const town = findTown(world, q.x, q.y);
  if (!town) return null;
  const sp = spentFor(st, q.id);
  return [townIdOf(town), shelfFor(world, town), spentArr(sp)];
}

function buildShelves(world, st, players, o) {
  let count = 0;
  if (!players || !isFn(players.values)) return 0;
  for (const q of players.values()) {
    if (count >= MAX_SHELF_HUMANS) break;
    if (!isLivingHuman(q)) continue;
    const view = townView(world, st, q);
    if (!view) continue;
    o[q.id] = view;
    count++;
  }
  return count;
}

function buildSpendRows(st, players) {
  const u = [];
  if (!players || !isFn(players.has)) return u;
  for (const [pid, sp] of st.spend) {
    if (u.length >= MAX_ROWS) break;
    if (!players.has(pid)) continue;
    u.push([pid, spentArr(sp)]);
  }
  return u;
}

export function snapshot(world) {
  if (!isObj(world)) return undefined;
  const st = S.get(world);
  if (!st) return undefined;
  const players = world.players;
  const o = {};
  const inTown = buildShelves(world, st, players, o);
  const u = buildSpendRows(st, players);
  if (!inTown && !u.length) return undefined;
  return { o, u };
}

export default { id: 'activity-exchange', on: true, init, tick, input, snapshot };
