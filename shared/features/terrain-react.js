// Terrain resonance (Requirement 13): every damaging cast whose move type reacts with the caster's terrain
// charges a per-trainer pip; at three charges the next reacting cast detonates a bonus reaction.
// Pure deterministic feature module: no randomness, no clocks, state kept per-world in a WeakMap.
import { ENV, terrainReaction } from '../terrainCombat.js';
import { BIOMES } from '../biomes.js';

const RES = Object.freeze({ need: 3, ttl: 6, surgeTargets: 3, burnRadius: 105, freezeRadius: 90 });
const CAST_KINDS = new Set(['melee', 'aoe', 'quake', 'beam', 'strike', 'zone', 'multi', 'proj']);
const LABEL = { conduct: 'Storm Surge', firePatch: 'Wildfire', icePatch: 'Deep Freeze' };
const SNAPSHOT_KEEP = 10;
const SNAPSHOT_CAP = 8;

const states = new WeakMap();

function stateFor(world) {
  let st = states.get(world);
  if (!st) {
    st = { chg: new Map(), seen: new Map() };
    states.set(world, st);
  }
  return st;
}

function nowOf(world) {
  return world && Number.isFinite(world.time) ? world.time : 0;
}

function isHuman(p) {
  return !!(p && typeof p === 'object' && p.id !== undefined && p.id !== null && !p.bot && !p.npc && !p.wild);
}

function pushFx(world, ev) {
  if (world && Array.isArray(world.fx)) world.fx.push(ev);
}

function cmpId(a, b) {
  return a > b ? 1 : a < b ? -1 : 0;
}

function playersOf(world) {
  const players = world && world.players;
  if (!players) return [];
  if (typeof players.values === 'function') return [...players.values()];
  return [];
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

function resonate(world, a, kind, ev) {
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

function init(world) {
  if (world && (typeof world === 'object' || typeof world === 'function')) {
    states.set(world, { chg: new Map(), seen: new Map() });
  }
}

function onEvent(world, ev) {
  if (!world) return;
  if (
    !ev ||
    !CAST_KINDS.has(ev.k) ||
    !Number.isFinite(ev.id) ||
    typeof ev.t !== 'string' ||
    !Number.isFinite(ev.x) ||
    !Number.isFinite(ev.y)
  ) {
    return;
  }
  const a = world.players?.get(ev.id);
  if (!a || a.dead || a.wild || a.npc) return;
  if (typeof world.tile !== 'function' || typeof world.biomeAt !== 'function') return;
  const tile = world.tile(ev.x, ev.y);
  const biome = BIOMES[world.biomeAt(ev.x, ev.y)]?.n;
  const react = terrainReaction({ tile, biome, type: ev.t, damaging: true });
  if (!react) return;
  const st = stateFor(world);
  const now = nowOf(world);
  st.seen.set(a.id, now);
  const prev = st.chg.get(a.id);
  const n = prev && prev.k === react.kind && now - prev.t <= RES.ttl ? prev.n + 1 : 1;
  if (n < RES.need) {
    st.chg.set(a.id, { k: react.kind, n, t: now });
    return;
  }
  st.chg.set(a.id, { k: react.kind, n: 0, t: now });
  resonate(world, a, react.kind, ev);
}

function playerTick(world, p, dt) {
  const st = states.get(world);
  if (!st) return;
  const now = nowOf(world);
  for (const [id, e] of st.chg) {
    const q =
      world.players && typeof world.players.get === 'function'
        ? world.players.get(id)
        : p && p.id === id
          ? p
          : null;
    if (!q || q.dead || now - e.t > RES.ttl) st.chg.delete(id);
  }
  for (const [id, t] of st.seen) {
    if (now - t > SNAPSHOT_KEEP) st.seen.delete(id);
  }
}

function input(world, p, msg) {
  if (!msg || msg.act !== 'info' || !world) return;
  if (!isHuman(p)) return;
  const st = stateFor(world);
  const e = st.chg.get(p.id);
  const n = e && Number.isFinite(e.n) ? e.n : 0;
  const k = e && e.k ? e.k : 'none';
  pushFx(world, { k: 'txt', id: p.id, s: 'Resonance: ' + n + '/' + RES.need + ' ' + k });
}

function snapshot(world, p) {
  const v = {};
  const st = world ? states.get(world) : null;
  if (!st) return { v };
  const now = nowOf(world);
  let count = 0;
  const add = (id, e) => {
    if (count >= SNAPSHOT_CAP) return;
    const seenT = st.seen.get(id);
    const recent = Number.isFinite(seenT) && now - seenT <= SNAPSHOT_KEEP;
    const n = e && Number.isFinite(e.n) ? Math.max(0, Math.min(RES.need - 1, e.n)) : 0;
    if (!(n > 0 || recent)) return;
    v[id] = { n, k: e && e.k ? e.k : '' };
    count++;
  };
  const players = world && world.players;
  if (players && typeof players.values === 'function') {
    for (const q of players.values()) {
      if (!isHuman(q) || q.dead) continue;
      add(q.id, st.chg.get(q.id));
    }
  } else {
    for (const [id, e] of st.chg) add(id, e);
  }
  return { v };
}

export default {
  id: 'terrain-react',
  on: true,
  init,
  playerTick,
  input,
  snapshot,
  onEvent,
};
