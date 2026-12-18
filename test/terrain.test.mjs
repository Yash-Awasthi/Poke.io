// Terrain slice contract tests (iteration 7 BUILD, CONTRACT.md §4).
// Pure tests TER-01..04 run in Node with no DOM and no data/ access; headless tests TER-05..08 copy the
// findChrome / bootServer / skip pattern from test/playloop.test.mjs and skip when data/game.json or Chrome is absent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as PAL from '../public/js/terrain-palette.js';
import * as TILE from '../public/js/terrain-tiles.js';
import { T, SOLID, B } from '../shared/map.js';
import { TYPE_COLORS } from '../shared/rules.js';
import { terrainStats, paletteLab, contrastRatio, parseHex, rgbToHsv, rgbToHsl, uniqueRgb } from '../tools/terrain-stats.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data/game.json');

function findChrome() {
  const candidates = [
    process.env.CHROME_BIN,
    'C:/Users/Yash/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe',
    process.env.PROGRAMFILES && path.join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && path.join(process.env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  return candidates.find(p => fs.existsSync(p)) || null;
}

function bootServer() {
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: '0', QUIET: '1', BOTS: '0' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', d => (out += d));
  const stop = () => {
    try {
      child.stdin.end('quit\n');
    } catch {
      // already gone
    }
    setTimeout(() => child.kill(), 2000).unref();
  };
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`server did not report READY within 20 s:\n${out}`));
    }, 20000);
    child.stdout.on('data', d => {
      out += d;
      const m = /READY (\d+)/.exec(out);
      if (m) {
        clearTimeout(timer);
        resolve({ port: +m[1], stop });
      }
    });
    child.once('exit', code => {
      clearTimeout(timer);
      reject(new Error(`server exited (${code}) before READY:\n${out}`));
    });
  });
}

// Skip-guarded page opener for the headless tests: same guard order and cleanup as test/playloop.test.mjs.
async function openTerrainPage(t, { width = 1280, height = 800, dpr = 1 } = {}) {
  const chrome = findChrome();
  if (!fs.existsSync(DATA)) return t.skip('data/game.json missing; run npm run fetch');
  if (!chrome) return t.skip('no Chrome binary found; set CHROME_BIN');
  process.env.CHROME_BIN = chrome;
  const { openBrowser } = await import('../tools/browser.mjs');
  const server = await bootServer();
  t.after(() => server.stop());
  const browser = await openBrowser({ width, height, dpr });
  t.after(() => browser.close());
  await browser.goto(`http://127.0.0.1:${server.port}/`);
  return browser;
}

// ---------------------------------------------------------------------------------------------
// Golden tables (verbatim from CONTRACT.md §1 and §2; expectations are literals, never re-derived
// from the modules under test).
// ---------------------------------------------------------------------------------------------

const GOLDEN_ROLES = {
  ink: '#2b2338',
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
};

const GOLDEN_PALETTES = {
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
};

const GOLDEN_RULES = {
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
};

const GOLDEN_MINIMAP = {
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
};

const GOLDEN_EDGE = { NONE: 0, WATER: 1, PATH: 2, PAVE: 3 };
const GOLDEN_EDGE_COLORS = { waterShallow: '#6f9fa6', waterFoam: '#eef3e6', pathRim: '#9a8166', paveRim: '#8a8598' };
const GOLDEN_BASE_OF_BIOME = [0, 0, 7, 10, 15, 13, 4, 0, 0, 0, 22, 4];
const GOLDEN_ROOF_PALS = [
  { q: '#9db2c6', r: '#7189a6', p: '#566d8a' },
  { q: '#d9b09c', r: '#c07a5c', p: '#9a5c4a' },
  { q: '#a9c49a', r: '#7c9a6e', p: '#5d7c60' },
  { q: '#c0a6c0', r: '#9a7a9c', p: '#77607c' },
];

const GROUND_KEYS = ['GRASS', 'HILL', 'PATH', 'SAND', 'PAVE', 'SNOW', 'ICE', 'ASH', 'CAVE', 'SWAMP', 'MUD', 'DEADGRASS', 'LAVA', 'WATER', 'BUILD'];
const OVERLAY_KEYS = ['TALL', 'FLOWER'];
const PROP_KEYS = ['TREE', 'ROCK', 'SNOWTREE', 'CACTUS', 'HOUSE', 'GRAVE', 'DEADTREE', 'PALM'];
const UNDER_BIOME_KEYS = ['TALL', 'FLOWER', 'TREE', 'ROCK', 'SNOWTREE', 'CACTUS', 'GRAVE', 'DEADTREE', 'PALM'];
const VARIANTS = {
  GRASS: 4,
  TALL: 1,
  TREE: 1,
  WATER: 2,
  SAND: 2,
  FLOWER: 2,
  PATH: 2,
  ASH: 2,
  LAVA: 2,
  ROCK: 1,
  SNOW: 2,
  SNOWTREE: 1,
  SWAMP: 2,
  CAVE: 2,
  CACTUS: 1,
  MUD: 2,
  BUILD: 1,
  HILL: 2,
  ICE: 2,
  PAVE: 2,
  HOUSE: 4,
  GRAVE: 1,
  DEADGRASS: 2,
  DEADTREE: 1,
  PALM: 1,
};

const INK_HEX = '#2b2338';
const SHADOW_RGBA = 'rgba(24,16,40,0.30)';
const GOLDEN_PROP_PALS = {
  TALL: [{ d: '#5d8a6c', G: '#7cab77', L: '#c6dea6' }],
  FLOWER: [
    { r: '#c97484', w: '#f4e8e4', y: '#ecdcae' },
    { r: '#b0a4c4', w: '#f6f2ea', y: '#ecdcae' },
  ],
  TREE: [{ o: INK_HEX, h: '#c3dba0', g: '#7aa676', s: '#54806c', t: '#9a7450', c: SHADOW_RGBA }],
  SNOWTREE: [{ o: INK_HEX, h: '#ffffff', g: '#c9d8e2', s: '#8ea9bf', t: '#7d5f48', c: SHADOW_RGBA }],
  DEADTREE: [{ o: INK_HEX, h: '#b0a3c0', g: '#7f7494', s: '#5d5474', t: '#6f5a66', c: SHADOW_RGBA }],
  ROCK: [{ o: INK_HEX, h: '#cbc0b4', g: '#9a8d84', s: '#6f645f', c: SHADOW_RGBA }],
  CACTUS: [{ o: INK_HEX, h: '#c6dfa4', g: '#6fa373', s: '#4f7c68', c: SHADOW_RGBA }],
  GRAVE: [{ o: INK_HEX, s: '#c9c2d2', d: '#8c849c', c: SHADOW_RGBA }],
  PALM: [{ o: INK_HEX, h: '#d3e3ad', g: '#6fa373', t: '#a57a52', c: SHADOW_RGBA }],
  HOUSE: GOLDEN_ROOF_PALS.map(roof => ({ o: INK_HEX, ...roof, w: '#f5efe2', b: '#8fb3cc', d: '#8d6a52', c: SHADOW_RGBA })),
};

const hexToInt = hex => parseInt(hex.slice(1), 16) >>> 0;
const sorted = list => [...list].sort();

