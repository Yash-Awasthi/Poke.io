# Dominant strategies

Measured with `node tools/dominance.mjs` on 2026-12-19, seed 20261126, level 20,
100 seeded repetitions per pair, each played from both sides (600 games, 150
draws, 453 mirrored starters). The source is `data/game.json`; draws are excluded
from n. This sweep was re-run after iteration 21 landed the melee lunge
(`MELEE{lunge:96,step:16}` in `shared/rules.js`, applied by `meleeLunge` in
`shared/world/combat.js`) and the smart-bot feel rules (`BOT_FEEL` and
`reactShot` in `shared/world/ai.js`), plus the iteration-22 close-range lunge
fix (a target already inside the standing slash radius skips the lunge so a
close foe is never overshot); the iteration 10 BR-TYPEMOVES strict
own-type movesets and the BR-EARLYDEPTH `shared/typedMoves.js` tutor table still
apply.

## Method

Three scripted play styles drive the real `World` only through the public client
surface: `addPlayer`/`place`, then `setInput` every tick. The built-in `think`
timer is parked, so each policy owns movement, aim and move choice apart from the
automatic roll below. Both sides are `bot: true` players at the default `normal`
tier, so the per-step `reactShot` check in `shared/world/ai.js` still runs: when
its dodge cooldown is ready, a bot rolls sideways out of a shot predicted to pass
within 12 px of its hitbox over the next 0.25 s, even though every policy passes
`dodge: false`. Both sides use the same species in a match; only the policy
differs. Each pair plays both orientations at the same seed. Matches cap at 1800
ticks (60 s), below the 75 s legendary spawn. Rates are wins / decided with a
Wilson 95% interval (z = 1.96).

- `melee-chase`: close to contact and use the strongest short-range move.
- `ranged-kite`: hold 240-420 px, strafe, use the strongest long-range move.
- `orb-farm`: race levels on orbs; retreat and shoot only when the foe is close.

Position A is the left slot. It won 207/450 decided games, rate 0.460, 95% CI
[0.414, 0.506], so the position check passes.

## Result

| strategy    | wins |   n | win rate | 95% CI         | median ticks | median final level |
| ----------- | ---: | --: | -------: | -------------- | -----------: | -----------------: |
| orb-farm    |  196 | 266 |    0.737 | [0.681, 0.786] |          521 |               24.0 |
| ranged-kite |  157 | 279 |    0.563 | [0.504, 0.620] |          353 |               22.0 |
| melee-chase |   97 | 355 |    0.273 | [0.229, 0.322] |        160.5 |               21.0 |

Median ticks cover all of a strategy's games, draws included.

Pair outcomes (a wins / b wins / draws): melee vs ranged 54/130/16, melee vs farm
43/128/29, ranged vs farm 27/68/105. The two kiting styles draw 105 of their 200
games (52.5%), so that head-to-head rests on 95 decided games. Every strategy
clears the 200 decided-game minimum overall.

## Verdict

Orb-farm and ranged-kite are dominant: their intervals exclude 0.5 and the
position check passes. Melee-chase is dominated.

Why they stay: orb-farm's edge is its level lead (median 24 vs 22 and 21), which
comes from orb XP in `shared/world/progression.js` (`lvlChunk`) and the growth
table in `data/game.json`; since iteration 9, level scales stats only
(`calcStat`), while body radius follows species height alone (`bodySize` in
`shared/world/util.js`). Since iteration 10, movesets are strictly own-type
(`isOwnType` and the `TYPE_TUTOR` ladder in `shared/typedMoves.js`, applied in
`shared/world/progression.js` `startMoves` and `learn`), and the BR-EARLYDEPTH
tutor-table expansion (127 rows, up from 75; every type teaches four damaging
own-type moves by level 5) still applies. Ranged-kite's edge is still projectile
speed and 1.1 s lifetime in `shared/world/combat.js` (`shoot`) against equal move
speed; `KIND` in `shared/rules.js` is an AI engagement hint, not the hit range.
Two iteration 21 changes act on this sweep. A melee swing now lunges up to 96 px
in 16 px steps along the aim line before the slash resolves (`MELEE.lunge` and
`MELEE.step` in `shared/rules.js`, `meleeLunge` in `shared/world/combat.js`),
stopping before lava, solid ground or deep water for non-swimmers; the old
0.12 s dash on a melee swing is gone, and the melee reach checks in
`shared/world/ai.js` and the `kindRange` mirrors in `tools/dominance.mjs` and
`tools/playtest.mjs` add `MELEE.lunge`. The `reactShot` dodge described under
Method gives either bot a roll against incoming shots, which no dominance policy
requests. The R2 catch EXP share
(`CATCH.expShare` in `shared/rules.js`, applied in `shared/world/combat.js`
`winDuel`) never runs here because the sweep spawns no wilds. Against the
iteration-20 sweep, win rates moved orb-farm 0.751 to 0.737, ranged-kite 0.624 to
0.563 and melee-chase 0.185 to 0.273; median levels 22/21/20 to 24/22/21; median
ticks 310/229.5/137 to 521/353/160.5; draws 113 to 150; position A 227/487 at
0.466, 95% CI [0.422, 0.511], to 207/450 at 0.460, 95% CI [0.414, 0.506]; pair
outcomes (melee vs ranged, melee vs farm, ranged vs farm) 40/146/14, 27/149/24,
48/77/75 to 54/130/16, 43/128/29, 27/68/105. Against the iteration-21 sweep
(run before the close-range lunge fix), melee-chase slipped 0.299 to 0.273 and
ranged-kite rose 0.539 to 0.563, because close-range melee hits now land
reliably for both sides. Lowering duel orb XP has not landed and remains an
owner decision.

Reproduce with the command above; the sweep is deterministic for this seed.
