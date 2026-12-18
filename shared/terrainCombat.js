// Environmental combat reactions (BR-ENVCOMBAT, user_requirement.md item 13).
// Pure data + pure lookups: no imports, no DOM, no Node builtins, no randomness, no clocks, no mutation.
//
// Electric moves conduct through water tiles and water biomes (Islands, Beach, Marsh); Fire moves scorch grass
// tiles, Forest/Route, and always leave a fire patch in Volcano; Ice moves freeze water tiles and Snowfield into a
// slowing patch. Callers pass the numeric tile id from shared/map.js T:
//   GRASS 0, TALL 1, TREE 2, WATER 3, SAND 4, FLOWER 5, PATH 6, ASH 7, LAVA 8, ROCK 9, SNOW 10, SNOWTREE 11.

/** @typedef {'water'|'grass'|'snow'|'none'} Surface */

export const ENV = Object.freeze({
  conduct: Object.freeze({ radius: 170, scale: 0.5, maxTargets: 2, bonus: 1.25, wet: 4 }),
  firePatch: Object.freeze({ radius: 70, time: 4, tick: 0.5, scale: 0.08 }),
  icePatch: Object.freeze({ radius: 90, time: 4, slow: 0.5 }),
  biomeBoost: 1.15,
});

export const ENV_RULE = 'Terrain reacts to moves: Electric conducts through water, Fire scorches grass and Ice freezes water; native biomes amplify the reaction.';

export const WATER_BIOMES = Object.freeze(['Islands', 'Beach', 'Marsh']);
export const GRASS_BIOMES = Object.freeze(['Forest', 'Route']);
export const SNOW_BIOMES = Object.freeze(['Snowfield']);

/** Numeric map.js T tile ids this module reacts to. @param {unknown} v @returns {boolean} */
const is = (v, n) => v === n;
const inList = (v, list) => typeof v === 'string' && list.includes(v);

/**
 * Which reaction surface a tile/biome pair represents.
 * @param {{ tile?: number, biome?: string }} [where]
 * @returns {Surface}
 */
export function surfaceOf(where = {}) {
  where = where || {};
  const tile = where.tile,
    biome = where.biome;
  // Tile wins over biome: a grass tile on a Beach still burns, a water tile anywhere conducts.
  if (is(tile, 3)) return 'water';
  if (is(tile, 0) || is(tile, 1)) return 'grass';
  if (is(tile, 10)) return 'snow';
  if (inList(biome, WATER_BIOMES)) return 'water';
  if (inList(biome, GRASS_BIOMES)) return 'grass';
  if (inList(biome, SNOW_BIOMES)) return 'snow';
  return 'none';
}

/**
 * Resolve the environmental reaction for a move type on a tile/biome.
 * @param {{ tile?: number, biome?: string, type?: string, damaging?: boolean }} [ctx]
 * @returns {{ kind: 'conduct'|'firePatch'|'icePatch', [k: string]: any } | null}
 */
export function terrainReaction(ctx = {}) {
  const { tile, biome, type, damaging } = ctx || {};
  if (!damaging || typeof type !== 'string') return null;
  const surface = surfaceOf({ tile, biome });
  if (type === 'electric' && surface === 'water') return { kind: 'conduct', ...ENV.conduct };
  if (type === 'fire' && (surface === 'grass' || biome === 'Volcano')) return { kind: 'firePatch', ...ENV.firePatch };
  if (type === 'ice' && (surface === 'water' || surface === 'snow')) return { kind: 'icePatch', ...ENV.icePatch };
  return null;
}
