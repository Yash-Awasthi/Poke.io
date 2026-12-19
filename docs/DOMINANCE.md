# Dominant strategies

Measured with a parallel clone of `node tools/dominance.mjs` on 2026-12-19, seed 20261126, level 20,
100 seeded repetitions per pair, each played from both sides (600 games, 151
draws, 453 mirrored starters). The source is `data/game.json`; draws are excluded
from n. This sweep was re-run after iteration 21 landed the melee lunge
(`MELEE{lunge:96,step:16}` in `shared/rules.js`, applied by `meleeLunge` in
`shared/world/combat.js`), the smart-bot feel rules (`BOT_FEEL` and `reactShot`
in `shared/world/ai.js`), and the BR-FUN-FS redesigns: the waterlogged rule
(`WATER.logged` 0.6 in `powMul`), the boss telegraph kit and stalemate pressure
(`STALEMATE` in `stepStalemate`/`powMul`/`ko`, plus the two-trainer bout hunt in
`think`); the iteration 10 BR-TYPEMOVES strict own-type movesets and the
BR-EARLYDEPTH `shared/typedMoves.js` tutor table still apply.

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

Position A is the left slot. It won 207/449 decided games, rate 0.461, 95% CI
[0.415, 0.507], so the position check passes.

## Result

| strategy    | wins |   n | win rate | 95% CI         | median ticks | median final level |
| ----------- | ---: | --: | -------: | -------------- | -----------: | -----------------: |
| ranged-kite |  148 | 278 |    0.532 | [0.474, 0.590] |        405.5 |               22.0 |
| orb-farm    |  138 | 264 |    0.523 | [0.463, 0.582] |        596.5 |               23.0 |
| melee-chase |  163 | 356 |    0.458 | [0.407, 0.510] |        166.5 |               21.0 |

Median ticks cover all of a strategy's games, draws included.

Pair outcomes (a wins / b wins / draws): melee vs ranged 81/104/15, melee vs farm
82/89/29, ranged vs farm 44/49/107. The two kiting styles draw 107 of their 200
games (53.5%), so that head-to-head rests on 93 decided games. Every strategy
clears the 200 decided-game minimum overall.

## Verdict

No dominant strategy: every strategy's interval includes 0.5. Orb-farm and
ranged-kite stay close to even, and melee-chase is no longer dominated (its 95%
lower bound is 0.407 and its upper bound 0.510 includes 0.5).

Why: the BR-FUN-FS waterlogged rule (`WATER.logged` 0.6) cuts follow-up water
damage on a drenched target by 40%, which hits sustained beam kiting harder than
slow heavy melee swings and moves melee-chase from 95/355 (0.268) to 163/356
(0.458); orb-farm falls from 195/264 (0.739) to 138/264 (0.523) and ranged-kite
from 159/279 (0.570) to 148/278 (0.532). Total draws stay at 151/600: the
kiting-pair draws (107) come from both policies orbiting at 250-420 px and
geometrically missing each other rather than healing or rolling, so the stalemate
pressure ramp only acts when a shot lands. Against the baseline sweep (draws 151,
position A 204/449 at 0.454, orb-farm 0.739, ranged-kite 0.570, melee-chase 0.268;
pairs 53/132/15, 42/128/30, 27/67/106) the policy ranking is unchanged but no
strategy clears the dominance bar after the redesign. The popularity of
`melee-chase` as a losing policy was the FS-01 flat spot; lowering duel orb XP
has not landed and remains an owner decision.

Reproduce with the command above; the sweep is deterministic for this seed.
