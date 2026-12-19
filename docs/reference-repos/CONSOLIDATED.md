# Consolidated reference-repo ideas (pokeio)

Sources (one file each in this folder): `Arena-2D.md`, `pokemon-emerald-arena.md`,
`pokemon-showdown.md`, `pkmn-engine.md`, `PokemonGameEngine.md`, `Tuxemon.md`, `pokerogue.md`.

Rules: ideas only, clean-room reimplementations in pokeio's own code. No code, data rows, sprites, cries
or other assets copied from any repo; GPL/AGPL/no-licence repos (Tuxemon, pokerogue, Arena-2D) are
behaviour references only (RULES.md section 12). Already-delivered slices from each report are dropped.

Total raw ideas: 90; deduplicated into 63 numbered rows (62 actionable items; #39 is fold-only into #10/#31; composites expand to lettered sub-items in plan.md).

## P0 - adopt first (high impact, clear gaps, low-to-medium effort)

| # | Idea | Source | Effort | Target / sketch |
|---|------|--------|--------|-----------------|
| 1 | Arena soft-wire: apply `ARENA.soft` / `arenaSoftMul` in combat behind arena trial flag | Arena-2D | S | `shared/world/combat.js` or feature wrapper; rules exist, nothing wires them |
| 2 | Aim template + fire-on-release: hold-to-aim ground footprint per move kind, release casts, short press auto-fires | Arena-2D (+ emerald-arena wind-up) | M | `shared/features/aim-template.js` + client overlay |
| 3 | Move traits + effect bundle: declarative status-move traits revive dead status moves, remove per-move branches | pokemon-showdown | M | `shared/move-traits.js` + `move-fx` feature |
| 4 | Why-This-Hit calc trace: ordered damage modifier breakdown under preview card and fight feed | pkmn-engine | M | `hit-explain` feature + client panel |
| 5 | Exact Odds Card: branch/prune probability table for KO/survive/status odds | pkmn-engine | L | `odds-card` feature; deterministic tree over known rolls |
| 6 | Legal Action Oracle: pure legal-input enumeration shared by client hints and server gate | pkmn-engine | M | `action-oracle`; feeds input schemas + UI hints |
| 7 | Kill-share ledger: split KO rewards by damage/hit contribution with finisher bonus, bench slice, item slice | Tuxemon | M | `shared/features/kill-share.js` |
| 8 | Luck-weighted reward draft with doubling rerolls and tier lock | pokerogue | L | `shared/features/reward-draft.js` + client |
| 9 | Arena vows: opt-in run clauses with escalating severity and payouts | pokerogue | M | `shared/features/arena-vows.js` + client |
| 10 | Real-time move action profiles: wind-up / active frames / recovery, cone-beam-rush archetypes, HUD recovery pips | emerald-arena | M | `shared/features/move-profiles.js` + client pips |
| 11 | Typed breakable arena props with fused pods, O(1) collision clearing and debris physics | emerald-arena | L | `arena-props` feature; world-space props grid |
| 12 | Active-partner field traits: lead partner ability/item reshapes wild encounters while walking | PokemonGameEngine | S | `shared/features/active-field-traits.js` |

## P1 - strong second tier (medium value or larger effort)

| # | Idea | Source | Effort | Target / sketch |
|---|------|--------|--------|-----------------|
| 13 | Four-tier "Ace" AI with per-shot committed reactions (declare 4th AI tier) | Arena-2D | M | `BOT_TIERS`/AI feature; reaction timings per tier |
| 14 | Recast chain: consecutive same-move casts build a chain with escalation/penalty | Arena-2D | M | `recast-chain` feature read from cast fx |
| 15 | Comeback + positioning damage modifiers (HP deficit, flank, distance bands) | Arena-2D | M | `comeback-mods` feature on damage fx |
| 16 | Pre-fight matchup sheet (types, speed, threat read before engaging) | Arena-2D | S | client panel feature + threat data |
| 17 | Bout summary with MVP (damage/KOs/heals built from fx) | Arena-2D | M | `bout-summary` feature + client card |
| 18 | Tower boon market: 25-floor tower with boon purchases between floors | Arena-2D | L | `tower-boons` feature building on league/tower |
| 19 | Priority event bus with relay/veto so abilities/items/conditions modify hits, statuses, KOs without patching combat.js | pokemon-showdown | L | `shared/event-bus.js` |
| 20 | Ability/item hook model: one declarative lifecycle contract replacing flat flag tables | pokemon-showdown | L | `shared/ability-hooks.js` + `trait-forge` |
| 21 | Named condition lifecycle registry (volatile/status definitions with onStart/onResidual/onEnd) | pokemon-showdown | M | `condition-registry` feature |
| 22 | Rule table with ruleset inheritance (named rule profiles composed from base) | pokemon-showdown (+ pkmn-engine ruleset profiles) | M | `shared/rulesets.js` feature |
| 23 | Forked RNG streams with serializable state (separate combat/award/visual streams) | pokemon-showdown | S | RNG helper + tests; keeps main stream stable |
| 24 | Data overlays per format/feature (additive patches over loaded game data) | pokemon-showdown | M | `data-overlay` feature/module |
| 25 | Typed data schema + coded diagnostics (loud data validation at load) | pokemon-showdown | S | extends `tools/check.mjs`/load validation |
| 26 | Input epoch + typed per-side errors (reject stale/foreign inputs with reason codes) | pokemon-showdown | S | `server/room.mjs` intent epoch via feature contract |
| 27 | Named Roll Ledger: label each RNG draw purpose, expose replayable audit tail | pkmn-engine | M | `roll-ledger` feature |
| 28 | Combat Tape: ordered event stream with per-view filtering for replay/spectate | pkmn-engine | L | `combat-tape` feature building on replay |
| 29 | Seed-Fixed Scenario Corpus: deterministic seeded scenarios asserted in CI | pkmn-engine | M | tools + test fixtures |
| 30 | Data Contract Lint & Compatibility Manifest for fetched data updates | pkmn-engine | S | tool + test |
| 31 | Level-scaled enemy aim/reaction curve with locked wind-up telegraph | emerald-arena | M | extend `threat-marker` / AI feature |
| 32 | Active-time status clock (statuses tick/expire with active play time, not only wall timer) | emerald-arena | S | `active-time-status` feature |
| 33 | Hitstop on impact and prop breaks (short freeze frame scaled by damage) | emerald-arena | S | client feedback feature + Options toggle |
| 34 | Elemental ground surfaces with sliding and conduction | emerald-arena | L | `ground-surfaces` feature |
| 35 | Temporary zone widgets: Substitute, smoke, screens, Protect | emerald-arena | M | `zone-widgets` feature |
| 36 | Egg gacha tickets with tier pity, unlock pity and batch guarantees | pokerogue | M | `egg-gacha` feature over existing egg/candy |
| 37 | Coin purse: smooth wages, banked interest, priced heal shop | pokerogue | M | `coin-purse` feature (new soft currency) |
| 38 | Tiered wild rarity with luck and miss pity | pokerogue | M | `rarity-tier` feature over spawn pools |
| 39 | Telegraphed move timings: wind-up, delayed strike, chained escalation | pokerogue | M | fold into #10/#31 move timing model |
| 40 | Boss momentum: stack-tiered boons during boss fights | pokerogue | S | `boss-momentum` feature |
| 41 | Contact item snatch with drain and immunity | pokerogue | M | `item-snatch` feature |
| 42 | Daily contract overlay served by the room | pokerogue | S-M | `daily-contract` feature + room meta |
| 43 | Individual coat markings from stable identity hash (client draw) | PokemonGameEngine | S | `coat-markings` client feature + snapshot seed |
| 44 | Field-move permits: party-known moves unlock terrain traversal/obstacles | PokemonGameEngine | M | `field-permits` + small movement pass seam |
| 45 | Evolution rites: gate/defer evolution on climate, party, bond, held item | Tuxemon | M | `shared/features/evo-rites.js` |
| 46 | Wanderer doctrines: data-driven AI profiles (closer/bulwark/harrier/duelist) | Tuxemon | L | `shared/aiProfiles.js` + `foe-doctrine` feature |
| 47 | Trainer rapport: 0-100 relationship tiers with rematch/dialogue effects | Tuxemon | S-M | `trainer-rapport` shared + client |
| 48 | Branching contract graph: DAG missions with optional steps, prereqs, expiry | Tuxemon | M | `shared/contracts.js` + `contract-dag` feature |
| 49 | Move tempo: repeat-slot heat cooldown, shield token, hasted swap-in | Tuxemon (+ emerald-arena wind-up commitment) | M | `move-tempo` feature |
| 50 | Stride ailments: statuses tick on distance walked, poise absorbs next ailment | Tuxemon | M | `stride-ailments` shared + client |
| 51 | Persistent wanderer stables: rivals evolve rosters across rematches | Tuxemon | M | `trainer-stables` feature |

## P2 / P3 - backlog (nice depth, lower priority or high effort)

| # | Idea | Source | Effort | Target / sketch |
|---|------|--------|--------|-----------------|
| 52 | Boss health segments with break payouts | pokerogue | M | `boss-segments` feature |
| 53 | Respawn score card (run summary on faint) | pokerogue | S | client feature over existing life stats |
| 54 | Ascension ladder: opt-in endless tier after league clear | pokerogue | L | `ascension` feature |
| 55 | Rollout-style momentum ramp; committed delayed attacks (burrow/dive/stored/lifted rocks) | emerald-arena + pokerogue | M | `momentum-cast` / `delayed-attacks` features |
| 56 | Wind-up commitment, PP at release, landing-aware dodge, input buffer | emerald-arena | S | client input feature + server echo |
| 57 | Ranch hand-off with FIFO move learning; pending evolution choice; partner passport | PokemonGameEngine | M | `ranch-handoff`, `evo-defer`, `partner-passport` features |
| 58 | Scene-direction scripts for staged moments; sight-cone ace trainers; training vigour; paged dialogue; adaptive audio hand-off; idle cadence | PokemonGameEngine | S-L | `scene-scripts`, `ace-sightcones`, `training-vigour`, `dialogue-reader`, `audio-handoff`, `idle-cadence` |
| 59 | Aria radio + overhead emotes; scripted zone triggers; trail recipes; profile migrations | Tuxemon | S-M | `arena-radio`, `world-scripts`, `trail-recipes`, `profileMigrate` |
| 60 | Learnset provenance codes; shareable packed loadout code; world checkpoint save/restore | pokemon-showdown | S-L | `provenance-codes`, `loadout-code`, `world-checkpoint` |
| 61 | Null-object observation sinks; duration odds memo; release drift gate/allowlist; player-report regression ledger | pkmn-engine + emerald-arena | S-M | tooling/UI features |
| 62 | Counter-swap AI; drill range; status primer toasts; device-aware keycaps | Arena-2D | S-L | small AI/client features |
| 63 | Runners-up: faction standing, catch charter, town stalls, park catch census, mentor move offers, contagious outbreak, stride quota | Tuxemon | S-L | defer; overlaps existing club/egg/event systems |

## Suggested next implementation wave (top 10)

1. #1 Arena soft-wire (S)
2. #12 Active-partner field traits (S)
3. #3 Move traits + effect bundle (M)
4. #4 Why-This-Hit calc trace (M)
5. #6 Legal Action Oracle (M)
6. #2 Aim template fire-on-release (M)
7. #7 Kill-share ledger (M)
8. #9 Arena vows (M)
9. #10 Real-time move action profiles (M)
10. #8 Luck-weighted reward draft (L)

Each item maps cleanly to a registry feature module (`shared/features/<id>.js` + optional
`public/js/features/<id>.js`), a player trigger, and smoke/tests as described in the per-repo docs.
