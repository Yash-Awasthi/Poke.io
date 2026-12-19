# Climate layer and environment-native Pokémon

Binding requirement: `user_requirement.md` item 9 - "Add climates/biomes and the Pokémon related to each environment."

Status: landed in iteration 34 (`BR-CLIMATE`). Modules: `shared/climates.js` (pure climate model and per-tile lookup), `shared/world/core.js` (world climate accessor and climate-weighted regional skies), `shared/world/ai.js` (regional-form typing fix and the five-step wild spawn ladder), `shared/world/combat.js` (`CLIMATE_BOOST` power multiplier), `shared/world/snapshot.js` (`mine.climate`), `public/js/main.js` and `public/js/worldmap.js` (HUD, area sign, map panel and region rows). Tests: `test/climate.test.mjs`.

## Climate model (`shared/climates.js`)

The module is pure: no imports except biome ids, no DOM, no clocks, no shared RNG, no stored grids, no mutation. `CLIMATES` is a frozen list of ten climates, each frozen `{ id, n, temp, hum, alt, types, sky }`:

| id          | Name      | Temp C | Hum  | Alt m | Native types           | Sky   |
| ----------- | --------- | ------ | ---- | ----- | ---------------------- | ----- |
| `alpine`    | Alpine    | -6     | 0.40 | 2200  | ice, flying, rock      | snow  |
| `highland`  | Highland  | 9      | 0.45 | 1100  | rock, fighting, ground | clear |
| `temperate` | Temperate | 16     | 0.55 | 250   | normal, grass, bug     | clear |
| `woodland`  | Woodland  | 18     | 0.75 | 350   | grass, bug, fairy      | rain  |
| `wetland`   | Wetland   | 22     | 0.90 | 20    | water, poison, ground  | rain  |
| `tropical`  | Tropical  | 28     | 0.82 | 10    | water, fire, dragon    | rain  |
| `arid`      | Arid      | 35     | 0.14 | 500   | ground, fire, rock     | sand  |
| `volcanic`  | Volcanic  | 43     | 0.18 | 1400  | fire, rock, dragon     | sun   |
| `cavern`    | Cavern    | 12     | 0.70 | 40    | rock, dark, poison     | fog   |
| `mist`      | Mistlands | 10     | 0.86 | 420   | ghost, psychic, dark   | fog   |

`CLIMATE_BY_ID` is a frozen id lookup (`climateById` returns null for unknown or prototype names). `CLIMATE_BY_BIOME` is index-aligned with biomes: Route/City -> Temperate, Forest -> Woodland, Volcano -> Volcanic, Snowfield -> Alpine, Marsh -> Wetland, Cave -> Cavern, Desert -> Arid, Islands/Beach -> Tropical, Hills -> Highland, Haunted Grounds -> Mistlands; `climateForBiome` falls back to Temperate on unknown input.

`CLIMATE_BOOST` maps each climate id to a frozen `{ type: 1.12 }` row for its native types (`CLIMATE_BOOST_MUL = 1.12`). `CLIMATE_RULE` is the player-facing summary line.

## Per-tile climate (`climateAt`)

`climateAt(seed, tx, ty, biome)` is a total pure function returning one of the frozen climate objects. `climateFieldsAt(seed, tx, ty, biome)` exposes the continuous fields:

- 32-bit integer avalanche hash (`mix32`) and bilinear smooth value noise (`valueNoise`) at three tile scales (temperature 80 tiles, humidity 55, altitude 130). No integer lattice arrays are stored; non-finite coordinates fall back to 0.5.
- Altitude `alt = clamp(base.alt + da * 900, 0, 3200)`.
- Temperature `temp = base.temp + dt * 10 - (alt - base.alt) * 0.004`.
- Humidity `hum = clamp01(base.hum + dh * 0.3)`.
- Classification picks the nearest climate prototype in normalized temperature/humidity/altitude space, with a 0.06 hysteresis bias toward the biome's baseline climate so a biome keeps its baseline climate roughly 90-100% of tiles and shifts to neighboring climates only along noise belts.

