# Type-matched movesets

Every Pokémon in pokeio fights with moves that match its own type (binding requirements 4 and 12). A form's `t` array in `data/game.json` is the authority: a move is legal for the current form only when its type is one of the form's types. The rule covers starting sets, level-up learns, evolution and temporary Mega/Dynamax/Gigantamax forms, and it applies to starters, wilds, bots, NPCs and party members. Dual types draw from either type (Charizard base is Fire/Flying, Charizard-Mega-X is Fire/Dragon). Status moves are filtered too: every chosen move, damaging or status, must be own-type.

The code is split in three places:

- `shared/typedMoves.js` is pure data and lookups with no imports: `TYPE_NAMES` (the 18 canonical types in `data/game.json` order), `TYPE_TUTOR` (one frozen ladder of `[level, moveId]` rows per type), `isOwnType(types, moveType)`, `tutorEntries(types, lvl)` and `tutorAtLevel(types, lvl)`.
- `shared/world/progression.js` (`WorldProgression`) builds, scores and repairs every moveset: `ownTypePool`, `moveScore`, `setScore`, `bestSet`, `typePool`, `startMoves`, `learn`, `enforceTypes`, `learned`, plus `evolve`, `levelUp`, `pack`, `load` and `pickup`.
- `shared/world/movement.js` (`WorldMovement.step`) restores a timed temporary form and its snapshotted moves when the timer expires. `shared/world/util.js` re-exports `TYPE_TUTOR`, `isOwnType`, `tutorEntries` and `tutorAtLevel`.

## What changed

- **Own-type only.** `isOwnType(types, moveType)` is `Array.isArray(types) && types.includes(moveType)`; any non-array `types` never matches. A pool or learn candidate is accepted only when its id exists in `data.moves` and passes `isOwnType(pk.t, m.t)` for the current form.
- **Status moves are matched too (strictness confirmed).** No status move is exempt: it is chosen only when its type is own-type. The tutor table offers `growl` (normal, Lv8) plus one implemented own-type status move at Lv24 for every type; a status such as Thunder Wave reaches an Electric set from the Electric tutor row or an own-type learnset row. There is no off-type status exception. The rule is recorded in `docs/loop/designs/type-matched-movesets.md`.
- **Learnset data is unchanged.** Off-type rows such as Charmander's Tackle, Growl, Smokescreen, Dragon Breath, Slash and Dragon Rush stay in `data/game.json` and in the Pokédex move list, but are never picked or learned.
- **Level-up never learns off-type.** `learn` accepts only learnset rows for the current form at the exact level and `tutorAtLevel(pk.t, lvl)` rows, both filtered to own-type.
- **Evolution enforces the new type.** `evolve` re-checks the set against the new form before learning its exact-level moves.
- **Temporary forms snapshot and restore.** Entering Mega/Dynamax/Gigantamax snapshots the base moves and cooldowns and enforces the temporary form's types; reverting restores the snapshot.
- **Deterministic repair.** `enforceTypes(p)` strips off-type moves and refills from the own-type pool without RNG and without setting `p.pending`.

### Early-depth revision (BR-EARLYDEPTH)

- **Early tutor rows and Lv24 status tuning.** `TYPE_TUTOR` grew from 75 rows to 145 rows (52 new rows, 52 new move ids) so every type has four damaging own-type tutor moves at level <= 5. Later T3 tuning added one implemented own-type status row per type at Lv24 (18 new rows), bringing the table to 145 rows (normal 9, every other type 8; 126 damaging + 19 status rows including `growl`). All 75 earlier rows keep their original levels and ids; every type still teaches a damaging own-type move at Lv1. The new rows sit at Lv2 (every type), Lv3 (every type except normal and fire), Lv4 (normal, fire) and Lv5 (every type); 20 of the 72 rows at level <= 5 predate the expansion and 52 are new.
- **Early power range.** The 72 rows at level <= 5 are all damaging, with power 15..80. 70 of them are power <= 65; the two above 65 are fairy's Lv3 Spirit Break (75) and Lv5 Alluring Voice (80). `data/game.json` has only three non-Max damaging fairy moves with power <= 65 (Fairy Wind 40, Disarming Voice 40, Draining Kiss 50), so the fairy ladder uses those two moves above 65 to reach four early entries. The test constant `EARLY_POWER_CAP` in `test/typed-moves-table.test.mjs` is 80.
- **Effect on sets.** With the expanded table, every one of the 1,351 forms in `data/game.json` gets a 4-move set from `startMoves(form, lvl)` at L5, L20 and L50 (under-4 forms 0/1351 at each level). With the 75-row table the L5 count was 959/1351 and the L20 count 177/1351 (L50 was already 0/1351). Lv1 sets stay short: 1,061/1,351 forms have fewer than 4 moves at L1 on both tables.
- **Scope.** Only the data table changed. `TYPE_NAMES`, `TYPE_TUTOR`'s frozen shape, `isOwnType`, `tutorEntries`, `tutorAtLevel` and `shared/world/progression.js` keep the same behavior and call order.

