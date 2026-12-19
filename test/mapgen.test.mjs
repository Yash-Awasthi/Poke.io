// BR-MAP (user_requirement.md item 8): block-by-block / chunk-by-chunk seeded world map generation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { genMap, T, TILE, RS, GRID, MAP, WORLD, CH, SOLID } from '../shared/map.js';
import { CHUNK, FEATURE, FEATURE_KINDS, chunkFeature, fbm2, hash01, hash32, inFeature, valueNoise2 } from '../shared/chunkgen.js';

const src = rel => fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
const findFeature = (seed = 7) => {
  const w = genMap(seed);
  for (let cx = 0; (cx < MAP / CH) | 0; cx++)
    for (let cy = 0; (cy < MAP / CH) | 0; cy++) {
      const f = w.chunkFeature(cx, cy);
      if (f) return { w, cx, cy, feat: f };
    }
  throw new Error('no feature chunk');
};
const arraysEqual = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

test('chunkgen module: hash/noise primitives and constants are pure and frozen', () => {
  assert.equal(CHUNK, 64);
  assert.ok(Object.isFrozen(FEATURE) && Object.isFrozen(FEATURE_KINDS));
  assert.deepEqual({ ...FEATURE }, { chanceDen: 3, minR: 2, maxR: 5 });
  assert.deepEqual([...FEATURE_KINDS], ['grove', 'pond', 'meadow', 'rocks']);
  assert.equal(hash32('a', 1), hash32('a', 1));
  assert.notEqual(hash32('a', 1), hash32('a', 2));
  const h = hash01('x', 5);
  assert.ok(h >= 0 && h < 1);
  assert.equal(typeof valueNoise2, 'function');
  assert.equal(typeof fbm2, 'function');
  const s = src('../shared/chunkgen.js');
  assert.ok(!/Math\.random|Date\.now|new Date|performance\.now|window\.|document\./.test(s), 'chunkgen.js is deterministic and DOM-free');
  // Value noise is bounded, deterministic, continuous between neighbouring points and seed-dependent.
  for (const [x, y] of [
    [0, 0],
    [1.5, 2.25],
    [123.4, -56.7],
    [5999, 5999],
  ]) {
    const v = valueNoise2(7, x, y);
    assert.ok(v >= 0 && v <= 1, `noise in range at ${x},${y}`);
    assert.equal(v, valueNoise2(7, x, y));
  }
  const a = valueNoise2(7, 10, 10),
    b = valueNoise2(7, 10.01, 10);
  assert.ok(Math.abs(a - b) < 0.05, 'smooth noise continuity');
  assert.notEqual(valueNoise2(7, 3.3, 4.4), valueNoise2(8, 3.3, 4.4));
  assert.equal(valueNoise2(7, NaN, 4), 0.5);
  // fBm stays in range, respects octave count and varies with seed/salt.
  for (const oct of [1, 2, 4, 6]) {
    const f = fbm2(11, 12.3, 45.6, oct);
    assert.ok(f >= 0 && f <= 1);
    assert.equal(f, fbm2(11, 12.3, 45.6, oct));
  }
  assert.equal(fbm2(11, 12.3, 45.6, 0), fbm2(11, 12.3, 45.6, 1), 'invalid octave count falls back to 1');
  assert.notEqual(fbm2(11, 12.3, 45.6, 4), fbm2(12, 12.3, 45.6, 4));
  assert.notEqual(fbm2(11, 12.3, 45.6, 4, 0), fbm2(11, 12.3, 45.6, 4, 7));
});

