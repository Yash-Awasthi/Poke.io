// Terrain tile art + pure grid builder + browser painters (V1 "Sunlit Storybook Atlas").
// Pure data/functions import cleanly in Node; canvas APIs are only touched inside functions.
import { T, SOLID, B } from '../../shared/map.js';
import { TERRAIN_ROLES, TERRAIN_PALETTES, EDGE, EDGE_COLORS, BASE_OF_BIOME, ROOF_PALS, TERRAIN_MINIMAP, TERRAIN_VERSION } from './terrain-palette.js';

export const CHUNK_TILES = 16;
export const CHUNK_PX = 512;
export const TILE_PX = 32;

/** Pixel role ids used by the 16x16 tile grids. */
export const ROLE = { EMPTY: 0, BASE: 1, SHADE: 2, LIGHT: 3, ACCENT1: 4, ACCENT2: 5, INK: 6, SHADOW: 7, OTHER: 8 };

const GROUND_ROLE = { s: ROLE.SHADE, l: ROLE.LIGHT, a: ROLE.ACCENT1, b: ROLE.ACCENT2, o: ROLE.INK, c: ROLE.SHADOW };
const PROP_ROLE = { o: ROLE.INK, c: ROLE.SHADOW };
const SHADOW_ALPHA = 0.3;
const HEX6 = /^#[0-9a-fA-F]{6}$/;
const RGBA = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([0-9]*\.?[0-9]+)\s*)?\)$/;

if (BASE_OF_BIOME.length !== Object.keys(B).length) {
  throw new Error(`terrain-tiles: BASE_OF_BIOME length ${BASE_OF_BIOME.length} does not match biomes ${Object.keys(B).length}`);
}

