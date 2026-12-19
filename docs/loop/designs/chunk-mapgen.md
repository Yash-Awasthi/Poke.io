# Chunk map generator upgrade design (BR-MAP, first slice)

Binding requirement: `user_requirement.md` item 8 - "Add a vast randomized map generator like Minecraft: generated block by block/chunk by chunk with deterministic seeded logic, not one giant pre-baked chunk, so every area is unique yet rule-driven."

Status: first slice landed in iteration 33. Existing chunked terrain (64x64 lazy chunks, seeded biomes, town/road overlay) was extended with a pure hash-noise module, per-chunk landmark features and a bounded chunk cache: `shared/chunkgen.js`, `shared/map.js`, `test/mapgen.test.mjs`.

## What was already there and what this slice adds

The map already generated 6000x6000 tiles as lazy 64x64 chunks from seeded terrain (`base()`), with 25 shuffled 5x5 regions, Voronoi biome blobs, bridges and pre-stamped town/road overlays. Two gaps remained against item 8 and the BR-MAP card: chunks contained only base terrain (no per-chunk generated content), and the chunk cache grew without bound. This slice adds a pure block/chunk-hash primitive module, one deterministic landmark feature per chunk (about one chunk in three) applied only to soft terrain outside overlays, and an LRU cap of 512 chunks (4 MiB). Terrain, town layout, roads and existing world behavior are otherwise unchanged.

Deferred to `BR-MAP-S2`: making the constructor itself lazy (on-demand biome Voronoi, compact hash-noise fields instead of precomputed Float32Arrays, compact town registry without pre-stamping 3396 overlay chunk maps) to hit the <=10 ms construction target, plus renderer-side chunk props and wider feature tables.

## Module (`shared/chunkgen.js`)

- `CHUNK = 64`, `FEATURE = { chanceDen: 3, minR: 2, maxR: 5 }`, `FEATURE_KINDS = ['grove', 'pond', 'meadow', 'rocks']`.
- `hash32(...parts)` (FNV-1a) and `hash01(...parts)` (float in `[0, 1)`).
- `valueNoise2(seed, x, y, salt = 0)`: bilinear smooth value noise from four lattice hashes `hash01(seed, salt, ix, iy)` etc., with smoothstep weights; returns 0.5 for non-finite coordinates. No stored grid.
- `fbm2(seed, x, y, octaves = 3, salt = 0)`: sums `valueNoise2` at doubling frequencies and halving amplitudes (salt `salt + o*101`), normalised by the amplitude sum; octaves < 1 or non-integer falls back to 1.
- `chunkFeature(seed, cx, cy)`: `h = hash32(seed, 'feature', cx, cy)`; returns null unless `h % 3 === 0`. Kind comes from `(h >>> 3) % 4`, radius `2 + ((h >>> 7) % 4)`, centre coordinates inside the chunk margin `r + 1` using `h >>> 13` and a second hash, and vertical aspect `0.6..1.2` from a third hash. Returns a frozen `{ kind, lx, ly, r, aspect }`.
- `inFeature(feature, lx, ly)`: ellipse test `((lx-x)/r)^2 + ((ly-y)/(r*aspect))^2 <= 1`.

The module is pure (no DOM, clocks, Rand or stored grids) so any chunk can be generated alone, in any order, and byte-identically across runs.

## Integration (`shared/map.js`)

`WorldMap.chunk(cx, cy)` builds the 64x64 tile+biome chunk from `base()` and overlay exactly as before, then for cells without an overlay inside the chunk feature ellipse replaces only soft terrain (`GRASS`, `TALL`, `FLOWER`, `SAND`, `SNOW`, `HILL`, `ASH`, `MUD`, `DEADGRASS`): `pond` -> `WATER`; `grove` -> `TREE` (snow -> `SNOWTREE`, dead grass -> `DEADTREE`, sand -> `PALM`); `meadow` -> `FLOWER` (45%) or `TALL` (55%) from `hash01(seed, 'meadow', tx, ty)` over `GRASS` only; `rocks` -> `ROCK`. Overlay tiles (town plazas, buildings, carved roads) and hard terrain (water, lava, rock, trees, paths, buildings) are never touched, preserving all town, gym and road positions.

`WorldMap` gains `maxChunks = 512` and `chunkFeature(cx, cy)`; after inserting a newly built chunk, if `chunks.size > maxChunks` the oldest Map key is deleted. Evicted chunks rebuild identically next access. `overview(step)` keeps sampling `base`/overlay without filling the cache.

## Opt-out

`genMap(seed, { features: false })` / `new World(data, { mapFeatures: false })` sets `WorldMap.features = false`, makes `chunkFeature()` return null and skips the landmark pass so chunks equal pure base+overlay terrain. Tool harnesses with fixed baselines (playtest, dominance, tournament) pass `mapFeatures: false`; `makeReplay`/`playReplay`/`replayview` record and forward an optional `mapFeatures: false` flag alongside `story` and `events`.

## Determinism, compatibility and performance

- Same seed + any access order produces identical chunk bytes; `base(tx, ty)` remains pure and unaffected by chunk generation; `tile`/`biome` delegate to the cached chunk.
- Different seeds differ in region order, terrain chunks and features.
- Features only alter wild soft terrain, so worlds remain walkable/connected in the same way as before; town overlays take precedence at every tile.
- Memory is bounded: at most 512 chunks retained (64*64*2 bytes each, 4 MiB total).
- Known limits: constructor still precomputes noise fields and town/road overlays (~620 ms in a local sample) and no chunk props are rendered yet; both are `BR-MAP-S2`.
- No snapshot, room, client, CSS or HTML protocol changes.

## Tests and follow-ups

`test/mapgen.test.mjs` (12 tests): pure hash/noise constants/ranges/continuity/seed dependence/source purity; chunk feature determinism, ~1/3 rate, kind coverage, centre margins, radius/aspect bounds, ellipse membership and seed/position dependence; feature application rules with overlay precedence and untouched non-soft terrain; same-seed order-independent chunk bytes and `base()` purity; different seeds changing region order/terrain/features; 512-entry LRU cap with byte-identical regeneration of evicted chunks; `tile`/`biome` accessors, bounds/clamps and chunk layout; town/road/building overlay preservation; region grid/box/centre consistency; `overview()` not generating chunks; lazy construction (zero chunks after `genMap`, one chunk per touched area, ~1/3 feature mix over 100 chunks); and source wiring. Local: 12/12; companion batch of 24 suites (sim/determinism/replay/room/server/static/limits/tokens/theme/a11y/fx-theme/worldmap/bases/activities/questline/achievements/coop/social/hosted/clubs/explore/story/worldevents/trainers) 240/240; `tsc` exit 0.

Folded companion fix: `tryClubs` in `public/js/main.js` now sets `profile.dirty = true` before `profile.save()` after a claim, so club goal claims persist across reloads (audit finding on the iteration-32 slice).

Follow-ups (`BR-MAP-S2`): on-demand biome Voronoi and compact noise grids for a <=10 ms constructor, lazy per-chunk town/road overlay instead of pre-stamped overlay maps, renderer chunk props/backgrounds, per-biome landmark tables, and stronger feature connectivity checks around water.
