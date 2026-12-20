// Per-world move-depth wrapper state and move-table lookup.

/** Worlds whose `moveScore` has already been wrapped by `install`. */
export const installed = new WeakSet();

/** Per-world wrapper state: `{ orig }`, where `orig` is the original method. */
export const S = new WeakMap();

/**
 * Read a move record from the world move table without assuming the world
 * shape is complete (smoke worlds may omit `d` or `moves`).
 * @param {any} world
 * @param {string} mv
 * @returns {any | null}
 */
export function moveAt(world, mv) {
  const moves = world && world.d && world.d.moves;
  if (!moves || typeof moves !== 'object' || mv == null) return null;
  const m = moves[mv];
  return m && typeof m === 'object' ? m : null;
}