## How sets are chosen

`ownTypePool(moves, pk, lvl, all)` merges the species learnset `pk.m` (rows with `level <= lvl`, or every level when `all` is true) with `tutorEntries(pk.t, lvl)` (or `tutorEntries(pk.t, 999)` when `all` is true). Each candidate must exist in `data.moves` and pass `isOwnType(pk.t, m.t)`. Duplicate move ids keep the lowest level; a learnset row beats a tutor row on a level tie. The result is sorted by level, then source (learnset before tutor), then original index, so pool order is deterministic. `typePool(pk, lvl)` exposes the level-bounded pool.

`moveScore(pk, mv)` rates one move:

- Status moves (`m.c === 'status'`): heal 55, shield 40, weather 45 when its type matches (`isOwnType(pk.t, WEATHER[mv])`, else 15), positive self-boost 35 + 8 × summed positive stages, sleep or paralysis 40, other ailment or zone 30, otherwise 12.
- Damaging moves: `(m.p || 50) * hits * stab * fit * quirks / cooldown(m.pp, m.p) ** 0.35`, where `hits = ((m.mh[0] + m.mh[1]) / 2) * 0.75` when `m.mh[1] > 1` else 1, `stab = 1.5` for own type, `fit = sqrt(attack / other)` clamped to 0.6..1.4 using `pk.s[1]`/`pk.s[3]` for physical or `pk.s[3]`/`pk.s[1]` for special, and quirks 0.9 when `m.dr < 0`, 1.08 when `m.dr > 0`, `m.ail !== 'none'` or `m.fl`.

`setScore(pk, moves)` sums scores over a set: the first status move keeps its score and each later status move is ×0.3; each damaging move is ×0.85 for every earlier damaging move of the same type; a set with no damaging move has its total multiplied by 0.2.

`bestSet(pk, pool)` fills at most 4 slots greedily. For each slot it scores `[...set, mv]` for every unused `mv` in pool order and appends the first strictly highest scorer (`s > bs`, `bs` starts at -1). It never swaps or removes an earlier pick; ties go to the earlier pool entry. A set may hold fewer than 4 moves; that is legal. With the expanded tutor table no form is under 4 moves at L5, L20 or L50, but short sets remain common below L5 (node probe: 1,061/1,351 forms under 4 moves at L1, 509 at L2, 373 at L3, 319 at L4).

`startMoves(form, lvl)` returns `[]` for an unknown form and otherwise the first fallback tier that produces a non-empty damaging set (see the fallback ladder). It is called from `reset(p, sp, lvl)` with `lvl + mastery * 8` (mastery from the caught line, clamped 0..5), from `place(...)` in `movement.js` and from `spawnTiered(...)` in `ai.js`.

`learn(p, lvl)` runs on level-up and after evolution. Candidates are learnset rows with `l === lvl` followed by `tutorAtLevel(pk.t, lvl)`, deduplicated in encounter order, and each must pass `isOwnType(pk.t, m.t)`. Known moves are skipped. With fewer than 4 moves, a candidate is appended only when `setScore(pk, [...p.moves, mv]) > setScore(pk, p.moves)`. With 4 moves, every slot is tried as a replacement; the best strictly improving slot (`s > bs`) is replaced, its cooldown is reset to 0, and `learned` emits the message. If no slot strictly improves, the move is skipped.

