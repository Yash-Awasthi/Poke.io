# Climate depth design (BR-CLIMATE-S2)

Binding requirement: `user_requirement.md` item 9 - "Add climates/biomes and the Pokémon related to each environment."

Status: landed in iteration 37 (`BR-CLIMATE-S2`) as a depth slice on top of `BR-CLIMATE` (iteration 34). Pure module: `shared/climates.js` extensions. World: `shared/world/core.js`, `shared/world/ai.js`. Client: `public/js/main.js` (codex + season display). Tests: `test/climate-s2.test.mjs`.

## Why this slice

`BR-CLIMATE` added the ten-climate pure model, per-tile `climateAt`, the wild spawn ladder, regional sky pools and the 12% climate boost. This slice deepens the model over time and ties climates to treats, wild danger and in-game codex content without adding RNG draws or changing the unseasonal defaults used by existing tests.

## Seasons

- `SEASON { period: 360, tempShift: 4, humShift: 0.05, names: ['Winter','Spring','Summer','Autumn'] }` (360 s matches `DAY` in world/util.js).
- `seasonPhase(time, period = 360)` returns a wrapped `[0,1)` year phase (non-finite time/period -> 0).
- `seasonName(time, period = 360)` returns Winter/Spring/Summer/Autumn by quarter; an optional `isPhase=true` mode accepts a phase directly.
- `seasonOffsets(phase)` gives Winter at phase 0: temp `-4 C`, humidity `+0.05`; Summer at phase 0.5: temp `+4 C`, humidity `-0.05`; Spring/Autumn (0.25/0.75) are neutral.
- `climateFieldsAt(seed, tx, ty, biome, season = null)` and `climateAt(seed, tx, ty, biome, season = null)` apply the offsets only when a season is supplied. Default calls (`null`/omitted) behave exactly as before.
- `World.climateAt(x, y)` passes `seasonPhase(this.time)`, so climate drifts deterministically over world time (no RNG, pure function of time/tile/biome/seed). On the same world time, results are stable; `mine.climate` reflects the current season automatically.

## Treats (`CLIMATE_TREATS`, `climateTreat`)

Frozen cumulative roll cutoffs per climate for oran/sitrus/lum berries (above `lum` is rare-candy). Harsh climates bias toward rarer treats: volcanic `0.38/0.62/0.76` and arid `0.42/0.66/0.80` versus temperate `0.5/0.75/0.87`. `climateTreat(climateId, roll)` is pure and falls back to temperate for unknown/prototype names and 0.5 for non-finite rolls. `WorldAi.dropTreat` uses `climateTreat(this.climateAt(p.x, p.y), r)` with the same single `rand()` draw as before (no extra RNG, distribution changes by climate).

## Wild level and ambush aggression

- `CLIMATE_LEVEL` / `climateLevelShift(id)`: +1 for alpine, highland, arid, volcanic and mist; 0 for mild/unknown climates.
- `CLIMATE_AGGRO` / `climateAggroBonus(id)`: +1 for alpine, highland and mist; +2 for arid and volcanic; 0 otherwise.
- `spawnTiered` computes `cid = this.climateAt(x, y)` before the level (`L = clamp(lvl + lvlShift + (p.wild ? climateLevelShift(cid) : 0), 3, 100)`), so wilds in harsh climates spawn one level higher while bots, trainers and wilds in mild climates keep their old levels. The species filter ladder still uses the same climate id/types.
- `ambush` adds `climateLevelShift(cid)` to the ambush level (clamped 2..100) and sets `w.aggroT = 6 + climateAggroBonus(cid)` so harsh-climate ambushers stay aggressive longer.

## Codex and client UI

- `CLIMATE_AMBIENT` gives a short ambient line per climate; `CLIMATE_CODEX` exposes frozen rows `{id, n, types, sky, ambient, boost, levelShift, aggro, treat}` for UI/docs.
- Journey panel (`openJourney`) gains a `Climate codex` section listing every climate with native types, sky, ambient note, `(here)` marker for the current climate and `wilds +N Lv` for harsh climates.
- World map panel current climate line appends the ambient note, and a new `Season: <name> (<n>% of year) - <sky> sky` line shows the seasonal phase from `snap.t`.
- Existing area sign/where line, region climate rows and HUD climate behavior stay unchanged.

## Combined climate + environmental combat

The two systems stack multiplicatively: `terrainCombat` reacts to tiles/biomes per the environmental combat table (water conduct, grass/volcano fire patches, ice/snow patches), while `powMul` applies biome native boost 1.3, sky boost and `CLIMATE_BOOST` 1.12 for climate-native types. `docs/CLIMATES.md` records the combined table; no change to `terrainCombat.js` was needed.

## Determinism, purity and limits

- Season helpers, `climateTreat`, level/aggro tables and codex rows are pure/frozen; no new RNG draws anywhere. `dropTreat` still draws exactly one value; `climateAt` draws zero.
- Seasonal drift changes climate over world time (360 s cycle); default no-season calls remain byte-identical to the first slice.
- Deferred to follow-ups (`BR-CLIMATE-S3`): minimap climate tint/overlay, climate-specific ambient particles/audio hooks in the renderer, climate steps for questline/story targets, climate-aware trainer/ambush type pools beyond the existing region/typed checks, and climate-season persistence/dashboard.

## Tests

`node --test test/climate-s2.test.mjs` (6 tests): season constants and phase/name/offset purity; seasonal field/climate drift and default unseasonal behavior; World.climateAt seasonal advance with zero RNG; wild level/ambush aggro table and spawn behavior; treat table monotonicity, `climateTreat` boundaries/fallbacks and single-draw `dropTreat`; codex rows and client/docs wiring.
