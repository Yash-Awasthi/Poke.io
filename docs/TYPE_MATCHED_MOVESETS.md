# Type-matched movesets

Every Pokémon in pokeio fights with moves that match its own type (binding requirements 4 and 12). A form's `t` array in `data/game.json` is the authority: a move is legal for the current form only when its type is one of the form's types. The rule covers starting sets, level-up learns, evolution and temporary Mega/Dynamax/Gigantamax forms, and it applies to starters, wilds, bots, NPCs and party members. Dual types draw from either type (Charizard base is Fire/Flying, Charizard-Mega-X is Fire/Dragon). Status moves are filtered too: every chosen move, damaging or status, must be own-type.

The code is split in three places:

- `shared/typedMoves.js` is pure data and lookups with no imports: `TYPE_NAMES` (the 18 canonical types in `data/game.json` order), `TYPE_TUTOR` (one frozen ladder of `[level, moveId]` rows per type), `isOwnType(types, moveType)`, `tutorEntries(types, lvl)` and `tutorAtLevel(types, lvl)`.
- `shared/world/progression.js` (`WorldProgression`) builds, scores and repairs every moveset: `ownTypePool`, `moveScore`, `setScore`, `bestSet`, `typePool`, `startMoves`, `learn`, `enforceTypes`, `learned`, plus `evolve`, `levelUp`, `pack`, `load` and `pickup`.
- `shared/world/movement.js` (`WorldMovement.step`) restores a timed temporary form and its snapshotted moves when the timer expires. `shared/world/util.js` re-exports `TYPE_TUTOR`, `isOwnType`, `tutorEntries` and `tutorAtLevel`.

## What changed

- **Own-type only.** `isOwnType(types, moveType)` is `Array.isArray(types) && types.includes(moveType)`; any non-array `types` never matches. A pool or learn candidate is accepted only when its id exists in `data.moves` and passes `isOwnType(pk.t, m.t)` for the current form.
- **Status moves are matched too.** No status move is exempt: it is chosen only when its type is own-type. In the tutor table only `growl` (normal, Lv8) is a status move; a status such as Thunder Wave reaches an Electric set only because Jolteon's learnset lists it.
- **Learnset data is unchanged.** Off-type rows such as Charmander's Tackle, Growl, Smokescreen, Dragon Breath, Slash and Dragon Rush stay in `data/game.json` and in the Pokédex move list, but are never picked or learned.
- **Level-up never learns off-type.** `learn` accepts only learnset rows for the current form at the exact level and `tutorAtLevel(pk.t, lvl)` rows, both filtered to own-type.
- **Evolution enforces the new type.** `evolve` re-checks the set against the new form before learning its exact-level moves.
- **Temporary forms snapshot and restore.** Entering Mega/Dynamax/Gigantamax snapshots the base moves and cooldowns and enforces the temporary form's types; reverting restores the snapshot.
- **Deterministic repair.** `enforceTypes(p)` strips off-type moves and refills from the own-type pool without RNG and without setting `p.pending`.

## How sets are chosen

`ownTypePool(moves, pk, lvl, all)` merges the species learnset `pk.m` (rows with `level <= lvl`, or every level when `all` is true) with `tutorEntries(pk.t, lvl)` (or `tutorEntries(pk.t, 999)` when `all` is true). Each candidate must exist in `data.moves` and pass `isOwnType(pk.t, m.t)`. Duplicate move ids keep the lowest level; a learnset row beats a tutor row on a level tie. The result is sorted by level, then source (learnset before tutor), then original index, so pool order is deterministic. `typePool(pk, lvl)` exposes the level-bounded pool.

`moveScore(pk, mv)` rates one move:

- Status moves (`m.c === 'status'`): heal 55, shield 40, weather 45 when its type matches (`isOwnType(pk.t, WEATHER[mv])`, else 15), positive self-boost 35 + 8 × summed positive stages, sleep or paralysis 40, other ailment or zone 30, otherwise 12.
- Damaging moves: `(m.p || 50) * hits * stab * fit * quirks / cooldown(m.pp, m.p) ** 0.35`, where `hits = ((m.mh[0] + m.mh[1]) / 2) * 0.75` when `m.mh[1] > 1` else 1, `stab = 1.5` for own type, `fit = sqrt(attack / other)` clamped to 0.6..1.4 using `pk.s[1]`/`pk.s[3]` for physical or `pk.s[3]`/`pk.s[1]` for special, and quirks 0.9 when `m.dr < 0`, 1.08 when `m.dr > 0`, `m.ail !== 'none'` or `m.fl`.