## Tutor table

`TYPE_TUTOR` holds 145 rows across 18 types, all 145 move ids distinct and present in `data/game.json` with the row's type (node probe: `missing=0 wrongType=0`). `normal` has 9 rows and the other 17 types 8 each (145 in total). The 72 rows at level <= 5 are all damaging, with power 15..80 (70 at power <= 65, plus fairy's Lv3 Spirit Break at 75 and Lv5 Alluring Voice at 80). Every type also teaches one implemented own-type status move at Lv24 (Swords Dance, Sunny Day, Rain Dance, Thunder Wave, Spore, Snowscape, Bulk Up, Toxic, Shore Up, Roost, Calm Mind, Quiver Dance, Sandstorm, Confuse Ray, Dragon Dance, Nasty Plot, Iron Defense, Moonlight). Max level per type is 36 for normal, fire, electric, ice, fighting, poison, ground, flying, psychic, bug and rock; 32 for water, grass, ghost, dark, steel and fairy; 40 for dragon (overall max 40). Rows available: at L5 exactly 4 for every type; at L20 the damaging ladder only (five for fire, fighting, ground, psychic, rock and dragon, six for the other 12); at L50 the full ladder (normal 9, the other 17 types 8). Every type teaches a damaging own-type move at Lv1; the 19 status entries are `growl` (normal, Lv8) plus the 18 Lv24 type entries. The table is rendered from `TYPE_TUTOR` with display names from `data/game.json`.

| Type     | Early (Lv1-5)                                                       | Mid (Lv6-24)                                            | Late (Lv25+)      |
| -------- | ------------------------------------------------------------------- | ------------------------------------------------------- | ----------------- |
| normal   | L1 Tackle, L2 Pound, L4 Quick Attack, L5 Scratch                    | L8 Growl, L16 Headbutt, L24 Body Slam, L24 Swords Dance | L36 Take Down     |
| fire     | L1 Ember, L2 Flame Charge, L4 Fire Spin, L5 Incinerate              | L12 Flame Wheel, L24 Flamethrower, L24 Sunny Day        | L36 Fire Blast    |
| water    | L1 Water Gun, L2 Bubble, L3 Aqua Jet, L5 Water Pulse                | L8 Bubble Beam, L20 Surf, L24 Rain Dance                | L32 Hydro Pump    |
| electric | L1 Thunder Shock, L2 Nuzzle, L3 Thunder Fang, L5 Charge Beam        | L8 Spark, L20 Thunderbolt, L24 Thunder Wave             | L36 Thunder       |
| grass    | L1 Vine Whip, L2 Absorb, L3 Mega Drain, L5 Bullet Seed              | L8 Razor Leaf, L20 Seed Bomb, L24 Spore                 | L32 Energy Ball   |
| ice      | L1 Powder Snow, L2 Ice Shard, L3 Ice Ball, L5 Avalanche             | L8 Icy Wind, L20 Ice Beam, L24 Snowscape                | L36 Blizzard      |
| fighting | L1 Karate Chop, L2 Double Kick, L3 Mach Punch, L5 Rock Smash        | L12 Brick Break, L24 Aura Sphere, L24 Bulk Up           | L36 Close Combat  |
| poison   | L1 Poison Sting, L2 Smog, L3 Acid Spray, L5 Poison Fang             | L8 Acid, L20 Sludge Bomb, L24 Toxic                     | L36 Gunk Shot     |
| ground   | L1 Mud-Slap, L2 Sand Tomb, L3 Bone Rush, L5 Mud Shot                | L12 Bulldoze, L24 Earth Power, L24 Shore Up             | L36 Earthquake    |
| flying   | L1 Gust, L2 Peck, L3 Dual Wingbeat, L5 Acrobatics                   | L8 Wing Attack, L20 Air Slash, L24 Roost                | L36 Hurricane     |
| psychic  | L1 Confusion, L2 Stored Power, L3 Twin Beam, L5 Heart Stamp         | L12 Psybeam, L24 Psychic, L24 Calm Mind                 | L36 Future Sight  |
| bug      | L1 Struggle Bug, L2 Infestation, L3 Pin Missile, L5 Fury Cutter     | L8 Bug Bite, L20 X-Scissor, L24 Quiver Dance            | L36 Megahorn      |
| rock     | L1 Rock Throw, L2 Rock Blast, L3 Rollout, L5 Accelerock             | L12 Rock Slide, L24 Power Gem, L24 Sandstorm            | L36 Stone Edge    |
| ghost    | L1 Lick, L2 Astonish, L3 Shadow Sneak, L5 Last Respects             | L12 Shadow Punch, L20 Shadow Ball, L24 Confuse Ray      | L32 Phantom Force |
| dragon   | L1 Twister, L2 Scale Shot, L3 Dual Chop, L5 Dragon Darts            | L12 Dragon Breath, L24 Dragon Pulse, L24 Dragon Dance   | L40 Draco Meteor  |
| dark     | L1 Bite, L2 Power Trip, L3 Pursuit, L5 Payback                      | L8 Snarl, L20 Crunch, L24 Nasty Plot                    | L32 Dark Pulse    |
| steel    | L1 Metal Claw, L2 Bullet Punch, L3 Gear Grind, L5 Tachyon Cutter    | L10 Magnet Bomb, L20 Flash Cannon, L24 Iron Defense     | L32 Iron Head     |
| fairy    | L1 Fairy Wind, L2 Draining Kiss, L3 Spirit Break, L5 Alluring Voice | L8 Disarming Voice, L20 Dazzling Gleam, L24 Moonlight   | L32 Moonblast     |

