# Climate depth S3 design (BR-CLIMATE-S3)

Binding requirement: `user_requirement.md` item 9 - "Add climates/biomes and the Pokemon related to each environment."

Status: landed in iteration 39 (`BR-CLIMATE-S3`) as the third climate slice on top of `BR-CLIMATE` (iteration 34) and `BR-CLIMATE-S2` (iteration 37). Pure module: `shared/climates.js` extensions. World: `shared/world/ai.js`, `shared/world/trainers.js`. Client: `public/js/render.js`, `public/js/main.js`, `public/js/profile.js`. Tests: `test/climate-s3.test.mjs`.

## Why this slice

`BR-CLIMATE` added the ten-climate pure model, per-tile `climateAt`, the wild spawn ladder, regional sky pools and the 12% boost. `BR-CLIMATE-S2` added seasonal drift, climate treats, wild level/aggro tables and a static Journey codex. This slice makes climate visible and playable everywhere else: the corner minimap is tinted by each tile's current seasonal climate, the renderer draws a per-climate ambient particle layer and the client plays a sound hook when the local climate changes, trainers and ambushers draw from climate-aware species pools, the Journey codex persists seasonal discovery across reloads, and per-region climate surveys plus three global climate story steps read that ledger. No world RNG draws or snapshot/mine fields are added.

## Minimap climate tint

- `CLIMATE_TINT` maps every climate id to a frozen `[r, g, b]` triple; `CLIMATE_TINT_MUL = 0.34` is the blend strength.
- `climateTintRgb(rgb, climateId, strength = CLIMATE_TINT_MUL)` blends a packed `0xRRGGBB` terrain colour toward the climate tint with pure integer math. Unknown and prototype climate ids return the base colour, out-of-range strengths clamp to 0..1 and non-finite strengths use the default.
- `Renderer.refreshLocalMini(time = 0)` samples each local minimap tile as before, then when `world.seed` and `world.biome` are available classifies the tile with the pure `climateAt(seed, tx, ty, biome, seasonPhase(time))` and tints `MINI_RGB[tile]` via `climateTintRgb`. `drawMini(snap, me)` passes `snap.t`, so the minimap reflects the current season and refreshes with the existing 700 ms cadence. No colour literals are added to `render.js`.

## Climate ambient particles and sound hooks

- `CLIMATE_AMBIENT_FX` gives each climate a frozen `{ p, cue, rate }` hook: particle kind (`snow`, `wind`, `pollen`, `leaf`, `mist`, `rain`, `sand`, `ember`, `drip`, `wisp`, one unique kind per climate), audio cue and drift rate. `CLIMATE_AMBIENT_CAP = 96`.
- `climateAmbientFx(id)` returns the frozen hook (Temperate fallback for unknown/prototype ids); `climateAmbientCue(id)` returns its cue, always one of the existing `sound.js` `CUE_NAMES` so the sound contract and cue list stay unchanged.
- `Renderer` keeps a separate seeded `cdrops` table (same `rng(0x5eed)` stream as weather drops) and `drawClimateAmbient(cfx, now, dt, M, W, H)` draws the particle kind with existing `SKY`/`FX_TOKENS` colours only. It is budgeted by `M.ambientDrops` (0 under reduced motion, 50 low, 160 high; capped at 96) and clipped with `globalAlpha`.
- `drawSky` no longer returns early for a `clear` sky: sky weather draws first when non-clear, then climate ambient particles follow `me.climate` even under a clear sky.
- `main.js` tracks `lastClimate` in the frame loop and calls `audio.play(climateAmbientCue(me.climate))` once each time the local climate changes (reset on `newLife`). `audio.play` already no-ops before `start()` or while muted.

## Climate-aware trainer and ambush pools

