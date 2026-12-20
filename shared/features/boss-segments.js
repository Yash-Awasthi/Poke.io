// Boss Segments: boss health breakpoints with feed lines and deterministic rare-candy drops.
// Bus-only wrapper over the shared `dmg` and `ko` events; no combat-hit edit, no RNG, no clocks.
import { busOn, PRIORITY } from '../event-bus.js';

export const SEGMENTS = 4;
const MAX_BOSSES = 6;
const BREAK_ORB = 'rare-candy';
const ORB_STEP = 24;

// Per-world ledger: rows keyed by boss id plus insertion order. Kept off the world object.
const STATE = new WeakMap();
// Per-world bus unsubscribes, so re-init replaces listeners instead of stacking them.
const HOOKS = new WeakMap();

function clamp(n, lo, hi) {
  return n < lo ? lo : n > hi ? hi : n;
}

function timeOf(world) {
  return world && typeof world.time === 'number' && Number.isFinite(world.time) ? world.time : 0;
}

function playerOf(world, id) {
  const players = world && world.players;
  if (!players || typeof players.get !== 'function') return null;
  return players.get(id) || null;
}

function isBossTarget(q) {
  if (!q || typeof q !== 'object' || !q.boss) return false;
  if (q.dead) return false;
  if (typeof q.hp === 'number' && q.hp <= 0) return false;
  return typeof q.mh === 'number' && Number.isFinite(q.mh) && q.mh > 0;
}

function segOf(dealt, max) {
  const steps = Math.floor((dealt / max) * SEGMENTS);
  const seg = SEGMENTS - (Number.isFinite(steps) ? steps : 0);
  return clamp(Math.trunc(seg), 0, SEGMENTS);
}

function pctOf(dealt, max) {
  if (!(max > 0)) return 0;
  const rem = clamp((max - dealt) / max, 0, 1);
  return clamp(Math.round(rem * 100), 0, 100);
}

function bossName(world, boss) {
  if (world && typeof world.spName === 'function') {
    try {
      const n = world.spName(boss);
      if (typeof n === 'string' && n) return n;
    } catch {
      // fall through to the entity name
    }
  }
  if (boss && typeof boss.name === 'string' && boss.name) return boss.name;
  return 'Boss';
}

function pushBreak(world, boss, row) {
  const left = SEGMENTS - row.breaks;
  if (world && world.fx && typeof world.fx.push === 'function') {
    world.fx.push({ k: 'feed', s: `${bossName(world, boss)} segment broken! ${left} left.` });
  }
  if (world && typeof world.spawnOrb === 'function') {
    world.spawnOrb(BREAK_ORB, boss.x + ORB_STEP * (row.breaks - 1), boss.y);
  }
}

function applyDamage(world, boss, row, amount) {
  if (!(row.max > 0)) return;
  const before = row.dealt;
  const dealt = clamp(before + amount, 0, row.max);
  row.dealt = dealt;
  const seg = segOf(dealt, row.max);
  const targetBreaks = SEGMENTS - seg;
  while (row.breaks < targetBreaks) {
    row.breaks++;
    pushBreak(world, boss, row);
  }
  row.seg = seg;
}

function onDmg(payload, world) {
  if (!payload || typeof payload !== 'object') return undefined;
  const v = payload.v;
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return undefined;
  const id = payload.q;
  const boss = playerOf(world, id);
  if (!isBossTarget(boss)) return undefined;
  const st = STATE.get(world);
  if (!st) return undefined;
  let row = st.rows.get(id);
  if (!row) {
    row = { max: boss.mh, dealt: 0, seg: SEGMENTS, breaks: 0, at: timeOf(world) };
    st.rows.set(id, row);
    st.order.push(id);
  }
  row.at = timeOf(world);
  applyDamage(world, boss, row, v);
  return undefined;
}

function onKo(payload, world) {
  if (!payload || typeof payload !== 'object') return undefined;
  const id = payload.id;
  const boss = playerOf(world, id);
  if (!boss || typeof boss !== 'object' || !boss.boss) return undefined;
  const st = STATE.get(world);
  if (!st) return undefined;
  const row = st.rows.get(id);
  if (!row) return undefined;
  // Count the final segment if the boss died before its last threshold was crossed;
  // the removal itself adds no extra payout beyond the segment break.
  if (row.breaks < SEGMENTS) {
    row.dealt = row.max;
    const seg = segOf(row.dealt, row.max);
    const targetBreaks = SEGMENTS - seg;
    while (row.breaks < targetBreaks) {
      row.breaks++;
      pushBreak(world, boss, row);
    }
    row.seg = seg;
  }
  row.at = timeOf(world);
  st.rows.delete(id);
  const idx = st.order.indexOf(id);
  if (idx !== -1) st.order.splice(idx, 1);
  return undefined;
}

export function init(world) {
  if (!world || typeof world !== 'object') return undefined;
  const prev = HOOKS.get(world);
  if (prev) {
    for (const off of prev) {
      try {
        if (typeof off === 'function') off();
      } catch {
        // ignore stale unsubscribe
      }
    }
  }
  STATE.set(world, { rows: new Map(), order: [] });
  const u1 = busOn(world, 'dmg', onDmg, { priority: PRIORITY.late });
  const u2 = busOn(world, 'ko', onKo, { priority: PRIORITY.late });
  HOOKS.set(world, [u1, u2]);
  return undefined;
}

function numId(id) {
  const n = Number(id);
  return Number.isFinite(n) ? n : Infinity;
}

export function snapshot(world) {
  const st = world && typeof world === 'object' ? STATE.get(world) : null;
  if (!st || st.rows.size === 0) return undefined;
  const ids = [];
  for (const id of st.rows.keys()) ids.push(id);
  ids.sort((a, b) => numId(a) - numId(b));
  const b = {};
  let n = 0;
  for (const id of ids) {
    if (n >= MAX_BOSSES) break;
    const row = st.rows.get(id);
    if (!row) continue;
    b[String(id)] = [clamp(row.seg | 0, 0, SEGMENTS), pctOf(row.dealt, row.max), clamp(row.breaks | 0, 0, SEGMENTS)];
    n++;
  }
  return n > 0 ? { b } : undefined;
}

export function segmentsOf(world, bossId) {
  const st = world && typeof world === 'object' ? STATE.get(world) : null;
  if (!st) return null;
  let row = st.rows.get(bossId);
  if (!row && typeof bossId === 'string' && bossId !== '') {
    const n = Number(bossId);
    if (Number.isFinite(n)) row = st.rows.get(n);
  }
  if (!row) return null;
  const out = [clamp(row.seg | 0, 0, SEGMENTS), pctOf(row.dealt, row.max), clamp(row.breaks | 0, 0, SEGMENTS)];
  Object.defineProperties(out, {
    seg: { value: out[0], enumerable: false },
    pct: { value: out[1], enumerable: false },
    breaks: { value: out[2], enumerable: false },
    max: { value: row.max, enumerable: false },
    dealt: { value: row.dealt, enumerable: false },
  });
  return Object.freeze(out);
}

export default { id: 'boss-segments', on: true, init, snapshot };
