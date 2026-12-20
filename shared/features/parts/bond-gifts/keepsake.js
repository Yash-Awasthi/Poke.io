import { KEEPSAKES, KEEP_OFFSET_X, TXT_KEEPSAKE, hash32, monName, pushTxt, pxOf, pyOf, spawnTracked } from './shared.js';

export function pruneKeep(world, row) {
  const orbs = world && world.orbs;
  if (!row.keep || !row.keep.length) return;
  if (!orbs || typeof orbs.has !== 'function') {
    row.keep = [];
    return;
  }
  row.keep = row.keep.filter(id => orbs.has(id));
}

// Drop one deterministic keepsake orb beside the player and narrate it once.
export function dropKeepsake(world, p, row) {
  const h = hash32(world.seed, 'keepsake', p.id, row.drops);
  const kind = KEEPSAKES[h % KEEPSAKES.length];
  const ox = Math.round(pxOf(p)) + KEEP_OFFSET_X;
  const oy = Math.round(pyOf(p));
  const orbId = spawnTracked(world, kind, ox, oy);
  if (orbId !== null) row.keep.push(orbId);
  row.drops++;
  row.winN++;
  pushTxt(world, p, `${monName(world, p)} ${TXT_KEEPSAKE}`);
}