`setScore(pk, moves)` sums scores over a set: the first status move keeps its score and each later status move is ×0.3; each damaging move is ×0.85 for every earlier damaging move of the same type; a set with no damaging move has its total multiplied by 0.2.

`bestSet(pk, pool)` fills at most 4 slots greedily. For each slot it scores `[...set, mv]` for every unused `mv` in pool order and appends the first strictly highest scorer (`s > bs`, `bs` starts at -1). It never swaps or removes an earlier pick; ties go to the earlier pool entry. A set may hold fewer than 4 moves; that is legal and common at low level.

`startMoves(form, lvl)` returns `[]` for an unknown form and otherwise the first fallback tier that produces a non-empty damaging set (see the fallback ladder). It is called from `reset(p, sp, lvl)` with `lvl + mastery * 8` (mastery from the caught line, clamped 0..5), from `place(...)` in `movement.js` and from `spawnTiered(...)` in `ai.js`.

`learn(p, lvl)` runs on level-up and after evolution. Candidates are learnset rows with `l === lvl` followed by `tutorAtLevel(pk.t, lvl)`, deduplicated in encounter order, and each must pass `isOwnType(pk.t, m.t)`. Known moves are skipped. With fewer than 4 moves, a candidate is appended only when `setScore(pk, [...p.moves, mv]) > setScore(pk, p.moves)`. With 4 moves, every slot is tried as a replacement; the best strictly improving slot (`s > bs`) is replaced, its cooldown is reset to 0, and `learned` emits the message. If no slot strictly improves, the move is skipped.

## Tutor table

`TYPE_TUTOR` holds 75 rows across 18 types, all 75 move ids distinct and present in `data/game.json` with the row's type (node probe: `missing=0 wrongType=0`). `normal` has 6 rows, `fire` 5 and the other 16 types 4 (75 in total). Every type teaches a damaging move at Lv1; `growl` (normal, Lv8) is the only status entry. The table is rendered from `TYPE_TUTOR` with display names from `data/game.json`.

| Type     | Early (Lv1-10)                       | Mid (Lv11-24)                       | Late (Lv25+)      |
| -------- | ------------------------------------ | ----------------------------------- | ----------------- |
| normal   | L1 Tackle, L4 Quick Attack, L8 Growl | L16 Headbutt, L24 Body Slam         | L36 Take Down     |
| fire     | L1 Ember, L4 Fire Spin               | L12 Flame Wheel, L24 Flamethrower   | L36 Fire Blast    |
| water    | L1 Water Gun, L8 Bubble Beam         | L20 Surf                            | L32 Hydro Pump    |
| electric | L1 Thunder Shock, L8 Spark           | L20 Thunderbolt                     | L36 Thunder       |
| grass    | L1 Vine Whip, L8 Razor Leaf          | L20 Seed Bomb                       | L32 Energy Ball   |
| ice      | L1 Powder Snow, L8 Icy Wind          | L20 Ice Beam                        | L36 Blizzard      |
| fighting | L1 Karate Chop                       | L12 Brick Break, L24 Aura Sphere    | L36 Close Combat  |
| poison   | L1 Poison Sting, L8 Acid             | L20 Sludge Bomb                     | L36 Gunk Shot     |
| ground   | L1 Mud-Slap                          | L12 Bulldoze, L24 Earth Power       | L36 Earthquake    |
| flying   | L1 Gust, L8 Wing Attack              | L20 Air Slash                       | L36 Hurricane     |
| psychic  | L1 Confusion                         | L12 Psybeam, L24 Psychic            | L36 Future Sight  |
| bug      | L1 Struggle Bug, L8 Bug Bite         | L20 X-Scissor                       | L36 Megahorn      |
| rock     | L1 Rock Throw                        | L12 Rock Slide, L24 Power Gem       | L36 Stone Edge    |
| ghost    | L1 Lick                              | L12 Shadow Punch, L20 Shadow Ball   | L32 Phantom Force |
| dragon   | L1 Twister                           | L12 Dragon Breath, L24 Dragon Pulse | L40 Draco Meteor  |
| dark     | L1 Bite, L8 Snarl                    | L20 Crunch                          | L32 Dark Pulse    |
| steel    | L1 Metal Claw, L10 Magnet Bomb       | L20 Flash Cannon                    | L32 Iron Head     |
| fairy    | L1 Fairy Wind, L8 Disarming Voice    | L20 Dazzling Gleam                  | L32 Moonblast     |

