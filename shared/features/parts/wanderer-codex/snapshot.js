// Part: wanderer codex snapshot rows.
import { CODEX, FULL, isObjectKey, stateIfAny } from './codex.js';

function rowSnapshot(row) {
  const seen = (row.seen | 0) & FULL;
  const bested = (row.bested | 0) & FULL;
  if (seen === 0 && bested === 0) return null;
  return [seen, bested];
}

export function snapshot(world, p) {
  if (!isObjectKey(world) || !world.players) return undefined;
  if (typeof world.players.values !== 'function') return undefined;
  const st = stateIfAny(world);
  if (!st || st.rows.size === 0) return undefined;
  const d = [];
  for (const pl of world.players.values()) {
    if (d.length >= CODEX.snapshotCap) break;
    if (!pl) continue;
    const row = st.rows.get(pl.id);
    if (!row) continue;
    const pair = rowSnapshot(row);
    if (!pair) continue;
    d.push([pl.id, pair[0], pair[1]]);
  }
  if (d.length === 0) return undefined;
  return { d };
}