// Authored 16x16 ground motifs, verbatim from .loop/swarm/6/terrain/leaf-2.md lines 191-221 (§4.2).
// Symbols: '.' base, 's' shade, 'l' light, 'a' accent1, 'b' accent2.
export const GROUND_ROWS = {
  GRASS: [
    [
      '..............b.',
      '.....s..........',
      '................',
      '...........a.a..',
      '............b...',
      '......b.........',
      '................',
      '.a.............a',
      'b...............',
      '.........s......',
      '...b............',
      '................',
      '...............s',
      '................',
      '........a.a.....',
      '.........b......',
    ],
    [
      '...............s',
      'b...............',
      '............b...',
      '.b..............',
      '................',
      '....a.a.........',
      '.....b..........',
      '................',
      '.........a.a....',
      '..........b.....',
      '................',
      '...s............',
      '..............s.',
      '................',
      '........a.a.....',
      '.........b......',
    ],
    [
      'a.............a.',
      '...............b',
      '................',
      '....s...........',
      '........b.......',
      '...........a.a..',
      '............b...',
      '................',
      '.b..............',
      '...s............',
      '.........s......',
      '................',
      '..........b.....',
      '................',
      '....a.a.........',
      '.....b..........',
    ],
    [
      '...............b',
      '......b.........',
      '................',
      '..s.............',
      '................',
      '............s...',
      '................',
      'a.a.....b.......',
      '.b..............',
      '................',
      '..........s.....',
      '................',
      '....a.a.........',
      '.....b..........',
      '...........b....',
      'a.............a.',
    ],
  ],
  HILL: [
    [
      '.....aa.........',
      '......b.........',
      '................',
      '...b............',
      '................',
      '...........a.a..',
      '............b...',
      '......s.........',
      '................',
      '.b......aa......',
      'a........b....a.',
      '...............b',
      '.......s........',
      '................',
      '.....s..........',
      '...............b',
    ],
    [
      '.b..............',
      '.............s..',
      '................',
      '...s............',
      '.......b........',
      '................',
      '.........aa.....',
      '..........b.....',
      '................',
      '...s............',
      '......b.........',
      'a.............a.',
      '...............b',
      '............a.a.',
      '...aa........b..',
      '....b...........',
    ],
  ],
  PATH: [
    [
      'a..............a',
      'b...............',
      '................',
      '.......aa.......',
      '......s.b.......',
      '............aa..',
      '.............b..',
      '...aa...........',
      '....b...........',
      '................',
      '........s.......',
      '................',
      '.b........b.....',
      '................',
      '..b...........s.',
      '......s.........',
    ],
    [
      'a.b............a',
      'b...............',
      '.............ba.',
      '..............b.',
      '.......s........',
      '................',
      '....s...........',
      '.........aa.....',
      '..........b.....',
      '.s..............',
      '......s.........',
      '................',
      '..b.............',
      '................',
      '............aa..',
      '.............b..',
    ],
  ],
  SAND: [
    [
      '..............b.',
      '...............s',
      '........s.......',
      '................',
      '...b............',
      '................',
      '...........s....',
      '................',
      '....aa..........',
      '.....b..........',
      '................',
      'aa..............',
      '.b........b.....',
      '................',
      '......s.........',
      '.............aa.',
    ],
    [
      '...............b',
      '.....s..........',
      '................',
      'aa..............',
      '.b..............',
      '..........s.....',
      '...aa...........',
      '....b...........',
      '................',
      '........b.......',
      '................',
      '............s...',
      '................',
      '..b.............',
      '.......s........',
      '..............aa',
    ],
  ],
  SNOW: [
    [
      '...............s',
      '........s.......',
      '................',
      '............l...',
      '................',
      '.bll............',
      '..s.............',
      '........l.......',
      '................',
      '..........s.....',
      '................',
      '....bll.........',
      '.....s..........',
      '................',
      '.........s......',
      'l.............bl',
    ],
    [
      '............bll.',
      '.............s..',
      '................',
      '.....l..........',
      '................',
      '..........s.....',
      '................',
      '....l...........',
      '...s............',
      '........bll.....',
      '.........s......',
      '................',
      '.......s........',
      '................',
      'll.............b',
      's...............',
    ],
  ],
  ICE: [
    [
      '.....s..........',
      's...............',
      '.ss.............',
      '................',
      '..........s.....',
      '................',
      '....b...........',
      '................',
      '.............s..',
      '..............ss',
      '.......s........',
      '................',
      '.....b..........',
      '................',
      '.........s......',
      '..........ss....',
    ],
    [
      '.........ss.....',
      '..............s.',
      's..............s',
      '................',
      '......s.........',
      '................',
      '............s...',
      '.b..............',
      '................',
      '......b.........',
      '................',
      '...........s....',
      '................',
      '...s............',
      '....ss..........',
      '........s.......',
    ],
  ],
  ASH: [
    [
      '...b............',
      '....aa..........',
      '.....b..........',
      '............b...',
      '................',
      '..........s.....',
      '................',
      '.aa...s.........',
      '..b.............',
      '........s.......',
      '..............s.',
      's..............s',
      '........b.......',
      '................',
      '...b............',
      '..aa............',
    ],
    [
      '.............b..',
      '.s..............',
      '................',
      '.......s........',
      '................',
      'b........aa.....',
      '..........b.....',
      '......s.........',
      '................',
      '.....b..........',
      '..............aa',
      '..........b....b',
      '................',
      '...s............',
      '....ss..........',
      '............aa..',
    ],
  ],
  CAVE: [
    [
      '...aa...........',
      '....b...........',
      '.............s..',
      '..............ss',
      '................',
      '.......s........',
      '....b....aa.....',
      '..........b.....',
      '................',
      '...........b....',
      '...............s',
      'ss..............',
      '.......s........',
      '................',
      '....aa.....s....',
      '.....b..........',
    ],
    [
      '.ss.............',
      '..aa............',
      '...b............',
      '..............b.',
      '......s.........',
      '........aa......',
      '.........b......',
      '.............b..',
      '..s.............',
      '....s...........',
      '.....ss.........',
      '................',
      '...........s....',
      '................',
      'a..............a',
      's........s......',
    ],
  ],
  SWAMP: [
    [
      '........a.a.....',
      '.........b......',
      '................',
      '...a.a..........',
      '....b...........',
      '................',
      '..........b.....',
      '................',
      '......b.........',
      '................',
      'blll............',
      '................',
      '............blll',
      '................',
      '.........b......',
      'b...............',
    ],
    [
      '.........b......',
      '............b...',
      '................',
      '...........blll.',
      '................',
      '.....b..........',
      '................',
      '.......b........',
      '................',
      '..........b.....',
      '................',
      'lll............b',
      '................',
      '..a.a...........',
      '...b............',
      '........a.a.....',
    ],
  ],
  MUD: [
    [
      '.....b..........',
      '...............b',
      '................',
      '.......a.a......',
      '........b.......',
      '.............aa.',
      '...s..........b.',
      '................',
      'aa.....s........',
      '.b..............',
      '................',
      '...........s....',
      '................',
      '...a.a..........',
      '....b...........',
      '...s............',
    ],
    [
      '..............b.',
      '.a.a............',
      '..b.b...........',
      '...........s....',
      '................',
      '......s.........',
      '.........s......',
      '................',
      'a.s............a',
      'b...............',
      '................',
      '........a.a.....',
      '.........b......',
      '................',
      '.....b..........',
      '.............aa.',
    ],
  ],
  DEADGRASS: [
    [
      '.s..............',
      '...b............',
      '................',
      'b...............',
      '................',
      '........a.a.....',
      '.........b......',
      '..s.............',
      '................',
      '........b.......',
      '................',
      '...........s....',
      '....a.a.........',
      '.....b..........',
      '.............a.a',
      '..............b.',
    ],
    [
      '..............b.',
      '...s............',
      '................',
      '...............s',
      '................',
      '.......a.a......',
      '........b.......',
      '.a.............a',
      'b...............',
      '................',
      '.........b......',
      '....s...........',
      '................',
      '..........a.a...',
      '...........b....',
      '.....b..........',
    ],
  ],
  WATER: [
    [
      'ss.............s',
      's.............ss',
      '................',
      '.....blll.......',
      '................',
      '..............b.',
      '................',
      '.......blll.....',
      '................',
      '...b............',
      '................',
      '........blll....',
      '................',
      '............blll',
      '.......b........',
      '...b............',
    ],
    [
      '..b.............',
      '.b..............',
      '....blll........',
      '................',
      '...........blll.',
      '................',
      '.b..............',
      '................',
      '......blll......',
      '................',
      'ss.............s',
      '................',
      '.......b........',
      '................',
      '...........sss..',
      '............blll',
    ],
  ],
  LAVA: [
    [
      '.a..............',
      '....l...........',
      '................',
      'l...............',
      '................',
      '.......llbll....',
      '................',
      '..a.............',
      '..............a.',
      '................',
      '........llbll...',
      '................',
      '.....a..........',
      '................',
      '...............l',
      '....l...........',
    ],
    [
      '..l.............',
      '..........l.....',
      '................',
      '....a...........',
      '................',
      '.l..............',
      '..........llbll.',
      '................',
      '....llbll.......',
      '................',
      '...............a',
      '................',
      '.........a......',
      '................',
      '...l............',
      'a...............',
    ],
  ],
  PAVE: [
    [
      '...slllll.......',
      '...sl...........',
      '...s............',
      '...s.........a..',
      '...s.....a......',
      '...s............',
      '...s............',
      'ssssssssssssssss',
      '...slllll.......',
      '...sl...........',
      '...s............',
      '...s.........a..',
      '...s.....a......',
      '...s............',
      '...s............',
      'ssssssssssssssss',
    ],
    [
      'l..........sllll',
      '...........sl...',
      '...........s....',
      '.....a.....s....',
      '.a.........s....',
      '...........s....',
      '...........s....',
      'ssssssssssssssss',
      'l..........sllll',
      '...........sl...',
      '...........s....',
      '.....a.....s....',
      '.a.........s....',
      '...........s....',
      '...........s....',
      'ssssssssssssssss',
    ],
  ],
  BUILD: [
    [
      '.lllll.s........',
      '.l.....s........',
      '.......s........',
      '...a...s........',
      '.......s........',
      '.......s....a...',
      '.......s........',
      'ssssssss........',
      '.lllll.s........',
      '.l.....s........',
      '.......s........',
      '.......s...a....',
      '.......s........',
      '.......s........',
      '.......s........',
      'ssssssssssssssss',
    ],
  ],
};

