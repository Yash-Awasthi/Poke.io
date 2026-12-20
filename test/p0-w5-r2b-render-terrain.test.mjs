import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const renderSrc = read('../public/js/render.js');
const terrainSrc = read('../public/js/render-terrain.js');
const renderLines = renderSrc.split('\n');
const terrainLines = terrainSrc.split('\n');

const METHODS = ['drawChunkProps', 'drawTerrainChunks', 'drawTileInline', 'drawTerrainInline', 'drawTreeShakes'];

function trimEnd(lines) {
  const out = [...lines];
  while (out.length && out[out.length - 1].trim() === '') out.pop();
  return out;
}

function dedent(lines, n) {
  const pad = ' '.repeat(n);
  return lines.map((l) => {
    if (l.trim() === '') return '';
    assert.ok(l.startsWith(pad), `expected ${n}-space indent: ${JSON.stringify(l)}`);
    return l.slice(n);
  });
}

function collectMethod(lines, name, indent) {
  const pad = ' '.repeat(indent);
  const start = lines.findIndex((l) => l.startsWith(pad + name + '('));
  if (start < 0) return null;
  const end = lines.findIndex((l, i) => i > start && l === pad + '}');
  if (end < 0) return null;
  return lines.slice(start, end + 1).map((l) => l.slice(indent));
}

function loadTerrainModule() {
  const stubs = [
    "const T = new Proxy({}, { get: (_, k) => 'T:' + String(k) });",
    "const FX_TOKENS = new Proxy({}, { get: (_, k) => 'FX:' + String(k) });",
  ].join('\n');
  const body = terrainSrc
    .replace(/^import .*$/gm, '')
    .replace(/^export function RendererTerrain/m, 'function RendererTerrain');
  const tail = '\nexport { RendererTerrain, PROP_GROUND, PROP_COLORS, PROP_DRAW_MAX, PROP_CACHE_MAX };\n';
  const code = `${stubs}\n${body}${tail}`;
  return import('data:text/javascript;base64,' + Buffer.from(code, 'utf8').toString('base64'));
}

