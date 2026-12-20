// BR-MAP (user_requirement.md item 8): block-by-block / chunk-by-chunk seeded world map generation.
// BR-MAP-S2: on-demand hash noise + biome Voronoi, lazy per-chunk town/road overlays, per-biome landmark tables, renderer chunk props.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { genMap, B, T, TILE, RS, GRID, MAP, WORLD, CH, SOLID, BIOME_GROVE, BIOME_MEADOW } from '../shared/map.js';
import {
  CHUNK,
  FEATURE,
  FEATURE_KINDS,
  BIOME_LANDMARKS,
  PROP_CHUNK,
  PROPS,
  PROP_KINDS,
  chunkFeature,
  chunkProps,
  fbm2,
  hash01,
  hash32,
  hashNoise2,
  inFeature,
  landmarkTable,
  mix32,
  valueNoise2,
} from '../shared/chunkgen.js';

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
const SOFT = [T.GRASS, T.TALL, T.FLOWER, T.SAND, T.SNOW, T.HILL, T.ASH, T.MUD, T.DEADGRASS];
const POND_BLOCK_TILES = [T.PATH, T.PAVE, T.BUILD, T.HOUSE];

test('chunkgen module: hash/noise primitives, biome tables and chunk props are pure and frozen', () => {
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
  // BR-MAP-S2: numeric lattice hash noise used by the map's on-demand terrain fields (no stored grids).
  assert.equal(mix32(7, 3, 4), mix32(7, 3, 4));
  assert.notEqual(mix32(7, 3, 4), mix32(7, 3, 5));
  assert.notEqual(mix32(7, 3, 4), mix32(8, 3, 4));
  for (const [x, y] of [
    [0, 0],
    [1.5, 2.25],
    [123.4, -56.7],
    [5999, 5999],
    [0.25, 0.75],
  ]) {
    const v = hashNoise2(7, 1, x, y);
    assert.ok(v >= 0 && v <= 1, `hashNoise2 in range at ${x},${y}`);
    assert.equal(v, hashNoise2(7, 1, x, y));
  }
  assert.ok(Math.abs(hashNoise2(7, 1, 10, 10) - hashNoise2(7, 1, 10.01, 10)) < 0.05, 'hashNoise2 continuity');
  assert.notEqual(hashNoise2(7, 1, 3.3, 4.4), hashNoise2(8, 1, 3.3, 4.4));
  assert.notEqual(hashNoise2(7, 1, 3.3, 4.4), hashNoise2(7, 2, 3.3, 4.4));
  assert.equal(hashNoise2(7, 1, NaN, 4), 0.5);
  // Per-biome landmark tables: every biome has a frozen non-empty weighted list of valid kinds; unknown ids fall back.
  assert.ok(Object.isFrozen(BIOME_LANDMARKS));
  for (const id of Object.values(B)) {
    assert.ok(Object.hasOwn(BIOME_LANDMARKS, id), `missing landmark table for biome ${id}`);
    const table = BIOME_LANDMARKS[id];
    assert.ok(Object.isFrozen(table) && table.length > 0, `biome ${id} table must be frozen non-empty`);
    for (const k of table) assert.ok(FEATURE_KINDS.includes(k), `biome ${id} table has unknown kind ${k}`);
    assert.equal(landmarkTable(id), table);
    assert.ok(Object.hasOwn(BIOME_GROVE, id), `missing grove tile for biome ${id}`);
    assert.ok(Object.hasOwn(BIOME_MEADOW, id), `missing meadow chance for biome ${id}`);
    assert.ok(BIOME_MEADOW[id] > 0 && BIOME_MEADOW[id] < 1);
  }
  assert.equal(landmarkTable(null), FEATURE_KINDS);
  assert.equal(landmarkTable(999), FEATURE_KINDS);
  assert.ok(
    Object.values(BIOME_LANDMARKS).some(t => JSON.stringify(t) !== JSON.stringify(FEATURE_KINDS)),
    'biome tables differ from the global list',
  );
  assert.ok(new Set(Object.values(BIOME_LANDMARKS).map(t => JSON.stringify(t))).size >= 6, 'biome tables vary across biomes');
  // Renderer chunk props: deterministic frozen lists of 0..PROPS.max frozen entries inside the 16x16 chunk.
  assert.ok(Object.isFrozen(PROP_KINDS) && Object.isFrozen(PROPS));
  assert.equal(PROP_CHUNK, 16);
  assert.ok(PROPS.max >= 1);
  let propTotal = 0;
  const propKinds = new Set();
  for (let cx = 0; cx < 12; cx++)
    for (let cy = 0; cy < 12; cy++) {
      const pa = chunkProps(7, cx, cy),
        pb = chunkProps(7, cx, cy);
      assert.ok(Object.isFrozen(pa));
      assert.equal(JSON.stringify(pa), JSON.stringify(pb), 'chunkProps deterministic');
      assert.ok(pa.length <= PROPS.max);
      propTotal += pa.length;
      for (const p of pa) {
        assert.ok(Object.isFrozen(p));
        assert.ok(PROP_KINDS.includes(p.kind));
        assert.ok(Number.isInteger(p.lx) && p.lx >= 0 && p.lx < PROP_CHUNK);
        assert.ok(Number.isInteger(p.ly) && p.ly >= 0 && p.ly < PROP_CHUNK);
        assert.ok(Number.isInteger(p.variant) && p.variant >= 0 && p.variant <= 3);
        propKinds.add(p.kind);
      }
    }
  assert.ok(propTotal > 0, 'some chunks carry props');
  assert.ok(propKinds.size >= 2, 'prop kinds vary');
  let propSeedDiff = false,
    propPosDiff = false;
  for (let cx = 0; cx < 12 && !propSeedDiff; cx++)
    for (let cy = 0; cy < 12 && !propSeedDiff; cy++) if (JSON.stringify(chunkProps(7, cx, cy)) !== JSON.stringify(chunkProps(8, cx, cy))) propSeedDiff = true;
  assert.equal(propSeedDiff, true, 'props depend on seed');
  for (let cx = 0; cx < 12 && !propPosDiff; cx++)
    for (let cy = 0; cy < 12 && !propPosDiff; cy++) if (JSON.stringify(chunkProps(7, cx, cy)) !== JSON.stringify(chunkProps(7, cx + 13, cy + 5))) propPosDiff = true;
  assert.equal(propPosDiff, true, 'props depend on chunk coordinates');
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
  // BR-MAP-S2: an optional biome picks the kind from that biome's table while geometry stays fixed (null stays null).
  for (let cx = 0; cx < 12; cx++) {
    for (let cy = 0; cy < 12; cy++) {
      const plain = chunkFeature(7, cx, cy);
      for (const biome of Object.values(B)) {
        const f = chunkFeature(7, cx, cy, biome);
        if (!plain) {
          assert.equal(f, null, 'featureless chunks stay featureless for every biome');
          continue;
        }
        assert.ok(BIOME_LANDMARKS[biome].includes(f.kind), `kind ${f.kind} belongs to biome ${biome} table`);
        assert.equal(f.lx, plain.lx);
        assert.equal(f.ly, plain.ly);
        assert.equal(f.r, plain.r);
        assert.equal(f.aspect, plain.aspect);
      }
    }
  }
  // WorldMap picks the biome table at the feature centre and reports the same biome through featureBiome().
  const { w: wf, cx: fcx, cy: fcy, feat } = findFeature(7);
  const biome = wf.featureBiome(fcx, fcy);
  assert.ok(Object.hasOwn(BIOME_LANDMARKS, biome));
  assert.deepEqual(feat, chunkFeature(7, fcx, fcy, biome));
  assert.ok(BIOME_LANDMARKS[biome].includes(feat.kind));
  // Biome tables actually change the kind versus the global list for some chunks.
  let tableChanged = 0;
  for (let cx = 0; cx < 30; cx++)
    for (let cy = 0; cy < 30; cy++) {
      const g = chunkFeature(7, cx, cy);
      if (!g) continue;
      const b = wf.chunkFeature(cx, cy);
      if (b && b.kind !== g.kind) tableChanged++;
      if (b) assert.ok(BIOME_LANDMARKS[wf.featureBiome(cx, cy)].includes(b.kind));
    }
  assert.ok(tableChanged > 20, `biome landmark tables remap feature kinds (${tableChanged} in 30x30 chunks)`);
});

