# pokerogue — reference notes (T7 R7)

Local read-only copy: `C:\_GH\_insp\pokemon\pokerogue`. Sparse checkout: `src/`, `test/`, configs (`package.json`, `vite.config.ts`, `tsconfig.json`, `biome.jsonc`, `.dependency-cruiser.cjs`), `locales/`, empty `assets/`; no art or audio on disk.

## Overview and licence boundary

- TypeScript browser roguelike built on Vite + Phaser. A run is a wave counter driven by a stack of phases (`src/phase.ts`, `src/phase-manager.ts`, `src/phase-tree.ts`) plus re-sortable queues (`src/queues/`, `src/turn-command-manager.ts`). Every effect resolves sequentially and deterministically from one place.
- One `GameMode` class (`src/game-mode.ts`) holds classic, endless, daily and challenge variants as flags; biome routes are a weighted random walk over `biomeLinks` (`src/init/init-biome-depths.ts`, `src/phases/select-biome-phase.ts`), not a node map.
- Rewards come from a tier-weighted modifier pool (`src/modifier/modifier-type.ts`, `init-modifier-pools.ts`) with party-conditioned weights, luck upgrades, doubling rerolls and tier locking (`select-modifier-phase.ts`). Eggs, vouchers and candy live in `src/system/egg-data.ts`, `src/system/voucher.ts`, `src/data/egg.ts`, `src/data/balance/rates.ts`.
- Meta state: system save, session save, run history, export/import and version migrations in `src/system/game-data.ts`; UI handlers per mode under `src/ui/handlers/`; headless UI tests under `test/tests/`.
- **Licence: AGPL-3.0.** Per `.loop/RULES.md` section 12 this repo is read for ideas only. No source, constants tables, text, data files, sprites or audio may be copied into pokeio. Everything below is re-expressed in pokeio's own module shape and numbers; the existing modules it builds on (`shared/eggs.js`, `shared/daily.js`, `shared/features/relic-offer.js`, `shared/features/clause-duel.js`) were checked and do not contain these mechanics.

## Adoptable ideas (ranked)

### 1. Luck-weighted reward draft with doubling rerolls and tier lock — P0, L

- **Behavior:** clearing a run node or checkpoint opens three reward offers rolled from a five-tier weight table; a party luck rating upgrades each offer's tier on a seeded roll, max-stack offers leave the pool, and rerolling redraws for a cost that doubles each time while a lock keeps the current tiers.
- **Why pokeio benefits:** `relic-offer.js` is a player-to-player trade and `run-nodes.js` hands fixed room rewards; a drafted choice with party-conditioned odds gives partner building a reward payoff and is fully seeded and bot-reachable.
- **Sketch:** new pure `shared/features/reward-draft.js` holding `tierWeights`, `luckOf(world, p)`, `rollOffers(world, p, n)`, `rerollCost(depth, n)`; per-player draft state in a WeakMap; hooks `onEvent` (`ko`, raid win, level-up) to open a draft, `input` to pick/reroll/lock/skip, `snapshot` for the offers. Client `public/js/features/reward-draft.js` draws the offer row, action row and lock toggle.
- **Trigger:** press the Draft key at a checkpoint, or automatically after a depth/boss clear.

### 2. Arena vows: opt-in run clauses with escalating severity — P0, M

- **Behavior:** before or during a life a trainer swears clauses such as no catching, no healing items, mono-type party, hardcore (fainted partners stay down), fresh start (no candy or starting-level bonus) and inverse or swapped-stat combat; each clause multiplies payout, and completing a run with clauses unlocks the next severity and a title.
- **Why pokeio benefits:** `clause-duel.js` only constrains friendly duels and `daily-modifiers.js` only adds boons; vows give solo and co-op players self-imposed difficulty that doubles as visible prestige and reuses the existing achievement/title layer.
- **Sketch:** `shared/features/arena-vows.js` with a frozen `VOWS` table and one `applyVow(kind, world, p, ctx)` dispatcher; `input` swears or abandons at the start hub, `playerTick` enforces hardcore/fresh-start, `init` wraps `world.gain` once for the payout multiplier and wraps catch/heal entry points to refuse banned actions. Inverse and stat-flip need per-player flags read by `shared/rules.js` and `shared/world/combat.js`; until that hook lands, ship the four enforceable clauses first.
- **Trigger:** swear or drop a vow in the start hub or on respawn; HUD chip lists active clauses; feed line on completion.