// Authored 16x16 prop/overlay rows (rows 0-14 of TREE/ROCKWALL/GRAVE/PALM from render.js, new row 15/14 contact rows).
// Symbols: '.' transparent, 'o' ink, 'c' contact shadow, remaining letters per-tile paint colours.
export const PROP_ROWS = {
  TALL: [
    '..d.......d.....',
    '.dLd.....dLd....',
    '.dLLd...dLLd....',
    'dLLLLd.dLLLLd...',
    'dLGGLddLGGLLd...',
    'dGGGGddGGGGGd...',
    '.dddd..ddddd....',
    '................',
    '......d.......d.',
    '.....dLd.....dLd',
    '....dLLd....dLLd',
    '...dLLLLd..dLLLL',
    '...dLGGLd.dLGGLL',
    '...dGGGGd.dGGGGG',
    '....dddd...dddd.',
    '................',
  ],
  TREE: [
    '.....oooooo.....',
    '...oohhhhggoo...',
    '..ohhhgggggggo..',
    '.ohhgggggggggso.',
    '.ohggggggggggso.',
    'ohgggggggggggsso',
    'ohggggggggggssso',
    'oggggggggggsssso',
    'ogggggggggssssso',
    '.ogggggggsssssso',
    '.oggsssssssssso.',
    '..ooosssssssoo..',
    '....oottttoo....',
    '.....ottto......',
    '....oottttoo....',
    '.....cccccccc...',
  ],
  FLOWER: [
    '................',
    '..rr............',
    '.rwwr...........',
    '.rwyr......rr...',
    '..rr......rwwr..',
    '..........rwyr..',
    '...........rr...',
    '................',
    '................',
    '.....rr.........',
    '....rwwr........',
    '....rwyr........',
    '.....rr.........',
    '................',
    '................',
    '................',
  ],
  ROCK: [
    '..oooooooooooo..',
    '.ohhhhggggggggo.',
    'ohhggggggggggsso',
    'ohgggggggggggsso',
    'oggggggsgggggsso',
    'ogggggssggggssso',
    'ogggggsgggggssso',
    'oggggggggggsssso',
    'ogggggggggssssso',
    'oggsgggggsssssso',
    'ogsssgggsssssso.',
    'ossssssssssssso.',
    '.osssssssssssoo.',
    '..oooooooooooo..',
    '...cccccccccccc.',
    '................',
  ],
  SNOWTREE: [
    '.....oooooo.....',
    '...oohhhhggoo...',
    '..ohhhgggggggo..',
    '.ohhgggggggggso.',
    '.ohggggggggggso.',
    'ohgggggggggggsso',
    'ohggggggggggssso',
    'oggggggggggsssso',
    'ogggggggggssssso',
    '.ogggggggsssssso',
    '.oggsssssssssso.',
    '..ooosssssssoo..',
    '....oottttoo....',
    '.....ottto......',
    '....oottttoo....',
    '.....cccccccc...',
  ],
  CACTUS: [
    '................',
    '......oooo......',
    '.....ohhgso.....',
    '.....ohggso..oo.',
    '.oo..ohggso.ohgo',
    'ohgo.ohggso.ohgo',
    'ohgo.ohggso.ohgo',
    'ohgooohggsoohgo.',
    'ohgggghggggggo..',
    '.ooohhgggggsoo..',
    '....ohhgggso....',
    '.....ohggso.....',
    '.....ohggso.....',
    '....ohhggsso....',
    '....oooooooo....',
    '.....cccccc.....',
  ],
  HOUSE: [
    'oooooooooooooooo',
    'oqqqqqqqqqqqrrro',
    'oqqqqrrrrrrrpppo',
    'orrrrrrrrrrrpppo',
    'oooooooooooooooo',
    'owwwwwwwwwwwwwwo',
    'owbbwwwwwwwwbbwo',
    'owbbwwwwwwwwbbwo',
    'owwwwwwwwwwwwwwo',
    'owwwwwwddwwwwwwo',
    'owbbwwwddwwwbbwo',
    'owbbwwwddwwwbbwo',
    'owwwwwwddwwwwwwo',
    'oooooooooooooooo',
    '.ccccccccccccccc',
    '................',
  ],
  GRAVE: [
    '................',
    '................',
    '.....oooooo.....',
    '....osssssso....',
    '...osssssssso...',
    '...ossdsdssso...',
    '...osssdsssso...',
    '...ossdsdssso...',
    '...osssssssso...',
    '...osssssssso...',
    '...osssssssso...',
    '..oooooooooooo..',
    '..odddddddddddo.',
    '..oooooooooooo..',
    '...ccccccccccccc',
    '................',
  ],
  DEADTREE: [
    '.....oooooo.....',
    '...oohhhhggoo...',
    '..ohhhgggggggo..',
    '.ohhgggggggggso.',
    '.ohggggggggggso.',
    'ohgggggggggggsso',
    'ohggggggggggssso',
    'oggggggggggsssso',
    'ogggggggggssssso',
    '.ogggggggsssssso',
    '.oggsssssssssso.',
    '..ooosssssssoo..',
    '....oottttoo....',
    '.....ottto......',
    '....oottttoo....',
    '.....cccccccc...',
  ],
  PALM: [
    '..oo........oo..',
    '.ogho.oooo.ohgo.',
    '..oggoggggoggo..',
    '...oggghhgggo...',
    '..ogg.ottto.ggo.',
    '.og...ottto...go',
    '......ottto.....',
    '......ottto.....',
    '......ottto.....',
    '.....ottto......',
    '.....ottto......',
    '.....ottto......',
    '....otttto......',
    '...ootttttoo....',
    '....cccccccc....',
    '................',
  ],
};

