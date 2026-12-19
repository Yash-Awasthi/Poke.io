# Map generator second slice: lazy constructor, per-chunk overlays, biome landmark tables, renderer props (BR-MAP-S2)

Binding requirement: `user_requirement.md` item 8 - "Add a vast randomized map generator like Minecraft: generated block by block/chunk by chunk with deterministic seeded logic, not one giant pre-baked chunk, so every area is unique yet rule-driven."

Status: landed on top of BR-MAP (`docs/loop/designs/chunk-mapgen.md`). Files: `shared/chunkgen.js`, `shared/map.js`, `public/js/render.js`, `test/mapgen.test.mjs`, docs.

## Why this slice

BR-MAP left the constructor precomputing four `Float32Array` noise grids (~1M LCG draws), 1849 Voronoi seeds and ~1.08M town/road Map stamps across 3400 overlay chunk maps (~350-650 ms local), and chunks had no renderer-local ambient content. This slice removes every full-map precomputation from construction and moves work to the chunk, region or road that needs it.

## Design

### On-demand hash noise and Voronoi biome cells

- `shared/chunkgen.js` gains `mix32(seed, a, b)` (integer avalanche hash, uint32) and `hashNoise2(seed, salt, x, y)` (bilinear smooth value noise in `[0, 1)` from four numeric lattice hashes, non-finite → 0.5). No stored grid.
- `WorldMap.elev/det/veg/warp` evaluate `hashNoise2` at the original field spacings (22.06, 8, 12 and 20 tiles; salts 1..4) so terrain thresholds keep their distribution. `_baseAt(x, y)` packs `tile | biome << 8` to avoid a tuple allocation per chunk tile; `base(x, y)` returns `[tile, biome]` as before.
- `WorldMap.biomeSeed(gx, gy)` derives a block's jittered seed and biome pick purely from `(seed, gx, gy)` via `mix32` (jitter in `[0.15, 0.85]`, biome from the region mix at the seed position) and caches it in `_voronoi`. `_baseAt` only touches the 3×3 cells around the warped point. The `seeds` getter materialises the full 1849-cell array only for tools that iterate it (sprite-check).
- `biomeAt(x, y)` exposes the Voronoi biome (including the map-edge and sea-lane overrides) without building a chunk; `chunkFeature` uses it to pick the biome landmark table.

### Lazy per-chunk town/road overlay

- Constructor: region shuffle and bridges still draw 24 + 50 values from `rng(seed)`; the town registry is built from a per-region stream `rng(hash32(seed, 'towns', cell))` (real towns then 22 villages, same spacing rule and same object shape/ids). No noise grids, no Voronoi cells, no road walks, no overlay stamps.
- `_regionPlan(cell)` builds road endpoints on demand: the nearest-linked-neighbour spanning tree over the region's towns plus up to four bridge-end links (same geometry rules as before). Each road gets its own stream `rng(hash32(seed, 'road', cell, idx))`, so any road can be walked without replaying others.
- `overlayFor(cx, cy)` builds the chunk's overlay `Map` (local index → `PATH`/`BUILD`) from the towns and roads of region cells overlapping the chunk: town plazas (13×11 `PATH`), buildings (4×3 `BUILD`), then road walks stamping 2×2 `PATH` steps with the BUILD-protection rule. It caches in `map.overlay` keyed `cx * 4096 + cy`, bounded at `maxOverlays = 512` with oldest-first eviction; `chunk()` calls it and applies the overlay after features so stamped tiles always win.
- `overview(step)` fills low-res base tiles and marks step-aligned town and road stamps into a local sample buffer, matching `overlayFor` output without touching either cache.

### Per-biome landmark tables and pond connectivity

