// Native biome lookups: constants, biome identity, species types and labels.

import { BIOMES } from '../../../biomes.js';

export const NATIVE = Object.freeze({
  cooldown: 25,
  spawnMin: 220,
  spawnMax: 320,
  aggroT: 20,
  typesMax: 3,
  sightOrb: 1,
});

export function biomeIdAt(world, x, y) {
  if (typeof world?.biomeAt !== 'function') return -1;
  if (typeof x !== 'number' || typeof y !== 'number') return -1;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return -1;
  const id = world.biomeAt(x, y);
  return typeof id === 'number' && Number.isFinite(id) ? id : -1;
}

export function labelOf(world, p) {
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

export function speciesTypesFor(world, sp, rf) {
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

export function playerById(world, id) {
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
