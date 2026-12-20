import { ENV } from '../../../terrainCombat.js';

export const RES = Object.freeze({ need: 3, ttl: 6, surgeTargets: 3, burnRadius: 105, freezeRadius: 90 });
export const CAST_KINDS = new Set(['melee', 'aoe', 'quake', 'beam', 'strike', 'zone', 'multi', 'proj']);
const LABEL = { conduct: 'Storm Surge', firePatch: 'Wildfire', icePatch: 'Deep Freeze' };
export const SNAPSHOT_KEEP = 10;
export const SNAPSHOT_CAP = 8;

function cmpId(a, b) {
  return a > b ? 1 : a < b ? -1 : 0;
}

function playersOf(world) {
  const players = world && world.players;
  if (!players) return [];
  if (typeof players.values === 'function') return [...players.values()];
  return [];
}

export function pushFx(world, ev) {
  if (world && Array.isArray(world.fx)) world.fx.push(ev);
}

function applyText(world, a, kind) {
  const label = LABEL[kind] || kind;
  pushFx(world, { k: 'txt', id: a.id, s: label + '!' });
  const name = typeof world.label === 'function' ? world.label(a) : a.name;
  pushFx(world, { k: 'feed', s: (name || '') + ' — ' + label + '! (' + kind + ' resonance)' });
}

function nearestFoe(world, a, x, y, radius) {
  const ok = q => q && q !== a && !q.dead && (typeof world.duelOkay === 'function' ? world.duelOkay(a, q) : true);
  let best = null;
  let bestD = Infinity;
  for (const q of playersOf(world)) {
    if (!ok(q)) continue;
    const d = Math.hypot(q.x - x, q.y - y);
    if (!(d <= radius)) continue;
    if (d < bestD || (d === bestD && best && cmpId(q.id, best.id) < 0)) {
      best = q;
      bestD = d;
    }
  }
  return best;
}

export function resonate(world, a, kind, ev) {
  const ok = q => q && q !== a && !q.dead && (typeof world.duelOkay === 'function' ? world.duelOkay(a, q) : true);
  if (kind === 'conduct') {
    const chain = playersOf(world)
      .filter(ok)
      .map(q => ({ q, d: Math.hypot(q.x - ev.x, q.y - ev.y) }))
      .filter(e => e.d <= ENV.conduct.radius)
      .sort((x, y) => x.d - y.d || cmpId(x.q.id, y.q.id))
      .slice(0, RES.surgeTargets);
    for (const { q } of chain) q.wet = ENV.conduct.wet;
  } else if (kind === 'firePatch') {
    const q = nearestFoe(world, a, ev.x, ev.y, RES.burnRadius);
    if (q && typeof world.applyStatus === 'function') world.applyStatus(q, 'burn', a);
  } else if (kind === 'icePatch') {
    const q = nearestFoe(world, a, ev.x, ev.y, RES.freezeRadius);
    if (q && typeof world.applyStatus === 'function') world.applyStatus(q, 'freeze', a);
  }
  applyText(world, a, kind);
}
