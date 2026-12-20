// 28-2a Auto-swap: world snapshot fragment.
import { SWAP, SWAPS_MAX, PCT_MAX, S, isHuman, clampInt } from './shared.js';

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
