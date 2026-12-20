import { fragmentFor, emptyFragment } from './row.js';

/**
 * Snapshot hook: `snap.f['move-tags'].p[pid]` is a list of four
 * `[own, tutor, type]` rows for each living human, sorted by numeric id.
 * Pure read: never mutates players, move data or the tutor table.
 * @param {unknown} world
 * @param {unknown} [_p]
 * @returns {{ p: Record<string, [number, number, string][]> }}
 */
export function snapshot(world, _p = null) {
  try {
    return fragmentFor(world);
  } catch {
    return emptyFragment();
  }
}