/** Variant palettes per prop/overlay tile; indexed as PROP_PALS[key][variant % PROP_PALS[key].length]. */
export const PROP_PALS = {
  TALL: [{ d: '#5d8a6c', G: '#7cab77', L: '#c6dea6' }],
  FLOWER: [
    { r: '#c97484', w: '#f4e8e4', y: '#ecdcae' },
    { r: '#b0a4c4', w: '#f6f2ea', y: '#ecdcae' },
  ],
  TREE: [{ o: TERRAIN_ROLES.ink, h: '#c3dba0', g: '#7aa676', s: '#54806c', t: '#9a7450', c: TERRAIN_ROLES.shadowProp }],
  SNOWTREE: [{ o: TERRAIN_ROLES.ink, h: '#ffffff', g: '#c9d8e2', s: '#8ea9bf', t: '#7d5f48', c: TERRAIN_ROLES.shadowProp }],
  DEADTREE: [{ o: TERRAIN_ROLES.ink, h: '#b0a3c0', g: '#7f7494', s: '#5d5474', t: '#6f5a66', c: TERRAIN_ROLES.shadowProp }],
  ROCK: [{ o: TERRAIN_ROLES.ink, h: '#cbc0b4', g: '#9a8d84', s: '#6f645f', c: TERRAIN_ROLES.shadowProp }],
  CACTUS: [{ o: TERRAIN_ROLES.ink, h: '#c6dfa4', g: '#6fa373', s: '#4f7c68', c: TERRAIN_ROLES.shadowProp }],
  GRAVE: [{ o: TERRAIN_ROLES.ink, s: '#c9c2d2', d: '#8c849c', c: TERRAIN_ROLES.shadowProp }],
  PALM: [{ o: TERRAIN_ROLES.ink, h: '#d3e3ad', g: '#6fa373', t: '#a57a52', c: TERRAIN_ROLES.shadowProp }],
  HOUSE: ROOF_PALS.map(roof => ({ o: TERRAIN_ROLES.ink, ...roof, w: '#f5efe2', b: '#8fb3cc', d: '#8d6a52', c: TERRAIN_ROLES.shadowProp })),
};