- `WorldAi.ambush`: the ambusher pool ladder is now `gen+trigger+climate -> trigger+climate -> gen+trigger -> trigger -> gen+climate -> climate` (plus the `lineAt` any fallback). Missing trigger types keep the climate-only tiers; unknown climate keeps the original type-only ladder. Level and aggro time still use `climateLevelShift`/`climateAggroBonus` and the same single level roll.
- `WorldAi.wake` (gym leaders, Elite Four, champions): party picks prefer own gym type plus the climate around the leader's home town (`climateAt(L.home[0], L.home[1])`) and region, then own type plus climate, then own type and region, then own type. Leaders never drop their gym type for a climate-only species. Pick draw counts are unchanged.
- `WorldTrainers.wandererDisplaySpecies(region, type, slot, climateId = null)` and `WorldTrainers.wandererPick(t, stage, i)` prefer type + local climate (+ region), then type + climate, then the original type/region ladder, then climate + region / climate, then any. Display species receives `climateAt(x, y)` from `spawnWanderer`; party picks read `climateAt(t.x, t.y)`. Both remain hash-only (`hash32`) with zero main-RNG draws and no extra draws per call.

## Seasonal codex persistence, climate story steps and regional surveys

- `profile.p.climateCodex` is normalized by `climateCodexDefaults` on Profile construction: `{ climates: { [climateId]: seasonMask }, regions: { [regionIndex]: climateMask } }`. Unknown climate ids, non-integer/out-of-range region keys, prototype keys, non-numeric masks and zero masks are dropped; malformed sub-objects collapse cleanly and only own keys are read.
- `seasonIndex(season)` maps season names (case-insensitive) or integers 0..3 to an index, else -1.
- `climateCodexSee(state, climateId, season, region = null)` records one observation. It fails closed (no mutation) on malformed state, unknown/prototype climate ids or invalid seasons; records the seasonal bit in `climates[id]`, and when `region` is a valid 0..24 index also sets the region's survey bit in `regions[region]`. It returns `{ added, first, seasonNew, regionNew, climate, season, seasonName, region }`; `first` marks the first-ever season recorded for that climate. Repeat observations add nothing.
- `climateSurveyFor(region)` and `climateSurveyProgress(state, region)` define each region's climate survey from `regionClimates(REGIONS[region].mix)`: the checklist of climates present in that region's biome mix and how many are recorded in `regions[region]`.
- `CLIMATE_STORY` adds one original field note per climate, shown once that climate is recorded. `CLIMATE_STORY_GOALS` and `climateStoryProgress(state)` produce the three ordered climate story steps: observe 3 different climates, observe one climate in 2 seasons, and complete a regional climate survey; plus rows per climate with their four-season checklist, counts (climates, season entries, surveyed regions) and totals (10 climates, 40 season entries). Read-only and tolerant of malformed ledgers.
- `CLIMATE_CODEX_RULE` and `CLIMATE_FEED` (`first`, `season`, `survey`) provide the codex rule and narration lines.
- `main.js` `tryClimateCodex(me)` runs in the 1 Hz block next to `tryQuestline`: it normalizes the ledger, skips dead or Battle Royale players, derives the season index from `seasonName(snap.t)`, records `me.climate` with `me.region`, narrates a first climate record (with field note) or a new seasonal entry via `say`/`feed`, announces a newly completed regional survey, marks the profile dirty and saves.
- Journey's Climate codex section now shows recorded counts, the three story steps, every climate with its seen seasons and field note (existing types/sky/ambient/level-shift line and `(here)` marker kept), and every region row gains a `Climate survey n/need: ...` checklist next to the Trail line. The Journey header and map panel gain codex summary lines.

## Determinism, purity and limits

- All new climate helpers are pure and frozen where they are tables; no DOM, clocks or RNG. `climateCodexSee` mutates only the caller's ledger on success.
- No new world RNG draws: ambush/wake/wanderer pools reuse existing draws/hashes; renderer particles use their own seeded table; client audio/codex are presentation/profile only. Snapshot and `mine()` shapes are unchanged.
- Limits: the world-map overview (`miniBg`) is not climate-tinted (only the corner minimap is) to avoid generating every chunk at startup; climate story steps are profile-driven like quests/achievements; no server-side codex validation.

## Tests

`test/climate-s3.test.mjs` (8 tests): minimap tint table/blending bounds/season shift and renderer wiring; ambient hook table, unique particle kinds, cue validity and client wiring; climate-aware ambush filter ladder; leader and wanderer climate-aware pool ordering with zero RNG draws; codex sanitizer/record masks and prototype safety; regional survey and story step progress; Profile codex normalization and reload persistence; client/renderer/docs wiring.