test('terrain mixin owns the five methods and render.js composes it with drawZone2', () => {
  // render.js keeps drawZone2 and delegates the terrain helpers to the mixin.
  assert.ok(renderSrc.includes("import { RendererTerrain } from './render-terrain.js';"), 'render.js imports RendererTerrain');
  assert.match(renderSrc, /class RendererBase \{/);
  assert.ok(renderSrc.includes('export class Renderer extends RendererTerrain(RendererBase) {}'));
  for (const name of METHODS) {
    assert.equal(renderLines.some((l) => new RegExp(`^  ${name}\\(`).test(l)), false, `render.js no longer defines ${name}`);
  }
  assert.ok(renderLines.some((l) => /^  drawZone2\(br, cx, cy, z, now, M\) \{$/.test(l)), 'drawZone2 stays in render.js');
  // PROP constants were moved out of render.js with the mixin.
  assert.equal(renderLines.some((l) => /^const PROP_GROUND = /.test(l)), false, 'PROP constants moved to render-terrain.js');

  const openIdx = terrainLines.findIndex((l) => l === '  return class extends Base {');
  assert.ok(openIdx > 0, 'mixin class opener present');
  const closeIdx = terrainLines.findIndex((l, i) => i > openIdx && l === '  };');
  assert.ok(closeIdx > openIdx, 'mixin class closer present');
  assert.equal(trimEnd(terrainLines).at(-1), '}', 'factory closes after mixin class');
  const newBody = terrainLines.slice(openIdx + 1, closeIdx).map((l) => (l.trim() === '' ? '' : l.slice(2)));
  for (const name of METHODS) {
    const newM = collectMethod(newBody, name, 2);
    assert.ok(newM && newM.length > 1, `render-terrain.js defines ${name}`);
  }
  assert.deepEqual(
    [...newBody.join('\n').matchAll(/^  ([A-Za-z_$][\w$]*)\(/gm)].map((m) => m[1]),
    METHODS,
    'mixin exposes exactly the five terrain methods',
  );
});

test('terrain methods stay out of render.js and keep their comments', () => {
  for (const name of METHODS) {
    assert.equal(renderSrc.includes(`  ${name}(`), false, `render.js no longer defines ${name}`);
  }
  assert.ok(
    terrainSrc.includes('// BR-MAP-S2: chunk-local ambient ground props (pure hashes from shared/chunkgen.js) drawn on wild ground under entities.'),
  );
  assert.ok(terrainSrc.includes('// Trees knocked by a shake effect wobble on top of the cached terrain for 0.5 s.'));
  assert.ok(!terrainSrc.includes('drawZone2'), 'drawZone2 stays in render.js');
  assert.ok(!terrainSrc.includes('drawDuels'), 'drawDuels stays in render.js');
  assert.ok(!terrainSrc.includes('brFill') && !terrainSrc.includes('brInner'), 'no drawZone2 colour references');
  assert.ok(renderSrc.includes('drawZone2(snap.br, cx, cy, z, now, M)'), 'render.js still calls drawZone2');
  assert.ok(renderSrc.includes('this.drawChunkProps(g, x0, x1, y0, y1);'), 'render.js still calls drawChunkProps');
  assert.ok(renderSrc.includes('this.drawTerrainChunks('), 'render.js still calls drawTerrainChunks');
  assert.ok(renderSrc.includes('this.drawTreeShakes('), 'render.js still calls drawTreeShakes');
});

test('imports are only the referenced helpers and never render.js', () => {
  const importLines = terrainSrc.split('\n').filter((l) => l.startsWith('import '));
  assert.equal(importLines.length, 6);
  assert.ok(!/from\s+['"][^'"]*render\.js['"]/.test(terrainSrc), 'must not import render.js');
  assert.ok(importLines.some((l) => l.includes('{ TILE, T }') && l.includes("'/shared/sim.js'")));
  assert.ok(importLines.some((l) => l.includes('{ TREES, MAP }') && l.includes("'/shared/map.js'")));
  assert.ok(importLines.some((l) => l.includes('{ chunkProps, PROP_CHUNK }') && l.includes("'/shared/chunkgen.js'")));
  assert.ok(importLines.some((l) => l.includes('{ FX_TOKENS }') && l.includes("'./fx-theme.js'")));
  assert.ok(importLines.some((l) => l.includes('{ BASE_OF_BIOME, EDGE }') && l.includes("'./terrain-palette.js'")));
  assert.ok(
    importLines.some(
      (l) =>
        l.includes('{ bakeChunkCanvas, edgeRects, drawEdges, chunkKey, coordHash, CHUNK_TILES, CHUNK_PX }') &&
        l.includes("'./terrain-tiles.js'"),
    ),
  );
});

test('PROP constants live in render-terrain.js with the expected values', () => {
  assert.match(terrainSrc, /^const PROP_GROUND = new Set\(\[/m);
  assert.ok(terrainSrc.includes('const PROP_GROUND = new Set([T.GRASS, T.TALL, T.FLOWER, T.SAND, T.SNOW, T.HILL, T.ASH, T.MUD, T.DEADGRASS, T.SWAMP, T.CAVE, T.ICE]);'));
  assert.ok(terrainSrc.includes('const PROP_DRAW_MAX = 96;'));
  assert.ok(terrainSrc.includes('const PROP_CACHE_MAX = 256;'));
  assert.ok(terrainSrc.includes('// BR-MAP-S2: chunk-local ambient ground props drawn over wild ground only; colours come from FX_TOKENS.'));
});

test('factory prototype has exactly the five terrain methods and no own constructor', async () => {
  const mod = await loadTerrainModule();
  const Base = class { baseOnly() {} };
  const Mixed = mod.RendererTerrain(Base);
  assert.equal(Object.getPrototypeOf(Mixed.prototype), Base.prototype);
  const own = Object.getOwnPropertyNames(Mixed.prototype)
    .filter((n) => n !== 'constructor')
    .sort();
  assert.deepEqual(own, [...METHODS].sort());
  assert.ok(!/\bconstructor\s*\(/.test(terrainSrc), 'mixin declares no constructor');
  assert.ok(new Mixed() instanceof Base);

  assert.equal(mod.PROP_DRAW_MAX, 96);
  assert.equal(mod.PROP_CACHE_MAX, 256);
  assert.deepEqual([...mod.PROP_GROUND], [
    'T:GRASS',
    'T:TALL',
    'T:FLOWER',
    'T:SAND',
    'T:SNOW',
    'T:HILL',
    'T:ASH',
    'T:MUD',
    'T:DEADGRASS',
    'T:SWAMP',
    'T:CAVE',
    'T:ICE',
  ]);
  assert.deepEqual(Object.keys(mod.PROP_COLORS), ['pebble', 'tuft', 'bloom', 'mushroom', 'shell', 'ember']);
  assert.deepEqual(Object.values(mod.PROP_COLORS), ['FX:resist', 'FX:heal', 'FX:capture', 'FX:super', 'FX:paper', 'FX:level']);
});

test('drawChunkProps returns 0 on a stub context with no world', async () => {
  const mod = await loadTerrainModule();
  const Base = class {};
  const Mixed = mod.RendererTerrain(Base);
  const touched = [];
  const ctx = {
    globalAlpha: 0.5,
    set fillStyle(v) {
      touched.push(['fillStyle', v]);
    },
    fillRect() {
      touched.push(['fillRect']);
    },
    drawImage() {
      touched.push(['drawImage']);
    },
  };
  const inst = new Mixed();
  inst.world = null;
  assert.equal(inst.drawChunkProps(ctx, 0, 0, 0, 0), 0);
  assert.equal(Mixed.prototype.drawChunkProps.call({ world: null }, ctx, 0, 0, 0, 0), 0);
  assert.equal(Mixed.prototype.drawChunkProps.call({}, ctx, 0, 0, 0, 0), 0);
  assert.deepEqual(touched, []);
  assert.equal(ctx.globalAlpha, 0.5);
});

test('colour literals only come from FX_TOKENS/tokens', () => {
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(terrainSrc), 'no hex colour literals');
  assert.ok(!/\brgba?\s*\(/.test(terrainSrc), 'no rgb()/rgba() literals');
  assert.ok(!/\bhsla?\s*\(/.test(terrainSrc), 'no hsl()/hsla() literals');
  const block = terrainSrc.slice(terrainSrc.indexOf('const PROP_COLORS'), terrainSrc.indexOf('const PROP_DRAW_MAX'));
  const entries = block.match(/^\s+\w+:\s*[^,]+,$/gm) || [];
  assert.equal(entries.length, 6);
  for (const e of entries) assert.match(e, /^\s+\w+:\s*FX_TOKENS\.\w+,$/);
  const body = terrainSrc.slice(terrainSrc.indexOf('export function RendererTerrain'));
  assert.ok(!/fillStyle\s*=\s*['"`]/.test(body), 'no string colour assignments in methods');
});