// key, kind, variants, edge, under, material — order matches Object.keys(T).
const TILE_TABLE = [
  ['GRASS', 'ground', 4, EDGE.NONE, null, 'other'],
  ['TALL', 'overlay', 1, EDGE.NONE, 'biome', 'other'],
  ['TREE', 'prop', 1, EDGE.NONE, 'biome', 'other'],
  ['WATER', 'ground', 2, EDGE.WATER, null, 'water'],
  ['SAND', 'ground', 2, EDGE.NONE, null, 'other'],
  ['FLOWER', 'overlay', 2, EDGE.NONE, 'biome', 'other'],
  ['PATH', 'ground', 2, EDGE.PATH, null, 'path'],
  ['ASH', 'ground', 2, EDGE.NONE, null, 'other'],
  ['LAVA', 'ground', 2, EDGE.NONE, null, 'other'],
  ['ROCK', 'prop', 1, EDGE.NONE, 'biome', 'other'],
  ['SNOW', 'ground', 2, EDGE.NONE, null, 'other'],
  ['SNOWTREE', 'prop', 1, EDGE.NONE, 'biome', 'other'],
  ['SWAMP', 'ground', 2, EDGE.NONE, null, 'other'],
  ['CAVE', 'ground', 2, EDGE.NONE, null, 'other'],
  ['CACTUS', 'prop', 1, EDGE.NONE, 'biome', 'other'],
  ['MUD', 'ground', 2, EDGE.NONE, null, 'other'],
  ['BUILD', 'ground', 1, EDGE.NONE, null, 'other'],
  ['HILL', 'ground', 2, EDGE.NONE, null, 'other'],
  ['ICE', 'ground', 2, EDGE.NONE, null, 'other'],
  ['PAVE', 'ground', 2, EDGE.PAVE, null, 'pave'],
  ['HOUSE', 'prop', 4, EDGE.NONE, T.PAVE, 'other'],
  ['GRAVE', 'prop', 1, EDGE.NONE, 'biome', 'other'],
  ['DEADGRASS', 'ground', 2, EDGE.NONE, null, 'other'],
  ['DEADTREE', 'prop', 1, EDGE.NONE, 'biome', 'other'],
  ['PALM', 'prop', 1, EDGE.NONE, 'biome', 'other'],
];

/** Tile metadata keyed by T name; id/key/solid/mini are derived from shared/map.js and terrain-palette.js. */
export const TILE_SPECS = Object.freeze(
  Object.fromEntries(
    TILE_TABLE.map(([key, kind, variants, edge, under, material]) => {
      const id = T[key];
      if (id === undefined) throw new Error(`terrain-tiles: unknown tile key ${key}`);
      return [key, Object.freeze({ id, key, kind, solid: SOLID.has(id), edge, under, variants, fps: 0, mini: TERRAIN_MINIMAP[key], material })];
    }),
  ),
);

{
  const keys = Object.keys(T);
  if (Object.keys(TILE_SPECS).length !== keys.length || !keys.every(k => Object.hasOwn(TILE_SPECS, k))) throw new Error('terrain-tiles: TILE_SPECS keys do not match T');
}

const SPECS_BY_ID = [];
for (const spec of Object.values(TILE_SPECS)) SPECS_BY_ID[spec.id] = spec;

function specOf(t) {
  if (typeof t === 'string') {
    if (Object.hasOwn(TILE_SPECS, t)) return TILE_SPECS[t];
    throw new Error(`terrain-tiles: unknown tile key "${t}"`);
  }
  const spec = SPECS_BY_ID[t];
  if (!spec) throw new Error(`terrain-tiles: unknown tile id ${t}`);
  return spec;
}

function parseColor(value) {
  if (typeof value !== 'string') throw new Error(`terrain-tiles: invalid colour ${String(value)}`);
  const s = value.trim();
  if (HEX6.test(s)) return { rgb: parseInt(s.slice(1), 16), alpha: 1 };
  const m = RGBA.exec(s);
  if (!m) throw new Error(`terrain-tiles: unsupported colour "${value}"`);
  const r = Math.min(255, +m[1]);
  const g = Math.min(255, +m[2]);
  const b = Math.min(255, +m[3]);
  const a = m[4] === undefined ? 1 : Math.min(1, Math.max(0, parseFloat(m[4])));
  return { rgb: (r << 16) | (g << 8) | b, alpha: a };
}

function roleOf(sym, baseHex, roleMap) {
  if (sym === '.') return baseHex != null ? ROLE.BASE : ROLE.EMPTY;
  if (roleMap) {
    if (Object.hasOwn(roleMap, sym)) return roleMap[sym];
    return ROLE.OTHER;
  }
  const table = baseHex != null ? GROUND_ROLE : PROP_ROLE;
  return Object.hasOwn(table, sym) ? table[sym] : ROLE.OTHER;
}

