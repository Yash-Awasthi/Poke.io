// Native biome sightings and the Lure action.
// Shared feature: defaults to the common registry contract and keeps all per-world
// state inside a WeakMap so worlds can be collected independently.

import { BIOMES } from '../biomes.js';
import { hash32 } from '../chunkgen.js';

export const NATIVE = Object.freeze({
  cooldown: 25,
  spawnMin: 220,
  spawnMax: 320,
  aggroT: 20,
  typesMax: 3,
  sightOrb: 1,
});

const STATES = new WeakMap();

function isObject(v) {
  return !!v && (typeof v === 'object' || typeof v === 'function');
}

function worldState(world) {
  if (!isObject(world)) return { players: new Map() };
  let ws = STATES.get(world);
  if (!ws) {
    ws = { players: new Map() };
    STATES.set(world, ws);
  }
  return ws;
}

function stateKey(p) {
  return p && p.id != null ? p.id : p;
}

function stateOf(world, p) {
  const ps = worldState(world).players;
  const key = stateKey(p);
  let st = ps.get(key);
  if (!st) {
    st = { cd: 0, lureCount: 0, sightings: 0, biome: -1, readyAt: 0 };
    ps.set(key, st);
  }
  return st;
}

function peekState(world, p) {
  return worldState(world).players.get(stateKey(p)) || null;
}

function nowOf(world) {
  const t = world?.time;
  return typeof t === 'number' && Number.isFinite(t) ? t : 0;
}

function isHuman(p) {
  return (
    !!p &&
    !p.wild &&
    !p.npc &&
    !p.bot &&
    !p.dead &&
    (p.hp === undefined || p.hp > 0)
  );
}

function hasCoords(p) {
  return (
    !!p &&
    typeof p.x === 'number' &&
    typeof p.y === 'number' &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y)
  );
}

function biomeIdAt(world, x, y) {
  if (typeof world?.biomeAt !== 'function') return -1;
  if (typeof x !== 'number' || typeof y !== 'number') return -1;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
  const id = world.biomeAt(x, y);
  return typeof id === 'number' && Number.isFinite(id) ? id : -1;
}

function playerById(world, id) {
  const ps = world?.players;
  if (!ps) return null;
  if (typeof ps.get === 'function') return ps.get(id) || null;
  if (Array.isArray(ps)) {
    for (let i = 0; i < ps.length; i++) {
      if (ps[i] && ps[i].id === id) return ps[i];
    }
  }
  return null;
}

function emit(world, ev) {
  if (Array.isArray(world?.fx)) return world.fx.push(ev);
  return 0;
}

function pushTxt(world, p, s) {
  return emit(world, { k: 'txt', id: p?.id, s });
}

function labelOf(world, p) {
  if (typeof world?.label === 'function') {
    try {
      const label = world.label(p);
      if (label != null) return label;
    } catch {
      // fall through to the plain name for minimal fake worlds
    }
  }
  return p?.name;
}

export function speciesOf(world, ev) {
  const pk = world.d?.pokemon?.[ev.sp] || world.d?.pokemon?.[world.d?.species?.[ev.sp]?.base];
  return Array.isArray(pk?.t) ? pk.t : [];
}

export function isNative(world, x, y, types) {
  const id = biomeIdAt(world, x, y);
  const biome = BIOMES[id];
  const hit =
    !!biome &&
    Array.isArray(biome.types) &&
    biome.types.length > 0 &&
    Array.isArray(types) &&
    types.some((t) => biome.types.includes(t));
  return { biome, hit };
}

function init(world) {
  if (isObject(world)) worldState(world);
}

function playerTick(world, p, dt) {
  if (!world || !isHuman(p)) return;
  if (!hasCoords(p)) return;
  if (typeof world.biomeAt !== 'function') return;
  const st = stateOf(world, p);
  const b = world.biomeAt(p.x, p.y);
  if (st.biome !== b) st.biome = b;
}

function speciesTypesFor(world, sp, rf) {
  let key = sp;
  if (typeof world.formFor === 'function') {
    try {
      key = world.formFor(sp, rf);
    } catch {
      key = sp;
    }
  }
  const t = world.d?.pokemon?.[key]?.t;
  return Array.isArray(t) ? t : [];
}

function lureSpot(world, p) {
  if (typeof world.nearSpot !== 'function') return null;
  // WorldCore.nearSpot(p, x, y, r0, r1); tiny stubs may only accept (p, r0, r1).
  if (world.nearSpot.length >= 5) {
    return world.nearSpot(p, p.x, p.y, NATIVE.spawnMin, NATIVE.spawnMax);
  }
  return world.nearSpot(p, NATIVE.spawnMin, NATIVE.spawnMax);
}

