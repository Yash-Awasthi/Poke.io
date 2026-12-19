# Chunk-based world map generation

The world map is generated lazily in 64×64-tile chunks from pure hashes of the world seed and coordinates. Terrain noise and biome Voronoi cells are computed on demand, towns are a compact registry, town/road overlays are stamped per chunk on demand, and both the chunk and overlay caches are bounded. Each chunk also derives one optional per-biome landmark feature (grove, pond, meadow or rocks), and the renderer adds deterministic chunk-local ground props. Design records: `docs/loop/designs/chunk-mapgen.md` (first slice) and `docs/loop/designs/mapgen-s2.md` (BR-MAP-S2).

## Layout

- Map: `MAP = 6000` tiles square (192,000 px), split into a shuffled 5×5 grid of 25 regions (`RS = 1200` tiles per region).
- Chunks: `CH = 64` tiles; a chunk is a `Uint8Array(64 * 64 * 2)` holding the tile layer followed by the biome layer.
- Terrain: `base(x, y)` and `biomeAt(x, y)` are pure functions of the seed and tile coordinates. Noise fields (`elev`, `det`, `veg`, `warp`) are on-demand numeric hash-lattice bilinear noise (`hashNoise2` + `mix32` in `shared/chunkgen.js`) with the same lattice spacings as before (22, 8, 12 and 20 tiles) — no `Float32Array` grids are allocated. Biome blobs are Voronoi cells of one jittered seed per `SG×SG` block; each cell seed is computed on demand by `biomeSeed(gx, gy)` (pure hash of seed and block coordinates, cached per cell) and the `seeds` getter materialises all 1849 cells only if a caller asks for the full list. Bridges and city terrain are unchanged.
- Towns: the constructor builds only the region shuffle, bridge positions and the compact town registry (`towns`: id, name, region, tx/ty, px x/y, gyms, league, village). Each region draws village names and positions from its own seed-mixed stream (`hash32(seed, 'towns', cell)`), so town placement does not depend on any other region.
- Access: `map.tile(tx, ty)` and `map.biome(tx, ty)` generate only the chunk they touch; out-of-bounds tile reads return `TREE` and biome reads clamp to the nearest edge cell. `map.overview(step)` samples a low-resolution map for minimaps by computing base terrain and marking only step-aligned town/road stamps, without filling either the chunk cache or the overlay cache.

## Lazy per-chunk town/road overlay (BR-MAP-S2)

- Road endpoints are planned lazily per region cell (`_regionPlan(cell)`): each town links to its nearest already-connected neighbour in the region (short spanning tree) and every open region edge links its nearest town to the bridge end. Each road carries its own seed-mixed stream (`hash32(seed, 'road', cell, idx)`), so a single road can be walked in isolation.
- `overlayFor(cx, cy)` builds the overlay `Map` for one 64×64 chunk [local index → tile id] from the towns and roads of the region cells overlapping the chunk: town plazas stamp a 13×11 `PATH` pad (tx-6..tx+6, ty-5..ty+5), buildings stamp a 4×3 `BUILD` block (tx-2..tx+1, ty-3..ty-1), then roads walk their 2×2 `PATH` steps clipped to the chunk interior and never over `BUILD`. Precedence matches the soil rules: stamped tiles always win over base terrain and landmark features.
- `map.overlay` is a bounded cache (`maxOverlays = 512`): only touched chunks get an entry, and the oldest entry is evicted past the cap. Evicted overlays rebuild identically because every town and road is a pure function of the seed, region cell and road index.
- `stamp` / `carve` remain as low-level overlay helpers for compatibility.
- `overview(step)` produces the same step-aligned town/road overlay as `overlayFor` without materialising chunk or overlay entries.

## Chunk landmark features (`shared/chunkgen.js`)

`shared/chunkgen.js` is a pure module with no stored grids, DOM, clocks or shared RNG:

- `hash32(...parts)` (FNV-1a) and `hash01(...parts)` (deterministic float in `[0, 1)`).
- `valueNoise2(seed, x, y, salt)` and `fbm2(seed, x, y, octaves, salt)` — string-hash value noise and fractal noise in `[0, 1]`.
- `mix32(seed, a, b)` and `hashNoise2(seed, salt, x, y)` — numeric lattice hash and bilinear smooth value noise in `[0, 1]` with no stored grid; used by the map's terrain fields.
- `chunkFeature(seed, cx, cy, biome = null)` — one optional landmark per chunk. Roughly one chunk in three (hash divisible by 3) carries a frozen `{ kind, lx, ly, r, aspect }` feature; the centre is kept at least `r + 1` tiles inside the chunk; `r` is 2–5 tiles and `aspect` 0.6–1.2 for an organic ellipse. Featureless chunks return `null`. Geometry is a pure function of `(seed, cx, cy)`; when a biome id is supplied the kind is picked from `BIOME_LANDMARKS[biome]`, otherwise from `FEATURE_KINDS`.
- `BIOME_LANDMARKS` and `landmarkTable(biome)` — frozen per-biome weighted kind tables (for example Forest favours `grove`, Volcano favours `rocks`, Sea and Swamp favour `pond`, City favours `meadow`). Unknown biomes fall back to `FEATURE_KINDS`.
- `inFeature(feature, lx, ly)` — ellipse membership test.
- `PROP_CHUNK = 16`, `PROPS = { max: 2 }`, `PROP_KINDS` and `chunkProps(seed, cx, cy)` — deterministic ambient ground props for one 16×16-tile renderer chunk: a frozen array of 0–2 frozen `{ kind, lx, ly, variant }` entries derived purely from the seed and chunk coordinates.

`WorldMap.featureBiome(cx, cy)` returns the biome id at the chunk's landmark feature centre (using `biomeAt`), and `WorldMap.chunkFeature(cx, cy)` returns the biome-aware feature (`chunkFeature(seed, cx, cy, biome)`). When `WorldMap.chunk(cx, cy)` builds a chunk it applies the feature only to **soft terrain tiles that carry no town/road overlay** (`GRASS`, `TALL`, `FLOWER`, `SAND`, `SNOW`, `HILL`, `ASH`, `MUD`, `DEADGRASS`):