Determinism: same seed, tile and biome always return the same climate; access order never matters; different seeds and positions produce different climate fields. Every climate is reachable on every seed sampled, and `climateAt` never draws from the world RNG.

## Region histograms and skies

`regionClimateCounts(mix)` counts the climates represented by a region's biome mix, `regionClimates(mix)` lists the distinct climates most common first (ties in declaration order), and `regionSkyPool(mix, skies)` returns the base `SKIES` plus one sky per biome in the mix using that biome climate's sky. `WorldCore.stepSky` picks from this pool with a single `this.pick` (one RNG draw, plus the existing timer draw per expired region), replacing the old name-matching `own` list. Feed messages for rain, sun, sand, snow and fog are unchanged.

## Wild spawn ladder (`shared/world/ai.js`)

`typed(base, types, region)` now checks the base form's types and, when a region is given, every regional variant of the line available in that region (e.g. Alolan Rattata dark, Alolan Raichu psychic). `hasRegional(base, region)` is a pure existence lookup. Neither draws RNG. `regionalSuffix` still picks the actual suffix with the world RNG once per wild spawn as before.

For wilds in daytime the `spawnTiered` filter ladder is:

1. region generation + biome types + climate types
2. biome types
3. climate types
4. region generation (or a regional form in the region)
5. any starter (the existing `lineAt` fallback)

Night wilds keep the ghost/dark branch (now using regional typing). Ambush and gym/league leader filters pass the region into `typed` as well. Biome and climate checks skip the type requirement when the type list is empty (Route biome).

## Combat boost

`WorldCombat.powMul` multiplies by `CLIMATE_BOOST[this.climateAt(ax, ay)]?.[type] || 1` after the biome native boost (1.3) and sky boost (`SKY_BOOST`). A climate-native type gets 1.12, stacking with other multipliers; moves outside the climate's types are unchanged.

## Client and snapshot surface

- `mine(p).climate` is the climate id string at the player's position (`World.climateAt(x, y)`, pure lookup from seed, tile and biome).
- The area sign subtitle and `#where` line append the climate name after the biome, e.g. `Route - Temperate`.
- The world map panel shows a `Climate:` line with the current climate name, representative temperature/humidity/altitude and favored types.
- `regionRows` adds `climates` (climate names for the region's biome mix) and the map panel renders `Climates: ...` under each region's stats.

## Tests

`node --test test/climate.test.mjs` (12 tests):

1. Ten frozen climates with unique ids, valid numeric fields, types, skies, frozen lookup/boost tables and 1.12 boost rows.
2. Module purity (no RNG/clocks/DOM/timers), biome-to-climate mapping for every biome, unknown and prototype-safe fallbacks.
3. `climateAt` determinism, seed/position dependence, reverse-order access equality, non-finite input totality.
4. Field bounds, smoothness across adjacent tiles, all ten climates reachable and each biome keeping its baseline climate for most tiles.
5. Region climate counts, ordered distinct climate lists and sky pools matching the biome mix.
6. `stepSky` uses the climate pool, draws exactly twice per expired region, stays in the allowed sky set and is seed-deterministic.
7. Regional-form typing for Alolan Rattata/Raichu, zero RNG draws in `typed`/`hasRegional`.
8. `spawnTiered` wild filter order (four explicit filters plus fallback) and the night branch.
9. Real-data spawn pool honoring gen + biome + climate and repeatability for the same seed.
10. `powMul` climate boost ratio 1.12 for volcanic fire vs temperate, unchanged for off-climate types.
11. `mine.climate` validity, stability and movement across climates.
12. `regionRows.climates`, client area sign/map panel wiring and documentation presence.

## Follow-ups (`BR-CLIMATE-S2`)

- More climate-aware world content: climate-specific ambient particles/audio, climate-driven orb or treat tables, climate effects on wild levels or aggression, and an in-game climate codex page.
- Seasonal drift of the climate fields over long world time (keeping determinism and zero extra RNG draws per spawn).
- Extend climate-aware typing to trainer/ambush pools and reward tables, and let climate stack with terrain combat reactions in one documented table.
- Add climate preference to questline discovery targets, story markers and map minimap tinting if desired.
