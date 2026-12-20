// Daily draft snapshot fragment: today's offers and per-player compact rows.
import { DRAFT, stateOf, ensureDay, offersFor, normPid, clampInt } from './offers.js';

function snapshotRows(world, st) {
  const players = world && world.players;
  if (!players || typeof players.values !== 'function') return [];
  const humans = [];
  for (const p of players.values()) {
    if (!p || p.wild || p.npc || p.bot) continue;
    humans.push({ pid: normPid(p.id), p });
  }
  humans.sort((a, b) => a.pid - b.pid);
  const out = [];
  for (let i = 0; i < humans.length && out.length < DRAFT.rowCap; i++) {
    const pid = humans[i].pid;
    const row = st.rows.get(pid);
    let flags = 0;
    let pick = -1;
    if (row && typeof row === 'object' && row.day === st.day) {
      flags = (row.open ? 1 : 0) | (row.claimed ? 2 : 0);
      if (row.claimed && Number.isInteger(row.pick)) pick = clampInt(row.pick, -1, DRAFT.offers - 1);
    }
    out.push([pid | 0, flags | 0, pick | 0]);
  }
  return out;
}

// Ensure the day and return the state with today's named offers, or null when no starters exist.
export function todayOffers(world) {
  if (!world || (typeof world !== 'object' && typeof world !== 'function')) return null;
  const st = stateOf(world);
  ensureDay(world, st);
  if (!Array.isArray(st.offers) || !st.offers.length) return null;
  return { st, ...offersFor(world, st) };
}

// Registry snapshot hook (called with p = null). Lazily ensures today's offers and returns the shared
// draft fragment { d, o, r? }; undefined when no starter species are available. Names truncated, numbers clamped.
export function snapshot(world) {
  const today = todayOffers(world);
  if (!today) return undefined;
  const o = [];
  for (let i = 0; i < today.offers.length && o.length < DRAFT.offers; i++) {
    const card = today.offers[i];
    o.push([String(card.sp).slice(0, 24), String(card.n).slice(0, DRAFT.nameMax)]);
  }
  const r = snapshotRows(world, today.st);
  const out = { d: String(today.day).slice(0, 10), o };
  if (r.length) out.r = r;
  return out;
}