// ---------------------------------------------------------------------------------------------
// [TER-01] palette/tile contract
// ---------------------------------------------------------------------------------------------
test('[TER-01] palette/tile contract', async t => {
  const { TERRAIN_VERSION, TERRAIN_ROLES, TERRAIN_PALETTES, TERRAIN_RULES, TERRAIN_MINIMAP, EDGE, EDGE_COLORS, BASE_OF_BIOME, ROOF_PALS } = PAL;
  const { ROLE, GROUND_ROWS, PROP_ROWS, PROP_PALS, TILE_SPECS, CHUNK_TILES, CHUNK_PX, TILE_PX, parseRows, bakeGrid, tileEntry, coordHash, chunkKey } = TILE;

  // exports exist
  for (const name of ['TERRAIN_VERSION', 'TERRAIN_ROLES', 'TERRAIN_PALETTES', 'TERRAIN_RULES', 'TERRAIN_MINIMAP', 'EDGE', 'EDGE_COLORS', 'BASE_OF_BIOME', 'ROOF_PALS']) {
    assert.notEqual(PAL[name], undefined, `TER-01: terrain-palette.js is missing export ${name}`);
  }
  for (const name of [
    'ROLE',
    'GROUND_ROWS',
    'PROP_ROWS',
    'PROP_PALS',
    'TILE_SPECS',
    'CHUNK_TILES',
    'CHUNK_PX',
    'TILE_PX',
    'parseRows',
    'bakeGrid',
    'rimSegments',
    'edgeRects',
    'tileEntry',
    'coordHash',
    'chunkKey',
    'paintGrid',
    'buildTiles',
    'drawEdges',
    'bakeChunkCanvas',
  ]) {
    assert.notEqual(TILE[name], undefined, `TER-01: terrain-tiles.js is missing export ${name}`);
  }
  assert.deepEqual(ROLE, { EMPTY: 0, BASE: 1, SHADE: 2, LIGHT: 3, ACCENT1: 4, ACCENT2: 5, INK: 6, SHADOW: 7, OTHER: 8 }, 'TER-01: ROLE table differs from the contract');
  assert.equal(CHUNK_TILES, 16, `TER-01: CHUNK_TILES=${CHUNK_TILES}, expected 16`);
  assert.equal(CHUNK_PX, 512, `TER-01: CHUNK_PX=${CHUNK_PX}, expected 512`);
  assert.equal(TILE_PX, 32, `TER-01: TILE_PX=${TILE_PX}, expected 32`);

  // TILE_SPECS keys set-equal T; id/key mapping
  const tKeys = Object.keys(T);
  assert.equal(tKeys.length, 25, `TER-01: shared/map.js T has ${tKeys.length} keys, expected 25`);
  assert.deepEqual(sorted(Object.keys(TILE_SPECS)), sorted(tKeys), 'TER-01: TILE_SPECS keys do not set-equal Object.keys(T)');
  for (const key of tKeys) {
    const spec = TILE_SPECS[key];
    assert.equal(spec.key, key, `TER-01: TILE_SPECS.${key}.key=${spec.key}`);
    assert.equal(spec.id, T[key], `TER-01: TILE_SPECS.${key}.id=${spec.id}, expected T.${key}=${T[key]}`);
  }

  // kinds 15 / 2 / 8 with explicit sets
  const kinds = { ground: [], overlay: [], prop: [] };
  for (const key of tKeys) {
    const spec = TILE_SPECS[key];
    assert.ok(spec.kind === 'ground' || spec.kind === 'overlay' || spec.kind === 'prop', `TER-01: TILE_SPECS.${key}.kind=${JSON.stringify(spec.kind)} is not ground|overlay|prop`);
    kinds[spec.kind].push(key);
  }
  assert.deepEqual(sorted(kinds.ground), sorted(GROUND_KEYS), `TER-01: ground kind set ${sorted(kinds.ground).join(',')} != ${sorted(GROUND_KEYS).join(',')}`);
  assert.deepEqual(sorted(kinds.overlay), sorted(OVERLAY_KEYS), `TER-01: overlay kind set ${sorted(kinds.overlay).join(',')} != ${sorted(OVERLAY_KEYS).join(',')}`);
  assert.deepEqual(sorted(kinds.prop), sorted(PROP_KEYS), `TER-01: prop kind set ${sorted(kinds.prop).join(',')} != ${sorted(PROP_KEYS).join(',')}`);
  assert.equal(kinds.ground.length, 15, `TER-01: ${kinds.ground.length} ground tiles, expected 15`);
  assert.equal(kinds.overlay.length, 2, `TER-01: ${kinds.overlay.length} overlay tiles, expected 2`);
  assert.equal(kinds.prop.length, 8, `TER-01: ${kinds.prop.length} prop tiles, expected 8`);

  // per-spec: solid, fps, variants, edge, under, material, mini
  const edgeExpected = { WATER: EDGE.WATER, PATH: EDGE.PATH, PAVE: EDGE.PAVE };
  const materialExpected = { WATER: 'water', PATH: 'path', PAVE: 'pave' };
  for (const key of tKeys) {
    const spec = TILE_SPECS[key];
    const id = T[key];
    assert.equal(spec.solid, SOLID.has(id), `TER-01: TILE_SPECS.${key}.solid=${spec.solid} but SOLID.has(${id})=${SOLID.has(id)}`);
    assert.equal(spec.fps, 0, `TER-01: TILE_SPECS.${key}.fps=${spec.fps}, expected 0 (V1 is static)`);
    assert.equal(spec.variants, VARIANTS[key], `TER-01: TILE_SPECS.${key}.variants=${spec.variants}, expected ${VARIANTS[key]}`);
    assert.ok(spec.variants > 0 && (spec.variants & (spec.variants - 1)) === 0 && spec.variants <= 4, `TER-01: TILE_SPECS.${key}.variants=${spec.variants} is not a power of two in {1,2,4}`);
    assert.equal(spec.edge, edgeExpected[key] ?? EDGE.NONE, `TER-01: TILE_SPECS.${key}.edge=${spec.edge}, expected ${edgeExpected[key] ?? EDGE.NONE}`);
    if (GROUND_KEYS.includes(key)) assert.equal(spec.under, null, `TER-01: ground tile ${key} has under=${JSON.stringify(spec.under)}, expected null`);
    else if (key === 'HOUSE') {
      assert.equal(typeof spec.under, 'number', `TER-01: TILE_SPECS.HOUSE.under=${JSON.stringify(spec.under)} is not numeric`);
      assert.equal(spec.under, T.PAVE, `TER-01: TILE_SPECS.HOUSE.under=${spec.under}, expected T.PAVE (${T.PAVE})`);
    } else {
      assert.equal(spec.under, 'biome', `TER-01: TILE_SPECS.${key}.under=${JSON.stringify(spec.under)}, expected 'biome'`);
      assert.ok(UNDER_BIOME_KEYS.includes(key), `TER-01: unexpected under='biome' tile ${key}`);
    }
    assert.equal(spec.material, materialExpected[key] ?? 'other', `TER-01: TILE_SPECS.${key}.material=${spec.material}, expected ${materialExpected[key] ?? 'other'}`);
    assert.equal(spec.mini, TERRAIN_MINIMAP[key], `TER-01: TILE_SPECS.${key}.mini=${spec.mini} != TERRAIN_MINIMAP.${key}=${TERRAIN_MINIMAP[key]}`);
  }
  const solidSpecs = tKeys.filter(k => TILE_SPECS[k].solid);
  assert.deepEqual(sorted(solidSpecs), sorted([...SOLID].map(id => tKeys.find(k => T[k] === id))), 'TER-01: solid specs do not equal SOLID ids');
  assert.equal(SOLID.size, 9, `TER-01: SOLID has ${SOLID.size} ids, expected 9 (8 props + BUILD)`);

  // TERRAIN_VERSION, TERRAIN_ROLES
  assert.equal(TERRAIN_VERSION, 1, `TER-01: TERRAIN_VERSION=${TERRAIN_VERSION}, expected 1`);
  assert.deepEqual(TERRAIN_ROLES, GOLDEN_ROLES, 'TER-01: TERRAIN_ROLES differs from the contract table');
  assert.equal(TERRAIN_ROLES.ink, '#2b2338', `TER-01: TERRAIN_ROLES.ink=${TERRAIN_ROLES.ink}, expected master ink #2b2338`);
  assert.notEqual(TERRAIN_ROLES.ink, '#1b1626', 'TER-01: TERRAIN_ROLES.ink is still the retired #1b1626 ink');
  assert.equal(TERRAIN_ROLES.inkSoft, '#4a4159', `TER-01: TERRAIN_ROLES.inkSoft=${TERRAIN_ROLES.inkSoft}`);
  assert.equal(TERRAIN_ROLES.shadow, 'rgba(24,16,40,0.30)', `TER-01: TERRAIN_ROLES.shadow=${TERRAIN_ROLES.shadow}`);
  assert.equal(TERRAIN_ROLES.shadowProp, 'rgba(24,16,40,0.30)', `TER-01: TERRAIN_ROLES.shadowProp=${TERRAIN_ROLES.shadowProp}`);
  assert.equal(TERRAIN_ROLES.highlight, '#fff3c4', `TER-01: TERRAIN_ROLES.highlight=${TERRAIN_ROLES.highlight}`);
  assert.equal(TERRAIN_ROLES.foam, '#eef3e6', `TER-01: TERRAIN_ROLES.foam=${TERRAIN_ROLES.foam}`);
  assert.equal(TERRAIN_ROLES.shallow, '#6f9fa6', `TER-01: TERRAIN_ROLES.shallow=${TERRAIN_ROLES.shallow}`);
  assert.equal(TERRAIN_ROLES.pathRim, '#9a8166', `TER-01: TERRAIN_ROLES.pathRim=${TERRAIN_ROLES.pathRim}`);
  assert.equal(TERRAIN_ROLES.paveRim, '#8a8598', `TER-01: TERRAIN_ROLES.paveRim=${TERRAIN_ROLES.paveRim}`);
  assert.equal(TERRAIN_ROLES.ringWhite, '#fff6e4', `TER-01: TERRAIN_ROLES.ringWhite=${TERRAIN_ROLES.ringWhite}`);

  // TERRAIN_PALETTES exact table, 16 keys x 5 hexes
  assert.deepEqual(TERRAIN_PALETTES, GOLDEN_PALETTES, 'TER-01: TERRAIN_PALETTES differs from the exact §4.2 table');
  assert.equal(Object.keys(TERRAIN_PALETTES).length, 16, `TER-01: TERRAIN_PALETTES has ${Object.keys(TERRAIN_PALETTES).length} keys, expected 16`);

  // TERRAIN_RULES exact
  assert.deepEqual(TERRAIN_RULES, GOLDEN_RULES, 'TER-01: TERRAIN_RULES differs from the contract table');

  // EDGE / EDGE_COLORS / ROOF_PALS
  assert.deepEqual(EDGE, GOLDEN_EDGE, 'TER-01: EDGE differs from the contract table');
  assert.deepEqual(EDGE_COLORS, GOLDEN_EDGE_COLORS, 'TER-01: EDGE_COLORS differs from the contract table');
  assert.ok(Array.isArray(ROOF_PALS), 'TER-01: ROOF_PALS is not an array');
  assert.equal(ROOF_PALS.length, 4, `TER-01: ROOF_PALS has ${ROOF_PALS.length} entries, expected 4`);
  assert.deepEqual(ROOF_PALS, GOLDEN_ROOF_PALS, 'TER-01: ROOF_PALS differs from the contract table');
  for (const [i, roof] of ROOF_PALS.entries()) {
    for (const ch of ['q', 'r', 'p']) assert.match(roof[ch], /^#[0-9a-f]{6}$/, `TER-01: ROOF_PALS[${i}].${ch}=${roof[ch]} is not a 6-digit lowercase hex`);
  }

  // BASE_OF_BIOME: length 12, exact ids, indexed by B.*, every target is a ground tile
  assert.ok(Array.isArray(BASE_OF_BIOME), 'TER-01: BASE_OF_BIOME is not an array');
  assert.equal(BASE_OF_BIOME.length, 12, `TER-01: BASE_OF_BIOME.length=${BASE_OF_BIOME.length}, expected 12`);
  assert.equal(BASE_OF_BIOME.length, Object.keys(B).length, 'TER-01: BASE_OF_BIOME.length !== Object.keys(B).length');
  assert.deepEqual(BASE_OF_BIOME, GOLDEN_BASE_OF_BIOME, 'TER-01: BASE_OF_BIOME differs from the contract table');
  assert.equal(BASE_OF_BIOME[B.ROUTE], T.GRASS, 'TER-01: BASE_OF_BIOME[B.ROUTE] should be T.GRASS');
  assert.equal(BASE_OF_BIOME[B.VOLCANO], T.ASH, 'TER-01: BASE_OF_BIOME[B.VOLCANO] should be T.ASH');
  assert.equal(BASE_OF_BIOME[B.SNOW], T.SNOW, 'TER-01: BASE_OF_BIOME[B.SNOW] should be T.SNOW');
  assert.equal(BASE_OF_BIOME[B.CAVE], T.CAVE, 'TER-01: BASE_OF_BIOME[B.CAVE] should be T.CAVE');
  assert.equal(BASE_OF_BIOME[B.BEACH], T.SAND, 'TER-01: BASE_OF_BIOME[B.BEACH] should be T.SAND');
  const idToKey = Object.fromEntries(Object.entries(T).map(([k, id]) => [id, k]));
  for (const [i, id] of BASE_OF_BIOME.entries()) {
    const key = idToKey[id];
    assert.ok(key, `TER-01: BASE_OF_BIOME[${i}]=${id} is not a T.* id`);
    assert.ok(TILE_SPECS[key] && TILE_SPECS[key].kind === 'ground', `TER-01: BASE_OF_BIOME[${i}]=${id} (${key}) is not a ground-kind tile`);
  }

  // TERRAIN_MINIMAP: 25 keys exactly Object.keys(T), 6-digit lowercase hex, exact table
  assert.deepEqual(sorted(Object.keys(TERRAIN_MINIMAP)), sorted(tKeys), 'TER-01: TERRAIN_MINIMAP keys do not set-equal Object.keys(T)');
  assert.equal(Object.keys(TERRAIN_MINIMAP).length, 25, `TER-01: TERRAIN_MINIMAP has ${Object.keys(TERRAIN_MINIMAP).length} keys, expected 25`);
  for (const key of Object.keys(TERRAIN_MINIMAP)) assert.match(TERRAIN_MINIMAP[key], /^#[0-9a-f]{6}$/, `TER-01: TERRAIN_MINIMAP.${key}=${TERRAIN_MINIMAP[key]} is not a 6-digit lowercase hex`);
  assert.deepEqual(TERRAIN_MINIMAP, GOLDEN_MINIMAP, 'TER-01: TERRAIN_MINIMAP differs from the contract table');

  // GROUND_ROWS: 15 keys x variants x 16 rows x 16 chars over .slab
  assert.equal(Object.keys(GROUND_ROWS).length, 15, `TER-01: GROUND_ROWS has ${Object.keys(GROUND_ROWS).length} keys, expected 15`);
  assert.deepEqual(sorted(Object.keys(GROUND_ROWS)), sorted(GROUND_KEYS), 'TER-01: GROUND_ROWS keys do not equal the 15 ground tile names');
  assert.equal('SHALLOW' in GROUND_ROWS, false, 'TER-01: GROUND_ROWS must not have a SHALLOW key');
  for (const key of GROUND_KEYS) {
    const variants = GROUND_ROWS[key];
    assert.ok(Array.isArray(variants), `TER-01: GROUND_ROWS.${key} is not an array`);
    assert.equal(variants.length, TILE_SPECS[key].variants, `TER-01: GROUND_ROWS.${key} has ${variants.length} variants, expected ${TILE_SPECS[key].variants}`);
    for (const [vi, rows] of variants.entries()) {
      assert.ok(Array.isArray(rows) && rows.length === 16, `TER-01: GROUND_ROWS.${key}[${vi}] has ${rows && rows.length} rows, expected 16`);
      for (const [ri, row] of rows.entries()) {
        assert.equal(typeof row, 'string', `TER-01: GROUND_ROWS.${key}[${vi}][${ri}] is not a string`);
        assert.equal(row.length, 16, `TER-01: GROUND_ROWS.${key}[${vi}][${ri}] length ${row.length}, expected 16`);
        assert.match(row, /^[.slab]{16}$/, `TER-01: GROUND_ROWS.${key}[${vi}][${ri}]=${JSON.stringify(row)} uses symbols outside .slab`);
      }
    }
  }

  // PROP_ROWS: 10 keys x 16 rows x 16 chars; PROP_PALS exact per-variant palettes
  assert.equal(Object.keys(PROP_ROWS).length, 10, `TER-01: PROP_ROWS has ${Object.keys(PROP_ROWS).length} keys, expected 10`);
  assert.deepEqual(sorted(Object.keys(PROP_ROWS)), sorted([...OVERLAY_KEYS, ...PROP_KEYS]), 'TER-01: PROP_ROWS keys do not equal the 10 overlay+prop tile names');
  assert.deepEqual(sorted(Object.keys(PROP_PALS)), sorted([...OVERLAY_KEYS, ...PROP_KEYS]), 'TER-01: PROP_PALS keys do not equal the 10 overlay+prop tile names');
  assert.deepEqual(PROP_PALS, GOLDEN_PROP_PALS, 'TER-01: PROP_PALS differs from the contract table');
  for (const key of [...OVERLAY_KEYS, ...PROP_KEYS]) {
    const rows = PROP_ROWS[key];
    assert.ok(Array.isArray(rows) && rows.length === 16, `TER-01: PROP_ROWS.${key} has ${rows && rows.length} rows, expected 16`);
    for (const [ri, row] of rows.entries()) {
      assert.equal(typeof row, 'string', `TER-01: PROP_ROWS.${key}[${ri}] is not a string`);
      assert.equal(row.length, 16, `TER-01: PROP_ROWS.${key}[${ri}] length ${row.length}, expected 16`);
      assert.match(row, /^[.A-Za-z]{16}$/, `TER-01: PROP_ROWS.${key}[${ri}]=${JSON.stringify(row)} contains an unexpected character`);
    }
    const pals = PROP_PALS[key];
    assert.ok(Array.isArray(pals) && pals.length >= 1, `TER-01: PROP_PALS.${key} is not a non-empty array of variant palettes`);
    assert.equal(pals.length, TILE_SPECS[key].variants, `TER-01: PROP_PALS.${key} has ${pals.length} variant palettes, expected ${TILE_SPECS[key].variants}`);
    for (const [vi, pal] of pals.entries()) {
      for (const [sym, value] of Object.entries(pal)) {
        assert.equal(sym.length, 1, `TER-01: PROP_PALS.${key}[${vi}] has multi-char symbol key ${JSON.stringify(sym)}`);
        assert.ok(/^#[0-9a-f]{6}$/i.test(value) || /^rgba\(\d+,\d+,\d+,[0-9.]+\)$/.test(value), `TER-01: PROP_PALS.${key}[${vi}].${sym}=${JSON.stringify(value)} is not #rrggbb or rgba()`);
      }
      const used = new Set(rows.join('').replace(/\./g, ''));
      for (const sym of used) assert.ok(Object.hasOwn(pal, sym), `TER-01: PROP_ROWS.${key} uses symbol ${JSON.stringify(sym)} missing from PROP_PALS.${key}[${vi}]`);
    }
  }

  // TALL / FLOWER have no ink or contact-shadow glyphs at all (no 'o', no 'c' in rows or palettes)
  for (const key of OVERLAY_KEYS) {
    const chars = new Set(PROP_ROWS[key].join(''));
    assert.equal(chars.has('o'), false, `TER-01: ${key} rows contain ink glyph 'o'`);
    assert.equal(chars.has('c'), false, `TER-01: ${key} rows contain shadow glyph 'c'`);
    for (const pal of PROP_PALS[key]) {
      assert.equal('o' in pal, false, `TER-01: ${key} palette defines ink symbol 'o'`);
      assert.equal('c' in pal, false, `TER-01: ${key} palette defines shadow symbol 'c'`);
    }
  }
  assert.equal('o' in PROP_PALS.TALL[0], false, 'TER-01: TALL palette has o');
  assert.deepEqual(Object.keys(PROP_PALS.TALL[0]).sort(), ['G', 'L', 'd'], 'TER-01: TALL palette symbols');

  // pure helper contracts (parseRows / coordHash / chunkKey / tileEntry)
  const CODE = ch => ch.charCodeAt(0);
  const tallProp = parseRows(PROP_ROWS.TALL, PROP_PALS.TALL[0]);
  assert.ok(tallProp.rgb instanceof Uint32Array && tallProp.rgb.length === 256, 'TER-01: parseRows rgb is not a Uint32Array(256)');
  assert.ok(tallProp.alpha instanceof Float32Array && tallProp.alpha.length === 256, 'TER-01: parseRows alpha is not a Float32Array(256)');
  assert.ok(tallProp.role instanceof Uint8Array && tallProp.role.length === 256, 'TER-01: parseRows role is not a Uint8Array(256)');
  assert.equal(tallProp.role[CODE('.')], ROLE.EMPTY, 'TER-01: parseRows prop layer "." role should be EMPTY');
  assert.equal(tallProp.alpha[CODE('.')], 0, 'TER-01: parseRows prop layer "." alpha should be 0');
  assert.equal(tallProp.rgb[CODE('.')], 0, 'TER-01: parseRows prop layer "." rgb should be 0');
  assert.equal(tallProp.role[CODE('G')], ROLE.OTHER, 'TER-01: parseRows prop layer "G" role should be OTHER');
  assert.equal(tallProp.alpha[CODE('G')], 1, 'TER-01: parseRows prop layer "G" alpha should be 1');
  assert.equal(tallProp.rgb[CODE('G')], 0x7cab77, 'TER-01: parseRows prop layer "G" rgb should be 0x7cab77');

  const grassPal = { s: TERRAIN_PALETTES.GRASS.shade, l: TERRAIN_PALETTES.GRASS.light, a: TERRAIN_PALETTES.GRASS.a1, b: TERRAIN_PALETTES.GRASS.a2 };
  const grassRows = parseRows(GROUND_ROWS.GRASS[0], grassPal, TERRAIN_PALETTES.GRASS.base);
  assert.equal(grassRows.role[CODE('.')], ROLE.BASE, 'TER-01: parseRows ground layer "." role should be BASE');
  assert.equal(grassRows.alpha[CODE('.')], 1, 'TER-01: parseRows ground layer "." alpha should be 1');
  assert.equal(grassRows.rgb[CODE('.')], hexToInt(TERRAIN_PALETTES.GRASS.base), 'TER-01: parseRows ground layer "." rgb should be the base hex');
  assert.equal(grassRows.role[CODE('s')], ROLE.SHADE, 'TER-01: parseRows ground layer "s" role should be SHADE');
  assert.equal(grassRows.role[CODE('l')], ROLE.LIGHT, 'TER-01: parseRows ground layer "l" role should be LIGHT');
  assert.equal(grassRows.role[CODE('a')], ROLE.ACCENT1, 'TER-01: parseRows ground layer "a" role should be ACCENT1');
  assert.equal(grassRows.role[CODE('b')], ROLE.ACCENT2, 'TER-01: parseRows ground layer "b" role should be ACCENT2');

  const treeProp = parseRows(PROP_ROWS.TREE, PROP_PALS.TREE[0]);
  assert.equal(treeProp.role[CODE('o')], ROLE.INK, 'TER-01: parseRows "o" role should be INK');
  assert.equal(treeProp.rgb[CODE('o')], 0x2b2338, `TER-01: parseRows "o" rgb should be master ink 0x2b2338`);
  assert.equal(treeProp.alpha[CODE('o')], 1, 'TER-01: parseRows "o" alpha should be 1');
  assert.equal(treeProp.role[CODE('c')], ROLE.SHADOW, 'TER-01: parseRows "c" role should be SHADOW');
  assert.ok(Math.abs(treeProp.alpha[CODE('c')] - 0.3) < 1e-6, `TER-01: parseRows "c" alpha=${treeProp.alpha[CODE('c')]}, expected 0.30 (Float32Array tolerance 1e-6)`);
  assert.equal(treeProp.rgb[CODE('c')], 0x181028, 'TER-01: parseRows rgba(24,16,40,0.30) rgb should be 0x181028');
  const badRows = [...PROP_ROWS.TALL];
  badRows[0] = 'Z' + badRows[0].slice(1);
  assert.throws(() => parseRows(badRows, PROP_PALS.TALL[0]), undefined, 'TER-01: parseRows must throw on a non-dot symbol absent from pal');

  assert.equal(coordHash(0, 0), 0, 'TER-01: coordHash(0,0) should be 0');
  assert.equal(coordHash(3, 5), 149986828, `TER-01: coordHash(3,5)=${coordHash(3, 5)}, expected 149986828`);
  assert.equal(coordHash(920, 3000), 1375955312, `TER-01: coordHash(920,3000)=${coordHash(920, 3000)}, expected 1375955312`);
  assert.equal(coordHash(57, 187), 759192720, `TER-01: coordHash(57,187)=${coordHash(57, 187)}, expected 759192720`);
  assert.equal(chunkKey(7, 57, 187), '7:1:57,187', `TER-01: chunkKey(7,57,187)=${chunkKey(7, 57, 187)}, expected 7:1:57,187`);
  assert.deepEqual(tileEntry(T.WATER, ['a', 'b']), { frames: ['a', 'b'], fps: 0, edge: EDGE.WATER, under: null }, 'TER-01: tileEntry(WATER) shape');
  assert.deepEqual(tileEntry(T.HOUSE), { frames: [], fps: 0, edge: EDGE.NONE, under: T.PAVE }, 'TER-01: tileEntry(HOUSE) shape');
  assert.deepEqual(tileEntry(T.TREE), { frames: [], fps: 0, edge: EDGE.NONE, under: 'biome' }, 'TER-01: tileEntry(TREE) shape');

  // source hygiene: banned ink literals, #rrggbbaa, no top-level document.createElement, no DPR canvas sizing
  const paletteSrc = fs.readFileSync(path.join(ROOT, 'public/js/terrain-palette.js'), 'utf8');
  const tilesSrc = fs.readFileSync(path.join(ROOT, 'public/js/terrain-tiles.js'), 'utf8');
  const BANNED_INK = /#1b1626|#1b1630|#202020|#383838/i;
  for (const [name, src] of [
    ['terrain-palette.js', paletteSrc],
    ['terrain-tiles.js', tilesSrc],
  ]) {
    const hit = BANNED_INK.exec(src);
    assert.equal(hit, null, `TER-01: ${name} contains a banned ink literal ${hit && hit[0]}`);
    assert.equal(/#[0-9a-fA-F]{8}(?![0-9a-fA-F])/.test(src), false, `TER-01: ${name} contains an 8-digit #rrggbbaa literal`);
    assert.equal(/\.(?:width|height)\s*=\s*[^;\n]*(?:this\.dpr|devicePixelRatio)/.test(src), false, `TER-01: ${name} sizes a canvas from this.dpr/devicePixelRatio`);
    // top-level DOM creation only: a column-0 declaration is a module-level statement; indented
    // document.createElement calls inside paintGrid/buildTiles/bakeChunkCanvas are the contract's lazy pattern.
    assert.equal(/^(?:const|let|var)\s+\w+\s*=\s*document\.createElement/m.test(src), false, `TER-01: ${name} calls document.createElement in a top-level statement`);
  }
  assert.equal(/\b(?:document|window)\s*[.[]/.test(paletteSrc), false, 'TER-01: terrain-palette.js references document/window');
  assert.equal(/createElement/.test(paletteSrc), false, 'TER-01: terrain-palette.js mentions createElement');

  // clean Node import without DOM: fresh module instance re-executes top-level code with no document global
  assert.equal(typeof globalThis.document, 'undefined', 'TER-01: Node test environment unexpectedly defines document');
  const probe = `?node-import-probe=${Date.now()}`;
  const freshPalette = await import(new URL('../public/js/terrain-palette.js', import.meta.url).href + probe);
  const freshTiles = await import(new URL('../public/js/terrain-tiles.js', import.meta.url).href + probe);
  assert.equal(freshPalette.TERRAIN_VERSION, 1, 'TER-01: fresh Node import of terrain-palette.js failed to expose TERRAIN_VERSION');
  assert.equal(typeof freshTiles.bakeGrid, 'function', 'TER-01: fresh Node import of terrain-tiles.js failed to expose bakeGrid');
  assert.equal(freshTiles.TILE_SPECS.HOUSE.under, T.PAVE, 'TER-01: fresh import TILE_SPECS.HOUSE.under mismatch');
  assert.equal(typeof bakeGrid, 'function', 'TER-01: bakeGrid export');
});

// ---------------------------------------------------------------------------------------------
// [TER-02] contrast/chroma against master ink #2b2338
// ---------------------------------------------------------------------------------------------
test('[TER-02] contrast and chroma against master ink #2b2338', () => {
  const pal = PAL.TERRAIN_PALETTES;
  const ink = PAL.TERRAIN_ROLES.ink;
  assert.equal(ink, '#2b2338', `TER-02: master ink is ${ink}, expected #2b2338`);
  const OLD_INK = '#1b1626';

  // 14 prop-bearing grounds (everything except WATER and LAVA): CR(base, master ink) >= 3.5
  const propBearing = Object.keys(pal).filter(k => k !== 'WATER' && k !== 'LAVA');
  assert.equal(propBearing.length, 14, `TER-02: ${propBearing.length} prop-bearing grounds, expected 14`);
  const crs = {};
  for (const k of propBearing) {
    const cr = contrastRatio(pal[k].base, ink);
    crs[k] = cr;
    assert.ok(cr >= 3.5, `TER-02: ${k} ink ${ink} on base ${pal[k].base} contrast ${cr.toFixed(2)}:1 < 3.5 (prop-bearing ground floor)`);
  }
  // tightest two are CAVE 3.97 and ASH 4.05
  const ranked = Object.entries(crs).sort((a, b) => a[1] - b[1]);
  assert.equal(ranked[0][0], 'CAVE', `TER-02: tightest prop-bearing ground is ${ranked[0][0]} (${ranked[0][1].toFixed(2)}), expected CAVE`);
  assert.equal(ranked[1][0], 'ASH', `TER-02: second tightest prop-bearing ground is ${ranked[1][0]} (${ranked[1][1].toFixed(2)}), expected ASH`);
  assert.equal(crs.CAVE.toFixed(2), '3.97', `TER-02: CAVE CR ${crs.CAVE.toFixed(2)}, expected 3.97`);
  assert.equal(crs.ASH.toFixed(2), '4.05', `TER-02: ASH CR ${crs.ASH.toFixed(2)}, expected 4.05`);

  // WATER / LAVA exemption: design-reference values vs the retired ink #1b1626 ...
  assert.equal(
    contrastRatio(pal.WATER.base, OLD_INK).toFixed(2),
    '3.93',
    `TER-02: WATER vs old ink ${OLD_INK} is ${contrastRatio(pal.WATER.base, OLD_INK).toFixed(2)}, expected design-reference 3.93`,
  );
  assert.equal(contrastRatio(pal.LAVA.base, OLD_INK).toFixed(2), '3.13', `TER-02: LAVA vs old ink ${OLD_INK} is ${contrastRatio(pal.LAVA.base, OLD_INK).toFixed(2)}, expected design-reference 3.13`);
  assert.ok(contrastRatio(pal.WATER.base, OLD_INK) >= 3.0, 'TER-02: WATER hazard floor vs old ink >= 3.0');
  assert.ok(contrastRatio(pal.LAVA.base, OLD_INK) >= 3.0, 'TER-02: LAVA hazard floor vs old ink >= 3.0');
  // ... and the true master-ink values. WATER stays >= 3.0; LAVA is a documented exemption at >= 2.6:
  // the §4.2 palette is frozen for V1 and the master ink is #2b2338, and LAVA carries no ink contour
  // and no inked prop (it is a walkable hazard, never prop-bearing), so its prop-ink floor does not apply.
  const waterCr = contrastRatio(pal.WATER.base, ink);
  const lavaCr = contrastRatio(pal.LAVA.base, ink);
  assert.equal(waterCr.toFixed(2), '3.34', `TER-02: WATER vs master ink ${ink} is ${waterCr.toFixed(2)}, expected 3.34`);
  assert.ok(waterCr >= 3.0, `TER-02: WATER ${pal.WATER.base} vs master ink ${ink} contrast ${waterCr.toFixed(2)} < 3.0`);
  assert.equal(lavaCr.toFixed(2), '2.66', `TER-02: LAVA vs master ink ${ink} is ${lavaCr.toFixed(2)}, expected 2.66`);
  assert.ok(lavaCr >= 2.6, `TER-02: LAVA ${pal.LAVA.base} vs master ink ${ink} contrast ${lavaCr.toFixed(2)} < 2.6 (documented exemption floor: frozen palette + master ink, LAVA has no ink contour)`);

  // golden master-ink CR rows for all 16 bases (independently computed with contrastRatio)
  const GOLDEN_CR = {
    GRASS: '7.16',
    HILL: '7.15',
    PATH: '7.01',
    SAND: '9.87',
    PAVE: '7.78',
    SNOW: '12.71',
    ICE: '9.66',
    ASH: '4.05',
    CAVE: '3.97',
    SWAMP: '4.99',
    MUD: '4.95',
    DEADGRASS: '5.08',
    LAVA: '2.66',
    WATER: '3.34',
    SHALLOW: '5.13',
    BUILD: '6.11',
  };
  assert.deepEqual(sorted(Object.keys(GOLDEN_CR)), sorted(Object.keys(pal)), 'TER-02: golden CR table keys != TERRAIN_PALETTES keys');
  for (const [k, expected] of Object.entries(GOLDEN_CR)) {
    const got = contrastRatio(pal[k].base, ink).toFixed(2);
    assert.equal(got, expected, `TER-02: golden CR ${k} base ${pal[k].base} vs ${ink}: got ${got}, expected ${expected}`);
  }

  // golden HSV anchors (base, rounded 2 dp)
  const GOLDEN_HSV = {
    GRASS: { s: 0.3, v: 0.74 },
    SAND: { s: 0.21, v: 0.88 },
    WATER: { s: 0.41, v: 0.55 },
    PATH: { s: 0.29, v: 0.78 },
    CAVE: { s: 0.19, v: 0.56 },
    SNOW: { s: 0.03, v: 0.94 },
  };
  for (const [k, exp] of Object.entries(GOLDEN_HSV)) {
    const hsv = rgbToHsv(...parseHex(pal[k].base));
    assert.equal(+hsv.s.toFixed(2), exp.s, `TER-02: HSV anchor ${k} ${pal[k].base} S=${hsv.s.toFixed(3)} -> ${(+hsv.s.toFixed(2)).toFixed(2)}, expected ${exp.s}`);
    assert.equal(+hsv.v.toFixed(2), exp.v, `TER-02: HSV anchor ${k} ${pal[k].base} V=${hsv.v.toFixed(3)} -> ${(+hsv.v.toFixed(2)).toFixed(2)}, expected ${exp.v}`);
  }

  // all 80 ground hexes: HSL S <= 0.45; channel spread <= 60 (LAVA.base = 100); V(base|shade) in [0.30, 0.94]; no high chroma
  const FIELDS = ['base', 'shade', 'light', 'a1', 'a2'];
  let hexCount = 0;
  for (const [k, entry] of Object.entries(pal)) {
    for (const field of FIELDS) {
      const hex = entry[field];
      assert.match(hex, /^#[0-9a-f]{6}$/, `TER-02: ${k}.${field}=${hex} is not a lowercase #rrggbb`);
      const rgb = parseHex(hex);
      hexCount++;
      const hsl = rgbToHsl(...rgb);
      assert.ok(hsl.s <= 0.45 + 1e-9, `TER-02: ${k}.${field} ${hex} HSL S=${hsl.s.toFixed(3)} > 0.45`);
      const spread = Math.max(...rgb) - Math.min(...rgb);
      if (k === 'LAVA' && field === 'base') assert.equal(spread, 100, `TER-02: LAVA.base ${hex} channel spread ${spread}, expected the documented 100`);
      else assert.ok(spread <= 60, `TER-02: ${k}.${field} ${hex} channel spread ${spread} > 60`);
      const hsv = rgbToHsv(...rgb);
      assert.equal(hsv.s >= 0.7 && hsv.v >= 0.55, false, `TER-02: ${k}.${field} ${hex} is high-chroma (HSV S=${hsv.s.toFixed(2)} V=${hsv.v.toFixed(2)} >= 0.70/0.55)`);
      if (field === 'base' || field === 'shade') {
        const rv = +hsv.v.toFixed(2);
        assert.ok(rv >= 0.3 && rv <= 0.94, `TER-02: ${k}.${field} ${hex} HSV V=${hsv.v.toFixed(3)} (${rv.toFixed(2)}) outside [0.30, 0.94]`);
      }
    }
  }
  assert.equal(hexCount, 80, `TER-02: checked ${hexCount} ground hexes, expected 80 (16 x 5)`);

  // reserved TYPE_COLORS hues unchanged (saturation is not muted to pass the ground check)
  assert.equal(TYPE_COLORS.fire, '#f08030', `TER-02: TYPE_COLORS.fire=${TYPE_COLORS.fire}`);
  assert.equal(TYPE_COLORS.water, '#6890f0', `TER-02: TYPE_COLORS.water=${TYPE_COLORS.water}`);
  assert.equal(TYPE_COLORS.electric, '#f8d030', `TER-02: TYPE_COLORS.electric=${TYPE_COLORS.electric}`);
  assert.equal(TYPE_COLORS.grass, '#78c850', `TER-02: TYPE_COLORS.grass=${TYPE_COLORS.grass}`);
  assert.equal(TYPE_COLORS.psychic, '#f85888', `TER-02: TYPE_COLORS.psychic=${TYPE_COLORS.psychic}`);
  assert.equal(TYPE_COLORS.dragon, '#7038f8', `TER-02: TYPE_COLORS.dragon=${TYPE_COLORS.dragon}`);
});

// ---------------------------------------------------------------------------------------------
// [TER-03] pixel invariants via bakeGrid
// ---------------------------------------------------------------------------------------------
test('[TER-03] pixel invariants via bakeGrid', () => {
  const { ROLE, TILE_SPECS } = TILE;
  const { bakeGrid } = TILE;
  const { BASE_OF_BIOME, TERRAIN_ROLES } = PAL;
  const isDetail = r => r === ROLE.SHADE || r === ROLE.LIGHT || r === ROLE.ACCENT1 || r === ROLE.ACCENT2;
  const SLAB = new Set(['PAVE', 'BUILD']);
  const INK_RGB = hexToInt(TERRAIN_ROLES.ink);
  const idx = (x, y) => y * 16 + x;

  const longestRun = flags => {
    let best = 0,
      run = 0;
    for (const f of flags) {
      run = f ? run + 1 : 0;
      if (run > best) best = run;
    }
    return best;
  };
  const largestBaseSquare = roles => {
    let best = 0;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        let size = 0;
        grow: for (let s = 1; x + s <= 16 && y + s <= 16; s++) {
          for (let yy = y; yy < y + s; yy++) for (let xx = x; xx < x + s; xx++) if (roles[idx(xx, yy)] !== ROLE.BASE) break grow;
          size = s;
        }
        if (size > best) best = size;
      }
    }
    return best;
  };

  // shape of the bakeGrid result
  const probe = bakeGrid(T.GRASS, 0);
  assert.equal(probe.w, 16, `TER-03: bakeGrid w=${probe.w}, expected 16`);
  assert.equal(probe.h, 16, `TER-03: bakeGrid h=${probe.h}, expected 16`);
  assert.ok(probe.rgb instanceof Uint32Array && probe.rgb.length === 256, 'TER-03: bakeGrid rgb is not a Uint32Array(256)');
  assert.ok(probe.role instanceof Uint8Array && probe.role.length === 256, 'TER-03: bakeGrid role is not a Uint8Array(256)');
  assert.ok(probe.topRole instanceof Uint8Array && probe.topRole.length === 256, 'TER-03: bakeGrid topRole is not a Uint8Array(256)');

  // --- grounds ---
  for (const key of GROUND_KEYS) {
    const spec = TILE_SPECS[key];
    for (let v = 0; v < spec.variants; v++) {
      const g = bakeGrid(T[key], v);
      const tag = `${key}[${v}]`;
      let empty = 0;
      let detail = 0;
      for (let i = 0; i < 256; i++) {
        if (g.role[i] === ROLE.EMPTY || g.rgb[i] === 0) empty++;
        if (isDetail(g.role[i])) detail++;
        assert.ok(g.role[i] === ROLE.BASE || isDetail(g.role[i]), `TER-03: ${tag} pixel (${i % 16},${(i / 16) | 0}) role ${g.role[i]} is not BASE/detail (grounds never carry ink/shadow/other)`);
      }
      assert.equal(empty, 0, `TER-03: ${tag} has ${empty}/256 transparent/EMPTY pixels; opaque ground required`);
      const colours = uniqueRgb(g.rgb);
      assert.ok(colours <= 4, `TER-03: ${tag} uses ${colours} distinct colours > 4`);
      assert.ok(detail > 0, `TER-03: ${tag} has no detail pixels`);
      if (!SLAB.has(key)) {
        const frac = detail / 256;
        assert.ok(frac >= 0.05 && frac <= 0.2, `TER-03: ${tag} detail fraction ${(frac * 100).toFixed(2)}% (${detail}/256) outside 5-20%`);
      }
      // D3: detail on all 8 edge lines
      const rowHas = [];
      for (let y = 0; y < 16; y++) {
        let has = false;
        for (let x = 0; x < 16; x++) if (isDetail(g.role[idx(x, y)])) has = true;
        rowHas.push(has);
      }
      const colHas = [];
      for (let x = 0; x < 16; x++) {
        let has = false;
        for (let y = 0; y < 16; y++) if (isDetail(g.role[idx(x, y)])) has = true;
        colHas.push(has);
      }
      for (const r of [0, 1, 14, 15]) assert.equal(rowHas[r], true, `TER-03: ${tag} D3 edge line row ${r} carries no detail pixel`);
      for (const c of [0, 1, 14, 15]) assert.equal(colHas[c], true, `TER-03: ${tag} D3 edge line col ${c} carries no detail pixel`);
      const maxEmptyRows = longestRun(rowHas.map(h => !h));
      const maxEmptyCols = longestRun(colHas.map(h => !h));
      assert.ok(maxEmptyRows <= 1, `TER-03: ${tag} has a run of ${maxEmptyRows} consecutive empty rows (> 1)`);
      assert.ok(maxEmptyCols <= 1, `TER-03: ${tag} has a run of ${maxEmptyCols} consecutive empty cols (> 1)`);
      const maxSq = largestBaseSquare(g.role);
      assert.ok(maxSq <= 5, `TER-03: ${tag} largest all-base square is ${maxSq}x${maxSq} > 5`);
    }
  }

  // --- props (8 SOLID prop tiles) ---
  for (const key of PROP_KEYS) {
    const spec = TILE_SPECS[key];
    assert.equal(spec.under, key === 'HOUSE' ? T.PAVE : 'biome', `TER-03: ${key}.under=${JSON.stringify(spec.under)}`);
    for (let v = 0; v < spec.variants; v++) {
      const g = bakeGrid(T[key], v, B.ROUTE);
      const tag = `${key}[${v}]`;
      const paint = new Set();
      let minX = 99,
        maxX = -1,
        minY = 99,
        maxY = -1,
        shadow = 0,
        ink = 0;
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const i = idx(x, y);
          const r = g.topRole[i];
          if (r === ROLE.SHADOW) shadow++;
          if (r === ROLE.INK || r === ROLE.OTHER) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
          if (r === ROLE.INK) ink++;
          if (r === ROLE.OTHER) paint.add(g.rgb[i]);
        }
      }
      assert.ok(ink > 0, `TER-03: ${tag} has no INK pixels`);
      assert.ok(paint.size > 0 && paint.size <= 6, `TER-03: ${tag} uses ${paint.size} OTHER paint colours, expected 1..6`);
      assert.ok(shadow > 0, `TER-03: ${tag} has no SHADOW (contact shadow) pixels`);
      assert.ok(minX <= maxX && minY <= maxY, `TER-03: ${tag} has an empty INK|OTHER mask`);
      const inkOn = (x, y) => g.topRole[idx(x, y)] === ROLE.INK;
      let topInk = false,
        botInk = false,
        leftInk = false,
        rightInk = false;
      for (let x = 0; x < 16; x++) {
        if (inkOn(x, minY)) topInk = true;
        if (inkOn(x, maxY)) botInk = true;
      }
      for (let y = 0; y < 16; y++) {
        if (inkOn(minX, y)) leftInk = true;
        if (inkOn(maxX, y)) rightInk = true;
      }
      assert.ok(topInk, `TER-03: ${tag} missing INK on min row ${minY} of the prop mask`);
      assert.ok(botInk, `TER-03: ${tag} missing INK on max row ${maxY} of the prop mask`);
      assert.ok(leftInk, `TER-03: ${tag} missing INK on min col ${minX} of the prop mask`);
      assert.ok(rightInk, `TER-03: ${tag} missing INK on max col ${maxX} of the prop mask`);
      // composite is fully opaque over its underlay
      let compEmpty = 0;
      for (let i = 0; i < 256; i++) if (g.role[i] === ROLE.EMPTY) compEmpty++;
      assert.equal(compEmpty, 0, `TER-03: ${tag} composite has ${compEmpty} EMPTY pixels; underlay must fill the tile`);
    }
  }

  // --- underlay semantics and shadow blending ---
  const blendChannel = (dst, src) => Math.round(src * 0.3 + dst * 0.7);
  const checkUnder = (key, v, underRgb, biome, underLabel) => {
    const g = bakeGrid(T[key], v, biome);
    let outside = 0,
      shadowPx = 0;
    for (let i = 0; i < 256; i++) {
      const top = g.topRole[i];
      if (top === ROLE.EMPTY) {
        outside++;
        assert.equal(
          g.rgb[i],
          underRgb[i],
          `TER-03: ${key}[${v}] over ${underLabel}: transparent pixel (${i % 16},${(i / 16) | 0}) rgb 0x${g.rgb[i].toString(16)} != underlay 0x${underRgb[i].toString(16)}`,
        );
        assert.notEqual(g.role[i], ROLE.EMPTY, `TER-03: ${key}[${v}] over ${underLabel}: composite role EMPTY at transparent pixel (${i % 16},${(i / 16) | 0})`);
      } else if (top === ROLE.SHADOW) {
        shadowPx++;
        const dst = underRgb[i];
        const er = blendChannel((dst >> 16) & 255, 24);
        const eg = blendChannel((dst >> 8) & 255, 16);
        const eb = blendChannel(dst & 255, 40);
        const got = [(g.rgb[i] >> 16) & 255, (g.rgb[i] >> 8) & 255, g.rgb[i] & 255];
        assert.ok(
          Math.abs(got[0] - er) <= 1 && Math.abs(got[1] - eg) <= 1 && Math.abs(got[2] - eb) <= 1,
          `TER-03: ${key}[${v}] over ${underLabel}: shadow pixel (${i % 16},${(i / 16) | 0}) rgb ${got.join(',')} != round(src*0.30+dst*0.70) ${[er, eg, eb].join(',')}`,
        );
        assert.equal(g.role[i], ROLE.SHADOW, `TER-03: ${key}[${v}] shadow pixel composite role ${g.role[i]} should be SHADOW`);
      }
    }
    assert.ok(outside > 0, `TER-03: ${key}[${v}] has no transparent background pixels`);
    assert.ok(shadowPx > 0, `TER-03: ${key}[${v}] has no SHADOW pixels`);
    return { g, outside };
  };

  // ROCK over biome VOLCANO -> ASH underlay; over biome SNOW -> SNOW underlay; they differ
  assert.equal(BASE_OF_BIOME[B.VOLCANO], T.ASH, 'TER-03: BASE_OF_BIOME[B.VOLCANO] must be T.ASH');
  assert.equal(BASE_OF_BIOME[B.SNOW], T.SNOW, 'TER-03: BASE_OF_BIOME[B.SNOW] must be T.SNOW');
  const ash0 = bakeGrid(T.ASH, 0);
  const snow0 = bakeGrid(T.SNOW, 0);
  const rockAsh = checkUnder('ROCK', 0, ash0.rgb, B.VOLCANO, 'biome VOLCANO (ASH)').g;
  const rockSnow = checkUnder('ROCK', 0, snow0.rgb, B.SNOW, 'biome SNOW').g;
  let rockDiff = 0;
  for (let i = 0; i < 256; i++) if (rockAsh.rgb[i] !== rockSnow.rgb[i]) rockDiff++;
  assert.ok(rockDiff > 0, 'TER-03: ROCK composite is identical over ASH and SNOW underlays (biome underlay ignored)');

  // every prop over two more biomes: ROCK already covered ASH/SNOW; check all under-biome props over ROUTE, SNOW, BEACH
  for (const key of UNDER_BIOME_KEYS) {
    const spec = TILE_SPECS[key];
    for (const biome of [B.ROUTE, B.SNOW, B.BEACH]) {
      const baseKey = Object.keys(T).find(k => T[k] === BASE_OF_BIOME[biome]);
      const under = bakeGrid(BASE_OF_BIOME[biome], 0);
      for (let v = 0; v < spec.variants; v++) {
        const g = bakeGrid(T[key], v, biome);
        for (let i = 0; i < 256; i++) {
          if (g.topRole[i] === ROLE.EMPTY) assert.equal(g.rgb[i], under.rgb[i], `TER-03: ${key}[${v}] over biome ${baseKey}: transparent pixel rgb != ${baseKey}[0]`);
          assert.notEqual(g.role[i], ROLE.EMPTY, `TER-03: ${key}[${v}] over biome ${baseKey}: composite EMPTY pixel at (${i % 16},${(i / 16) | 0})`);
        }
      }
    }
  }

  // HOUSE over PAVE underlay for all 4 roof variants
  const pave0 = bakeGrid(T.PAVE, 0);
  for (const v of [0, 1, 2, 3]) {
    const { g, outside } = checkUnder('HOUSE', v, pave0.rgb, B.ROUTE, 'PAVE underlay');
    assert.ok(outside >= 16, `TER-03: HOUSE[${v}] has only ${outside} pixels outside the prop over PAVE`);
    for (let i = 0; i < 256; i++) assert.notEqual(g.role[i], ROLE.EMPTY, `TER-03: HOUSE[${v}] composite EMPTY at (${i % 16},${(i / 16) | 0})`);
  }

  // TALL / FLOWER over GRASS: no INK role, no ink RGB, transparent (EMPTY) top pixels, GRASS underlay shows through
  const grass0 = bakeGrid(T.GRASS, 0);
  for (const key of ['TALL', 'FLOWER']) {
    const spec = TILE_SPECS[key];
    for (let v = 0; v < spec.variants; v++) {
      const g = bakeGrid(T[key], v, B.ROUTE);
      const tag = `${key}[${v}] over GRASS`;
      let emptyTop = 0;
      for (let i = 0; i < 256; i++) {
        assert.notEqual(g.topRole[i], ROLE.INK, `TER-03: ${tag} has INK role at (${i % 16},${(i / 16) | 0})`);
        assert.notEqual(g.role[i], ROLE.INK, `TER-03: ${tag} composite has INK role at (${i % 16},${(i / 16) | 0})`);
        assert.notEqual(g.rgb[i], INK_RGB, `TER-03: ${tag} composite rgb equals ink 0x2b2338 at (${i % 16},${(i / 16) | 0})`);
        assert.notEqual(g.role[i], ROLE.EMPTY, `TER-03: ${tag} composite EMPTY at (${i % 16},${(i / 16) | 0})`);
        if (g.topRole[i] === ROLE.EMPTY) {
          emptyTop++;
          assert.equal(g.rgb[i], grass0.rgb[i], `TER-03: ${tag} transparent pixel (${i % 16},${(i / 16) | 0}) does not show the GRASS underlay`);
        }
      }
      assert.ok(emptyTop > 0, `TER-03: ${tag} topRole has no EMPTY pixel (must be a transparent-background layer)`);
    }
  }

  // determinism: byte-identical rebuilds and fresh arrays, plus variant wrap modulo spec.variants
  for (const key of Object.keys(T)) {
    const spec = TILE_SPECS[key];
    for (let v = 0; v < spec.variants; v++) {
      const biome = spec.under === 'biome' ? B.SNOW : 0;
      const a = bakeGrid(T[key], v, biome);
      const b = bakeGrid(T[key], v, biome);
      assert.notEqual(a.rgb, b.rgb, `TER-03: ${key}[${v}] bakeGrid returns a shared rgb array reference`);
      assert.deepEqual(a.rgb, b.rgb, `TER-03: ${key}[${v}] bakeGrid rgb not deterministic across rebuilds`);
      assert.deepEqual(a.role, b.role, `TER-03: ${key}[${v}] bakeGrid role not deterministic across rebuilds`);
      assert.deepEqual(a.topRole, b.topRole, `TER-03: ${key}[${v}] bakeGrid topRole not deterministic across rebuilds`);
    }
    const wrap = bakeGrid(T[key], spec.variants, 0);
    const first = bakeGrid(T[key], 0, 0);
    assert.deepEqual(wrap.rgb, first.rgb, `TER-03: ${key} variant ${spec.variants} does not wrap to variant 0`);
  }
});

// ---------------------------------------------------------------------------------------------
// [TER-04] edgeRects / rimSegments on synthetic 8x8 maps
// ---------------------------------------------------------------------------------------------
test('[TER-04] edgeRects and rimSegments on synthetic 8x8 maps', () => {
  const { rimSegments, edgeRects } = TILE;
  const { EDGE, EDGE_COLORS } = PAL;
  assert.deepEqual(EDGE, GOLDEN_EDGE, 'TER-04: EDGE table');
  assert.deepEqual(EDGE_COLORS, GOLDEN_EDGE_COLORS, 'TER-04: EDGE_COLORS table');

  const grid8 = fn => {
    const out = [];
    for (let y = 0; y < 8; y++) {
      const row = [];
      for (let x = 0; x < 8; x++) row.push(fn(x, y));
      out.push(row);
    }
    return out;
  };
  // Out-of-bounds neighbour is treated as the cell's own tile.
  const nbrs = (map, x, y) => {
    const t = map[y][x];
    const at = (xx, yy) => (xx < 0 || yy < 0 || xx >= 8 || yy >= 8 ? t : map[yy][xx]);
    return [t, at(x, y - 1), at(x + 1, y), at(x, y + 1), at(x - 1, y)];
  };
  const rimAt = (map, x, y) => rimSegments(...nbrs(map, x, y));
  const rectsAt = (map, x, y) => edgeRects(...nbrs(map, x, y));
  const nonEmptyRims = map => {
    const out = [];
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const segs = rimAt(map, x, y);
        if (segs.length) out.push({ x, y, segs });
      }
    return out;
  };
  const countSegments = map => nonEmptyRims(map).reduce((n, e) => n + e.segs.length, 0);
  const countRects = map => {
    let n = 0;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) n += rectsAt(map, x, y).length;
    return n;
  };
  const SIDE_RECT = { N: [0, 0, 32, 2], E: [30, 0, 2, 32], S: [0, 30, 32, 2], W: [0, 0, 2, 32] };

  // Map A: cols 0-3 WATER, cols 4-7 GRASS -> exactly 8 segments {side:'E', edge:WATER} on x=3
  const mapA = grid8((x, y) => (x < 4 ? T.WATER : T.GRASS));
  const expectedA = [];
  for (let y = 0; y < 8; y++) expectedA.push({ x: 3, y, segs: [{ side: 'E', edge: EDGE.WATER }] });
  assert.deepEqual(nonEmptyRims(mapA), expectedA, 'TER-04: Map A (cols 0-3 WATER / 4-7 GRASS) must emit exactly 8 E WATER segments on x=3 and nothing else');
  assert.equal(countSegments(mapA), 8, `TER-04: Map A segment count=${countSegments(mapA)}, expected 8`);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (x === 3) continue;
      assert.deepEqual(rimAt(mapA, x, y), [], `TER-04: Map A unexpected rim at (${x},${y})`);
    }
  }
  // edgeRects single side dumps
  assert.deepEqual(
    edgeRects(T.WATER, T.WATER, T.GRASS, T.WATER, T.WATER),
    [
      [26, 0, 6, 32, '#6f9fa6'],
      [30, 0, 2, 32, '#eef3e6'],
    ],
    'TER-04: edgeRects WATER E side = 6px shallow then 2px foam',
  );
  assert.deepEqual(
    edgeRects(T.WATER, T.GRASS, T.WATER, T.WATER, T.WATER),
    [
      [0, 0, 32, 6, '#6f9fa6'],
      [0, 0, 32, 2, '#eef3e6'],
    ],
    'TER-04: edgeRects WATER N side',
  );
  assert.deepEqual(
    edgeRects(T.WATER, T.WATER, T.WATER, T.GRASS, T.WATER),
    [
      [0, 26, 32, 6, '#6f9fa6'],
      [0, 30, 32, 2, '#eef3e6'],
    ],
    'TER-04: edgeRects WATER S side',
  );
  assert.deepEqual(
    edgeRects(T.WATER, T.WATER, T.WATER, T.WATER, T.GRASS),
    [
      [0, 0, 6, 32, '#6f9fa6'],
      [0, 0, 2, 32, '#eef3e6'],
    ],
    'TER-04: edgeRects WATER W side',
  );
  assert.deepEqual(edgeRects(T.WATER, T.WATER, T.WATER, T.WATER, T.WATER), [], 'TER-04: edgeRects WATER surrounded by WATER must be []');
  // WATER all 4 sides exposed -> 8 rects in N,E,S,W order, 6px shallow then 2px foam per side
  assert.deepEqual(
    edgeRects(T.WATER, T.GRASS, T.GRASS, T.GRASS, T.GRASS),
    [
      [0, 0, 32, 6, '#6f9fa6'],
      [0, 0, 32, 2, '#eef3e6'],
      [26, 0, 6, 32, '#6f9fa6'],
      [30, 0, 2, 32, '#eef3e6'],
      [0, 26, 32, 6, '#6f9fa6'],
      [0, 30, 32, 2, '#eef3e6'],
      [0, 0, 6, 32, '#6f9fa6'],
      [0, 0, 2, 32, '#eef3e6'],
    ],
    'TER-04: edgeRects WATER all 4 sides must be 8 rects in N,E,S,W order',
  );

  // Map B: 4x4 PATH block at x,y in [2,5] in 8x8 GRASS -> 16 PATH segments (N y=2, S y=5, W x=2, E x=5)
  const mapB = grid8((x, y) => (x >= 2 && x <= 5 && y >= 2 && y <= 5 ? T.PATH : T.GRASS));
  const expectedB = [];
  for (let y = 2; y <= 5; y++) {
    for (let x = 2; x <= 5; x++) {
      const segs = [];
      if (y === 2) segs.push({ side: 'N', edge: EDGE.PATH });
      if (x === 5) segs.push({ side: 'E', edge: EDGE.PATH });
      if (y === 5) segs.push({ side: 'S', edge: EDGE.PATH });
      if (x === 2) segs.push({ side: 'W', edge: EDGE.PATH });
      if (segs.length) expectedB.push({ x, y, segs });
    }
  }
  assert.deepEqual(nonEmptyRims(mapB), expectedB, 'TER-04: Map B (4x4 PATH block in GRASS) rim segments differ');
  assert.equal(countSegments(mapB), 16, `TER-04: Map B segment count=${countSegments(mapB)}, expected 16`);
  const countsB = { N: 0, E: 0, S: 0, W: 0 };
  for (const e of nonEmptyRims(mapB)) for (const s of e.segs) countsB[s.side]++;
  assert.deepEqual(countsB, { N: 4, E: 4, S: 4, W: 4 }, `TER-04: Map B side counts ${JSON.stringify(countsB)}, expected 4 each`);
  for (const [x, y] of [
    [3, 3],
    [4, 3],
    [3, 4],
    [4, 4],
  ])
    assert.deepEqual(rimAt(mapB, x, y), [], `TER-04: Map B interior PATH cell (${x},${y}) must have no rim`);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (x >= 2 && x <= 5 && y >= 2 && y <= 5) continue;
      assert.deepEqual(rimAt(mapB, x, y), [], `TER-04: Map B GRASS cell (${x},${y}) must have no rim`);
    }
  }
  // PATH single-side edgeRects geometry (N,E,S,W)
  assert.deepEqual(edgeRects(T.PATH, T.GRASS, T.PATH, T.PATH, T.PATH), [[0, 0, 32, 2, '#9a8166']], 'TER-04: edgeRects PATH N side');
  assert.deepEqual(edgeRects(T.PATH, T.PATH, T.GRASS, T.PATH, T.PATH), [[30, 0, 2, 32, '#9a8166']], 'TER-04: edgeRects PATH E side');
  assert.deepEqual(edgeRects(T.PATH, T.PATH, T.PATH, T.GRASS, T.PATH), [[0, 30, 32, 2, '#9a8166']], 'TER-04: edgeRects PATH S side');
  assert.deepEqual(edgeRects(T.PATH, T.PATH, T.PATH, T.PATH, T.GRASS), [[0, 0, 2, 32, '#9a8166']], 'TER-04: edgeRects PATH W side');
  assert.deepEqual(
    edgeRects(T.PATH, T.GRASS, T.GRASS, T.GRASS, T.GRASS),
    [
      [0, 0, 32, 2, '#9a8166'],
      [30, 0, 2, 32, '#9a8166'],
      [0, 30, 32, 2, '#9a8166'],
      [0, 0, 2, 32, '#9a8166'],
    ],
    'TER-04: edgeRects PATH all sides N,E,S,W order',
  );
  assert.deepEqual(edgeRects(T.PATH, T.PATH, T.PATH, T.PATH, T.PATH), [], 'TER-04: edgeRects PATH interior must be []');
  // PATH corner touching PAVE emits no rim on that side
  assert.deepEqual(rimSegments(T.PATH, T.PATH, T.PAVE, T.PATH, T.PATH), [], 'TER-04: PATH with E neighbour PAVE must emit no rim');
  assert.deepEqual(rimSegments(T.PATH, T.PAVE, T.PATH, T.PAVE, T.PAVE), [], 'TER-04: PATH surrounded by PATH/PAVE must emit no rim');
  assert.deepEqual(
    rimSegments(T.PATH, T.GRASS, T.PAVE, T.GRASS, T.GRASS),
    [
      { side: 'N', edge: EDGE.PATH },
      { side: 'S', edge: EDGE.PATH },
      { side: 'W', edge: EDGE.PATH },
    ],
    'TER-04: PATH corner touching PAVE keeps N/S/W rims only',
  );

  // Map C: uniform maps -> []
  for (const key of ['GRASS', 'WATER', 'PAVE', 'PATH']) {
    const mapC = grid8(() => T[key]);
    assert.deepEqual(nonEmptyRims(mapC), [], `TER-04: uniform ${key} map must emit no segments`);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) assert.deepEqual(rimAt(mapC, x, y), [], `TER-04: uniform ${key} map cell (${x},${y}) should be []`);
  }

  // PAVE: bordered by PATH/BUILD -> no rim; bordered by GRASS -> 16 PAVE segments
  const mapPaveInPath = grid8((x, y) => (x >= 2 && x <= 5 && y >= 2 && y <= 5 ? T.PAVE : T.PATH));
  assert.deepEqual(nonEmptyRims(mapPaveInPath), [], 'TER-04: PAVE block bordered by PATH must emit no rims (both PAVE and PATH stay silent)');
  const mapPaveInGrass = grid8((x, y) => (x >= 2 && x <= 5 && y >= 2 && y <= 5 ? T.PAVE : T.GRASS));
  const expectedPave = expectedB.map(e => ({ x: e.x, y: e.y, segs: e.segs.map(s => ({ side: s.side, edge: EDGE.PAVE })) }));
  assert.deepEqual(nonEmptyRims(mapPaveInGrass), expectedPave, 'TER-04: PAVE block bordered by GRASS rim segments differ (expected 16 PAVE segments)');
  assert.equal(countSegments(mapPaveInGrass), 16, `TER-04: PAVE-in-GRASS segment count=${countSegments(mapPaveInGrass)}, expected 16`);
  // PAVE edgeRects geometry + colour
  assert.deepEqual(edgeRects(T.PAVE, T.GRASS, T.PAVE, T.PAVE, T.PAVE), [[0, 0, 32, 2, '#8a8598']], 'TER-04: edgeRects PAVE N side');
  assert.deepEqual(edgeRects(T.PAVE, T.PAVE, T.GRASS, T.PAVE, T.PAVE), [[30, 0, 2, 32, '#8a8598']], 'TER-04: edgeRects PAVE E side');
  assert.deepEqual(edgeRects(T.PAVE, T.PAVE, T.PAVE, T.GRASS, T.PAVE), [[0, 30, 32, 2, '#8a8598']], 'TER-04: edgeRects PAVE S side');
  assert.deepEqual(edgeRects(T.PAVE, T.PAVE, T.PAVE, T.PAVE, T.GRASS), [[0, 0, 2, 32, '#8a8598']], 'TER-04: edgeRects PAVE W side');
  assert.deepEqual(
    edgeRects(T.PAVE, T.GRASS, T.GRASS, T.GRASS, T.GRASS),
    [
      [0, 0, 32, 2, '#8a8598'],
      [30, 0, 2, 32, '#8a8598'],
      [0, 30, 32, 2, '#8a8598'],
      [0, 0, 2, 32, '#8a8598'],
    ],
    'TER-04: edgeRects PAVE all sides N,E,S,W order',
  );
  // PAVE corner touching BUILD emits no rim on that side
  assert.deepEqual(rimSegments(T.PAVE, T.BUILD, T.PATH, T.PAVE, T.PAVE), [], 'TER-04: PAVE with N=BUILD, E=PATH, S/W=PAVE must emit no rim');
  assert.deepEqual(rimSegments(T.PAVE, T.GRASS, T.BUILD, T.PATH, T.PAVE), [{ side: 'N', edge: EDGE.PAVE }], 'TER-04: PAVE corner touching BUILD keeps only the exposed GRASS side');
  assert.deepEqual(rimSegments(T.PAVE, T.PAVE, T.GRASS, T.BUILD, T.PATH), [{ side: 'E', edge: EDGE.PAVE }], 'TER-04: PAVE corner touching BUILD (S) keeps only the exposed GRASS side (E)');
  // synthetic map with BUILD rows above and below a PAVE block: no N/S rims, only E/W (8 segments)
  const mapPaveBuild = grid8((x, y) => {
    if (x >= 2 && x <= 5 && y >= 2 && y <= 5) return T.PAVE;
    if (x >= 2 && x <= 5 && (y === 1 || y === 6)) return T.BUILD;
    return T.GRASS;
  });
  const expectedPaveBuild = [];
  for (let y = 2; y <= 5; y++) {
    expectedPaveBuild.push({ x: 2, y, segs: [{ side: 'W', edge: EDGE.PAVE }] });
    expectedPaveBuild.push({ x: 5, y, segs: [{ side: 'E', edge: EDGE.PAVE }] });
  }
  assert.deepEqual(nonEmptyRims(mapPaveBuild), expectedPaveBuild, 'TER-04: PAVE block touched by BUILD rows must keep only E/W rims (8 segments)');
  // BUILD has edge NONE: a BUILD cell emits nothing even next to GRASS
  assert.deepEqual(rimAt(mapPaveBuild, 2, 1), [], 'TER-04: BUILD cell must never emit a rim');
  // GRASS (EDGE.NONE) never emits a rim even next to water/path/pave
  assert.deepEqual(edgeRects(T.GRASS, T.WATER, T.WATER, T.WATER, T.WATER), [], 'TER-04: edgeRects on a non-edge tile must be []');
  // unknown/undefined neighbour counts as different and emits rims
  assert.deepEqual(
    rimSegments(T.PATH, undefined, undefined, undefined, undefined),
    [
      { side: 'N', edge: EDGE.PATH },
      { side: 'E', edge: EDGE.PATH },
      { side: 'S', edge: EDGE.PATH },
      { side: 'W', edge: EDGE.PATH },
    ],
    'TER-04: undefined neighbours must emit PATH rims on all sides',
  );
  assert.deepEqual(
    rimSegments(T.WATER, undefined, undefined, undefined, undefined),
    [
      { side: 'N', edge: EDGE.WATER },
      { side: 'E', edge: EDGE.WATER },
      { side: 'S', edge: EDGE.WATER },
      { side: 'W', edge: EDGE.WATER },
    ],
    'TER-04: undefined neighbours must emit WATER rims on all sides',
  );
  // spec-key strings are tolerated via T[key]
  assert.deepEqual(rimSegments('WATER', 'WATER', 'GRASS', 'WATER', 'WATER'), [{ side: 'E', edge: EDGE.WATER }], 'TER-04: rimSegments should tolerate spec-key strings');
  assert.deepEqual(edgeRects('PATH', 'GRASS', 'PATH', 'PATH', 'PATH'), [[0, 0, 32, 2, '#9a8166']], 'TER-04: edgeRects should tolerate spec-key strings');

  // synthetic map integration: collect edgeRects per tile, counts match the segment rules
  const rectsA = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const rects = rectsAt(mapA, x, y);
      if (rects.length) rectsA.push({ x, y, rects });
    }
  }
  assert.equal(rectsA.length, 8, `TER-04: Map A edgeRects tiles=${rectsA.length}, expected 8 (x=3 water column)`);
  for (const e of rectsA) {
    assert.equal(e.x, 3, `TER-04: Map A edgeRects on unexpected column x=${e.x}`);
    assert.deepEqual(
      e.rects,
      [
        [26, 0, 6, 32, EDGE_COLORS.waterShallow],
        [30, 0, 2, 32, EDGE_COLORS.waterFoam],
      ],
      `TER-04: Map A edgeRects at (${e.x},${e.y})`,
    );
  }
  assert.equal(countRects(mapA), 16, `TER-04: Map A total edgeRects=${countRects(mapA)}, expected 16 (8 E sides x shallow+foam)`);
  let rectsB = 0;
  const cornersB = [];
  for (let y = 2; y <= 5; y++) {
    for (let x = 2; x <= 5; x++) {
      const rects = rectsAt(mapB, x, y);
      const sideList = [];
      if (y === 2) sideList.push('N');
      if (x === 5) sideList.push('E');
      if (y === 5) sideList.push('S');
      if (x === 2) sideList.push('W');
      const exp = sideList.flatMap(s => [[...SIDE_RECT[s], '#9a8166']]);
      assert.deepEqual(rects, exp, `TER-04: Map B edgeRects at (${x},${y}) expected ${JSON.stringify(exp)}, got ${JSON.stringify(rects)}`);
      rectsB += rects.length;
      if (rects.length === 2) cornersB.push([x, y]);
    }
  }
  assert.equal(rectsB, 16, `TER-04: Map B total edgeRects=${rectsB}, expected 16 (4 corners x2 + 8 edges x1)`);
  assert.deepEqual(
    cornersB,
    [
      [2, 2],
      [5, 2],
      [2, 5],
      [5, 5],
    ],
    `TER-04: Map B corner cells ${JSON.stringify(cornersB)} unexpected`,
  );
  assert.equal(countRects(mapPaveInGrass), 16, `TER-04: PAVE-in-GRASS total edgeRects=${countRects(mapPaveInGrass)}, expected 16`);
  assert.equal(countRects(mapPaveBuild), 8, `TER-04: PAVE-between-BUILD total edgeRects=${countRects(mapPaveBuild)}, expected 8`);
  for (const key of ['GRASS', 'WATER', 'PAVE', 'PATH']) {
    const mapC = grid8(() => T[key]);
    assert.equal(countRects(mapC), 0, `TER-04: uniform ${key} map edgeRects=${countRects(mapC)}, expected 0`);
  }
});