/**
 * Build the per-symbol lookup table for a 16x16 row set.
 * Arrays are indexed by the ASCII code of each symbol (256 slots).
 * @param {string[]} rows 16 row strings
 * @param {Record<string, string>} pal symbol -> colour (6-digit hex or rgb()/rgba())
 * @param {string|null} [baseHex] ground base colour; when set, '.' is the opaque base
 * @param {Record<string, number>|null} [roleMap] per-symbol role override; missing non-'.' symbols fall back to OTHER
 * @returns {{ rgb: Uint32Array, alpha: Float32Array, role: Uint8Array }}
 */
export function parseRows(rows, pal, baseHex = null, roleMap = null) {
  if (!Array.isArray(rows)) throw new Error('terrain-tiles: parseRows expects an array of row strings');
  const palette = pal ?? {};
  const rgb = new Uint32Array(256);
  const alpha = new Float32Array(256);
  const role = new Uint8Array(256);
  const base = baseHex != null ? parseColor(baseHex).rgb : null;
  // '.' is always defined: base colour when a baseHex is supplied, otherwise transparent.
  rgb[46] = base ?? 0;
  alpha[46] = base == null ? 0 : 1;
  role[46] = roleOf('.', baseHex, roleMap);
  // Populate every single-character palette symbol so the table covers the full palette, used in rows or not.
  for (const sym of Object.keys(palette)) {
    if (sym.length !== 1 || sym === '.') continue;
    const code = sym.charCodeAt(0);
    const col = parseColor(palette[sym]);
    rgb[code] = col.rgb;
    alpha[code] = col.alpha;
    role[code] = roleOf(sym, baseHex, roleMap);
  }
  for (const row of rows) {
    if (typeof row !== 'string') throw new Error('terrain-tiles: parseRows rows must be strings');
    for (let i = 0; i < row.length; i++) {
      const sym = row[i];
      if (sym !== '.' && !Object.hasOwn(palette, sym)) throw new Error(`terrain-tiles: symbol "${sym}" is missing from the palette`);
    }
  }
  return { rgb, alpha, role };
}

function wrapVariant(variant, count) {
  const v = Math.trunc(Number(variant) || 0) % count;
  return v < 0 ? v + count : v;
}

function clampBiome(biome) {
  const b = Math.trunc(Number(biome) || 0);
  return Math.min(BASE_OF_BIOME.length - 1, Math.max(0, b));
}

function expandLayer(rows, table) {
  const rgb = new Uint32Array(256);
  const alpha = new Float32Array(256);
  const role = new Uint8Array(256);
  for (let y = 0; y < 16; y++) {
    const row = rows[y] ?? '';
    const off = y * 16;
    for (let x = 0; x < 16; x++) {
      const ch = x < row.length ? row[x] : '.';
      const code = ch.charCodeAt(0);
      const i = off + x;
      rgb[i] = table.rgb[code];
      alpha[i] = table.alpha[code];
      role[i] = table.role[code];
    }
  }
  return { w: 16, h: 16, rgb, alpha, role };
}

function groundLayer(key, variant) {
  const pal = TERRAIN_PALETTES[key];
  const variants = GROUND_ROWS[key];
  if (!pal) throw new Error(`terrain-tiles: missing ground palette ${key}`);
  if (!variants?.length) throw new Error(`terrain-tiles: missing ground rows ${key}`);
  const rows = variants[variant % variants.length];
  const table = parseRows(rows, { s: pal.shade, l: pal.light, a: pal.a1, b: pal.a2 }, pal.base, GROUND_ROLE);
  return expandLayer(rows, table);
}

function propLayer(key, variant) {
  const rows = PROP_ROWS[key];
  const pals = PROP_PALS[key];
  if (!rows) throw new Error(`terrain-tiles: missing prop rows ${key}`);
  if (!pals?.length) throw new Error(`terrain-tiles: missing prop palette ${key}`);
  const table = parseRows(rows, pals[variant % pals.length], null, PROP_ROLE);
  return expandLayer(rows, table);
}

/**
 * Composite a 16x16 tile for QA/stats without any canvas.
 * Ground tiles return their opaque ground layer; prop/overlay tiles composite over their underlay
 * (biome base ground variant 0, or the numeric under tile variant 0) with the 0.30 contact shadow blended over it.
 * @param {number|string} tileId numeric T.* id or T key name
 * @param {number} [variant]
 * @param {number} [biome] B.* id, clamped to the biome table
 * @returns {{ w: number, h: number, rgb: Uint32Array, role: Uint8Array, topRole: Uint8Array }}
 */