Tutor level thresholds in code: levels in use are L1 and L2 (every type), L3 (every type except normal and fire), L4 (normal, fire), L5 (every type), L8 (normal, water, electric, grass, ice, poison, flying, bug, dark, fairy), L10 (steel), L12 (fire, fighting, ground, psychic, rock, ghost, dragon), L16 (normal), L20 (water, electric, grass, ice, poison, flying, bug, ghost, dark, steel, fairy), L24 (every type: the L24 own-type status entry, plus damaging rows for normal, fire, fighting, ground, psychic, rock and dragon), L32 (water, grass, ghost, dark, steel, fairy), L36 (normal, fire, electric, ice, fighting, poison, ground, flying, psychic, bug, rock) and L40 (dragon). Every type has an own-type damaging move at Lv1, four damaging own-type tutor entries by Lv5, and four to nine tutor entries by Lv50 (normal nine, the other 17 types eight).

`tutorEntries(types, lvl)` walks `types` in order, skips non-string or unknown type names (including object prototype keys such as `toString`), and yields nothing for non-finite or negative levels. Entries with `level <= lvl` are sorted by level (ties keep type order, then table order), and duplicate move ids keep the first occurrence. It returns fresh `[level, moveId]` tuples and never mutates the table. `tutorAtLevel(types, lvl)` filters `tutorEntries(types, lvl)` to `level === lvl`. Examples: `tutorEntries(['fire', 'flying'], 20)` gives `[[1,'ember'],[1,'gust'],[2,'flame-charge'],[2,'peck'],[3,'dual-wingbeat'],[4,'fire-spin'],[5,'incinerate'],[5,'acrobatics'],[8,'wing-attack'],[12,'flame-wheel'],[20,'air-slash']]` (with the 75-row table it was `[[1,'ember'],[1,'gust'],[4,'fire-spin'],[8,'wing-attack'],[12,'flame-wheel'],[20,'air-slash']]`); `tutorAtLevel(['water'], 8)` gives `[[8,'bubble-beam']]` (unchanged); `tutorAtLevel(['water'], 5)` gives `[[5,'water-pulse']]` (with the 75-row table it was `[]`).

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

Probe `.loop/swarm/18/early-docs/leaf-a-probe.mjs` runs a real `World` over `data/game.json` via `addPlayer`, `startMoves`, `evolve`, `pickup`, `pack` and `step`. Output on the expanded table (condensed):

