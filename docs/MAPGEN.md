# Chunk-based world map generation

The world map is generated lazily in 64×64-tile chunks from pure hashes of the world seed and coordinates. Each chunk also derives one optional landmark feature (grove, pond, meadow or rocks) from the seed and chunk position, and the chunk cache is bounded. Design record: `docs/loop/designs/chunk-mapgen.md`.

## Layout

- Map: `MAP = 6000` tiles square (192,000 px), split into a shuffled 5×5 grid of 25 regions (`RS = 1200` tiles per region).
- Chunks: `CH = 64` tiles; a chunk is a `Uint8Array(64 * 64 * 2)` holding the tile layer followed by the biome layer.
- Terrain: `base(x, y)` is a pure function of the seed and tile coordinates (seeded noise fields, region biome mix, Voronoi biome blobs, bridges and city terrain). Towns, plazas, buildings and carved roads are overlay tiles stamped over base terrain and always take precedence.
- Access: `map.tile(tx, ty)` and `map.biome(tx, ty)` generate only the chunk they touch; out-of-bounds tile reads return `TREE` and biome reads clamp to the nearest edge cell. `map.overview(step)` samples a low-resolution map for minimaps without filling the chunk cache.

## Chunk landmark features (`shared/chunkgen.js`)

`shared/chunkgen.js` is a pure module with no stored grids, DOM, clocks or shared RNG:

- `hash32(...parts)` (FNV-1a) and `hash01(...parts)` (deterministic float in `[0, 1)`).
- `valueNoise2(seed, x, y, salt)` — bilinear smooth value noise from lattice hashes, in `[0, 1]`.
- `fbm2(seed, x, y, octaves, salt)` — fractal value noise built from `valueNoise2` with halving amplitudes, normalised to the amplitude sum.
- `chunkFeature(seed, cx, cy)` — one optional landmark per chunk. Roughly one chunk in three (hash divisible by 3) carries a frozen `{ kind, lx, ly, r, aspect }` feature; `kind` is one of `grove`, `pond`, `meadow`, `rocks`; the centre is kept at least `r + 1` tiles inside the chunk; `r` is 2–5 tiles and `aspect` 0.6–1.2 for an organic ellipse. Featureless chunks return `null`.
- `inFeature(feature, lx, ly)` — ellipse membership test.

When `WorldMap.chunk(cx, cy)` builds a chunk it fetches the chunk's feature and applies it only to **soft terrain tiles that carry no town/road overlay** (`GRASS`, `TALL`, `FLOWER`, `SAND`, `SNOW`, `HILL`, `ASH`, `MUD`, `DEADGRASS`):

| Feature  | Effect on soft tiles                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pond`   | becomes `WATER`                                                                                                           |
| `grove`  | grass/tall/flower/hill/ash/mud become `TREE`; snow becomes `SNOWTREE`; dead grass becomes `DEADTREE`; sand becomes `PALM` |
| `meadow` | grass only becomes `FLOWER` (45%) or `TALL` (55%) by a pure tile hash                                                     |
| `rocks`  | becomes `ROCK`                                                                                                            |

Roads, buildings, water, lava, trees, rocks and every stamped overlay tile are never replaced. `WorldMap.chunkFeature(cx, cy)` exposes the pure feature for a chunk. `overview()` continues to sample base/overlay terrain without generating chunks.

## Bounded chunk cache

`WorldMap.chunks` keeps at most `maxChunks = 512` generated chunks (4 MiB of tile+biome bytes). When a newly generated chunk pushes the cache past the cap, the oldest generated chunk is evicted. Evicted chunks regenerate byte-identically on the next access because terrain, overlays and features are deterministic pure functions of the seed and coordinates; chunk generation order never changes output.

## Where to see it

- The world map and minimap draw the same tiles returned by `tile()`/`overview()`; feature landmarks appear as groves, ponds, flower meadows and rock outcrops inside every region's wilds.
- Towns, gyms, roads, bridges and city blocks are unchanged and always win over features at the same tile.

## Developer reference

- `shared/chunkgen.js`: `CHUNK`, `FEATURE`, `FEATURE_KINDS`, `hash32`, `hash01`, `valueNoise2`, `fbm2`, `chunkFeature`, `inFeature`.
- `shared/map.js`: `genMap(seed)`, `WorldMap` (`regionAt`, `regionCenter`, `regionBox`, `base`, `stamp`, `carve`, `layTowns`, `chunkFeature`, `chunk`, `tile`, `biome`, `overview`), `T`, `SOLID`, `TREES`, `TILE`, `RS`, `GRID`, `MAP`, `WORLD`, `CH`.
- Tests: `node --test test/mapgen.test.mjs` (12 tests covering hash/noise purity and ranges, feature distribution/shape/determinism, feature application rules and overlay precedence, same-seed order-independent generation and `base()` purity, seed differences, LRU cap and byte-identical regeneration, accessors/bounds/chunk layout, towns/roads preservation, region grid consistency, overview without chunk generation, lazy chunk construction/feature mix, and source wiring).
- Opt-out: `new World(data, { mapFeatures: false })` (or `genMap(seed, { features: false })`) turns off decorative landmark features so deterministic harnesses and tools keep fixed baselines; playtest, dominance and tournament pass `mapFeatures: false`, and replays record/forward an optional `mapFeatures: false` flag alongside `story`/`events`.
- Follow-ups (`BR-MAP-S2`): on-demand biome Voronoi and compact noise grids so construction approaches the ≤10 ms target; lazy per-chunk town/road overlay instead of pre-stamping all road tiles; chunk-local ambient props/backgrounds in the renderer; larger landmark variety and per-biome feature tables.