Tutor level thresholds in code: the first move is Lv1 for every type. Second moves sit at Lv4 (normal, fire), Lv8 (water, electric, grass, ice, poison, flying, bug, dark, fairy), Lv10 (steel) or Lv12 (fighting, ground, psychic, rock, ghost, dragon). Mid-column moves sit at Lv12, Lv16, Lv20 or Lv24; late moves are Lv32, Lv36 or Lv40 (dragon). Every type has an own-type damaging move at Lv1 and at least four tutor entries by Lv40.

`tutorEntries(types, lvl)` walks `types` in order, skips non-string or unknown type names (including object prototype keys such as `toString`), and yields nothing for non-finite or negative levels. Entries with `level <= lvl` are sorted by level (ties keep type order, then table order), and duplicate move ids keep the first occurrence. It returns fresh `[level, moveId]` tuples and never mutates the table. `tutorAtLevel(types, lvl)` filters `tutorEntries(types, lvl)` to `level === lvl`. Examples: `tutorEntries(['fire', 'flying'], 20)` gives `[[1,'ember'],[1,'gust'],[4,'fire-spin'],[8,'wing-attack'],[12,'flame-wheel'],[20,'air-slash']]`; `tutorAtLevel(['water'], 8)` gives `[[8,'bubble-beam']]`; `tutorAtLevel(['water'], 5)` gives `[]`.

## Fallback ladder

`startMoves(form, lvl)` is the fallback contract for missing forms, fixtures and small learnsets. It returns the first tier that gives a non-empty set containing at least one move whose `c !== 'status'`:

1. `bestSet(pk, typePool(pk, lvl))`: own-type learnset rows up to `lvl` plus tutor rows up to `lvl`.
2. `bestSet(pk, ownTypePool(this.d.moves, pk, lvl, true))`: every own-type move the species can ever learn, ignoring level (`tutorEntries(pk.t, 999)`).
3. `bestSet(pk, poolDmg)`: every deduplicated damaging move in the species learnset, off-type allowed, in learnset order. This is the only tier where an off-type move can appear.
4. `['tackle']` when `moves.tackle` exists.
5. The first damaging move id in `Object.keys(moves)`.
6. The first move id in `Object.keys(moves)`.
7. `[]`.

Edge cases: `!pk` returns `[]`; `learn` returns without changes for a missing form; `enforceTypes` returns the existing moves unchanged for a missing form. Tiers 1 and 2 are skipped when they would yield a status-only set. With complete data and valid types, tier 1 or 2 always succeeds because every canonical type has an Lv1 damaging tutor move; tiers 3-7 keep fixture or partial data non-empty and valid. Because `bestSet` only fills slots, a short pool yields a short set, and fewer than four moves is legal.

## Evolution, temporary forms and restore

`recalc(p)` sets `p.types = pk.t` for the current form and resolves `pk = this.d.pokemon[p.form] || this.d.pokemon[this.d.species[p.sp]?.base]`.

- **`evolve(p, to)`** sets `p.sp = to`, `p.form = this.formFor(to, p.rf)`, calls `recalc`, `enforceTypes`, `learn(p, p.lvl)`, `recalc` again, raises `p.exp` to the new species' level floor, and pushes the `evo` fx. During `levelUp(p)`, `learn(p, p.lvl)` runs before the level-evolution check, so a move learned on the level-up level is filtered by the pre-evolution form's types; evolution then repairs the set for the new form.
- **`pickup(p, { k: 'mega' | 'dmax' })`** with `!p.temp` and at least one form sets `p.temp = { k: 'mega' | 'gmax', t: 30 | 20 }`, snapshots `p.temp.moves = p.moves.slice()` and `p.temp.cd = p.cd.slice()`, sets `p.form = this.pick(forms)` (`S.mega`, or `S.gmax || p.form`), calls `recalc` and `enforceTypes`, and pushes the `form` fx.
- **Restore on timer.** In `movement.js` `step(p, dt)`, when `p.temp.t <= 0`, `step` copies the snapshotted `moves` and `cd` back when they are arrays, clears `p.temp`, restores `p.form = this.formFor(p.sp, p.rf)`, calls `recalc`, and runs `enforceTypes` only when the temp had no snapshot array (legacy temp forms).
- **Restore on pack.** `pack(p)` with an active temp form copies the snapshot `moves` and `cd` back when they are arrays, clears `p.temp`, sets `p.form = this.formFor(p.sp, p.rf)`, calls `recalc`, and runs `enforceTypes` only when there was no snapshot array (legacy temp forms), then copies `MON_KEYS` (which includes `moves` and `cd`) into the benched snapshot. The snapshot is already own-type for the base form, so restore is exact.
- **`load(p, m)`** sets `p.temp = null`, clears wet and chain state, calls `recalc`, then calls `enforceTypes` on the loaded moves.