| Case                           | Moves                                                                                                 |
| ------------------------------ | ----------------------------------------------------------------------------------------------------- |
| Charmander Lv5 (fire)          | Incinerate, Ember, Flame Charge, Fire Spin                                                            |
| Charmander Lv20                | Fire Fang, Incinerate, Flame Wheel, Ember                                                             |
| Charmander Lv50                | Flamethrower, Fire Blast, Fire Fang, Incinerate                                                       |
| Squirtle Lv5 (water)           | Water Pulse, Bubble, Water Gun, Aqua Jet                                                              |
| Squirtle Lv20                  | Surf, Water Pulse, Bubble Beam, Bubble                                                                |
| Eevee Lv25 (normal)            | Body Slam, Headbutt, Swift, Tackle                                                                    |
| Eevee -> Vaporeon Lv25         | Surf, Water Pulse, Bubble Beam, Bubble                                                                |
| Eevee -> Jolteon Lv25          | Thunderbolt, Thunder Shock, Charge Beam, Spark                                                        |
| Magikarp Lv5 (water)           | Water Pulse, Bubble, Water Gun, Aqua Jet                                                              |
| Magikarp Lv20                  | Surf, Water Pulse, Bubble Beam, Bubble                                                                |
| Magikarp Lv50                  | Surf, Hydro Pump, Water Pulse, Bubble Beam                                                            |
| Charizard Lv50 (fire/flying)   | Hurricane, Flamethrower, Fire Blast, Air Slash                                                        |
| Charizard Mega X (fire/dragon) | Flamethrower, Fire Blast, Draco Meteor, Dragon Rush                                                   |
| Charizard after revert         | Hurricane, Flamethrower, Fire Blast, Air Slash (fire/flying; moves and `cd` identical to before Mega) |

- **Charmander.** On the expanded table the Lv5 set is Incinerate, Ember, Flame Charge and Fire Spin (`startMoves('charmander', 1)` returns Ember), L20 returns Fire Fang, Incinerate, Flame Wheel and Ember, and L50 returns Flamethrower, Fire Blast, Fire Fang and Incinerate. History: with the 75-row table the L5 set was Ember and Fire Spin, L20 was Fire Fang, Flame Wheel, Ember and Fire Spin, and L50 was Flamethrower, Fire Blast, Fire Fang and Flame Wheel; before typed moves the L5 set was Ember, Tackle and Growl.
- **Squirtle.** Its learnset lists off-type Bite at Lv12 (and Normal Tackle/Tail Whip), none of which are ever chosen. History: the pre-typed-moves Lv5 set was Water Gun, Tackle and Tail Whip, and with the 75-row table Squirtle started with Water Gun only and `startMoves('squirtle', 20)` returned Surf, Bubble Beam and Water Gun (3 moves). On the expanded table it starts with Water Pulse, Bubble, Water Gun and Aqua Jet; `startMoves('squirtle', 20)` returns Surf, Water Pulse, Bubble Beam and Bubble, and `startMoves('squirtle', 50)` returns Surf, Hydro Pump, Liquidation and Water Pulse.
- **Eevee.** Evolving at Lv25 to Vaporeon emitted `learn: Vaporeon forgot Body Slam and learned Surf!`, `learn: Vaporeon forgot Headbutt and learned Water Pulse!`, `learn: Vaporeon forgot Swift and learned Bubble Beam!`, `learn: Vaporeon forgot Tackle and learned Bubble!`, then `evo: me's Eevee evolved into Vaporeon!`. Jolteon emitted `learn: Jolteon forgot Body Slam and learned Thunderbolt!`, `learn: Jolteon forgot Headbutt and learned Thunder Shock!`, `learn: Jolteon forgot Swift and learned Charge Beam!`, `learn: Jolteon forgot Tackle and learned Spark!`, then `evo: me's Eevee evolved into Jolteon!`. `pending` stayed `null` in both cases. With the 75-row table Vaporeon ended with Surf, Bubble Beam and Water Gun (3 moves); it now ends with 4 moves.
- **Magikarp.** History: its pre-typed-moves Lv5 set was Tackle and Splash, and with the 75-row table it got Water Gun from the water tutor. On the expanded table it starts with Water Pulse, Bubble, Water Gun and Aqua Jet; `startMoves('magikarp', 20)` returns Surf, Water Pulse, Bubble Beam and Bubble, and `startMoves('magikarp', 50)` returns Surf, Hydro Pump, Water Pulse and Bubble Beam.
- **Charizard Mega X.** `pickup` with a forced first mega form set `p.temp = { k: 'mega', t: 30, moves: ['hurricane','flamethrower','fire-blast','air-slash'] }` and form `charizard-mega-x`; the fx line was `form: me's Charizard Mega Evolved!`. Setting `p.temp.t = 0` and calling `step(p, 1/30)` restored the base moves and cooldowns exactly (`restored exact = true`, `cd exact = true`). Calling `pack(p)` during the Mega also restored the base list on the active Pokémon and stored it in the packed snapshot.
- **Charmander level-up.** Calling `learn` at Lv6..L50 produced `L12: Charmander forgot Fire Spin and learned Flame Wheel!`, `L17: Charmander forgot Flame Charge and learned Fire Fang!`, `L24: Charmander forgot Ember and learned Flamethrower!`, `L36: Charmander forgot Incinerate and learned Fire Blast!`, ending with Fire Blast, Flamethrower, Fire Fang and Flame Wheel. Its off-type learnset rows up to L50 (Tackle, Growl, Smokescreen, Dragon Breath, Slash, Dragon Rush) were never learned.
- **Dual type at start.** `startMoves('charizard', 5)` returns Fire Blast, Air Slash, Incinerate and Gust, mixing fire and flying (with the 75-row table it was Fire Blast, Air Slash, Ember and Gust).

