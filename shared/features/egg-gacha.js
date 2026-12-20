// P2-F-3a egg-gacha: shared gacha ticket pulls for the Day-Care panel (CONSOLIDATED item 36).
// Server-authoritative, deterministic on its own forked RNG stream; eggs always flow through world.giveEgg.
import { EGG_TIERS } from '../eggs.js';
import { fork } from '../rng.js';
import { busOn, PRIORITY } from '../event-bus.js';

const PITY = Object.freeze({ uncommon: 5, rare: 12 });
export const GACHA = Object.freeze({
  ticketsStart: 3,
  ticketCap: 99,
  ticketPerLevel: 1,
  sizes: Object.freeze([1, 5, 10]),
  odds: Object.freeze([70, 25, 5]),
  pity: PITY,
  unlockPity: 10,
  batchCap: 10,
  tierCap: 3,
  rowCap: 4,
  unlockCap: 64,
});

const SRC_FOR_TIER = Object.freeze(['daycare', 'raid', 'quest']);
const STATES = new WeakMap();

function isHuman(p) {
  return !!p && typeof p === 'object' && p.id != null && !p.bot && !p.npc && !p.wild && !p.dead;
}

function stateOf(world) {
  return world && typeof world === 'object' ? STATES.get(world) || null : null;
}

function ensureRow(st, p) {
  let row = st.rows.get(p.id);
  if (!row) {
    row = {
      tickets: GACHA.ticketsStart,
      misses: [0, 0, 0],
      unlockMiss: 0,
      unlocked: new Set(),
      total: 0,
      batch: [],
    };
    st.rows.set(p.id, row);
  }
  return row;
}

function tierWeights(row) {
  const w = GACHA.odds.slice();
  if (row.misses[1] >= GACHA.pity.uncommon) w[1] += 15;
  if (row.misses[2] >= GACHA.pity.rare) w[2] += 20;
  return w;
}

function oddsPct(row) {
  const w = tierWeights(row);
  const total = w[0] + w[1] + w[2];
  if (!(total > 0)) return [0, 0, 0];
  const raw = w.map(x => (x * 100) / total);
  const out = raw.map(x => Math.floor(x));
  const frac = [0, 1, 2].sort((a, b) => raw[b] - out[b] - (raw[a] - out[a]) || a - b);
  let rem = 100 - (out[0] + out[1] + out[2]);
  for (let k = 0; rem > 0; k++, rem--) out[frac[k % 3]]++;
  return out;
}

function rollTier(stream, row) {
  const w = tierWeights(row);
  const total = w[0] + w[1] + w[2];
  const r = stream.next() * 100;
  const c0 = (w[0] / total) * 100;
  const c1 = ((w[0] + w[1]) / total) * 100;
  if (r < c0) return 0;
  if (r < c1) return 1;
  return 2;
}

function bumpPity(row, tier) {
  if (tier === 0) {
    row.misses[0] = 0;
    row.misses[1]++;
    row.misses[2]++;
  } else if (tier === 1) {
    row.misses[0] = 0;
    row.misses[1] = 0;
    row.misses[2]++;
  } else {
    row.misses[0] = 0;
    row.misses[1] = 0;
    row.misses[2] = 0;
  }
}

function addUnlocked(row, sp) {
  if (row.unlocked.has(sp)) return false;
  row.unlocked.add(sp);
  while (row.unlocked.size > GACHA.unlockCap) {
    row.unlocked.delete(row.unlocked.values().next().value);
  }
  return true;
}

function applyUnlock(row, pool, idx, sp) {
  const dup = row.unlocked.has(sp);
  if (dup && row.unlockMiss >= GACHA.unlockPity) {
    let alt = null;
    for (let k = 1; k < pool.length; k++) {
      const cand = pool[(idx + k) % pool.length];
      if (!row.unlocked.has(cand)) {
        alt = cand;
        break;
      }
    }
    if (alt !== null) {
      addUnlocked(row, alt);
      row.unlockMiss = 0;
      return alt;
    }
  }
  if (dup) row.unlockMiss++;
  else {
    addUnlocked(row, sp);
    row.unlockMiss = 0;
  }
  return sp;
}

function poolFor(world, p, tier) {
  const pool = typeof world.eggPoolFor === 'function' ? world.eggPoolFor(p, EGG_TIERS[tier].id) : null;
  return Array.isArray(pool) ? pool : [];
}

function pickFrom(stream, pool) {
  if (!pool.length) return '';
  let idx = Math.floor(stream.next() * pool.length);
  if (idx < 0) idx = 0;
  else if (idx >= pool.length) idx = pool.length - 1;
  return pool[idx];
}

