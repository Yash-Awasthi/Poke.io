import { livingHumans, snapshotRow, validWorld } from './validate.js';

export function snapshot(world) {
  if (!validWorld(world)) return { p: {} };
  const out = {};
  const humans = livingHumans(world);
  for (const q of humans) {
    out[q.id] = snapshotRow(q);
  }
  return { p: out };
}
