# Climates and environment-native Pokémon

Every tile has a biome and a climate. The biome comes from the seeded world map; the climate adds smooth temperature, humidity and altitude fields on top of that biome's baseline and shapes which wild Pokémon appear and which move types get a small boost. Design record: `docs/loop/designs/climates.md`.

The module `shared/climates.js` is pure and deterministic: the same seed, tile coordinates and biome always give the same climate, in any access order, with no stored grids or shared RNG.

## Climates

| Climate   | Baseline weather sky | Native types           | Character                           |
| --------- | -------------------- | ---------------------- | ----------------------------------- |
| Alpine    | snow                 | ice, flying, rock      | cold, high altitude                 |
| Highland  | clear                | rock, fighting, ground | cool, elevated hills                |
| Temperate | clear                | normal, grass, bug     | mild lowlands and cities            |
| Woodland  | rain                 | grass, bug, fairy      | mild, humid forests                 |
| Wetland   | rain                 | water, poison, ground  | warm, very humid marshes            |
| Tropical  | rain                 | water, fire, dragon    | hot, humid islands and beaches      |
| Arid      | sand                 | ground, fire, rock     | hot, dry deserts                    |
| Volcanic  | sun                  | fire, rock, dragon     | extremely hot, high volcanic ground |
| Cavern    | fog                  | rock, dark, poison     | cool, damp cave climate             |
| Mistlands | fog                  | ghost, psychic, dark   | cool, very humid haunted ground     |

Each climate is a frozen `{ id, n, temp, hum, alt, types, sky }` entry in `CLIMATES`. `climateForBiome(b)` / `CLIMATE_BY_BIOME` give the baseline climate for each of the twelve biomes (Route and City share Temperate; Islands and Beach share Tropical), and `climateById(id)` looks up a climate safely.

## Per-tile climate

`climateAt(seed, tx, ty, biome)` combines the biome baseline with pure hash noise at three tile scales:

- altitude rises or falls up to 900 m within the 0-3200 m range,
- temperature shifts by up to 10 C and cools 0.4 C per 100 m of altitude difference,
- humidity shifts by up to 0.3 within [0, 1],

then picks the nearest climate prototype with a small hysteresis bias toward the biome's own climate. In practice a biome keeps its baseline climate about 90-100% of tiles and transitions to neighboring climates (Woodland, Wetland, Mistlands, Cavern, Highland) along noise belts; extreme environments (Volcanic, Arid, Alpine) stay stable.

## Wild spawn ladder

Wild spawns try, in order:

1. region generation + local biome types + local climate types
2. local biome types
3. local climate types
4. region generation (or a regional form of the line in that region)
5. any eligible species

`typed(base, types, region)` now also checks the typing of regional variants available in that region, so Alolan Rattata can satisfy a dark-type environment and Alolan Raichu a psychic-type environment. Night spawns keep their ghost/dark preference.

## Climate boost and weather

- Moves whose type is native to the current climate gain a 12% power boost (`CLIMATE_BOOST`, `CLIMATE_BOOST_MUL = 1.12`), stacking after the biome's 30% native boost and the regional sky boost.
- Regional skies are now drawn from a pool built from the region's climate histogram (one sky entry per biome in the region mix) with the same single random pick as before.
- `mine(p).climate` reports the player's climate id. The area sign and `#where` line show the biome and climate name, and the world map panel shows the current climate details and each region's climates.

## Where to see it

- Walk between biomes or watch the area sign subtitle and `#where` line: the climate name changes as the noise fields cross a prototype boundary, and the wild Pokémon around you lean toward that climate's types.
- Open the world map: the current climate line sits under the map header and each region row lists its climates.
- Open the Info card while standing in different environments, or check `w.mine(me).climate` in a simulation.

## Developer reference

- `shared/climates.js`: `CLIMATES`, `CLIMATE_BY_ID`, `CLIMATE_BY_BIOME`, `CLIMATE_BOOST`, `CLIMATE_BOOST_MUL`, `CLIMATE_RULE`, `climateForBiome`, `climateById`, `climateFieldsAt`, `climateAt`, `regionClimateCounts`, `regionClimates`, `regionSkyPool`.
- `shared/world/core.js`: `World.climateAt(x, y)` and the climate-weighted `stepSky`.
- `shared/world/ai.js`: `typed(base, types, region)`, `hasRegional(base, region)`, `spawnTiered` ladder.
- `shared/world/combat.js`: climate boost in `powMul`.
- `shared/world/snapshot.js`: `mine.climate`.
- `public/js/main.js`, `public/js/worldmap.js`: area sign, where line, map panel climate line and region climate rows.
- Tests: `node --test test/climate.test.mjs` (12 tests covering the climate table, purity, per-tile lookup, field bounds and coverage, region histograms and sky pools, `stepSky` draws, regional typing, spawn ladder order, real spawn determinism, combat boost, `mine.climate` and client/docs wiring).