`enforceTypes(p)` is the deterministic repair used by `evolve`, `pickup`, `pack`, `load`, the timer revert and any other set drift. It walks the current moves in order and drops unknown ids, off-type moves and duplicates; survivors keep their order and finite cooldowns (non-finite cooldowns become 0). Any free slots are filled from `bestSet(pk, typePool(pk, lvl))` in that order with cooldown 0. If the result is empty or has no damaging move, it falls back to `startMoves(p.form, lvl)` (first four, cooldowns reset to 0) when that has damage or the set is empty. Cooldowns are padded to 4 with 0. It emits one `learn` fx per added move, pairing the added moves in order with the removed moves in order (`removedExisting[k] ?? null`). It draws no RNG and never sets `p.pending`.

## What players see

- **Pokédex move list.** `card` in `public/js/main.js` calls `moveList(form, live)`. Rows come from `moveRows(data, form)` in `public/js/movelist.js`, which lists the species learnset `pk.m` (deduplicated to the earliest level, sorted by level then name) with level, type, kind, power and cooldown. `moveList` builds `now = new Set(live?.moves || [])` and marks a row `known` when `now.has(r.name)`: the row gets the `known` class (`.card .mvRow.known` in `public/css/app.css`) and its name is prefixed with `✓ `. The highlight follows the live moveset of the Pokémon in hand, so it updates after learning, evolving and reverting. Off-type learnset rows are listed but never marked; tutor moves that are not in the species learnset do not appear in the list.
- **HUD move slots.** `main.js` renders the four `#moves .move` buttons from `me.moves[i]`. A slot with no move is legal and shows `—` with the `empty` class, no type paint and an empty title; cooldown bars use `me.cd[i]`.
- **Messages.** `learned(p, mv, old)` pushes `{ k: 'learn', id: p.id, s }` with `s = "<species> learned <name>!"` or `s = "<species> forgot <old name> and learned <name>!"`; it returns early for bots (`p.bot`). `<species>` is `spName(p)`. `evolve` pushes `{ k: 'evo', id, sp: to, s: "<label> evolved into <new species>!" }` where `label(p)` is `"<player>'s <species>"` (or `Wild ...`/`Legendary ...`). Temp forms push `{ k: 'form', id, s: "<label> Mega Evolved!" | "<label> Dynamaxed!" }`. During evolution and enforcement the `learn` lines are pushed before the `evo` or `form` line.
- **Audio and dialogue.** In `main.js` `onFx`, `learn` with `mine` calls `say(e.s)` and `audio.play('lvl')`; `evo` and `form` with `mine` call `say(e.s)` and `audio.play('evo')`, and `evo` also records the species (`profile.see`) and plays its cry with `evolutionStage`. Level-up and evolution swaps are automatic; progression never sets `p.pending`, so the `#learn` prompt is not used by these paths.

## Worked examples

Probe `.loop/swarm/10/docs/probe-examples.mjs` runs a real `World` over `data/game.json` via `addPlayer`, `startMoves`, `evolve`, `pickup`, `pack` and `step`. Output (condensed):

| Case                   | Moves                                                                                                 |
| ---------------------- | ----------------------------------------------------------------------------------------------------- |
| Charmander Lv5 (fire)  | Ember, Fire Spin (before: Ember, Tackle, Growl)                                                       |
| Charmander Lv20        | Fire Fang, Flame Wheel, Ember, Fire Spin                                                              |
| Charmander Lv50        | Flamethrower, Fire Blast, Fire Fang, Flame Wheel                                                      |
| Squirtle Lv5 (water)   | Water Gun (before: Water Gun, Tackle, Tail Whip)                                                      |
| Squirtle Lv20          | Surf, Bubble Beam, Water Gun                                                                          |
| Eevee Lv25 (normal)    | Body Slam, Headbutt, Swift, Tackle                                                                    |
| Eevee -> Vaporeon Lv25 | Surf, Bubble Beam, Water Gun (3 moves)                                                                |
| Eevee -> Jolteon Lv25  | Thunderbolt, Thunder Shock, Spark, Thunder Wave                                                       |
| Magikarp Lv5 (water)   | Water Gun (before: Tackle, Splash)                                                                    |
| Magikarp Lv20 / Lv50   | Surf, Bubble Beam, Water Gun / Surf, Hydro Pump, Bubble Beam, Water Gun                               |
| Charizard Lv50         | Hurricane, Flamethrower, Fire Blast, Air Slash (fire/flying)                                          |
| Charizard Mega X       | Flamethrower, Fire Blast, Draco Meteor, Dragon Rush (fire/dragon)                                     |
| Charizard after revert | Hurricane, Flamethrower, Fire Blast, Air Slash (fire/flying; moves and `cd` identical to before Mega) |