## Tests and commands

Typed-moves test files in the tree: `test/typed-moves-table.test.mjs` (static 18-type table, data ids, own-type rows, lookup purity; BR-EARLYDEPTH assertions: 145 rows in total, at least 7 rows per type, at least 4 rows at level <= 5, preserved anchor rows (`growl` at L8, `ember` at L1, `fire-spin` at L4, `surf` at L20, `hydro-pump` at L32), every row at level <= 5 damaging with power <= 80, at least 4 early damaging rows per type, with the early check on the dataset fixtures where the ids exist and always on full data), `test/typed-moves.test.mjs` (pool merge, `startMoves` tiers, own-type `learn`, fixture and full-data checks; BR-EARLYDEPTH assertion on full data: all 1,351 forms have exactly 4 moves in `startMoves(form, lvl)` at Lv5, Lv20 and Lv50, with zero under-4, off-type, unknown, duplicate or no-damaging sets), `test/typed-forms.test.mjs` (evolution, Eevee branches, Mega/Dynamax/Gigantamax snapshot and restore; unchanged by BR-EARLYDEPTH), and `test/early-depth.test.mjs` (new in iteration 18: table structure, early depth, the 75-row preservation oracle, table/data consistency, world depth for all 1,351 forms at L5/L20/L50 and 453 starters at L5, `typePool` depth, fixture fallback, progression and evolution legality, RNG-free helpers and determinism).

Test outcomes are not recorded here: the suites were not run while these docs were written. The probe evidence for the acceptance invariants (`node .loop/swarm/18/early-docs/leaf-a-probe.mjs`, plus a preservation check against the pre-expansion snapshot `.loop/swarm/18/early-balance/before/typedMoves.js`):

