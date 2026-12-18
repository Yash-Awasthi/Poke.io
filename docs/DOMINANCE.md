# Dominant strategies

Measured with `node tools/dominance.mjs` on 2026-12-18, seed 20261126, level 20,
100 seeded repetitions per pair, each played from both sides (600 games, 453
mirrored starters). The source is `data/game.json`; draws are excluded from n.
This sweep was re-run after the iteration 10 BR-TYPEMOVES strict type-matched
movesets (own-type only, `shared/typedMoves.js` tutor ladder, enforced in
`shared/world/progression.js`).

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

Position A is the left slot. It won 227/459 decided games, rate 0.495, 95% CI
[0.449, 0.540], so the position check passes.

## Result

| strategy    | wins |   n | win rate | 95% CI         | median ticks | median final level |
| ----------- | ---: | --: | -------: | -------------- | -----------: | -----------------: |
| orb-farm    |  192 | 277 |    0.693 | [0.636, 0.745] |          401 |                 23 |
| ranged-kite |  181 | 292 |    0.620 | [0.563, 0.674] |        309.5 |                 22 |
| melee-chase |   86 | 349 |    0.246 | [0.204, 0.294] |        155.5 |                 20 |

Median ticks cover all of a strategy's games, draws included.

Pair outcomes (a wins / b wins / draws): melee vs ranged 42/140/18, melee vs farm
44/123/33, ranged vs farm 41/69/90. The two kiting styles draw 45% of their games,
so that head-to-head rests on 110 decided games. Every strategy clears the 200
decided-game minimum overall.

## Verdict

Orb-farm and ranged-kite are dominant: both intervals exclude 0.5, and the position
check passes. Melee-chase is dominated. No change was made to `shared/rules.js`.

Why they stay: this is bot-level play, and none of the three policies uses the dodge
roll, the game's main anti-projectile tool. Orb-farm's edge is its level lead (median
23 vs 20), which comes from orb XP in `shared/world/progression.js` (`lvlChunk`) and
the growth table in `data/game.json`; since iteration 9, level scales stats only
(`calcStat`), while body radius follows species height alone (`bodySize` in
`shared/world/util.js`). Since iteration 10, movesets are strictly own-type
(`isOwnType` and the `TYPE_TUTOR` ladder in `shared/typedMoves.js`, applied in
`shared/world/progression.js` `startMoves` and `learn`); the ordering, verdict and
median levels (23/22/20) held, while median ticks fell (641.5/475/229.5 to
401/309.5/155.5) and win rates shifted (orb-farm 0.700 to 0.693, ranged-kite 0.669
to 0.620, melee-chase 0.232 to 0.246). Ranged-kite's edge is projectile speed and
1.1 s lifetime in `shared/world/combat.js` (`shoot`) against equal move speed; KIND
in `shared/rules.js` is an AI engagement hint, not the hit range. Melee's only gap
closer is the 0.12 s dash a melee swing triggers (`shared/world/combat.js`), applied
in `shared/world/movement.js`. `shared/rules.js` has no XP, orb, range or speed
lever; its only lever that reaches the level lead is `calcStat` level scaling, which
would rebalance every species and invalidate `docs/BALANCE.md`. The targeted fixes
are an owner decision: lower duel orb XP, add a melee gap closer, or teach bots to
dodge.

Reproduce with the command above; the sweep is deterministic for this seed.
