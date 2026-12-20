import './shared.js';

export function poolFor(world, kinds, region) {
  const starters = Array.isArray(world.starters) ? world.starters : [];
  const all = starters.slice();
  if (!all.length) return all;
  if (!kinds.types) return all;
  let typed = null;
  try {
    typed = world.typed;
  } catch {
    typed = null;
  }
  if (typeof typed !== 'function') return all;
  let pool = all.filter(b => {
    try {
      return !!typed.call(world, b, kinds.types, region);
    } catch {
      return false;
    }
  });
  if (!pool.length) pool = all;
  return pool;
}
