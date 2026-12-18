# Dominant strategies

Measured with `node tools/dominance.mjs` on 2026-12-19, seed 20261126, level 20,
100 seeded repetitions per pair, each played from both sides (600 games, 113
draws, 453 mirrored starters). The source is `data/game.json`; draws are excluded
from n. This sweep was re-run after the BR-EARLYDEPTH `shared/typedMoves.js`
tutor-table expansion, which gives every type four damaging own-type moves by
level 5; the iteration 10 BR-TYPEMOVES strict own-type movesets still apply and
are enforced in `shared/world/progression.js`.

## Method

Three scripted play styles drive the real `World` only through the public client
surface: `addPlayer`/`place`, then `setInput` every tick. The built-in `think` is
parked, so each policy owns movement, aim and move choice. Both sides use the same
species in a match; only the policy differs. Each pair plays both orientations at
the same seed. Matches cap at 1800 ticks (60 s), below the 75 s legendary spawn.
Rates are wins / decided with a Wilson 95% interval (z = 1.96).

- `melee-chase`: close to contact and use the strongest short-range move.
- `ranged-kite`: hold 240-420 px, strafe, use the strongest long-range move.
- `orb-farm`: race levels on orbs; retreat and shoot only when the foe is close.

Position A is the left slot. It won 227/487 decided games, rate 0.466, 95% CI
[0.422, 0.511], so the position check passes.

## Result

| strategy    | wins |   n | win rate | 95% CI         | median ticks | median final level |
| ----------- | ---: | --: | -------: | -------------- | -----------: | -----------------: |
| orb-farm    |  226 | 301 |    0.751 | [0.699, 0.796] |          310 |               22.0 |
| ranged-kite |  194 | 311 |    0.624 | [0.569, 0.676] |        229.5 |               21.0 |
| melee-chase |   67 | 362 |    0.185 | [0.148, 0.228] |          137 |               20.0 |

Median ticks cover all of a strategy's games, draws included.

Pair outcomes (a wins / b wins / draws): melee vs ranged 40/146/14, melee vs farm
27/149/24, ranged vs farm 48/77/75. The two kiting styles draw 37.5% of their
games, so that head-to-head rests on 125 decided games. Every strategy clears the
200 decided-game minimum overall.

## Verdict

Orb-farm and ranged-kite are dominant: both intervals exclude 0.5, and the position
check passes. Melee-chase is dominated. No change was made to `shared/rules.js`.

Why they stay: this is bot-level play, and none of the three policies uses the dodge
roll, the game's main anti-projectile tool. Orb-farm's edge is its level lead (median
22 vs 20), which comes from orb XP in `shared/world/progression.js` (`lvlChunk`) and
the growth table in `data/game.json`; since iteration 9, level scales stats only
(`calcStat`), while body radius follows species height alone (`bodySize` in
`shared/world/util.js`). Since iteration 10, movesets are strictly own-type
(`isOwnType` and the `TYPE_TUTOR` ladder in `shared/typedMoves.js`, applied in
`shared/world/progression.js` `startMoves` and `learn`). The BR-EARLYDEPTH
tutor-table expansion (127 rows, up from 75; every type teaches four damaging
own-type moves by level 5) kept the ordering and verdict, while median levels fell
(23/22/20 to 22/21/20), median ticks fell (401/309.5/155.5 to 310/229.5/137) and
win rates shifted (orb-farm 0.693 to 0.751, ranged-kite 0.620 to 0.624, melee-chase
0.246 to 0.185); pair outcomes (melee vs ranged, melee vs farm, ranged vs farm)
moved from 42/140/18, 44/123/33, 41/69/90 to 40/146/14, 27/149/24, 48/77/75.
Ranged-kite's edge is projectile speed and 1.1 s lifetime in `shared/world/combat.js`
(`shoot`) against equal move speed; KIND in `shared/rules.js` is an AI engagement
hint, not the hit range. Melee's only gap closer is the 0.12 s dash a melee swing
triggers (`shared/world/combat.js`), applied in `shared/world/movement.js`.
`shared/rules.js` has no XP, orb, range or speed lever; its only lever that reaches
the level lead is `calcStat` level scaling, which would rebalance every species and
invalidate `docs/BALANCE.md`. The targeted fixes are an owner decision: lower duel
orb XP, add a melee gap closer, or teach bots to dodge.

Reproduce with the command above; the sweep is deterministic for this seed.