### 3. Egg gacha tickets with tier pity, unlock pity and batch guarantees — P1, M

- **Behavior:** tickets in four tiers (single, five-pull, ten-pull, twenty-five-pull) come from achievement score thresholds and boss clears. Each pull uses a 0-255 tier roll (about 80% common, 17% rare, 2.7% epic, 0.4% legendary, featured line shifting one step); miss counters force a rare at 10 misses, an epic at 60 and a legendary at 413 commons. Drawing an already-owned species raises an unlock counter that filters to unowned species after 10 dupes. A ten-pull guarantees at least rare and a twenty-five guarantees at least epic; same-species duplicates ramp a shiny pity from 15 misses to a guarantee at 21.
- **Why pokeio benefits:** `shared/eggs.js` only covers sources, incubator, walking and hatch level; draw odds, pity, tickets and batch guarantees turn long play into visible progress and help fill a sparse dex.
- **Sketch:** `shared/features/egg-gacha.js` with pure `rollTier(rng, pity, featured)`, `pickSpecies(rng, pool, owned, pity)`, `applyBatchGuarantee(eggs, n)`; per-player pity counters in feature state exported via `snapshot`; `input` for pull sizes, `onEvent` to mark owned species; hatches still go through existing egg/give paths. Client `public/js/features/egg-gacha.js` panel at the Day-Care shows ticket counts, odds, pity bars and a batch summary grid.
- **Trigger:** interact with the Day-Care while holding a ticket.

### 4. Coin purse: smooth wages, banked interest, priced heal shop — P1, M

- **Behavior:** KOs, catches, duels and node clears pay coins on a smooth superlinear curve rounded to tens. At checkpoints the trainer collects 10% interest per interest stack (up to five stacks). A shop sells small heals, status cures, revives and reroll tokens at fixed multiples of the current wage, and spending competes with saving for interest.
- **Why pokeio benefits:** pokeio tracks EXP, candy, bond and medals but no per-run wallet; a spend-or-save decision adds run texture, gives idea 1's reroll a price, and shares one formula with bots.
- **Sketch:** `shared/features/coin-purse.js`, ledger in a WeakMap, pure `wage(kos, clears)`, `interest(coins, stacks)`, `price(item, band)`; `onEvent` pays out on `ko`/`catch`/`duelEnd`, `input` buys and claims interest at camps or checkpoints, `snapshot` exposes purse and next wage. Client `public/js/features/coin-purse.js` panel shows purse, interest due and the shop rows.
- **Trigger:** any combat payout; press the Purse key at a camp or checkpoint.

### 5. Tiered wild rarity with luck and miss pity — P1, M

- **Behavior:** each biome keeps weighted rarity bands for wild spawns (roughly 70% common, 24% uncommon, 5% rare, 0.8% super rare, 0.2% ultra rare) instead of a uniform pick. A high bond or title luck lowers the roll ceiling, empty bands downgrade to the next one, and a top-band miss counter adds weight to the top band with a hard guarantee after a long drought; no spawn above the band can exceed a base-stat gate.
- **Why pokeio benefits:** wilds currently come uniformly from the biome/climate filter in `shared/world/ai.js`; rarity bands make rare spawns room events worth converging on and give bond and titles something to feed, while the hash-based roll keeps bots identical.
- **Sketch:** `shared/features/rarity-spawns.js`; `init` wraps `world.spawnTiered` once and re-rolls species from a band table keyed by biome using a hash of seed, position and a per-world counter (never the world RNG stream); `onEvent('ko')` advances the drought counter; `feed` line on top-band spawns; `snapshot` for the pity value.
- **Trigger:** passive on every wild spawn.

### 6. Telegraphed move timings: wind-up, delayed strike, chained escalation — P1, M