test('chunk features apply only to soft terrain outside town and road overlays', () => {
  const { w, cx, cy, feat } = findFeature(7);
  const chunk = w.chunk(cx, cy);
  const ov = w.overlay.get(cx * 4096 + cy);
  assert.ok(ov, 'the lazy overlay entry exists after chunk generation');
  const changed = [];
  for (let ly = 0; ly < CH; ly++) {
    for (let lx = 0; lx < CH; lx++) {
      const i = ly * CH + lx,
        tx = cx * CH + lx,
        ty = cy * CH + ly;
      const [baseT, biome] = w.base(tx, ty);
      const overlayT = ov.get(i);
      const outT = chunk[i];
      if (overlayT !== undefined) {
        assert.equal(outT, overlayT, `overlay tile at ${tx},${ty} wins over any feature`);
        continue;
      }
      if (!inFeature(feat, lx, ly)) {
        assert.equal(outT, baseT, `outside feature base terrain is untouched at ${tx},${ty}`);
        continue;
      }
      if (!SOFT.includes(baseT)) {
        assert.equal(outT, baseT, `hard terrain ${baseT} is never replaced`);
        continue;
      }
      if (feat.kind === 'pond') {
        if (outT !== T.WATER) {
          // BR-MAP-S2 connectivity guard: a pond leaves a soft tile alone only when it touches a road/bridge/town tile.
          assert.equal(outT, baseT, 'guarded pond tile keeps its soft base tile');
          let touches = false;
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            const nx = lx + dx,
              ny = ly + dy;
            if (nx < 0 || ny < 0 || nx >= CH || ny >= CH) continue;
            const ni = ny * CH + nx;
            if (ov.has(ni) || POND_BLOCK_TILES.includes(w.base(tx + dx, ty + dy)[0])) touches = true;
          }
          assert.equal(touches, true, `guarded pond tile at ${tx},${ty} touches a road/bridge/town tile`);
        }
      } else if (feat.kind === 'grove') {
        assert.equal(outT, BIOME_GROVE[biome], 'grove uses the per-biome tree tile');
        assert.ok([T.TREE, T.SNOWTREE, T.DEADTREE, T.PALM].includes(outT));
      } else if (feat.kind === 'meadow') {
        if (baseT === T.GRASS) assert.ok(outT === T.FLOWER || outT === T.TALL);
        else assert.equal(outT, baseT);
      } else if (feat.kind === 'rocks') assert.equal(outT, T.ROCK);
      if (outT !== baseT) changed.push(i);
    }
  }
  assert.ok(feat && changed.length >= 0);
  // A town centre overlay tile is still PATH in its generated chunk.
  const town = w.towns[0];
  const tcx = (town.tx / CH) | 0,
    tcy = (town.ty / CH) | 0;
  const tchunk = w.chunk(tcx, tcy);
  assert.equal(tchunk[(town.ty % CH) * CH + (town.tx % CH)], T.PATH);
  assert.equal(w.tile(town.tx, town.ty), T.PATH);
});