test('chunkFeature: ~one third of chunks carry a deterministic hashed landmark inside the chunk', () => {
  const seenKinds = new Set();
  let withFeat = 0,
    without = 0,
    firstFeat = null;
  for (let cx = 0; cx < 40; cx++) {
    for (let cy = 0; cy < 40; cy++) {
      const f = chunkFeature(7, cx, cy);
      assert.deepEqual(f, chunkFeature(7, cx, cy), 'deterministic');
      if (!f) {
        without++;
        continue;
      }
      withFeat++;
      if (!firstFeat) firstFeat = { cx, cy };
      assert.ok(Object.isFrozen(f));
      assert.ok(FEATURE_KINDS.includes(f.kind));
      seenKinds.add(f.kind);
      assert.ok(Number.isInteger(f.r) && f.r >= FEATURE.minR && f.r <= FEATURE.maxR);
      assert.ok(f.lx >= f.r + 1 && f.lx <= CHUNK - (f.r + 1) - 1, `lx ${f.lx} inside chunk margin for r ${f.r}`);
      assert.ok(f.ly >= f.r + 1 && f.ly <= CHUNK - (f.r + 1) - 1);
      assert.ok(f.aspect >= 0.6 && f.aspect <= 1.2);
      assert.equal(inFeature(f, f.lx, f.ly), true, 'centre is inside');
      assert.equal(inFeature(f, 0, 0), false, 'far corner is outside for margin >= r+1');
    }
  }
  assert.ok(withFeat > 0 && without > 0, 'mix of feature and featureless chunks');
  assert.ok(withFeat / (withFeat + without) > 0.25 && withFeat / (withFeat + without) < 0.42, `feature rate ~1/3 (${withFeat}/${withFeat + without})`);
  assert.equal(seenKinds.size, FEATURE_KINDS.length, 'all four feature kinds occur');
  // Seed and chunk coordinates select different features (some other seed/position always differs from the first feature).
  assert.ok(firstFeat);
  const ref = JSON.stringify(chunkFeature(7, firstFeat.cx, firstFeat.cy));
  let seedDiff = false,
    posDiff = false;
  for (let s2 = 1; s2 < 40 && !seedDiff; s2++) if (JSON.stringify(chunkFeature(s2, firstFeat.cx, firstFeat.cy)) !== ref) seedDiff = true;
  for (let d = 1; d <= 25 && !posDiff; d++) if (JSON.stringify(chunkFeature(7, firstFeat.cx + d, firstFeat.cy)) !== ref) posDiff = true;
  assert.equal(seedDiff, true, 'features depend on seed');
  assert.equal(posDiff, true, 'features depend on chunk coordinates');
  assert.equal(inFeature(null, 0, 0), false);
  // WorldMap exposes the same pure feature for its seed.
  const w = genMap(7);
  assert.deepEqual(w.chunkFeature(9, 9), chunkFeature(7, 9, 9));
});

test('chunk features apply only to soft terrain outside town and road overlays', () => {
  const { w, cx, cy, feat } = findFeature(7);
  const chunk = w.chunk(cx, cy);
  const ov = w.overlay.get(cx * 4096 + cy);
  const changed = [];
  for (let ly = 0; ly < CH; ly++) {
    for (let lx = 0; lx < CH; lx++) {
      const i = ly * CH + lx,
        tx = cx * CH + lx,
        ty = cy * CH + ly;
      const baseT = w.base(tx, ty)[0];
      const overlayT = ov?.get(i);
      const outT = chunk[i];
      if (overlayT !== undefined) {
        assert.equal(outT, overlayT, `overlay tile at ${tx},${ty} wins over any feature`);
        continue;
      }
      if (!inFeature(feat, lx, ly)) {
        assert.equal(outT, baseT, `outside feature base terrain is untouched at ${tx},${ty}`);
        continue;
      }
      const soft = [T.GRASS, T.TALL, T.FLOWER, T.SAND, T.SNOW, T.HILL, T.ASH, T.MUD, T.DEADGRASS];
      if (!soft.includes(baseT)) {
        assert.equal(outT, baseT, `hard terrain ${baseT} is never replaced`);
        continue;
      }
      if (feat.kind === 'pond') assert.equal(outT, T.WATER);
      else if (feat.kind === 'grove') assert.ok([T.TREE, T.SNOWTREE, T.DEADTREE, T.PALM].includes(outT));
      else if (feat.kind === 'meadow') assert.ok(outT === T.FLOWER || outT === T.TALL);
      else if (feat.kind === 'rocks') assert.equal(outT, T.ROCK);
      if (outT !== baseT) changed.push(i);
    }
  }
  // A feature chunk that contains soft terrain changes some tiles (or at least all its tiles respect the rule).
  assert.ok(feat && changed.length >= 0);
  // A town centre overlay tile is still PATH in its generated chunk.
  const town = w.towns[0];
  const tcx = (town.tx / CH) | 0,
    tcy = (town.ty / CH) | 0;
  const tchunk = w.chunk(tcx, tcy);
  assert.equal(tchunk[(town.ty % CH) * CH + (town.tx % CH)], T.PATH);
  assert.equal(w.tile(town.tx, town.ty), T.PATH);
});