- **Behavior:** tagged moves follow one of three timestamp patterns. Charge moves spend a visible wind-up beat before firing (instant in matching weather). Delayed moves snapshot damage at cast and detonate a few seconds later even if the caster fainted. Consecutive-use moves double power each time they are cast inside a short window (1x, 2x, 4x) and reset on any other action.
- **Why pokeio benefits:** combat is cooldown-driven real time (`shared/rules.js`), so readable wind-ups and delayed sigils give dodge and counterplay in PvP and bot-readable threats resolved on the server tick.
- **Sketch:** `shared/features/move-timings.js`; per-player timers in a WeakMap; `input` cast on a tagged move schedules the charge or landing, `playerTick` advances timers, `onEvent('dmg')` interrupts wind-ups, seeded draws only on cast, `snapshot` exposes marks and streaks. Client `public/js/features/move-timings.js` renders the wind-up ring, sigil countdown and combo badge.
- **Trigger:** cast a tagged move; the move slot shows its timing glyph.

### 7. Boss momentum: stack-tiered boons — P1, S

- **Behavior:** bosses that survive or defeat trainers accumulate boons from a weighted pool where stronger boons grant fewer stacks: +5% damage per stack, -2.5% damage taken per stack, periodic heal, on-hit status chance, endure a lethal blow, transform chance. The loadout derives deterministically from the spawn seed and boss age, stays capped, and is shown as icons.
- **Why pokeio benefits:** boss rewards (`boss-bounty.js`, `hunt-board.js`, raid tracking) exist but bosses have no difficulty memory; momentum rewards early contest, stops stale farming, and replicates to all clients from the same seed.
- **Sketch:** `shared/features/boss-boons.js` keyed per boss in a WeakMap; assign on first tick after a boss spawn or in `onEvent('spawn')`, add a stack on `onEvent('ko')` of a player, expire stacks on a timer; `snapshot` publishes the boon list. Where combat cannot read feature flags, keep effects in the data the client renderer and bot advisory read, and add the combat hook afterward.
- **Trigger:** automatic; feed line when a boon stacks; icon row above the boss bar in `public/js/features/boss-boons.js`.

### 8. Contact item snatch with drain and immunity — P1, M

- **Behavior:** body contact with another trainer or wild has a small seeded chance (about 10%) to pull one held item into the attacker's bag. An armed Snatch action guarantees the next contact attempt on a cooldown, and a drain boon attempts one steal per interval. Theft-blocking abilities or flags deny it; items move between owners rather than vanishing.
- **Why pokeio benefits:** slither contact is the core verb, held items exist in `shared/items.js`, and the `magician` ability flag in `shared/abilities.js` already hints at theft; snatching adds chase-and-evade play and shifts wealth in PvP.
- **Sketch:** `shared/features/item-snatch.js`; WeakMap for cooldowns and armed timers; `input` arms Snatch, `onEvent('dmg', 'duelEnd')` rolls the transfer, `playerTick` handles drain and expiry, `snapshot` for HUD timers; item moves go through existing item grant/remove helpers. Client `public/js/features/item-snatch.js` draws the timer and feed chips.
- **Trigger:** hold the Snatch key to arm, or automatic contact roll.

### 9. Daily contract overlay served by the room — P1, S-M

- **Behavior:** the day's seed can be replaced by a JSON contract the server serves: featured boss, forced wave themes, a fixed draft trio, a starting luck or money head-start, and a small challenge list, each field optional and validated so missing or malformed fields fall back to the hash defaults. Offline play keeps the existing UTC-date seed.
- **Why pokeio benefits:** `shared/daily.js` and `daily-draft.js` already make every machine agree on the UTC day; an authored overlay lets operators theme days without a client release while keeping determinism for bots and replays.
- **Sketch:** extend `shared/daily.js` with `dailyContract(date)` and a validating `parseContract` that drops bad fields; `server.mjs` serves the day's JSON from `data/events/` keyed by `dayKey`; `shared/world/ai.js` and `daily-draft.js` read contract fields; small `public/js/features/daily-banner.js` shows the theme line.
- **Trigger:** automatic at UTC rollover, announced in the feed.

### 10. Boss health segments with break payouts — P2, M

- **Behavior:** legendary bosses split their pool into two to five segments based on level, base-stat total and ladder tier. Damage stops at the current segment remainder (overkill does not carry), breaking a segment pushes a feed beat and a few reward orbs, and the final KO pays score scaled by the square root of segment count.
- **Why pokeio benefits:** bosses are one HP pool today; segments make a legendary fight readable for a crowd, create mid-fight reward beats, and stop one burst from hiding the whole fight.
- **Sketch:** `shared/features/boss-segments.js`; `init` wraps `world.hit` once, per-boss state `{ segs, segHp, cur }` in a WeakMap, caps damage at the segment remainder, pushes feed and `world.spawnOrb` on breaks; `onEvent('ko')` clears state; `snapshot` exposes the segment counter. Client `public/js/features/boss-segments.js` draws the segmented bar.
- **Trigger:** automatic on legendary/boss spawns.