export function bakeGrid(tileId, variant = 0, biome = 0) {
  const spec = specOf(tileId);
  const v = wrapVariant(variant, spec.variants);
  const rgb = new Uint32Array(256);
  const role = new Uint8Array(256);
  const topRole = new Uint8Array(256);
  if (spec.kind === 'ground') {
    const layer = groundLayer(spec.key, v);
    rgb.set(layer.rgb);
    role.set(layer.role);
    topRole.set(layer.role);
    return { w: 16, h: 16, rgb, role, topRole };
  }
  let under;
  if (spec.under === 'biome') {
    const baseSpec = specOf(BASE_OF_BIOME[clampBiome(biome)]);
    under = groundLayer(baseSpec.key, 0);
  } else if (typeof spec.under === 'number') {
    const baseSpec = specOf(spec.under);
    under = groundLayer(baseSpec.key, 0);
  } else {
    under = { rgb: new Uint32Array(256), role: new Uint8Array(256) };
  }
  const top = propLayer(spec.key, v);
  for (let i = 0; i < 256; i++) {
    const tr = top.role[i];
    topRole[i] = tr;
    if (tr === ROLE.EMPTY) {
      rgb[i] = under.rgb[i];
      role[i] = under.role[i];
    } else if (tr === ROLE.SHADOW) {
      const src = top.rgb[i];
      const dst = under.rgb[i];
      const r = Math.round(((src >> 16) & 255) * SHADOW_ALPHA + ((dst >> 16) & 255) * (1 - SHADOW_ALPHA));
      const g = Math.round(((src >> 8) & 255) * SHADOW_ALPHA + ((dst >> 8) & 255) * (1 - SHADOW_ALPHA));
      const b = Math.round((src & 255) * SHADOW_ALPHA + (dst & 255) * (1 - SHADOW_ALPHA));
      rgb[i] = (r << 16) | (g << 8) | b;
      role[i] = ROLE.SHADOW;
    } else {
      rgb[i] = top.rgb[i];
      role[i] = tr;
    }
  }
  return { w: 16, h: 16, rgb, role, topRole };
}

function tileIdOf(v) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return Object.hasOwn(T, v) ? T[v] : NaN;
  return NaN;
}

/**
 * Exposed rim sides for an edge tile given its N/E/S/W neighbours (order N, E, S, W).
 * Unknown or missing neighbours count as different and emit a rim.
 * @param {number|string} t tile id or T key
 * @param {number|string} [n]
 * @param {number|string} [e]
 * @param {number|string} [s]
 * @param {number|string} [w]
 * @returns {Array<{ side: 'N'|'E'|'S'|'W', edge: number }>}
 */
export function rimSegments(t, n, e, s, w) {
  const edge = specOf(t).edge;
  if (edge === EDGE.NONE) return [];
  const sides = [
    ['N', tileIdOf(n)],
    ['E', tileIdOf(e)],
    ['S', tileIdOf(s)],
    ['W', tileIdOf(w)],
  ];
  const out = [];
  for (const [side, nb] of sides) {
    let rim;
    if (edge === EDGE.WATER) rim = nb !== T.WATER;
    else if (edge === EDGE.PATH) rim = nb !== T.PATH && nb !== T.PAVE;
    else rim = nb !== T.PATH && nb !== T.PAVE && nb !== T.BUILD;
    if (rim) out.push({ side, edge });
  }
  return out;
}

const RIM_GEOM = {
  N: [0, 0, 32, 2],
  E: [30, 0, 2, 32],
  S: [0, 30, 32, 2],
  W: [0, 0, 2, 32],
};

const WATER_GEOM = {
  N: [
    [0, 0, 32, 6],
    [0, 0, 32, 2],
  ],
  E: [
    [26, 0, 6, 32],
    [30, 0, 2, 32],
  ],
  S: [
    [0, 26, 32, 6],
    [0, 30, 32, 2],
  ],
  W: [
    [0, 0, 6, 32],
    [0, 0, 2, 32],
  ],
};

/**
 * Edge fill rectangles in tile-local world px (0..32), ordered N, E, S, W (shallow then foam per water side).
 * @param {number|string} t tile id or T key
 * @param {number|string} [n]
 * @param {number|string} [e]
 * @param {number|string} [s]
 * @param {number|string} [w]
 * @returns {Array<[number, number, number, number, string]>}
 */
export function edgeRects(t, n, e, s, w) {
  const segs = rimSegments(t, n, e, s, w);
  if (!segs.length) return [];
  const out = [];
  for (const { side, edge } of segs) {
    if (edge === EDGE.WATER) {
      out.push([...WATER_GEOM[side][0], EDGE_COLORS.waterShallow], [...WATER_GEOM[side][1], EDGE_COLORS.waterFoam]);
    } else {
      out.push([...RIM_GEOM[side], edge === EDGE.PATH ? EDGE_COLORS.pathRim : EDGE_COLORS.paveRim]);
    }
  }
  return out;
}

/**
 * Tile entry shape consumed by the renderer and the chunk cache (V4 seam: fps stays 0 in V1).
 * @param {number|string} t tile id or T key
 * @param {CanvasImageSource[]} [frames]
 */
export function tileEntry(t, frames = []) {
  const spec = specOf(t);
  return { frames, fps: 0, edge: spec.edge, under: spec.under };
}

/**
 * Coordinate-pure frame selector.
 * @param {number} tx
 * @param {number} ty
 * @returns {number}
 */
export function coordHash(tx, ty) {
  return ((tx * 73856093) ^ (ty * 19349663)) >>> 0;
}

/**
 * Chunk cache key.
 * @param {number} seed
 * @param {number} cx
 * @param {number} cy
 * @returns {string}
 */
export function chunkKey(seed, cx, cy) {
  return `${seed}:${TERRAIN_VERSION}:${cx},${cy}`;
}