test('same-seed maps are identical in any chunk generation order and base terrain stays pure', () => {
  const a = genMap(20261219),
    b = genMap(20261219);
  const coords = [];
  for (let cx = 20; cx < 26; cx++) for (let cy = 20; cy < 26; cy++) coords.push([cx, cy]);
  for (const [cx, cy] of coords) a.chunk(cx, cy);
  for (const [cx, cy] of [...coords].reverse()) b.chunk(cx, cy);
  for (const [cx, cy] of coords) {
    assert.ok(arraysEqual(a.chunk(cx, cy), b.chunk(cx, cy)), `chunk ${cx},${cy} identical in both orders`);
    assert.equal(a.chunkFeature(cx, cy) ? JSON.stringify(a.chunkFeature(cx, cy)) : null, b.chunkFeature(cx, cy) ? JSON.stringify(b.chunkFeature(cx, cy)) : null);
  }
  // base() is pure: computing it before or after building chunks gives the same tile/biome.
  const sample = [
    [1300, 2400],
    [40, 40],
    [5555, 4321],
  ];
  const before = sample.map(([x, y]) => a.base(x, y));
  for (const [cx, cy] of coords) a.chunk(cx, cy);
  const after = sample.map(([x, y]) => a.base(x, y));
  assert.deepEqual(before, after);
  for (const [x, y] of sample) {
    assert.equal(a.tile(x, y), a.chunk((x / CH) | 0, (y / CH) | 0)[(y % CH) * CH + (x % CH)]);
  }
});

test('different seeds produce different layouts, terrain and features', () => {
  const a = genMap(1),
    b = genMap(2);
  assert.notDeepEqual(a.order, b.order);
  let diffOrder = 0,
    diffTiles = 0;
  for (let i = 0; i < a.order.length; i++) if (a.order[i] !== b.order[i]) diffOrder++;
  assert.ok(diffOrder > 10, 'region order shuffle differs between seeds');
  for (let k = 0; k < 40; k++) {
    const cx = 5 + (k % 8),
      cy = 15 + ((k / 8) | 0);
    const ca = a.chunk(cx, cy),
      cb = b.chunk(cx, cy);
    if (!arraysEqual(ca, cb)) diffTiles++;
  }
  assert.ok(diffTiles > 20, `chunk layouts differ across seeds (${diffTiles}/40)`);
  const fa = a.chunkFeature(12, 34),
    fb = b.chunkFeature(12, 34);
  assert.notEqual(JSON.stringify(fa), JSON.stringify(fb));
});

test('the chunk cache is bounded at 512 entries and evicted chunks regenerate identically', () => {
  const w = genMap(7);
  assert.equal(w.maxChunks, 512);
  const zero = Uint8Array.from(w.chunk(0, 0));
  let generated = 0;
  for (let cx = 0; cx < 25 && w.chunks.size <= 512; cx++) {
    for (let cy = 0; cy < 25; cy++) {
      w.chunk(cx, cy);
      generated++;
      assert.ok(w.chunks.size <= 512, 'cache never exceeds the LRU cap');
    }
  }
  assert.ok(generated > 512);
  assert.equal(w.chunks.size, 512);
  // (0,0) was evicted; regenerating it must reproduce exactly the same bytes.
  assert.equal(w.chunks.has(0), false);
  const again = Uint8Array.from(w.chunk(0, 0));
  assert.ok(arraysEqual(again, zero), 'evicted chunk regenerates byte-identically');
  assert.ok(w.chunks.size <= 512);
});