// ---------------------------------------------------------------------------------------------
// [TER-05] headless: no visible tile grid on a baked 512x512 synthetic chunk
// ---------------------------------------------------------------------------------------------
test('[TER-05] no visible tile grid (chunk bake luma gradient)', async t => {
  const browser = await openTerrainPage(t);
  if (!browser) return;
  const r = await browser.evaluate(`(async () => {
    const mod = await import('/js/terrain-tiles.js');
    const map = await import('/shared/map.js');
    const T = map.T;
    const tiles = mod.buildTiles();
    const BLOCKS = [
      ['GRASS', 'HILL', 'SAND', 'WATER'],
      ['PAVE', 'PATH', 'GRASS', 'HILL'],
      ['SAND', 'WATER', 'PAVE', 'PATH'],
      ['GRASS', 'HILL', 'SAND', 'WATER'],
    ];
    const grid = new Uint8Array(256);
    for (let by = 0; by < 4; by++) for (let bx = 0; bx < 4; bx++) {
      const id = T[BLOCKS[by][bx]];
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) grid[(by * 4 + y) * 16 + bx * 4 + x] = id;
    }
    const world = {
      tile(tx, ty) {
        if (tx < 0 || ty < 0 || tx >= 16 || ty >= 16) return T.GRASS;
        return grid[ty * 16 + tx];
      },
      biome() { return 0; },
    };
    const baked = mod.bakeChunkCanvas(world, 0, 0, tiles);
    const c = document.createElement('canvas');
    c.width = 512; c.height = 512;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(baked.canvas, 0, 0);
    const W = 512, H = 512;
    const data = g.getImageData(0, 0, W, H).data;
    const Y = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) Y[i] = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
    // The chunk is a 2x nearest-neighbour upscale of the 16x16 grid art: gradients only exist at grid-pixel
    // transitions (even device columns/rows); the odd device columns/rows are duplicate pixels with zero gradient
    // and must not be sampled. Boundary transitions sit between grid col 15 / grid col 0 (row 15 / row 0) of
    // same-tile neighbours; interior transitions are the 15 in-tile grid transitions (offsets 2,4,...,30).
    // Two predicates are computed from the same samples:
    //  - average ratio (reported only): boundary mean / mean of all 15 in-tile transitions. It is not the gate
    //    because D3 forces detail on rows/cols 0,1,14,15 and PAVE's slab grout sits on row 15, so an authored
    //    edge transition is naturally stronger than a tile's average interior transition.
    //  - seam gate (asserted): boundary mean <= 1.25 x the tile type's own strongest in-tile transition mean
    //    (per axis). A visible tile grid is a boundary line stronger than every line the tile itself draws;
    //    adding a 1-px dark/light border raises this ratio well past 1.25.
    let bv = 0, nbv = 0, iv = 0, niv = 0, bh = 0, nbh = 0, ih = 0, nih = 0;
    for (let tx = 0; tx < 15; tx++) {
      const bx = (tx + 1) * 32;
      for (let y = 0; y < H; y++) {
        const ty = y >> 5;
        if (world.tile(tx, ty) !== world.tile(tx + 1, ty)) continue;
        bv += Math.abs(Y[y * W + bx] - Y[y * W + bx - 1]);
        nbv++;
      }
    }
    for (let tx = 0; tx < 16; tx++) {
      for (let k = 1; k < 16; k++) {
        const x = tx * 32 + 2 * k;
        for (let y = 0; y < H; y++) {
          iv += Math.abs(Y[y * W + x] - Y[y * W + x - 1]);
          niv++;
        }
      }
    }
    for (let ty = 0; ty < 15; ty++) {
      const by = (ty + 1) * 32;
      for (let x = 0; x < W; x++) {
        const tx = x >> 5;
        if (world.tile(tx, ty) !== world.tile(tx, ty + 1)) continue;
        bh += Math.abs(Y[by * W + x] - Y[(by - 1) * W + x]);
        nbh++;
      }
    }
    for (let ty = 0; ty < 16; ty++) {
      for (let k = 1; k < 16; k++) {
        const y = ty * 32 + 2 * k;
        for (let x = 0; x < W; x++) {
          ih += Math.abs(Y[y * W + x] - Y[(y - 1) * W + x]);
          nih++;
        }
      }
    }
    // per-type breakdown (same sampling rules) so a failing ratio can be traced to the authored rows
    const names = {};
    for (const k of Object.keys(T)) names[T[k]] = k;
    const per = {};
    const z16 = () => Array.from({ length: 16 }, () => [0, 0]);
    const bucket = key => (per[key] = per[key] || { bV: [0, 0], iV: [0, 0], bH: [0, 0], iH: [0, 0], kV: z16(), kH: z16() });
    for (let tx = 0; tx < 15; tx++) {
      const bx = (tx + 1) * 32;
      for (let y = 0; y < H; y++) {
        const ty = y >> 5;
        if (world.tile(tx, ty) !== world.tile(tx + 1, ty)) continue;
        const s = bucket(names[world.tile(tx, ty)]).bV;
        s[0] += Math.abs(Y[y * W + bx] - Y[y * W + bx - 1]);
        s[1]++;
      }
    }
    for (let tx = 0; tx < 16; tx++) {
      for (let k = 1; k < 16; k++) {
        const x = tx * 32 + 2 * k;
        for (let ty = 0; ty < 16; ty++) {
          const b = bucket(names[world.tile(tx, ty)]);
          for (let y = ty * 32; y < ty * 32 + 32; y++) {
            const d = Math.abs(Y[y * W + x] - Y[y * W + x - 1]);
            b.iV[0] += d;
            b.iV[1]++;
            b.kV[k][0] += d;
            b.kV[k][1]++;
          }
        }
      }
    }
    for (let ty = 0; ty < 15; ty++) {
      const by = (ty + 1) * 32;
      for (let x = 0; x < W; x++) {
        const tx = x >> 5;
        if (world.tile(tx, ty) !== world.tile(tx, ty + 1)) continue;
        const s = bucket(names[world.tile(tx, ty)]).bH;
        s[0] += Math.abs(Y[by * W + x] - Y[(by - 1) * W + x]);
        s[1]++;
      }
    }
    for (let ty = 0; ty < 16; ty++) {
      for (let k = 1; k < 16; k++) {
        const y = ty * 32 + 2 * k;
        for (let tx = 0; tx < 16; tx++) {
          const b = bucket(names[world.tile(tx, ty)]);
          for (let x = tx * 32; x < tx * 32 + 32; x++) {
            const d = Math.abs(Y[y * W + x] - Y[(y - 1) * W + x]);
            b.iH[0] += d;
            b.iH[1]++;
            b.kH[k][0] += d;
            b.kH[k][1]++;
          }
        }
      }
    }
    const byType = {};
    const mean = a => (a[1] ? a[0] / a[1] : 0);
    for (const [key, s] of Object.entries(per)) {
      const bVe = mean(s.bV), iVe = mean(s.iV), bHe = mean(s.bH), iHe = mean(s.iH);
      let maxVe = 0, maxHe = 0;
      for (let k = 1; k < 16; k++) {
        maxVe = Math.max(maxVe, mean(s.kV[k]));
        maxHe = Math.max(maxHe, mean(s.kH[k]));
      }
      byType[key] = {
        rV: iVe > 0 ? bVe / iVe : 0,
        rH: iHe > 0 ? bHe / iHe : 0,
        bV: bVe,
        iV: iVe,
        bH: bHe,
        iH: iHe,
        maxV: maxVe,
        maxH: maxHe,
        seamV: maxVe > 0 ? bVe / maxVe : 99,
        seamH: maxHe > 0 ? bHe / maxHe : 99,
      };
    }
    const bV = nbv ? bv / nbv : 0, iV = niv ? iv / niv : 0, bH = nbh ? bh / nbh : 0, iH = nih ? ih / nih : 0;
    const bAll = (bv + bh) / Math.max(1, nbv + nbh), iAll = (iv + ih) / Math.max(1, niv + nih);
    return {
      w: baked.canvas.width, h: baked.canvas.height,
      nV: nbv, nH: nbh,
      bV, iV, bH, iH,
      ratioV: bV / Math.max(iV, 0.01),
      ratioH: bH / Math.max(iH, 0.01),
      ratioAll: bAll / Math.max(iAll, 0.01),
      byType,
    };
  })()`);
  const f = v => (Number.isFinite(v) ? v.toFixed(3) : String(v));
  const breakdown = Object.entries(r.byType || {})
    .map(([k, v]) => `${k} seamV=${f(v.seamV)} seamH=${f(v.seamH)} (avg rV=${f(v.rV)} rH=${f(v.rH)})`)
    .join('; ');
  t.diagnostic(`TER-05 average ratio V=${f(r.ratioV)} H=${f(r.ratioH)} all=${f(r.ratioAll)} nV=${r.nV} nH=${r.nH} | ${breakdown}`);
  assert.equal(r.w, 512, `TER-05: baked chunk width ${r.w}, expected 512`);
  assert.equal(r.h, 512, `TER-05: baked chunk height ${r.h}, expected 512`);
  assert.ok(r.nV >= 50, `TER-05 512x512 synthetic chunk: vertical same-tile boundary samples nV=${r.nV} < 50`);
  assert.ok(r.nH >= 50, `TER-05 512x512 synthetic chunk: horizontal same-tile boundary samples nH=${r.nH} < 50`);
  // Gate: on every ground type in the synthetic chunk, a same-tile boundary must not be more contrasty than
  // 1.25x the strongest line the tile art itself draws on that axis (no extra grid seam at tile edges).
  for (const key of ['GRASS', 'HILL', 'SAND', 'WATER', 'PAVE', 'PATH']) {
    const s = r.byType?.[key];
    assert.ok(s, `TER-05: missing per-type seam stats for ${key} (got ${Object.keys(r.byType || {}).join(',')})`);
    assert.ok(Number.isFinite(s.seamV) && Number.isFinite(s.seamH) && s.maxV > 0 && s.maxH > 0, `TER-05 ${key}: invalid seam stats ${JSON.stringify(s)}`);
    assert.ok(
      s.seamV <= 1.25,
      `TER-05 ${key}: vertical boundary gradient ${f(s.bV)} > 1.25 x strongest in-tile transition ${f(s.maxV)} (seam ratio ${f(s.seamV)}; avg-interior ratio ${f(s.rV)}) — tile edges show a grid`,
    );
    assert.ok(
      s.seamH <= 1.25,
      `TER-05 ${key}: horizontal boundary gradient ${f(s.bH)} > 1.25 x strongest in-tile transition ${f(s.maxH)} (seam ratio ${f(s.seamH)}; avg-interior ratio ${f(s.rH)}) — tile edges show a grid`,
    );
  }
});