- **Table shape.** 145 rows, 145 distinct move ids, `normal` 9 rows and the other 17 types 8, all ids present in `data/game.json` with the row's type (`missing=0 wrongType=0`), levels ascending, maximum level 40.
- **Early depth.** Every type has exactly 4 damaging own-type rows at level <= 5 (72 rows, power 15..80, 70 rows at power <= 65; the two above 65 are fairy's Spirit Break at 75 and Alluring Voice at 80). The test power cap is 80. `growl` (normal, L8) is the only status row.
- **Existing rows preserved.** All 75 pre-expansion rows keep their level (`oldRows 75 oldRowsPreserved 75 lost 0`); 52 move ids are new to the table.
- **Set depth.** Over all 1,351 forms: under-4 forms 0/1351 at L5, 0/1351 at L20, 0/1351 at L50 (baseline 75-row table: 959/1351 at L5, 177/1351 at L20, 0/1351 at L50). At L1, 1,061/1,351 forms have fewer than 4 moves.

```
node --test test/early-depth.test.mjs test/typed-moves-table.test.mjs test/typed-forms.test.mjs test/typed-moves.test.mjs
node --test test/typed-moves.test.mjs
npm test
npm run typecheck
npm run lint:syntax
npm run format:check
npx prettier --check docs/TYPE_MATCHED_MOVESETS.md
```

## Balance

Both balance documents were re-run after the BR-EARLYDEPTH tutor expansion (2026-12-19):

- **`docs/BALANCE.md`** (regenerated 2026-12-19, `node tools/tournament.mjs --matches 1000 --seed 20260815 --level 20 --md docs/BALANCE.md`): 1000 matches (500 seeded pairs, both sides), 861 decided, 139 draws, digest `e4e3310990f64d08ceaa028e736ad658173e7fa1b5c3f0bfdae7453e83652196`, Position A 423/861 (rate 0.491, 95% CI [0.458, 0.525]), mean 709.97 ticks, median 171.5, 453 starters. The pre-expansion run (2026-12-18, digest `f34ec0ef592e0cc9dc1ba2719bab190e4d7144ea5550c0a541c8fd34265b2054`) had 861 decided, 139 draws, Position A 427/861 (rate 0.496, 95% CI [0.463, 0.529]), mean 705.56 ticks, median 171.5. The run output is in `.loop/swarm/18/early-balance/tournament.out.txt`.
- **`docs/DOMINANCE.md`** (post-BR-EARLYDEPTH rerun, measured 2026-12-19 with `node tools/dominance.mjs`, seed `20261126`, level 20, 100 reps per pair per side, 600 games, 113 draws, 453 mirrored starters): Position A 227/487 decided (rate 0.466, 95% CI [0.422, 0.511]); **orb-farm** 226/301 = 0.751, CI [0.699, 0.796], median 310 ticks, median final level 22.0; **ranged-kite** 194/311 = 0.624, CI [0.569, 0.676], median 229.5 ticks, level 21.0; **melee-chase** 67/362 = 0.185, CI [0.148, 0.228], median 137 ticks, level 20.0. Pair outcomes (a wins / b wins / draws): melee vs ranged 40/146/14, melee vs farm 27/149/24, ranged vs farm 48/77/75. Orb-farm and ranged-kite are dominant, melee-chase is dominated; the pre-expansion rates were 0.693, 0.620 and 0.246 with pair outcomes 42/140/18, 44/123/33, 41/69/90. The sweep output is in `.loop/swarm/18/early-balance/dominance.out.txt`.

Re-run commands: `node tools/tournament.mjs --matches 1000 --seed 20260815 --level 20 --md docs/BALANCE.md` and `node tools/dominance.mjs`.

## Status-move strictness and T3 tuning (2026-12-20)

- **Strictness decision:** status moves are matched strictly like damaging moves; there is no off-type status exception. `enforceTypes`, `learn`, `startMoves`, evolution and temporary-form restore all apply `isOwnType(pk.t, m.t)` to every slot.
- **Dead status exclusion:** `move-depth` wraps `world.moveScore` once per world so inert status moves (`hl > 0` on a non-own-side heal target such as `heal-pulse`, `floral-healing` and `purify`, plus unused status moves) score 4 and flag dead, while implemented heals/shields/weather/boosts/ailments/zones keep their role scores. Weather scoring checks the move type against the user's own types (`isOwnType(types, m.t)`).
- **Tutor tuning:** one implemented own-type status move was added at Lv24 for every type (18 rows, table now 145 rows: normal 9, others 8; 19 status rows including `growl`). Early Lv<=5 rows remain damaging with power <= 80 so all 1,351 forms still fill four slots at L5/L20/L50.
- **Balance parameters:** the published `docs/BALANCE.md` run is `node tools/tournament.mjs --matches 1000 --seed 20260815 --level 20 --md docs/BALANCE.md`; the earlier 4000-match card is superseded and reconciled to those published parameters.
- **Dex movelist:** `public/js/movelist.js` marks each learnset row `ownType` and `tutor` for the current form and supports `{ ownOnly: true }`; the dex card labels rows own/tutor/off-type.