- **Squirtle.** Its learnset lists off-type Bite at Lv12 (and Normal Tackle/Tail Whip), none of which are ever chosen; the old Lv5 set was Water Gun, Tackle and Tail Whip, so it now starts with Water Gun only and fills in as tutor moves unlock.
- **Eevee.** Evolving at Lv25 to Vaporeon emitted `learn: Vaporeon forgot Body Slam and learned Surf!`, `learn: Vaporeon forgot Headbutt and learned Bubble Beam!`, `learn: Vaporeon forgot Swift and learned Water Gun!`, then `evo: me's Eevee evolved into Vaporeon!`. Jolteon emitted four equivalent lines ending with `learn: Jolteon forgot Tackle and learned Thunder Wave!` before `evo: me's Eevee evolved into Jolteon!`. `pending` stayed `null` in both cases.
- **Magikarp.** Its old Lv5 set was Tackle and Splash; it now gets Water Gun from the water tutor.
- **Charizard Mega X.** `pickup` with a forced first mega form set `p.temp = { k: 'mega', t: 30, moves: ['hurricane','flamethrower','fire-blast','air-slash'] }` and form `charizard-mega-x`; the fx line was `form: me's Charizard Mega Evolved!`. Setting `p.temp.t = 0` and calling `step(p, 1/30)` restored the base moves and cooldowns exactly (`restored exact = true`, `cd exact = true`). Calling `pack(p)` during the Mega also restored the base list on the active Pokémon and stored it in the packed snapshot.
- **Charmander level-up.** Calling `learn` at Lv6..L40 produced `L12: Charmander learned Flame Wheel!`, `L17: Charmander learned Fire Fang!`, `L24: Charmander forgot Fire Spin and learned Flamethrower!`, `L36: Charmander forgot Ember and learned Fire Blast!`, ending with Fire Blast, Flamethrower, Flame Wheel and Fire Fang. Its off-type learnset rows up to Lv50 (Tackle, Growl, Smokescreen, Dragon Breath, Slash, Dragon Rush) were never learned.
- **Dual type at start.** `startMoves('charizard', 5)` returns Fire Blast, Air Slash, Ember and Gust, mixing fire and flying.

## Tests and commands

Typed-moves test files in the tree when this page was written: `test/typed-moves-table.test.mjs` (static 18-type table, data ids, own-type rows, lookup purity), `test/typed-forms.test.mjs` (evolution, Eevee branches, Mega/Dynamax/Gigantamax snapshot and restore), `test/typed-moves.test.mjs` (pool merge, `startMoves` tiers, own-type `learn`, fixture and full-data checks).

```
node --test test/typed-moves-table.test.mjs test/typed-forms.test.mjs test/typed-moves.test.mjs
node --test test/typed-moves.test.mjs
npm test
npm run typecheck
npm run lint:syntax
npm run format:check
npx prettier --check docs/TYPE_MATCHED_MOVESETS.md
```

## Balance

Both balance documents were re-measured after type-matched movesets landed:

- **`docs/BALANCE.md`** (regenerated 2026-12-18, `node tools/tournament.mjs --matches 1000 --seed 20260815 --level 20 --md docs/BALANCE.md`): 1000 matches (500 seeded pairs, both sides), 861 decided, 139 draws, digest `f34ec0ef592e0cc9dc1ba2719bab190e4d7144ea5550c0a541c8fd34265b2054`, Position A 427/861 (rate 0.496, 95% CI [0.463, 0.529]), mean 705.56 ticks, median 171.5, 453 starters. The previous iteration's table had 858 decided and digest `81cc3cd8...`.
- **`docs/DOMINANCE.md`** (`node tools/dominance.mjs`, seed `20261126`, level 20, 600 games, 453 mirrored starters, re-run after iteration 10 BR-TYPEMOVES): Position A 227/459 decided (rate 0.495, 95% CI [0.449, 0.540]); **orb-farm** 192/277 = 0.693, CI [0.636, 0.745]; **ranged-kite** 181/292 = 0.620, CI [0.563, 0.674]; **melee-chase** 86/349 = 0.246, CI [0.204, 0.294]. Orb-farm and ranged-kite are dominant, melee-chase is dominated; the previous iteration's rates were 0.700, 0.669 and 0.232.

Re-run commands: `node tools/tournament.mjs --matches 1000 --seed 20260815 --level 20 --md docs/BALANCE.md` and `node tools/dominance.mjs`.
