# Environmental combat

Moves react with the ground under the caster. Landed on branch `loop/iter-15-br-envcombat` (BR-ENVCOMBAT, `user_requirement.md` item 13). Design notes: `docs/loop/designs/environmental-combat.md`.

## How it plays

- **Electric on water:** an Electric move cast from a water surface (or that hits someone standing on a water tile) conducts. The target on water takes 1.25x damage and becomes wet for 4 s; the move then arcs to up to 2 other targets within 170 px of the first hit, each taking a 50% power hit capped at 12% of its max HP. Status moves never react.
- **Fire on grass:** a damaging Fire move cast on grass, tall grass, Route, Forest or anywhere in Volcano leaves a burning patch (radius 70 px, 4 s). Every 0.5 s it burns everything else inside for 8% of max HP and applies burn to anything without a status. The caster is immune; patch damage gives no knockout, streak or EXP.
- **Ice on water or snow:** a damaging Ice move cast on water or Snowfield leaves an ice patch (radius 90 px, 4 s). Non-Ice PokǸmon inside move at 0.5x speed. Ice types ignore it.
- The reaction uses the caster's tile and biome at the moment of the cast. Patches count toward the normal hazard zone budget (120 zones), so a cast over budget leaves no patch.

## Numbers

| Constant (`shared/terrainCombat.js`) | Value                                                    |
| ------------------------------------ | -------------------------------------------------------- |
| `ENV.conduct`                        | `radius 170, scale 0.5, maxTargets 2, bonus 1.25, wet 4` |
| `ENV.firePatch`                      | `radius 70, time 4, tick 0.5, scale 0.08`                |
| `ENV.icePatch`                       | `radius 90, time 4, slow 0.5`                            |

Surfaces: water = `T.WATER` or biomes Islands, Beach, Marsh; grass = `T.GRASS`, `T.TALL` or biomes Forest, Route; snow = `T.SNOW` or biome Snowfield. Fire also reacts in biome Volcano on any tile. `ENV_RULE`: `Terrain reacts to moves: Electric conducts through water, Fire scorches grass and Ice freezes water; native biomes amplify the reaction.` (The `ENV.biomeBoost` 1.15 value is defined but not yet used by combat code.)

## Developer reference

- `shared/terrainCombat.js`: `ENV`, `ENV_RULE`, `surfaceOf()`, `terrainReaction()` — pure, no RNG.
- `shared/world/combat.js`: `envReaction()`; conduction and patch creation in `useMove()`; 1.25x Electric bonus and wet in `hit()`; fire-patch tick and ice-patch skip in `stepAreas()`.
- `shared/world/movement.js`: `speedMul()` applies the 0.5x ice slow for non-Ice types.
- `shared/world/snapshot.js`: zone entries carry `env` (`'fire'` or `'ice'`, else `null`).
- `public/js/render.js`: `drawEnvZoneFx()` draws the rings for `ice`, `fire`, `water` and `grass` env zones; `public/js/main.js`: `envZoneAt()` adds the `ICE FIELD` / `EMBER FIELD` / `WATER` / `GRASS` status badge.
- Client rules: patch damage is blocked in explore (quiet) mode and never touches duelists; it does not exempt teammates. Burn in explore mode is still applied; both are open follow-ups.
- Tests: `node --test test/envcombat.test.mjs` (5 tests; not run by this docs slice).