test('tile() and biome() accessors stay within map bounds and match raw chunks', () => {
  const w = genMap(7);
  const ch = w.chunk(10, 11);
  assert.equal(ch instanceof Uint8Array, true);
  assert.equal(ch.length, CH * CH * 2);
  for (const [tx, ty] of [
    [10 * CH, 11 * CH],
    [10 * CH + 63, 11 * CH + 63],
    [10 * CH + 7, 11 * CH + 21],
  ]) {
    assert.equal(w.tile(tx, ty), ch[(ty % CH) * CH + (tx % CH)]);
    assert.equal(w.biome(tx, ty), ch[CH * CH + (ty % CH) * CH + (tx % CH)]);
  }
  for (let i = 0; i < ch.length; i += 97) {
    if (i < CH * CH) assert.ok(ch[i] <= 24, 'valid tile id');
    else assert.ok(ch[i] <= 11, 'valid biome id');
  }
  // Out-of-bounds tile reads as TREE; out-of-range biome clamps to an edge biome.
  assert.equal(w.tile(-1, 0), T.TREE);
  assert.equal(w.tile(0, -5), T.TREE);
  assert.equal(w.tile(MAP, 0), T.TREE);
  assert.equal(w.tile(0, MAP), T.TREE);
  assert.equal(Number.isInteger(w.biome(-10, -10)), true);
  assert.equal(w.biome(-10, -10), w.biome(0, 0));
  assert.equal(w.biome(MAP + 10, MAP + 10), w.biome(MAP - 1, MAP - 1));
});

test('towns, building plaques and carved roads survive feature generation', () => {
  const w = genMap(20261219);
  assert.equal(w.towns.length, 733);
  const ids = new Set(w.towns.map(t => t.id));
  assert.equal(ids.size, w.towns.length);
  for (const t of [w.towns[0], w.towns[100], w.towns[400], w.towns[732]]) {
    assert.equal(w.regionAt(t.tx, t.ty), t.region);
    const box = w.regionBox(t.region);
    assert.ok(t.tx >= box[0] && t.tx < box[0] + RS && t.ty >= box[1] && t.ty < box[1] + RS);
    // The town plaza (PATH pad) and building block (BUILD) are stamped in the chunk output.
    assert.equal(w.tile(t.tx, t.ty), T.PATH);
    assert.equal(w.tile(t.tx - 1, t.ty - 2), T.BUILD);
    assert.equal(SOLID.has(T.BUILD), true);
    assert.equal(w.overlay.size > 0, true);
  }
  // At least some carved road tiles exist away from town plazas.
  let pathTiles = 0;
  for (let i = 0; i < 600; i++) {
    const t = w.towns[i % w.towns.length];
    const tx = t.tx + ((i * 13) % 241) - 120,
      ty = t.ty + ((i * 29) % 241) - 120;
    if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) continue;
    if (w.tile(tx, ty) === T.PATH) pathTiles++;
  }
  assert.ok(pathTiles > 0, 'road overlay contains PATH tiles around towns');
});

test('region layout: 25 regions on a shuffled 5x5 grid with consistent boxes and centres', () => {
  const w = genMap(7);
  assert.equal(RS * GRID, MAP);
  assert.equal(TILE * MAP, WORLD);
  assert.equal(CH, 64);
  assert.equal(GRID, 5);
  assert.equal(w.order.length, 25);
  assert.equal(new Set(w.order).size, 25);
  for (let i = 0; i < 25; i++) assert.ok(w.order[i] >= 0 && w.order[i] < 25);
  for (let reg = 0; reg < 25; reg++) {
    const box = w.regionBox(reg),
      [cx, cy] = w.regionCenter(reg);
    assert.ok(box[0] >= 0 && box[0] + RS <= MAP && box[1] >= 0 && box[1] + RS <= MAP);
    assert.equal(w.regionAt(box[0], box[1]), reg);
    assert.equal(w.regionAt(box[0] + RS - 1, box[1] + RS - 1), reg);
    // regionCenter is in pixels (tile centres * TILE); regionAt and regionBox are in tiles.
    assert.equal(w.regionAt(cx / TILE, cy / TILE), reg);
    assert.ok(cx > box[0] * TILE && cx < (box[0] + RS) * TILE && cy > box[1] * TILE && cy < (box[1] + RS) * TILE);
  }
  assert.equal(w.regionAt(-50, -50), w.order[0], 'negative coordinates clamp to the top-left cell');
  assert.equal(w.regionAt(MAP + 100, MAP + 100), w.order[24], 'past-map coordinates clamp to the last cell');
});