### 11. Respawn score card — P2, S

- **Behavior:** every KO scores a running total per life: base yield x (victim level / player cap) x held-item multipliers x sqrt(boss segments), rounded up; league clears add a flat bonus. The total is visible during the life and shown as a card on respawn, with an optional entry into the existing activity leaderboard.
- **Why pokeio benefits:** only an activity leaderboard exists today; a per-life number makes each respawn a short chase and rewards fighting above your band without touching spawn balance.
- **Sketch:** `shared/features/score-card.js` reads the `ko` fx (`ev.by`, `ev.b`, `ev.sp`) and victim level, keeps per-player totals in a WeakMap, resets on `reset`, pushes a feed line on death and a `snapshot` row; optional write to the existing `lb`. Client `public/js/features/score-card.js` renders the HUD line and respawn card.
- **Trigger:** automatic; card on respawn.

### 12. Ascension ladder: opt-in endless tier after a league clear — P2, L

- **Behavior:** after clearing a regional league a player may ascend; each tier raises wild levels near that player, spawns a seeded boss for them every ten human KOs, and raises boss chance gradually with tier. No newcomer spawn balance changes; ladder clear depth is recorded on the profile.
- **Why pokeio benefits:** the open world has no veteran treadmill past badges; an opt-in track gives long-term goals and a place to spend candy and coin rewards without disturbing new rooms.
- **Sketch:** `shared/features/ascension-ladder.js`, per-player `{ tier, kos }` row; `input` op `ascend` accepted only when the profile carries a league-clear flag; `playerTick` or `onEvent('ko')` advances tier steps and requests a near-player boss via `world.addPlayer` style wild spawn with a level offset; `snapshot` row shows tier and progress. Client `public/js/features/ascension-ladder.js` panel in the start hub.
- **Trigger:** Ascend command on the start hub after a league win.

## Already delivered or skip

- Biome links, depth traversal, forced final biomes, biome-specific tables: pokeio already has seeded biomes, climates, `route-graph.js` and region mixes; do not add a second route generator.
- Wave-based fixed scripted trainers and boss waves: `arena-league.js`, `trainers.js`, `region-badges.js`, `camp-gauntlet.js` cover this.
- Mystery encounters with choice menus: `relic-mystery.js`, `worldevents.js`, exploration sites and camps already fill that slot.
- Eggs, incubator, hatch level, egg sources, candy levels, achievements, titles, ribbons, collection gallery: shipped (`docs/EGGS.md`, `docs/CANDY.md`, `docs/ACHIEVEMENTS.md`); only the gacha layer in idea 3 is new.
- Relic trade, relic offers, daily draft, daily modifiers, seasonal events: shipped (`relic-offer.js`, `daily-draft.js`, `daily-modifiers.js`, `seasonal-bounty.js`); ideas 1 and 9 extend rather than replace them.
- Damage preview, move tags/depth, ability links, learnset/team audits, auto-swap, sound/accessibility options, onboarding, start hub: shipped as feature modules.
- Endless/spliced endless, 200-wave classic, fixed story bosses, mega/tera/dynamax/fusion gimmicks, hundreds of items, berries, TMs: grind or engine/asset weight that does not fit a persistent real-time arena.
- Save version migrations, party-picker mode enum, i18n loading, Phaser scenes, audio and sprite pipelines: single-player client architecture, no transferable payoff beyond the module patterns used above.
- Berry thresholds, weather setters, contact abilities, common held-item effects: already in `shared/abilities.js` and `shared/items.js`.

## Clean-room note

Every idea here was written from reading pokerogue's behavior and naming the source files purely as pointers. No pokerogue code, tables, strings, art or data files were copied, and none should be: pokeio implements each idea from scratch in its own `shared/features/<name>.js` and `public/js/features/<name>.js` shape, with pokeio-authored constants and numbers tuned by its own tests and balance harness. When an idea lands, record it as a new feature module with a seeded test, following the pattern of the existing 84 feature modules.