function createCanvas(w, h) {
  const doc = typeof document === 'undefined' ? null : document;
  if (!doc || typeof doc.createElement !== 'function') throw new Error('terrain-tiles: canvas APIs require a DOM document');
  const c = doc.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function rgbHex(v) {
  return v.toString(16).padStart(6, '0');
}

function alphaText(a) {
  return String(Math.round(a * 1e6) / 1e6);
}

/**
 * Paint a pixel layer grid ({ rgb, alpha, w=16, h=16 }, row-major) onto a fresh transparent canvas.
 * @param {{ rgb: ArrayLike<number>, alpha: ArrayLike<number>, w?: number, h?: number }} grid
 * @returns {HTMLCanvasElement}
 */
export function paintGrid(grid) {
  if (!grid || !grid.rgb || !grid.alpha) throw new Error('terrain-tiles: paintGrid expects a { rgb, alpha } layer grid');
  const w = grid.w ?? 16;
  const h = grid.h ?? 16;
  const c = createCanvas(w, h);
  const g = c.getContext('2d');
  const { rgb, alpha } = grid;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const a = alpha[i];
      if (!(a > 0)) continue;
      const v = rgb[i];
      if (a >= 1) g.fillStyle = `#${rgbHex(v)}`;
      else g.fillStyle = `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${alphaText(a)})`;
      g.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

/**
 * Build every tile's 16x16 frames plus the bare TALL "blades" canvas blitted by drawPoke.
 * Prop/overlay frames keep a transparent background so the renderer's underlay shows through.
 * @returns {Record<string, any> & { blades: HTMLCanvasElement }}
 */
export function buildTiles() {
  const tiles = {};
  for (const spec of Object.values(TILE_SPECS)) {
    const frames = [];
    for (let v = 0; v < spec.variants; v++) {
      frames.push(paintGrid(spec.kind === 'ground' ? groundLayer(spec.key, v) : propLayer(spec.key, v)));
    }
    tiles[spec.id] = tileEntry(spec.id, frames);
  }
  tiles.blades = paintGrid(propLayer('TALL', 0));
  return tiles;
}

/**
 * Fill edge rects at tile origin (X, Y) in world px. Works with plain mock contexts.
 * @param {CanvasRenderingContext2D} g
 * @param {number} X
 * @param {number} Y
 * @param {Array<[number, number, number, number, string]>} rects
 */
export function drawEdges(g, X, Y, rects) {
  for (const [x, y, w, h, color] of rects) {
    g.fillStyle = color;
    g.fillRect(X + x, Y + y, w, h);
  }
}

/**
 * Bake one 16x16 tile chunk (512x512 world-px canvas) from underlays, hashed frames and edge rects.
 * @param {{ tile: (tx: number, ty: number) => number, biome?: (tx: number, ty: number) => number }} world
 * @param {number} cx
 * @param {number} cy
 * @param {Record<string, any>} tiles output of buildTiles()
 * @returns {{ canvas: HTMLCanvasElement, animated: [] }}
 */
export function bakeChunkCanvas(world, cx, cy, tiles) {
  if (!world || typeof world.tile !== 'function') throw new Error('terrain-tiles: bakeChunkCanvas requires a world with tile(tx, ty)');
  const canvas = createCanvas(CHUNK_PX, CHUNK_PX);
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  const grass = tiles?.[T.GRASS];
  const biomeCount = BASE_OF_BIOME.length;
  const hasBiome = typeof world.biome === 'function';
  const x0 = cx * CHUNK_TILES;
  const y0 = cy * CHUNK_TILES;
  for (let ly = 0; ly < CHUNK_TILES; ly++) {
    const ty = y0 + ly;
    const py = ly * TILE_PX;
    for (let lx = 0; lx < CHUNK_TILES; lx++) {
      const tx = x0 + lx;
      const px = lx * TILE_PX;
      const t = world.tile(tx, ty);
      const v = tiles?.[t] || grass;
      if (!v) continue;
      const under = v.under;
      if (under === 'biome') {
        const bi = Math.min(biomeCount - 1, Math.max(0, (hasBiome ? world.biome(tx, ty) : 0) | 0));
        const baseTile = tiles[BASE_OF_BIOME[bi]];
        if (baseTile?.frames?.length) g.drawImage(baseTile.frames[0], px, py, TILE_PX, TILE_PX);
      } else if (typeof under === 'number') {
        const baseTile = tiles[under];
        if (baseTile?.frames?.length) g.drawImage(baseTile.frames[0], px, py, TILE_PX, TILE_PX);
      }
      const frames = v.frames;
      if (frames?.length) g.drawImage(frames[coordHash(tx, ty) & (frames.length - 1)], px, py, TILE_PX, TILE_PX);
      if (v.edge !== EDGE.NONE) {
        const n = world.tile(tx, ty - 1);
        const e = world.tile(tx + 1, ty);
        const s = world.tile(tx, ty + 1);
        const w = world.tile(tx - 1, ty);
        drawEdges(g, px, py, edgeRects(t, n, e, s, w));
      }
    }
  }
  return { canvas, animated: [] };
}
