# Dominant strategies

Measured with `node tools/dominance.mjs` on 2026-12-18, seed 20261126, level 20,
100 seeded repetitions per pair, each played from both sides (600 games, 453
mirrored starters). The source is `data/game.json`; draws are excluded from n.
This sweep was re-run after the iteration 9 species-accurate, level-independent
normalized body sizes (`user_requirement.md` items 1-3).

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

Position A is the left slot. It won 202/417 decided games, rate 0.484, 95% CI
[0.437, 0.532], so the position check passes.

## Result

| strategy    | wins |   n | win rate | 95% CI         | median ticks | median final level |
| ----------- | ---: | --: | -------: | -------------- | -----------: | -----------------: |
| orb-farm    |  166 | 237 |    0.700 | [0.639, 0.755] |        641.5 |                 23 |
| ranged-kite |  172 | 257 |    0.669 | [0.610, 0.724] |          475 |                 22 |
| melee-chase |   79 | 340 |    0.232 | [0.191, 0.280] |        229.5 |                 20 |

Median ticks cover all of a strategy's games, draws included.

Pair outcomes (a wins / b wins / draws): melee vs ranged 41/139/20, melee vs farm
38/122/40, ranged vs farm 33/44/123. The two kiting styles draw 62% of their games,
so that head-to-head rests on 77 decided games. Every strategy clears the 200
decided-game minimum overall.

## Verdict

Orb-farm and ranged-kite are dominant: both intervals exclude 0.5, and the position
check passes. Melee-chase is dominated. No change was made to `shared/rules.js`.

Why they stay: this is bot-level play, and none of the three policies uses the dodge
roll, the game's main anti-projectile tool. Orb-farm's edge is its level lead (median
23 vs 20), which comes from orb XP in `shared/world/progression.js` (`lvlChunk`) and
the growth table in `data/game.json`; since iteration 9, level scales stats only
(`calcStat`), while body radius follows species height alone (`bodySize` in
`shared/world/util.js`). Ranged-kite's edge is projectile speed and 1.1 s lifetime in
`shared/world/combat.js` (`shoot`) against equal move speed; KIND in
`shared/rules.js` is an AI engagement hint, not the hit range. Melee's only gap
closer is the 0.12 s dash a melee swing triggers (`shared/world/combat.js`), applied
in `shared/world/movement.js`. `shared/rules.js` has no XP, orb, range or speed
lever; its only lever that reaches the level lead is `calcStat` level scaling, which
would rebalance every species and invalidate `docs/BALANCE.md`. The targeted fixes
are an owner decision: lower duel orb XP, add a melee gap closer, or teach bots to
dodge.

Reproduce with the command above; the sweep is deterministic for this seed.
