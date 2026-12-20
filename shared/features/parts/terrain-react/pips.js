import { BIOMES } from '../../../biomes.js';
import { terrainReaction } from '../../../terrainCombat.js';
import {
  RES,
  CAST_KINDS,
  SNAPSHOT_KEEP,
  SNAPSHOT_CAP,
  pushFx,
  resonate,
} from './effects.js';

const states = new WeakMap();

export function stateFor(world) {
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

export function init(world) {
  if (world && (typeof world === 'object' || typeof world === 'function')) {
    states.set(world, { chg: new Map(), seen: new Map() });
  }
}

export function onEvent(world, ev) {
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

export function playerTick(world, p, dt) {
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

export function input(world, p, msg) {
  if (!msg || msg.act !== 'info' || !world) return;
  if (!isHuman(p)) return;
  const st = stateFor(world);
  const e = st.chg.get(p.id);
  const n = e && Number.isFinite(e.n) ? e.n : 0;
  const k = e && e.k ? e.k : 'none';
  pushFx(world, { k: 'txt', id: p.id, s: 'Resonance: ' + n + '/' + RES.need + ' ' + k });
}

export function snapshot(world, p) {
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