- `shared/chunkgen.js` exports frozen `BIOME_LANDMARKS` weighted kind lists for all 12 biome ids and `landmarkTable(biome)`. `chunkFeature(seed, cx, cy, biome = null)` keeps the same hit rate (hash divisible by 3), margins, radius and aspect derived from `(seed, cx, cy)`, and selects the kind from the biome table when a biome is supplied (global `FEATURE_KINDS` otherwise).
- `WorldMap.featureBiome(cx, cy)` returns the `biomeAt` id at the feature centre; `chunkFeature(cx, cy)` returns the biome-aware feature. `shared/map.js` exports `BIOME_GROVE` (per-biome grove tree tile) and `BIOME_MEADOW` (per-biome flower probability); `landmarkTile(feat, t, tx, ty, seed, biome)` uses both.
- Pond connectivity guard: `pondBlocked` skips a pond tile when any 4-neighbour inside the chunk is an overlay tile or a `PATH`/`PAVE`/`BUILD`/`HOUSE` base tile, so landmark ponds cannot touch or cut roads, bridges and town edges. Feature tiles carry at least a one-tile chunk margin, so neighbours are always inside the chunk.

### Renderer chunk props

- `shared/chunkgen.js` exports `PROP_CHUNK = 16`, `PROPS = { max: 2 }`, `PROP_KINDS` (`pebble`, `tuft`, `bloom`, `mushroom`, `shell`, `ember`) and `chunkProps(seed, cx, cy)`: a frozen list of 0–2 frozen `{ kind, lx, ly, variant }` entries inside the 16×16-tile renderer chunk, purely hashed from seed and chunk coordinates.
- `public/js/render.js` `drawChunkProps(g, x0, x1, y0, y1)` runs after terrain chunks and before tree-shake overlays: visible 16-tile chunk grid, cached frozen prop lists (bounded 256), ground-only tiles (`PROP_GROUND`), tiny static shapes coloured from `FX_TOKENS`, max 96 props/frame, `stats.props`. No gameplay, collision, snapshot or RNG impact.

## Determinism, compatibility and performance

- Byte-identical regeneration: all map values are pure functions of `(seed, coordinates)`; towns use per-region streams and roads per-road streams, so chunk, overlay and overview results do not depend on construction or access order. `test/mapgen.test.mjs` pins an FNV digest over five seed-7 chunks and their overlays (1290527883) and checks it across independent instances and orders.
- World layout changes versus the BR-MAP slice (terrain uses the new hash noise, biome Voronoi cells and town/road streams are seed-mixed per region/road); `base()`, `biomeAt()`, `tile()`, `biome()`, `overview()`, `towns` shape/order/count (733), region shuffle order and bridges remain API-compatible.
- Construction: local Node measurements of `genMap(7)` and `genMap(20261219)` after warmup are ~4–8 ms (first cold call ~11 ms; target ≤ 10 ms), with `chunks.size`, `overlay.size` and materialised Voronoi cells all zero; `test/mapgen.test.mjs` guards `< 250 ms` and all zero-work assertions. Old constructor was ~350 ms+ (over 1M LCG draws, 3400 overlay maps, ~542k stamped tiles).
- Chunk generation stays in the same performance class as before (warm chunk build ~0.2–4 ms in Node; first chunk pays only its region's road plan and intersecting road walks). Overview samples base+overlay (chunk landmarks stay chunk-only) and fills neither cache.
- Feature opt-out (`features: false`) still returns null features and chunks equal to base + overlay; `stamp`/`carve` remain as low-level overlay helpers. No new dependencies, no snapshot/room/client protocol changes.

## Tests and remaining follow-ups

`test/mapgen.test.mjs` (15 tests): chunkgen purity/ranges incl. `mix32`/`hashNoise2`, `BIOME_LANDMARKS`/`BIOME_GROVE`/`BIOME_MEADOW`, `chunkProps`; feature distribution, per-biome kind remapping and geometry invariance; feature application rules with overlay precedence, biome grove tiles, meadow odds and pond guard; dedicated pond connectivity test across seeds; same-seed order-independent chunks/overlays and `base()` purity; seed differences; bounded chunk + overlay caches with byte-identical regeneration; accessors/bounds; town plaza/building/road preservation and lazy overlay checks; region layout; overview without chunk/overlay caches plus sampled base+overlay equality and 16-aligned PATH/BUILD hits; on-demand construction with zero precomputed state and touched-only materialisation; pinned byte-identical digest; source wiring including renderer props and opt-out.

Remaining optional follow-ups: chunk diffs/streaming, chunk-local background tint variants, more biome-specific prop kinds, and server-side chunk streaming if a client ever needs partial chunks.
