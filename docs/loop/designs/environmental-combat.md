# Environmental combat (BR-ENVCOMBAT)

Binding requirement: `user_requirement.md` item 13 — "Environmental combat interactions: moves interact with the terrain — Electric moves spread through water, Fire affects/burns grass, and similar per-biome reactions."

Status: landed in the working tree on branch `loop/iter-15-br-envcombat` (`shared/terrainCombat.js`, `shared/world/combat.js`, `shared/world/movement.js`, `shared/world/snapshot.js`, `public/js/render.js`, `public/js/main.js`, `test/envcombat.test.mjs`).

## Before

- Water hits already set `q.wet = 4`, and `combo()` already rewarded wet + Electric (x1.5, "Conducted!") and wet + Ice freeze. No move read the terrain under a cast and no terrain zone existed.
- `movement.js` `speedMul()` already slowed non-Ice types on `T.SWAMP` (0.65x) and `T.SNOW` (0.9x) and sped them on `T.ICE` (1.25x) and `T.PAVE` (1.15x).
- `T` tile ids (`shared/map.js`) and `BIOMES[].n` names (`shared/biomes.js`) existed; hazard `zones` carried no environment tag.

## Constants and terrain mapping

`shared/terrainCombat.js` is pure data and lookups (no imports, RNG, clocks or mutation):

| Constant         | Values                                                   | Lines | Meaning                            |
| ---------------- | -------------------------------------------------------- | ----- | ---------------------------------- |
| `ENV.conduct`    | `radius 170, scale 0.5, maxTargets 2, bonus 1.25, wet 4` | 11    | Water conduction of Electric moves |
| `ENV.firePatch`  | `radius 70, time 4, tick 0.5, scale 0.08`                | 13    | Burning patch left by Fire moves   |
| `ENV.icePatch`   | `radius 90, time 4, slow 0.5`                            | 14    | Ice patch left by Ice moves        |
| `ENV.biomeBoost` | `1.15`                                                   | 15    | Not read by combat code on disk    |

`ENV_RULE` (line 18): `Terrain reacts to moves: Electric conducts through water, Fire scorches grass and Ice freezes water; native biomes amplify the reaction.` Biome sets: `WATER_BIOMES = ['Islands', 'Beach', 'Marsh']`, `GRASS_BIOMES = ['Forest', 'Route']`, `SNOW_BIOMES = ['Snowfield']` (lines 20-22).

`surfaceOf({ tile, biome })` (line 33) returns the first match: `water` for `tile === 3` (`T.WATER`) or a biome in `WATER_BIOMES`; `grass` for `tile === 0` (`T.GRASS`) or `tile === 1` (`T.TALL`) or a biome in `GRASS_BIOMES`; `snow` for `tile === 10` (`T.SNOW`) or biome `Snowfield`; else `none`.

`terrainReaction({ tile, biome, type, damaging })` (line 47) returns `null` unless `damaging` is true and `type` is a string; then `electric` + `water` -> `{ kind: 'conduct', ...ENV.conduct }`, `fire` + (`grass` or `biome === 'Volcano'`) -> `{ kind: 'firePatch', ...ENV.firePatch }`, `ice` + (`water` or `snow`) -> `{ kind: 'icePatch', ...ENV.icePatch }`.

Sim side: `combat.js` `envReaction(type, x, y, damaging)` (line 218) passes `this.tile(x, y)` and `BIOMES[this.biomeAt(x, y)]?.n`. `useMove` resolves `react` once for damaging moves (`m.c !== 'status'`, line 262); status moves never react.

## Reactions

### Electric: water conduction

- **Boost and wet:** in `hit()`, a non-chain Electric hit on a target standing on `T.WATER` sets `conduct` (line 682), multiplies damage by `ENV.conduct.bonus` (1.25x, line 707), and when `dmg > 0` sets `q.wet = ENV.conduct.wet` (4 s, line 735) with a `Conducted!` text fx unless `combo()` already announced it for a target that was wet before the hit. Chain hits (`o.conduct`) get neither the boost nor the wet refresh.
- **Chain:** after the cast resolves (line 362), if the move is damaging Electric and either the caster's tile reacts as `conduct` or a synchronously hit target stood on `T.WATER` (`wetHit`), the caster emits `The water conducts!`. Candidates are living players other than the caster and the first synchronous hit (`primary`), passing `duelOkay(p, q)`, within `170 px` of `primary` (or of the caster when nothing was hit synchronously), sorted by distance then id and sliced to 2. Each is re-validated (alive, still in `players`, still `duelOkay`) before `hit(p, q, m, { pw: (m.p || 40) * 0.5, cap: 0.12, conduct: 1 })` (line 375). `primary`/`wetHit` are recorded in the existing `hitIn` (melee/AOE/quake) and beam loops.
- **No extra RNG:** selection is distance/id only; no `rand()` call is added.

### Fire: burning patch

- A damaging Fire move whose cast point reacts as `firePatch` (grass/`TALL` tile, Forest or Route biome, or any Volcano tile) pushes a zone at the caster rounded to whole pixels when `!overBudget('zone')` (line 379): `r: 70, t: 4, tick: 0, env: 'fire', envTick: 0.5, envScale: 0.08` plus the normal zone fields, and emits `The grass catches fire!`.
- `stepAreas` ticks every zone each 0.5 s. For `env === 'fire'` (line 490) it skips dead players, the owner (`z.o`), anyone failing `duelOkay(a, q)`, and anyone beyond `z.r + q.r * 0.5`. Each other target gets `burn` if it has no status (`applyStatus(q, 'burn', null)`) and loses `q.mh * 0.08` HP via `damage(q, dmg, null)`. The null source gives no kill, streak or EXP credit. The patch bypasses `hit()`: no accuracy, dodge, shield, type, stat, combo or RNG.