function rollOne(st, row, world, p) {
  const tier = rollTier(st.stream, row);
  bumpPity(row, tier);
  const pool = poolFor(world, p, tier);
  let sp = '';
  let idx = -1;
  if (pool.length) {
    idx = Math.floor(st.stream.next() * pool.length);
    if (idx < 0) idx = 0;
    else if (idx >= pool.length) idx = pool.length - 1;
    sp = pool[idx];
    sp = applyUnlock(row, pool, idx, sp);
  }
  const shiny = st.stream.next() < 0.01 ? 1 : 0;
  return [tier, sp, shiny];
}

function applyBatchGuarantee(st, row, world, p, results) {
  if (results.length !== 10 || results.some(r => r[0] === 2)) return;
  const last = results[results.length - 1];
  last[0] = 2;
  const rarePool = poolFor(world, p, 2);
  if (rarePool.length) {
    let idx = Math.floor(st.stream.next() * rarePool.length);
    if (idx < 0) idx = 0;
    else if (idx >= rarePool.length) idx = rarePool.length - 1;
    last[1] = rarePool[idx];
  }
}

function onLevelUp(payload, world) {
  const st = stateOf(world);
  if (!st || !payload || typeof payload !== 'object') return undefined;
  const players = world.players;
  const p = players && typeof players.get === 'function' ? players.get(payload.id) : null;
  if (!isHuman(p)) return undefined;
  const row = ensureRow(st, p);
  row.tickets = Math.min(GACHA.ticketCap, row.tickets + GACHA.ticketPerLevel);
  return undefined;
}

function init(world) {
  if (!world || typeof world !== 'object') return;
  STATES.set(world, {
    on: true,
    stream: fork(world.seed >>> 0, 'egg-gacha'),
    rows: new Map(),
  });
  busOn(world, 'levelUp', onLevelUp, { priority: PRIORITY.late });
}

function input(world, p, msg) {
  if (!isHuman(p) || !msg || typeof msg !== 'object') return false;
  if (msg.f !== 'egg-gacha' || msg.op !== 'pull') return false;
  const n = msg.n;
  if (!GACHA.sizes.includes(n)) return false;
  const st = stateOf(world);
  if (!st) return false;
  const current = st.rows.get(p.id);
  const tickets = current ? current.tickets : GACHA.ticketsStart;
  if (tickets < n) return false;
  const row = ensureRow(st, p);
  row.tickets -= n;
  const results = [];
  for (let i = 0; i < n; i++) results.push(rollOne(st, row, world, p));
  applyBatchGuarantee(st, row, world, p, results);
  for (const r of results) {
    const full = typeof world.eggFull === 'function' ? !!world.eggFull(p) : false;
    if (!full && typeof world.giveEgg === 'function') world.giveEgg(p, SRC_FOR_TIER[r[0]]);
    row.batch.push([r[0], r[1], r[2]]);
  }
  while (row.batch.length > GACHA.batchCap) row.batch.shift();
  row.total += n;
  if (world.fx && typeof world.fx.push === 'function') {
    world.fx.push({ k: 'txt', id: p.id, s: `Gacha: pulled ${n} egg(s).` });
  }
  return true;
}

function snapshot(world, p) {
  if (!isHuman(p)) return undefined;
  const st = stateOf(world);
  if (!st) return undefined;
  const row = st.rows.get(p.id);
  if (!row) return undefined;
  const tiers = EGG_TIERS.slice(0, GACHA.tierCap);
  const rowsPity = tiers.map(t => {
    const need = Object.hasOwn(GACHA.pity, t.id) ? GACHA.pity[t.id] : GACHA.unlockPity;
    return Object.freeze([t.tier, row.misses[t.tier] || 0, need]);
  });
  const pct = oddsPct(row);
  const rowsOdds = tiers.map(t => Object.freeze([t.tier, pct[t.tier] || 0]));
  const rowsBatch = row.batch.slice(-GACHA.batchCap).map(r => Object.freeze([r[0], r[1], r[2]]));
  const featured = tiers.map(t => {
    const need = Object.hasOwn(GACHA.pity, t.id) ? GACHA.pity[t.id] : 0;
    return need > 0 && (row.misses[t.tier] || 0) >= need ? 1 : 0;
  });
  return Object.freeze({
    t: row.tickets,
    p: Object.freeze(rowsPity),
    o: Object.freeze(rowsOdds),
    b: Object.freeze(rowsBatch),
    f: Object.freeze(featured),
    n: GACHA.batchCap,
  });
}

export function gachaFor(world, id) {
  const st = stateOf(world);
  if (!st) return null;
  const row = st.rows.get(id);
  if (!row) return null;
  return Object.freeze({
    tickets: row.tickets,
    misses: Object.freeze(row.misses.slice()),
    total: row.total,
    unlocked: Object.freeze([...row.unlocked]),
  });
}

export default {
  id: 'egg-gacha',
  on: true,
  init,
  input,
  snapshot,
};