// ---------------------------------------------------------------------------------------------
// [TER-06] headless: readability stats from a baked mixed chunk on a #game canvas
// ---------------------------------------------------------------------------------------------
test('[TER-06] chunk readability stats (groundShare / highChromaShare / groundLuma)', async t => {
  const browser = await openTerrainPage(t);
  if (!browser) return;
  const paletteJson = JSON.stringify(paletteLab());
  const r = await browser.evaluate(`(async () => {
    const mod = await import('/js/terrain-tiles.js');
    const map = await import('/shared/map.js');
    const tiles = mod.buildTiles();
    const world = new map.WorldMap(7);
    const CX = 57, CY = 187;
    const baked = mod.bakeChunkCanvas(world, CX, CY, tiles);
    const prev = document.querySelector('#game');
    const prevId = prev ? prev.id : null;
    if (prev) prev.id = '__terrain_test_prev_game';
    const c = document.createElement('canvas');
    c.id = 'game';
    c.width = 512;
    c.height = 512;
    document.body.appendChild(c);
    let stats;
    try {
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(baked.canvas, 0, 0);
      stats = (${terrainStats})(${paletteJson}, 2);
    } finally {
      c.remove();
      if (prev) prev.id = prevId;
    }
    return { w: baked.canvas.width, h: baked.canvas.height, stats };
  })()`);
  const s = r.stats || {};
  const f = v => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(3) : String(v));
  assert.equal(r.w, 512, `TER-06: baked chunk width ${r.w}, expected 512`);
  assert.equal(r.h, 512, `TER-06: baked chunk height ${r.h}, expected 512`);
  assert.ok(Number.isFinite(s.n) && s.n >= 500, `TER-06 #game 512x512 chunk (57,187): sampled n=${s.n} < 500`);
  for (const k of ['groundShare', 'highChromaShare', 'groundLuma']) assert.ok(Number.isFinite(s[k]), `TER-06 #game 512x512 chunk (57,187): ${k}=${String(s[k])} is not finite`);
  assert.ok(s.groundShare >= 0.5, `TER-06 #game 512x512 chunk (57,187): groundShare ${f(s.groundShare)} < 0.50 (n=${s.n}, highChromaShare ${f(s.highChromaShare)}, groundLuma ${f(s.groundLuma)})`);
  assert.ok(
    s.highChromaShare <= 0.08,
    `TER-06 #game 512x512 chunk (57,187): highChromaShare ${f(s.highChromaShare)} > 0.08 (n=${s.n}, groundShare ${f(s.groundShare)}, groundLuma ${f(s.groundLuma)})`,
  );
  assert.ok(
    s.groundLuma >= 0.28 && s.groundLuma <= 0.82,
    `TER-06 #game 512x512 chunk (57,187): groundLuma ${f(s.groundLuma)} outside [0.28, 0.82] (n=${s.n}, groundShare ${f(s.groundShare)}, highChromaShare ${f(s.highChromaShare)})`,
  );
  t.diagnostic(`TER-06 n=${s.n} groundShare=${f(s.groundShare)} highChromaShare=${f(s.highChromaShare)} groundLuma=${f(s.groundLuma)}`);
});