### Ice: ice patch

- A damaging Ice move whose cast point reacts as `icePatch` (water or Snowfield) pushes a zone with `r: 90, t: 4, env: 'ice', envTick: 0.5, envScale: 0.5` when under the zone budget (line 395) and emits `The water freezes over!`.
- `stepAreas` skips the normal zone damage loop for `env === 'ice'` (line 501). The slow is in `movement.js` `speedMul()` (line 135): a non-Ice-type player within `z.r + p.r * 0.5` of an `env === 'ice'` zone is multiplied by `z.envScale || 0.5` (0.5x), first matching zone only. Ice types are unaffected.

## Guards and determinism

- **Duel isolation:** `duelOkay(p, q)` guards chain candidates and fire-patch targets; `applyStatus` and `damage` (lines 845, 850, 853) also reject duelists from a null source, so a fire patch never hurts or burns a duelist. The ice slow is not duel-gated.
- **Quiet/explore:** `damage()` returns early for non-wild, non-NPC players when `this.quiet` (line 845), so a fire patch deals no HP damage to trainers in explore mode; the burn status is still applied by `applyStatus`, which has no quiet guard.
- **Teams:** the fire patch passes a null damage source, so `damage()`'s same-team check (line 850, requires `src`) does not exempt teammates.
- **Budgets and stacking:** patches share the existing hazard `zones` array and `overBudget('zone')` cap (`BUDGET.zone = 120`, `shared/world/util.js`); over budget no patch is created. There is no merge or per-patch cap: repeated casts stack separate zones. Ordinary zone expiry (`z.t > 0` filter in `stepAreas`) removes them.
- **No extra RNG:** lookup, chain ordering, patch creation and the fire tick draw no random numbers; fire damage is exactly 8% max HP per 0.5 s tick.

## Snapshot, fx and client

- `snapshot().z` entries include `env: q.env || null` (`snapshot.js` line 60). The sim emits only plain `txt` fx for the three narration lines above.
- `public/js/render.js`: zones with `env` call `drawEnvZoneFx()` after `drawZoneRing()` (line 529, function at 1532). `ENV_ZONE_STYLE` (line 95) covers `ice`, `fire`, `water` and `grass`, using only `fxColors()`/`FX_TOKENS` colours: a tinted floor disc, one or two dashed `fxRing` outlines and deterministic marks (ice snowflakes, fire embers, water ripples, grass tufts) placed from `rng(id)`. Dash drift, alpha pulse and sway are gated by the motion flag; reduced motion draws a static overlay. Only zones passing the existing visibility and `FX_CAPS.drawnZones` checks get an overlay.
- `public/js/main.js`: when the local player stands inside a snapshot zone with `env` (`envZoneAt`, line 876; badge used at line 915), the status bar appends one token-painted badge from `ENV_ZONES` (line 869): `ICE FIELD`, `EMBER FIELD`, `WATER` or `GRASS` with a short title. Env-free snapshots keep the old status key.

## Examples

- **Thunderbolt on a shoreline:** caster on a `water` surface, first target hit on land, two foes within 170 px of it. The two nearest valid foes take a chain hit at 50% power with a 12% max-HP cap; any target standing on `T.WATER` takes 1.25x damage and becomes wet for 4 s.
- **Ember on Route grass:** leaves `The grass catches fire!` and a 70 px patch for 4 s. Every 0.5 s each other entity inside takes 8% max HP and a burn if it had no status; the caster is skipped and nobody earns a knockout.
- **Ice Beam on Snowfield or water:** leaves `The water freezes over!` and a 90 px patch for 4 s; non-Ice players inside move at 0.5x speed while it lasts.
- **Fire move in Volcano:** the Volcano biome alone qualifies for `firePatch`, even on ash, rock, path or lava tiles.

## Tests

`test/envcombat.test.mjs` (5 tests, not run by this docs slice): `node --test test/envcombat.test.mjs`.

- `terrainReaction truth table: tiles and biomes map to conduct, firePatch, icePatch or null`
- `electric hits on a water tile wet the target and deal 1.25x; conduct chains up to two nearby targets`
- `fire on grass leaves a burning patch that ticks damage and burns entities inside only`
- `fire on a non-grass, non-Volcano surface creates no patch; Volcano biome fire does`
- `ice on water creates a slowing patch: non-Ice entities move at 0.5x, Ice types are unaffected, snapshot carries env`

## Risks and follow-ups

- Balance and dominance were not rerun after this change; Electric +25% on water plus chain hits can shift win rates on Island/Beach/Marsh maps.
- `ENV.biomeBoost` (1.15) and the `envTick` zone fields are stored but not read by combat code on disk; the `ENV_RULE` line about native biomes amplifying the reaction is not yet backed by damage code. Either wire the boost or drop the claim.
- The fire patch applies burn in explore mode and ignores Team friendly-fire protection; decide whether both should skip the status.
- The client styles `water` and `grass` env zones that the sim never creates yet; more per-biome reactions are queued (poison in marsh, rock/cave, grass regrowth).
- The fire patch has no per-owner or per-radius cap; many Fire casts can cover an area with overlapping 8%/tick patches.