test('BR-MAP-S2 pond connectivity guard keeps landmark water off roads, bridges and town tiles', () => {
  let ponds = 0,
    guarded = 0,
    water = 0;
  outer: for (let seed = 7; seed < 16; seed++) {
    const w = genMap(seed);
    for (let cx = 0; cx < 30; cx++) {
      for (let cy = 0; cy < 30; cy++) {
        const f = w.chunkFeature(cx, cy);
        if (!f || f.kind !== 'pond') continue;
        ponds++;
        const ch = w.chunk(cx, cy),
          ov = w.overlayFor(cx, cy);
        for (let ly = 0; ly < CH; ly++) {
          for (let lx = 0; lx < CH; lx++) {
            if (!inFeature(f, lx, ly)) continue;
            const i = ly * CH + lx,
              tx = cx * CH + lx,
              ty = cy * CH + ly;
            const baseT = w.base(tx, ty)[0];
            if (ov.has(i) || !SOFT.includes(baseT)) continue;
            let touches = false;
            for (const [dx, dy] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ]) {
              const nx = lx + dx,
                ny = ly + dy;
              if (nx < 0 || ny < 0 || nx >= CH || ny >= CH) continue;
              const ni = ny * CH + nx;
              if (ov.has(ni) || POND_BLOCK_TILES.includes(w.base(tx + dx, ty + dy)[0])) touches = true;
            }
            if (touches) {
              assert.notEqual(ch[i], T.WATER, `pond must not overwrite road/town-adjacent tile ${tx},${ty}`);
              assert.equal(ch[i], baseT);
              guarded++;
            } else {
              assert.equal(ch[i], T.WATER, `open pond tile ${tx},${ty} is water`);
              water++;
            }
          }
        }
        if (guarded > 0) break outer;
      }
    }
  }
  assert.ok(ponds > 0, 'found pond feature chunks');
  assert.ok(guarded > 0, 'found pond tiles cleared by the connectivity guard');
  assert.ok(water > 0, 'found open pond water tiles');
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
    const oa = [...a.overlayFor(cx, cy)].sort((x, y) => x[0] - y[0]),
      ob = [...b.overlayFor(cx, cy)].sort((x, y) => x[0] - y[0]);
    assert.deepEqual(oa, ob, `lazy overlay for chunk ${cx},${cy} identical in both orders`);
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

test('chunk and overlay caches are bounded at 512 entries and evicted entries regenerate identically', () => {
  const w = genMap(7);
  assert.equal(w.maxChunks, 512);
  assert.equal(w.maxOverlays, 512);
  const zero = Uint8Array.from(w.chunk(0, 0));
  const zeroOv = [...w.overlayFor(0, 0)].sort((a, b) => a[0] - b[0]);
  assert.ok(zeroOv.length > 0, 'chunk (0,0) has town/road overlay tiles');
  let generated = 0;
  for (let cx = 0; cx < 25 && w.chunks.size <= 512; cx++) {
    for (let cy = 0; cy < 25; cy++) {
      w.chunk(cx, cy);
      generated++;
      assert.ok(w.chunks.size <= 512, 'cache never exceeds the LRU cap');
      assert.ok(w.overlay.size <= w.maxOverlays, 'overlay cache never exceeds its cap');
    }
  }
  assert.ok(generated > 512);
  assert.equal(w.chunks.size, 512);
  assert.ok(w.overlay.size <= 512);
  // (0,0) was evicted; regenerating it must reproduce exactly the same bytes and overlay.
  assert.equal(w.chunks.has(0), false);
  assert.equal(w.overlay.has(0), false);
  const again = Uint8Array.from(w.chunk(0, 0));
  assert.ok(arraysEqual(again, zero), 'evicted chunk regenerates byte-identically');
  assert.deepEqual(
    [...w.overlayFor(0, 0)].sort((a, b) => a[0] - b[0]),
    zeroOv,
    'evicted overlay regenerates identically',
  );
  assert.ok(w.chunks.size <= 512 && w.overlay.size <= 512);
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
  // The whole plaza is PATH, the 4x3 building block is BUILD and an untouched wild tile nearby is neither.
  const t0 = w.towns[0];
  for (let dy = -5; dy <= 5; dy++)
    for (let dx = -6; dx <= 6; dx++) {
      const inBuild = dx >= -2 && dx <= 1 && dy >= -3 && dy <= -1;
      assert.equal(w.tile(t0.tx + dx, t0.ty + dy), inBuild ? T.BUILD : T.PATH, `town stamp at ${dx},${dy}`);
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
  // A tile that is not in any town box/road stays base terrain (lazy overlay only carries stamped tiles).
  const cw = w.chunk(5, 15);
  const ovw = w.overlayFor(5, 15);
  for (let i = 0; i < CH * CH; i += 113) {
    if (ovw.has(i)) assert.equal(cw[i], ovw.get(i));
    else assert.equal(cw[i], w.base(5 * CH + (i % CH), 15 * CH + ((i / CH) | 0))[0]);
  }
});

test('BR-MAP-S2 lazy overlay: per-chunk stamps are built on demand and stay bounded', () => {
  const w = genMap(7);
  assert.equal(w.overlay.size, 0, 'constructor pre-stamps no overlay chunks');
  assert.equal(w.towns.length, 733);
  // A fresh world only builds overlay entries for chunks it touches.
  w.chunk(5, 15);
  assert.equal(w.overlay.size, 1);
  assert.equal(w.chunks.size, 1);
  const k = 5 * 4096 + 15;
  const ov = w.overlay.get(k);
  assert.ok(ov instanceof Map && ov.size > 0, 'chunk overlay map is materialised on demand');
  // Chunk (5,15) contains a town: its stamps live inside the chunk-local index space and match the chunk bytes.
  const ch = w.chunk(5, 15);
  for (const [i, t] of ov) {
    assert.ok(Number.isInteger(i) && i >= 0 && i < CH * CH);
    assert.ok(t === T.PATH || t === T.BUILD);
    assert.equal(ch[i], t);
  }
  // A far-away wild chunk with no overlay still generates with an empty overlay map.
  const w2 = genMap(7);
  const probe = w2.overlayFor(57, 187);
  assert.equal(probe.size, 0, 'wild chunk (57,187) carries no town/road overlay');
  const w3 = genMap(7);
  const before = w3.overlay.size;
  w3.tile(1234, 2345);
  assert.equal(w3.overlay.size, before + 1, 'touching one tile builds only its chunk overlay');
  w3.tile(1235, 2346);
  assert.equal(w3.overlay.size, before + 1, 'same chunk reuses the cached overlay');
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

test('overview() samples the low-res map without generating chunks or overlays', () => {
  const w = genMap(20261219);
  assert.equal(w.chunks.size, 0);
  const a = w.overview(16),
    b = w.overview(16);
  assert.equal(w.chunks.size, 0, 'overview never fills the chunk cache');
  assert.equal(w.overlay.size, 0, 'overview never fills the lazy overlay cache');
  assert.equal(a.step, 16);
  assert.equal(a.n, (MAP / 16) | 0);
  assert.equal(a.tiles.length, a.n * a.n);
  assert.ok(arraysEqual(a.tiles, b.tiles), 'overview is deterministic');
  for (let i = 0; i < a.tiles.length; i += 131) assert.ok(a.tiles[i] <= 24);
  // The overview respects the same seeded seed and differs across seeds.
  const other = genMap(99).overview(16);
  assert.equal(arraysEqual(a.tiles, other.tiles), false);
  // BR-MAP-S2: overview samples include lazy town/road overlay and match base+overlay at those points (chunk landmark features stay chunk-only).
  const full = genMap(20261219);
  let paths = 0,
    builds = 0;
  for (let i = 0; i < 120; i++) {
    const ix = (i * 53 + 7) % a.n,
      iy = (i * 97 + 13) % a.n;
    const tx = ix * a.step,
      ty = iy * a.step;
    const ovc = full.overlayFor((tx / CH) | 0, (ty / CH) | 0);
    const li = (ty % CH) * CH + (tx % CH);
    const expect = ovc.has(li) ? ovc.get(li) : full.base(tx, ty)[0];
    const v = a.tiles[iy * a.n + ix];
    if (v === T.PATH) paths++;
    if (v === T.BUILD) builds++;
    assert.equal(v, expect, `overview matches base+overlay sample ${ix},${iy}`);
  }
  assert.ok(paths + builds > 0, `overview carries sampled road/town tiles (${paths} path, ${builds} build)`);
  // Town overlay should appear in the sampled overview at 16-aligned samples inside a plaza and a building block.
  const ov16 = w.overview(16);
  let townPath = null,
    townBuild = null;
  for (const t of w.towns) {
    if (!townPath) {
      const lx0 = Math.ceil((t.tx - 6) / 16) * 16,
        lx1 = Math.floor((t.tx + 6) / 16) * 16,
        ly0 = Math.ceil((t.ty - 5) / 16) * 16,
        ly1 = Math.floor((t.ty + 5) / 16) * 16;
      for (let sy = ly0; sy <= ly1 && !townPath; sy += 16)
        for (let sx = lx0; sx <= lx1 && !townPath; sx += 16) {
          const inBuild = sx >= t.tx - 2 && sx <= t.tx + 1 && sy >= t.ty - 3 && sy <= t.ty - 1;
          if (!inBuild) townPath = [sx, sy];
        }
    }
    if (!townBuild) {
      const bx0 = Math.ceil((t.tx - 2) / 16) * 16,
        bx1 = Math.floor((t.tx + 1) / 16) * 16,
        by0 = Math.ceil((t.ty - 3) / 16) * 16,
        by1 = Math.floor((t.ty - 1) / 16) * 16;
      if (bx0 <= bx1 && by0 <= by1) townBuild = [bx0, by0];
    }
    if (townPath && townBuild) break;
  }
  assert.ok(townPath && townBuild, 'found 16-aligned samples inside a town plaza and building block');
  assert.equal(ov16.tiles[(townPath[1] / 16) * ov16.n + townPath[0] / 16], T.PATH);
  assert.equal(ov16.tiles[(townBuild[1] / 16) * ov16.n + townBuild[0] / 16], T.BUILD);
});

test('world map construction is lazy, on demand and feature distribution is rule-driven', () => {
  const t0 = Date.now();
  const w = genMap(20261219);
  const dt = Date.now() - t0;
  assert.equal(w.chunks.size, 0, 'no chunks are baked during construction');
  assert.equal(w.overlay.size, 0, 'no town/road overlays are pre-stamped during construction');
  assert.equal(w.towns.length, 733, 'the compact town registry is ready after construction');
  assert.equal(w._voronoi.find(Boolean), undefined, 'no Voronoi biome cell is computed during construction');
  assert.equal(
    w._regionPlans.every(p => !p),
    true,
    'no road plan is built during construction',
  );
  assert.ok(dt < 250, `construction is near-instant (${dt}ms; BR-MAP-S2 target <= 10 ms on an idle machine)`);
  // The full seeds getter materialises all cells on first access and caches them.
  const seeds = w.seeds;
  assert.equal(seeds.length, w.sgN * w.sgN);
  assert.equal(w.seeds, seeds);
  for (const s of seeds) {
    assert.ok(s.x >= 0 && s.x < MAP && s.y >= 0 && s.y < MAP);
    assert.ok(Number.isInteger(s.b) && s.b >= 0 && s.b <= 11);
  }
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
  // Chunks are generated on demand: one tile request only builds one chunk, one overlay and only the Voronoi cells it touches.
  const fresh = genMap(7);
  assert.equal(fresh._voronoi.find(Boolean), undefined);
  fresh.tile(1234, 2345);
  assert.equal(fresh.chunks.size, 1);
  assert.equal(fresh.overlay.size, 1);
  assert.ok(fresh._regionPlans.filter(Boolean).length <= 1, 'only the touched region plan is built');
  const cells = fresh._voronoi.filter(Boolean).length;
  assert.ok(cells > 0 && cells < fresh.sgN * fresh.sgN, `only touched biome cells are computed (${cells}/${fresh.sgN * fresh.sgN})`);
  fresh.tile(1235, 2346);
  assert.equal(fresh.chunks.size, 1, 'same chunk reused');
  assert.equal(fresh.overlay.size, 1, 'same chunk overlay reused');
  fresh.tile(1300, 2345);
  assert.equal(fresh.chunks.size, 2, 'next chunk generated only when touched');
  assert.equal(fresh.overlay.size, 2, 'next chunk overlay generated only when touched');
});

test('BR-MAP-S2 byte-identical generation: chunks and overlays match across instances and a pinned seed-7 digest', () => {
  const coords = [
    [0, 0],
    [5, 15],
    [9, 9],
    [57, 187],
    [93, 93],
  ];
  const digest = w => {
    let h = 2166136261 >>> 0;
    for (const [cx, cy] of coords) {
      const c = w.chunk(cx, cy);
      for (let i = 0; i < c.length; i++) h = Math.imul(h ^ c[i], 16777619) >>> 0;
      const ov = [...w.overlayFor(cx, cy)].sort((a, b) => a[0] - b[0]);
      for (const [i, t] of ov) h = Math.imul(h ^ ((i * 31 + t) & 255), 16777619) >>> 0;
      h = Math.imul(h ^ ov.length, 16777619) >>> 0;
    }
    return h >>> 0;
  };
  const a = genMap(7),
    b = genMap(7);
  for (const [cx, cy] of [...coords].reverse()) b.chunk(cx, cy);
  for (const [cx, cy] of coords) {
    assert.ok(arraysEqual(a.chunk(cx, cy), b.chunk(cx, cy)), `chunk ${cx},${cy} byte-identical`);
    assert.deepEqual(
      [...a.overlayFor(cx, cy)].sort((x, y) => x[0] - y[0]),
      [...b.overlayFor(cx, cy)].sort((x, y) => x[0] - y[0]),
      `overlay ${cx},${cy} identical`,
    );
  }
  assert.equal(digest(a), digest(b), 'probe digest identical across instances and orders');
  assert.equal(digest(a), 1290527883, 'seed-7 probe digest pin: generation is byte-identical across runs');
});

test('source wiring: map.js uses on-demand chunkgen primitives, lazy overlays, per-biome tables and chunk props', () => {
  const s = src('../shared/map.js');
  const cg = src('../shared/chunkgen.js');
  const r = src('../public/js/render.js');
  assert.ok(s.includes("import { chunkFeature as featureFor, inFeature, hash01, hash32, hashNoise2, mix32 } from './chunkgen.js';"));
  assert.ok(s.includes('const MAX_CHUNKS = 512;'));
  assert.ok(s.includes('const MAX_OVERLAYS = 512;'));
  assert.ok(s.includes('this.maxChunks = MAX_CHUNKS;'));
  assert.ok(s.includes('this.maxOverlays = MAX_OVERLAYS;'));
  assert.ok(s.includes('chunkFeature(cx, cy) {'));
  assert.ok(s.includes('landmarkTile(feat, t, '));
  assert.ok(s.includes('BIOME_GROVE') && s.includes('BIOME_MEADOW'));
  assert.ok(s.includes('overlayFor(cx, cy) {'));
  assert.ok(s.includes('_stampRegionOverlay(cell, m, x0, y0, x1, y1)'));
  assert.ok(s.includes('_regionPlan(cell) {'));
  assert.ok(s.includes('if (this.chunks.size > this.maxChunks)'));
  assert.ok(s.includes('if (this.overlay.size > this.maxOverlays)'));
  assert.ok(s.includes('if (oldest !== undefined) this.chunks.delete(oldest);'));
  assert.ok(s.includes('this.features = features !== false;'));
  // No precomputed full-map noise grids or constructor-time overlay pre-stamping remain.
  assert.ok(!/noiseField\s*\(/.test(s), 'map.js must not precompute noise grids');
  assert.ok(!/Float32Array/.test(s), 'map.js must not allocate Float32Array noise grids');
  assert.ok(s.includes('hashNoise2(this.seed, 1,') && s.includes('biomeSeed(gx, gy)'));
  assert.ok(s.includes('biomeAt(x, y)') && s.includes('featureBiome(cx, cy)'));
  assert.ok(s.includes('pondBlocked(c, ov, i, lx, ly)'));
  // chunkgen owns the per-biome landmark tables, hash noise and chunk props.
  assert.ok(cg.includes('export const BIOME_LANDMARKS'));
  assert.ok(cg.includes('export function landmarkTable'));
  assert.ok(cg.includes('export function hashNoise2'));
  assert.ok(cg.includes('export function mix32'));
  assert.ok(cg.includes('export const PROP_CHUNK = 16;'));
  assert.ok(cg.includes('export function chunkProps(seed, cx, cy)'));
  // Renderer draws the deterministic chunk props over wild ground (terrain helpers live in render-terrain.js).
  const rt = src('../public/js/render-terrain.js');
  assert.ok(rt.includes("from '/shared/chunkgen.js'") && rt.includes('chunkProps'));
  assert.ok(rt.includes('drawChunkProps(g, x0, x1, y0, y1) {'));
  assert.ok(r.includes('this.drawChunkProps(g, x0, x1, y0, y1);'));
  assert.ok(rt.includes('chunkProps(seed, cx, cy)'));
  assert.ok(rt.includes('PROP_GROUND.has(world.tile(tx, ty))'));
  // Opt-out: features:false builds featureless chunks from base+overlay and reports null features.
  const off = genMap(7, { features: false });
  assert.equal(off.features, false);
  const featChunk = findFeature(7);
  assert.equal(off.chunkFeature(featChunk.cx, featChunk.cy), null);
  assert.equal(off.featureBiome(featChunk.cx, featChunk.cy), null);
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