| Feature  | Effect on soft tiles                                                                                                                              |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pond`   | becomes `WATER`, except tiles 4-adjacent to a road, bridge or town tile (overlay or `PATH`/`PAVE`/`BUILD`/`HOUSE`) stay soft                      |
| `grove`  | `BIOME_GROVE[biome]`: `TREE` in Route/Forest/Swamp/Cave/Hills/City, `SNOWTREE` in Snow, `DEADTREE` in Volcano/Haunted, `PALM` in Desert/Sea/Beach |
| `meadow` | grass only becomes `FLOWER` (probability `BIOME_MEADOW[biome]`, default 0.45) or `TALL` by a pure tile hash                                       |
| `rocks`  | becomes `ROCK`                                                                                                                                    |

Roads, buildings, water, lava, trees, rocks and every stamped overlay tile are never replaced. The pond connectivity guard (`pondBlocked`) keeps landmark water from touching or severing roads, bridges and town edges. `overview()` continues to sample base/overlay terrain without generating chunks.

## Bounded caches

- `WorldMap.chunks` keeps at most `maxChunks = 512` generated chunks (4 MiB of tile+biome bytes). When a newly generated chunk pushes the cache past the cap, the oldest generated chunk is evicted. Evicted chunks regenerate byte-identically on the next access because terrain, overlays and features are deterministic pure functions of the seed and coordinates; chunk generation order never changes output.
- `WorldMap.overlay` keeps at most `maxOverlays = 512` stamped chunk overlays with the same oldest-first eviction. Evicted overlays rebuild identically on the next chunk access.

## Construction budget (BR-MAP-S2)

`new WorldMap(seed)` now does only the region shuffle (24 draws), bridge positions (50 draws), Voronoi cell array allocation, cache bookkeeping and the 733-town registry (~5k draws from per-region streams). It allocates no noise grids, walks no roads, stamps no overlay tiles and computes no Voronoi cells. Local Node measurement on seed 7 / 20261219 is about 4–8 ms after JIT warmup (target ≤ 10 ms; previously ~350 ms+ dominated by ~1M noise draws and ~1.08M Map stamps), zero chunks/overlays/Voronoi cells/road plans at construction, and the first `tile()` request materialises only the chunk, overlay, region plan and Voronoi cells it touches.

## Renderer chunk props

`public/js/render.js` imports `chunkProps` and `PROP_CHUNK` from `/shared/chunkgen.js`. In `draw()` (step 1, after terrain chunks and before tree-shake overlays) `drawChunkProps(g, x0, x1, y0, y1)` iterates the visible 16×16-tile chunks, caches each chunk's frozen prop list in `chunkPropsCache` (bounded at 256 entries), skips tiles outside the view or not on wild ground (`PROP_GROUND`: grass, tall, flower, sand, snow, hill, ash, mud, dead grass, swamp, cave, ice) and draws tiny static shapes with `FX_TOKENS` colours for `pebble`, `tuft`, `bloom`, `mushroom`, `shell` and `ember`. Props are capped at 96 per frame, count in `stats.props`, and have no gameplay or collision effect.

## Where to see it

- The world map and minimap draw the same tiles returned by `tile()`/`overview()`; feature landmarks appear as groves, ponds, flower meadows and rock outcrops inside every region's wilds, flavoured by biome.
- Towns, gyms, roads, bridges and city blocks are unchanged in meaning and always win over features at the same tile.
- Small ambient props (blooms, pebbles, tufts, mushrooms, shells, embers) appear on wild ground near the camera.

## Developer reference

- `shared/chunkgen.js`: `CHUNK`, `FEATURE`, `FEATURE_KINDS`, `BIOME_LANDMARKS`, `landmarkTable`, `hash32`, `hash01`, `mix32`, `hashNoise2`, `valueNoise2`, `fbm2`, `chunkFeature`, `inFeature`, `PROP_CHUNK`, `PROPS`, `PROP_KINDS`, `chunkProps`.
- `shared/map.js`: `genMap(seed)`, `WorldMap` (`regionAt`, `regionCenter`, `regionBox`, `elev`, `det`, `veg`, `warp`, `biomeSeed`, `biomeAt`, `base`, `stamp`, `carve`, `layTowns`, `overlayFor`, `featureBiome`, `chunkFeature`, `chunk`, `tile`, `biome`, `overview`, `seeds` getter), `BIOME_GROVE`, `BIOME_MEADOW`, `T`, `SOLID`, `TREES`, `TILE`, `RS`, `GRID`, `MAP`, `WORLD`, `CH`.
- Tests: `node --test test/mapgen.test.mjs` (15 tests covering hash/noise purity and ranges, biome tables and chunk props, feature distribution/shape/determinism, biome-aware kind selection, feature application rules with overlay precedence and the pond connectivity guard, same-seed order-independent generation and `base()` purity, seed differences, bounded chunk and overlay caches with byte-identical regeneration, accessors/bounds/chunk layout, towns/roads/plaques, lazy per-chunk overlay materialisation, region grid consistency, overview without chunk/overlay generation, on-demand construction and touched-only Voronoi/overlay cell work, a pinned byte-identical seed-7 digest, and source wiring including renderer props).
- Opt-out: `new World(data, { mapFeatures: false })` (or `genMap(seed, { features: false })`) turns off decorative landmark features so deterministic harnesses and tools keep fixed baselines; playtest, dominance and tournament pass `mapFeatures: false`, and replays record/forward an optional `mapFeatures: false` flag alongside `story`/`events`.
- Remaining optional follow-ups: chunk diffs/streaming, chunk-local background tint variants, and additional biome-specific prop kinds.