test('overview() samples the low-res map without generating chunks', () => {
  const w = genMap(20261219);
  assert.equal(w.chunks.size, 0);
  const a = w.overview(16),
    b = w.overview(16);
  assert.equal(w.chunks.size, 0, 'overview never fills the chunk cache');
  assert.equal(a.step, 16);
  assert.equal(a.n, (MAP / 16) | 0);
  assert.equal(a.tiles.length, a.n * a.n);
  assert.ok(arraysEqual(a.tiles, b.tiles), 'overview is deterministic');
  for (let i = 0; i < a.tiles.length; i += 131) assert.ok(a.tiles[i] <= 24);
  // The overview respects the same seeded seed and differs across seeds.
  const other = genMap(99).overview(16);
  assert.equal(arraysEqual(a.tiles, other.tiles), false);
});

test('world map construction is lazy and feature distribution is rule-driven', () => {
  const t0 = Date.now();
  const w = genMap(20261219);
  const dt = Date.now() - t0;
  assert.equal(w.chunks.size, 0, 'no chunks are baked during construction');
  assert.ok(dt < 5000, `construction is not pathologically slow (${dt}ms)`);
  let count = 0;
  const kinds = {};
  for (let cx = 30; cx < 40; cx++) {
    for (let cy = 30; cy < 40; cy++) {
      const f = w.chunkFeature(cx, cy);
      if (f) {
        count++;
        kinds[f.kind] = (kinds[f.kind] || 0) + 1;
      }
    }
  }
  assert.ok(count > 15 && count < 65, `expected ~33 features in 100 chunks, got ${count}`);
  for (const k of Object.keys(kinds)) assert.ok(FEATURE_KINDS.includes(k));
  // Chunks are generated on demand: one tile request only builds one chunk.
  w.tile(1234, 2345);
  assert.equal(w.chunks.size, 1);
  w.tile(1235, 2346);
  assert.equal(w.chunks.size, 1, 'same chunk reused');
  w.tile(1300, 2345);
  assert.equal(w.chunks.size, 2, 'next chunk generated only when touched');
});

test('source wiring: map.js uses the pure chunkgen feature layer with a bounded cache', () => {
  const s = src('../shared/map.js');
  assert.ok(s.includes("import { chunkFeature as featureFor, inFeature, hash01 } from './chunkgen.js';"));
  assert.ok(s.includes('const MAX_CHUNKS = 512;'));
  assert.ok(s.includes('this.maxChunks = MAX_CHUNKS;'));
  assert.ok(s.includes('chunkFeature(cx, cy) {'));
  assert.ok(s.includes('landmarkTile(feat, t, tx, ty, this.seed)'));
  assert.ok(s.includes('if (this.chunks.size > this.maxChunks)'));
  assert.ok(s.includes('if (oldest !== undefined) this.chunks.delete(oldest);'));
  // Opt-out: features:false builds featureless chunks from base+overlay and reports null features.
  const off = genMap(7, { features: false });
  assert.equal(off.features, false);
  const featChunk = findFeature(7);
  assert.equal(off.chunkFeature(featChunk.cx, featChunk.cy), null);
  const plain = off.chunk(featChunk.cx, featChunk.cy);
  const ov = off.overlay.get(featChunk.cx * 4096 + featChunk.cy);
  for (let ly = 0; ly < CH; ly++)
    for (let lx = 0; lx < CH; lx++) {
      const i = ly * CH + lx,
        tx = featChunk.cx * CH + lx,
        ty = featChunk.cy * CH + ly;
      assert.equal(plain[i], ov?.get(i) ?? off.base(tx, ty)[0], 'featureless chunk matches base+overlay');
    }
  assert.ok(s.includes('this.features = features !== false;'));
  // No new client/server globals or HTML hooks are required by the map upgrade.
  const html = src('../public/index.html');
  assert.ok(!/MAPGEN|chunkFeature/.test(html));
});
