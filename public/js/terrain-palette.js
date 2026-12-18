// Terrain data tables for the Daylight Field Guide look (Sunlit Storybook Atlas).
// Pure data only: no imports, no DOM, no colour maths at runtime. Safe to import from Node and the browser.

const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
};

export const TERRAIN_VERSION = 1;

export const TERRAIN_ROLES = deepFreeze({
  ink: '#2b2338', // master ink
  inkSoft: '#4a4159',
  shadow: 'rgba(24,16,40,0.30)',
  shadowProp: 'rgba(24,16,40,0.30)',
  highlight: '#fff3c4',
  bone: '#efe3c8',
  foam: '#eef3e6',
  shallow: '#6f9fa6',
  pathRim: '#9a8166',
  paveRim: '#8a8598',
  ringWhite: '#fff6e4',
});

export const TERRAIN_PALETTES = deepFreeze({
  GRASS: { base: '#9cbd84', shade: '#7da173', light: '#b9d39a', a1: '#6d9370', a2: '#d3e3ba' },
  HILL: { base: '#b6b684', shade: '#919a74', light: '#d1cf9d', a1: '#7e8a6a', a2: '#e0dfb3' },
  PATH: { base: '#c8ad8d', shade: '#a08a6e', light: '#ddc5a6', a1: '#8f7659', a2: '#eaddc8' },
  SAND: { base: '#e0d0b0', shade: '#c2b193', light: '#f1ecde', a1: '#b39f80', a2: '#f5f0e5' },
  PAVE: { base: '#bdb9c3', shade: '#9c98a9', light: '#d6d2d9', a1: '#8f8b9c', a2: '#e5e1e5' },
  SNOW: { base: '#e8edf0', shade: '#c5d2dc', light: '#f8faf9', a1: '#b7c8d8', a2: '#ffffff' },
  ICE: { base: '#b5d5dd', shade: '#92bbcb', light: '#d8ecf0', a1: '#86b0c2', a2: '#f2f9f9' },
  ASH: { base: '#908187', shade: '#74676e', light: '#a99aa0', a1: '#685b64', a2: '#bcadb2' },
  CAVE: { base: '#8f8174', shade: '#72665f', light: '#a89b8d', a1: '#665b56', a2: '#b8ab9d' },
  SWAMP: { base: '#869b7c', shade: '#687f6b', light: '#a0b494', a1: '#5c7464', a2: '#b6c6a6' },
  MUD: { base: '#a39277', shade: '#84755f', light: '#bcab8f', a1: '#74664f', a2: '#cbbca1' },
  DEADGRASS: { base: '#9b93a6', shade: '#7d768c', light: '#b6afc0', a1: '#6c6580', a2: '#cac4d2' },
  LAVA: { base: '#a84a44', shade: '#834852', light: '#d6aa9a', a1: '#6b3748', a2: '#f0e8da' },
  WATER: { base: '#527d8c', shade: '#426a7a', light: '#7da7ae', a1: '#3a6072', a2: '#d6e7e2' },
  SHALLOW: { base: '#6f9fa6', shade: '#5c8d97', light: '#93bcbe', a1: '#4f7f8b', a2: '#d6e7e2' },
  BUILD: { base: '#a8a3b3', shade: '#88849a', light: '#c4bfcd', a1: '#7a7690', a2: '#d9d4dc' },
});

export const TERRAIN_RULES = deepFreeze({
  tile: 32,
  grid: 2,
  sun: [1, 1],
  contour: 1,
  groundMaxColours: 4,
  propMaxPaint: 6,
  groundMaxS: 0.45,
  groundMaxSpread: 60,
  propInkMin: 3.5,
  hazardInkMin: 3.0,
  highChroma: { s: 0.7, v: 0.55 },
  shallowDepth: 6,
  foamDepth: 2,
  rimDepth: 2,
  buildingShadow: [6, 8],
  entityShadow: [0.12, 0.8],
  ringWidth: [3, 1.5],
  lightFamily: [70, 95],
  midFamily: [60, 68],
  darkFamily: [54, 58],
});

// 25 tile keys, all six-digit lowercase hex, matching TILE_SPECS[key].mini.
export const TERRAIN_MINIMAP = deepFreeze({
  GRASS: '#9cbd84',
  FLOWER: '#9cbd84',
  HILL: '#b6b684',
  TALL: '#7cab77',
  PATH: '#c8ad8d',
  ICE: '#b5d5dd',
  TREE: '#54806c',
  ASH: '#908187',
  PAVE: '#bdb9c3',
  WATER: '#527d8c',
  LAVA: '#a84a44',
  HOUSE: '#7189a6',
  SAND: '#e0d0b0',
  ROCK: '#9a8d84',
  GRAVE: '#c9c2d2',
  SNOW: '#e8edf0',
  CAVE: '#8f8174',
  DEADGRASS: '#9b93a6',
  SNOWTREE: '#8ea9bf',
  CACTUS: '#6fa373',
  DEADTREE: '#5d5474',
  SWAMP: '#869b7c',
  MUD: '#a39277',
  PALM: '#6fa373',
  BUILD: '#c07a5c',
});

export const EDGE = deepFreeze({ NONE: 0, WATER: 1, PATH: 2, PAVE: 3 });
export const EDGE_COLORS = deepFreeze({ waterShallow: '#6f9fa6', waterFoam: '#eef3e6', pathRim: '#9a8166', paveRim: '#8a8598' });
export const BASE_OF_BIOME = deepFreeze([0, 0, 7, 10, 15, 13, 4, 0, 0, 0, 22, 4]); // T ids indexed by B.*
export const ROOF_PALS = deepFreeze([
  { q: '#9db2c6', r: '#7189a6', p: '#566d8a' }, // slate
  { q: '#d9b09c', r: '#c07a5c', p: '#9a5c4a' }, // terracotta
  { q: '#a9c49a', r: '#7c9a6e', p: '#5d7c60' }, // moss
  { q: '#c0a6c0', r: '#9a7a9c', p: '#77607c' }, // plum
]);