// ---------------------------------------------------------------------------------------------
// [TER-07] headless: chunk contract, determinism, chunkKey, frame counts
// ---------------------------------------------------------------------------------------------
test('[TER-07] chunk bake contract and determinism', async t => {
  const browser = await openTerrainPage(t);
  if (!browser) return;
  const r = await browser.evaluate(`(async () => {
    const mod = await import('/js/terrain-tiles.js');
    const pal = await import('/js/terrain-palette.js');
    const map = await import('/shared/map.js');
    const T = map.T;
    const tiles = mod.buildTiles();
    const world = new map.WorldMap(7);
    const CX = 57, CY = 187;
    const a = mod.bakeChunkCanvas(world, CX, CY, tiles);
    const b = mod.bakeChunkCanvas(world, CX, CY, tiles);
    const read = canvas => canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    const da = read(a.canvas);
    const db = read(b.canvas);
    let equal = da.length === db.length;
    let hash = 2166136261 >>> 0;
    for (let i = 0; i < da.length; i++) {
      if (da[i] !== db[i]) equal = false;
      if ((i & 3) !== 3) continue;
      const v = (da[i - 3] << 16) | (da[i - 2] << 8) | da[i - 1];
      hash = Math.imul(hash ^ v, 16777619) >>> 0;
    }
    if (da.length !== db.length) hash = -1;
    const frames = Object.keys(T).map(k => {
      const e = tiles[T[k]];
      return {
        k,
        has: !!e,
        n: e && e.frames ? e.frames.length : -1,
        fps: e ? e.fps : null,
        sizes: e && e.frames ? e.frames.map(cv => cv.width + 'x' + cv.height) : [],
      };
    });
    return {
      aW: a.canvas.width, aH: a.canvas.height, bW: b.canvas.width, bH: b.canvas.height,
      animAIsArray: Array.isArray(a.animated), animAN: Array.isArray(a.animated) ? a.animated.length : -1,
      animBIsArray: Array.isArray(b.animated), animBN: Array.isArray(b.animated) ? b.animated.length : -1,
      equal, hash, bytes: da.length,
      key: mod.chunkKey(7, CX, CY), version: pal.TERRAIN_VERSION, seed: world.seed,
      consts: { TILE_PX: mod.TILE_PX, CHUNK_TILES: mod.CHUNK_TILES, CHUNK_PX: mod.CHUNK_PX },
      blades: !!tiles.blades && tiles.blades.width + 'x' + tiles.blades.height,
      frames,
    };
  })()`);
  assert.equal(r.aW, 512, `TER-07: first bake canvas width ${r.aW}, expected 512`);
  assert.equal(r.aH, 512, `TER-07: first bake canvas height ${r.aH}, expected 512`);
  assert.equal(r.bW, 512, `TER-07: second bake canvas width ${r.bW}, expected 512`);
  assert.equal(r.bH, 512, `TER-07: second bake canvas height ${r.bH}, expected 512`);
  assert.equal(r.animAIsArray, true, 'TER-07: bakeChunkCanvas().animated is not an array');
  assert.equal(r.animBIsArray, true, 'TER-07: second bakeChunkCanvas().animated is not an array');
  assert.equal(r.animAN, 0, `TER-07: animated.length=${r.animAN}, expected 0 (V1 static; V4 seam only)`);
  assert.equal(r.animBN, 0, `TER-07: second bake animated.length=${r.animBN}, expected 0`);
  assert.equal(r.bytes, 512 * 512 * 4, `TER-07: imageData byte length ${r.bytes}, expected ${512 * 512 * 4}`);
  assert.equal(r.equal, true, `TER-07: two bakes of WorldMap(7) chunk (57,187) differ in pixels (hash ${r.hash})`);
  assert.ok(Number.isFinite(r.hash) && r.hash !== 0, `TER-07: sampled pixel hash ${r.hash} is not a usable finite hash`);
  assert.equal(r.version, 1, `TER-07: TERRAIN_VERSION=${r.version}, expected 1`);
  assert.equal(r.seed, 7, `TER-07: WorldMap(7).seed=${r.seed}`);
  assert.equal(r.key, '7:1:57,187', `TER-07: chunkKey(7,57,187)="${r.key}", expected "7:1:57,187" (format seed:TERRAIN_VERSION:cx,cy)`);
  assert.equal(r.key, `${r.seed}:${r.version}:57,187`, `TER-07: chunkKey format must be seed:TERRAIN_VERSION:cx,cy, got "${r.key}"`);
  assert.deepEqual(r.consts, { TILE_PX: 32, CHUNK_TILES: 16, CHUNK_PX: 512 }, `TER-07: exported constants ${JSON.stringify(r.consts)}`);
  assert.equal(r.blades, '16x16', `TER-07: tiles.blades is ${r.blades}, expected a 16x16 canvas`);
  assert.equal(r.frames.length, 25, `TER-07: buildTiles() covers ${r.frames.length} tiles, expected 25`);
  const seen = new Set();
  for (const fr of r.frames) {
    assert.equal(fr.has, true, `TER-07: buildTiles() is missing entry for T.${fr.k}`);
    assert.ok(fr.n === 1 || fr.n === 2 || fr.n === 4, `TER-07: tiles[T.${fr.k}].frames.length=${fr.n}, expected 1, 2 or 4`);
    seen.add(fr.n);
    assert.equal(fr.fps, 0, `TER-07: tiles[T.${fr.k}].fps=${fr.fps}, expected 0`);
    for (const size of fr.sizes) assert.equal(size, '16x16', `TER-07: tiles[T.${fr.k}] frame size ${size}, expected 16x16`);
  }
  assert.deepEqual(sorted([...seen]), [1, 2, 4], `TER-07: frame-count set across tiles is ${sorted([...seen]).join(',')}, expected 1,2,4`);
  t.diagnostic(`TER-07 chunkKey=${r.key} hash=${r.hash} bytesEqual=${r.equal} frames=${sorted([...seen]).join('/')}`);
});