## Follow-ups (`BR-CLIMATE-S2`)

Climate-specific ambient effects and audio, seasonal drift of the climate fields, climate-aware orb/treat rewards and trainer pools, a climate codex page, and minimap tinting or map overlays for climate.

## Seasons and climate depth (BR-CLIMATE-S2)

World time drives a deterministic 360 s year (`SEASON.period`): Winter at phase 0 shifts temperature by -4 C and humidity by +0.05, Summer at phase 0.5 shifts temperature by +4 C and humidity by -0.05, and Spring/Autumn are neutral. `World.climateAt` passes `seasonPhase(this.time)` into the pure `climateAt`, so the local climate (and `mine.climate`) drifts seasonally with zero RNG draws; default `climateAt` calls without a season keep the original climate.

- **Treats:** `CLIMATE_TREATS` gives per-climate berry/rare-candy roll cutoffs (`climateTreat(id, roll)`); harsh climates favour rarer treats (volcanic 0.38/0.62/0.76 vs temperate 0.5/0.75/0.87) and `dropTreat` still draws exactly one value.
- **Wild level/aggro:** harsh climates (alpine, highland, arid, volcanic, mist) give wilds +1 level; arid/volcanic ambushers get +2 s aggro (others in that group +1 s), while bots/trainers keep their normal levels.
- **Climate codex:** `CLIMATE_AMBIENT` and `CLIMATE_CODEX` feed the Journey Climate codex section (types, sky, ambient note, current marker, wild level shift) and the world map panel season line.
- **Combined climate + terrain combat:** `terrainCombat` reactions (water conduction, grass/volcano fire patches, snow/ice patches) stack multiplicatively with the biome native boost (1.3), sky boost and `CLIMATE_BOOST` (1.12).

Deferred follow-ups (`BR-CLIMATE-S3`): minimap climate tint/overlay, ambient particle/audio hooks, climate questline/story steps and climate-aware trainer type pools.

## Climate depth S3 (BR-CLIMATE-S3)

- **Minimap tint:** the corner minimap blends each sampled tile's terrain colour toward its current seasonal climate tint (`CLIMATE_TINT`, `climateTintRgb`, strength 0.34) using the same pure `climateAt(seed, tx, ty, biome, seasonPhase(time))` lookup; it refreshes with the existing 700 ms cadence.
- **Ambient particles and sound hooks:** `CLIMATE_AMBIENT_FX` gives each climate a unique particle kind (snow, wind, pollen, leaf, mist, rain, sand, ember, drip or wisp), drift rate and an existing sound cue. `Renderer.drawClimateAmbient` draws them from a separate seeded drop table under the motion `ambientDrops` budget (0 under reduced motion), even when the regional sky is clear. `main.js` plays `climateAmbientCue(me.climate)` once each time the local climate changes.
- **Climate-aware trainer and ambush pools:** ambushers prefer species matching both the trigger types and the local climate before falling back to trigger-only or climate-only pools. Gym/league leaders prefer species matching their gym type and the climate at their home town (never dropping their gym type). Wanderers prefer own type plus local climate for their display species and challenge party using hash-only pools with zero main-RNG draws.
- **Seasonal codex persistence and climate story/survey steps:** `profile.p.climateCodex` stores sanitized `{ climates: { id: seasonMask }, regions: { region: climateMask } }` masks. Walking a climate in any season records it via `climateCodexSee`; each climate records its four seasons and unlocks an original `CLIMATE_STORY` field note. Climate story steps track observing 3 climates, observing one climate in 2 seasons and completing a regional climate survey. Each region's survey lists the climates present in its biome mix (`climateSurveyFor`, `climateSurveyProgress`) and appears in the Journey region rows, while the Journey codex and map panel show recorded counts and story progress.

Design record: `docs/loop/designs/climate-s3.md`. Tests: `node --test test/climate-s3.test.mjs` (8 tests).