function input(world, p, msg) {
  if (!world || msg?.act !== 'lure') return;
  if (!isHuman(p) || !hasCoords(p)) return;

  const st = stateOf(world, p);
  const now = nowOf(world);

  const left = Math.max(0, (st.readyAt || 0) - now);
  if (left > 0) return pushTxt(world, p, 'Lure recharging (' + Math.ceil(left) + 's)');

  const biomeId = biomeIdAt(world, p.x, p.y);
  const biome = BIOMES[biomeId];
  if (!biome || !Array.isArray(biome.types) || !biome.types.length) {
    return pushTxt(world, p, 'Nothing native to lure in ' + (biome?.n || 'this area'));
  }

  const starters = Array.isArray(world.starters) ? world.starters : [];
  const candidates = starters.filter((sp) =>
    speciesTypesFor(world, sp, p.rf).some((t) => biome.types.includes(t))
  );

  if (!candidates.length) return pushTxt(world, p, 'No native species available');

  const idx = hash32(world.seed, 'lure', p.id, st.lureCount) % candidates.length;
  const sp = candidates[idx];
  const spot = typeof world.nearSpot === 'function' ? world.nearSpot(p, p.x, p.y, NATIVE.spawnMin, NATIVE.spawnMax) : null;

  if (!Array.isArray(spot) || !Number.isFinite(spot[0]) || !Number.isFinite(spot[1]) || typeof world.addPlayer !== 'function') {
    return pushTxt(world, p, 'No room to lure');
  }

  const lvlShift = (hash32(world.seed, 'lure-l', p.id, st.lureCount) % 3) - 1;
  const baseLvl = typeof p.lvl === 'number' && Number.isFinite(p.lvl) ? p.lvl : 5;
  const lvl = Math.max(2, Math.min(100, baseLvl + lvlShift));
  const w = world.addPlayer('', sp, { wild: true, lvl, at: spot });

  if (!w) return pushTxt(world, p, 'No room to lure');

  w.aggro = p.id;
  w.aggroT = NATIVE.aggroT;
  st.lureCount++;
  st.readyAt = now + NATIVE.cooldown;

  let speciesName = sp;
  if (typeof world.spName === 'function') {
    try {
      speciesName = world.spName(w);
    } catch {
      speciesName = sp;
    }
  }

  emit(world, {
    k: 'feed',
    s: labelOf(world, p) + ' lured a native ' + speciesName + '!',
  });
  emit(world, { k: 'txt', id: p.id, s: 'Native lure!' });
}

function snapshot(world, p) {
  const v = {};
  if (!world) return { v };

  const ps = world.players;
  const humans = [];
  if (ps && typeof ps.values === 'function') {
    for (const q of ps.values()) {
      if (isHuman(q)) humans.push(q);
      if (humans.length >= 6) break;
    }
  } else if (Array.isArray(ps)) {
    for (let i = 0; i < ps.length && humans.length < 6; i++) {
      if (isHuman(ps[i])) humans.push(ps[i]);
    }
  }

  const now = nowOf(world);

  for (let i = 0; i < humans.length; i++) {
    const q = humans[i];
    const st = peekState(world, q);
    let b = biomeIdAt(world, q.x, q.y);
    if (b < 0 && st && typeof st.biome === 'number') b = st.biome;
    const biome = BIOMES[b];
    const types = biome && Array.isArray(biome.types) ? biome.types.slice(0, NATIVE.typesMax) : [];
    const readyAt = st && typeof st.readyAt === 'number' ? st.readyAt : 0;
    const c = readyAt > now ? Math.ceil(readyAt - now) : 0;
    const pid = q.id;
    v[pid] = {
      b: b,
      t: types,
      n: st && typeof st.sightings === 'number' ? st.sightings : 0,
      c: c,
    };
  }

  return { v };
}

function onEvent(world, ev) {
  if (!world || !ev) return;
  if (!(ev.k === 'ko' && ev.w === 1 && ev.by > 0)) return;

  const a = playerById(world, ev.by);
  if (!a || a.wild || a.npc || a.dead) return;

  const { biome, hit } = isNative(world, a.x, a.y, speciesOf(world, ev));
  if (!hit) return;

  const st = stateOf(world, a);
  st.sightings++;

  if (typeof world.spawnOrb === 'function') {
    world.spawnOrb('e', Math.round(a.x) + 10, Math.round(a.y) + 10, NATIVE.sightOrb);
  }

  emit(world, {
    k: 'feed',
    s: labelOf(world, a) + ' made a native sighting in ' + biome.n + '! (' + st.sightings + ')',
  });
  emit(world, { k: 'txt', id: a.id, s: 'Native sighting!' });
}

export default {
  id: 'biome-native',
  on: true,
  init,
  playerTick,
  input,
  snapshot,
  onEvent,
};