// ---------------------------------------------------------------------------------------------
// [TER-08] headless: chunk bake performance (20 fresh chunks, 2 warm-ups discarded)
// ---------------------------------------------------------------------------------------------
test('[TER-08] chunk bake performance (p95 <= 16 ms)', async t => {
  const browser = await openTerrainPage(t);
  if (!browser) return;
  const r = await browser.evaluate(`(async () => {
    const mod = await import('/js/terrain-tiles.js');
    const map = await import('/shared/map.js');
    const tiles = mod.buildTiles();
    const world = new map.WorldMap(7);
    const WARM = [[50, 180], [51, 180]];
    const coords = [];
    for (let i = 0; i < 20; i++) coords.push([52 + i, 180]);
    let badDims = 0;
    for (const [cx, cy] of WARM) {
      const res = mod.bakeChunkCanvas(world, cx, cy, tiles);
      if (!res || !res.canvas || res.canvas.width !== 512 || res.canvas.height !== 512) badDims++;
    }
    const samples = [];
    for (const [cx, cy] of coords) {
      const t0 = performance.now();
      const res = mod.bakeChunkCanvas(world, cx, cy, tiles);
      const dt = performance.now() - t0;
      if (!res || !res.canvas || res.canvas.width !== 512 || res.canvas.height !== 512) badDims++;
      samples.push(dt);
    }
    const sortedS = samples.slice().sort((x, y) => x - y);
    const pick = p => sortedS[Math.min(sortedS.length - 1, Math.max(0, Math.ceil(p * sortedS.length) - 1))];
    const sum = sortedS.reduce((a, b) => a + b, 0);
    return { n: sortedS.length, p50: pick(0.5), p95: pick(0.95), max: sortedS[sortedS.length - 1], mean: sum / sortedS.length, badDims, first: sortedS[0] };
  })()`);
  const f = v => (Number.isFinite(v) ? v.toFixed(2) : String(v));
  assert.equal(r.n, 20, `TER-08: measured ${r.n} bakes, expected 20 fresh chunks after 2 warm-ups`);
  assert.equal(r.badDims, 0, `TER-08: ${r.badDims} of 22 bakes did not return a 512x512 canvas`);
  for (const k of ['p50', 'p95', 'max', 'mean']) assert.ok(Number.isFinite(r[k]), `TER-08: ${k}=${String(r[k])} is not finite (samples=[${JSON.stringify(r)}])`);
  assert.ok(r.p95 <= 16, `TER-08: chunk bake p95 ${f(r.p95)} ms > 16 ms hard bound (p50 ${f(r.p50)}, mean ${f(r.mean)}, max ${f(r.max)}, n=${r.n})`);
  t.diagnostic(
    `TER-08 512x512 chunk bake n=${r.n} p50=${f(r.p50)}ms p95=${f(r.p95)}ms mean=${f(r.mean)}ms min=${f(r.first)}ms max=${f(r.max)}ms; spec target 8 ms ${r.p95 <= 8 ? 'met' : 'NOT met'}; hard bound 16 ms`,
  );
});
