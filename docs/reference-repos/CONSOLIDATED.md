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

## Verified-here (final gate, 2026-12-20)

All rows adopted under the clean-room boundary (original code; no reference source/data/assets copied).
Evidence: module file(s), lane card (`plan.md`), card test under `test/`; global gates in `plan.md`
"Stage gates" + `.loop/notes/final-gate.md`.

| # | Status | verified-here |
|---|---|---|
| 1 | delivered | `shared/features/arena-soft.js` + combat-hit/math seams; P2-A-1a; `test/P2-A-1a-arena-soft.test.mjs` |
| 2 | delivered | `shared/features/aim-template.js`, `public/js/features/aim-template.js`, P3-CG-1a `public/js/input.js` hold/release; `test/P2-E1-tail1-1a-aim-template.test.mjs`, `test/P3-CG-1a-windup-input.test.mjs` |
| 3 | delivered | `shared/move-traits.js`, `shared/features/move-fx.js`, `public/js/features/move-fx.js`; P2-A-1b; `test/P2-A-1b-move-traits.test.mjs` |
| 4 | delivered | `shared/features/hit-explain.js`, `public/js/features/hit-explain.js` trace API; P2-A-2a; `test/P2-A-2a-hit-explain.test.mjs` |
| 5 | delivered | `shared/features/odds-card.js`, `public/js/features/odds-card.js`, damage-preview parts model/intel/hooks; P3-A-1a/1b/2a/2b; `test/P3-A-*.test.mjs` |
| 6 | delivered | `shared/features/action-oracle.js` + F5 room/net/offline epochs; `public/js/features/action-oracle.js`, `input-errors.js`; P1-F5-2a/2b, P3-G-E2-tail-2a/2b; `test/P1-F5-2a-action-oracle.test.mjs`, `test/P3-G-E2-tail-2*.test.mjs` |
| 7 | delivered | `shared/features/kill-share.js`; P2-A-2b; `test/P2-A-2b-kill-share.test.mjs` |
| 8 | delivered | `shared/features/reward-draft.js`, `public/js/features/reward-draft.js`; P2-F-2b; `test/P2-F-2b-reward-draft.test.mjs` |
| 9 | delivered | `shared/features/arena-vows.js`, `public/js/features/arena-vows.js`; P2-F-1b; `test/P2-F-1b-arena-vows.test.mjs` |
| 10 | delivered | `shared/features/move-profiles.js`, `public/js/features/move-pips.js`, combat-cast/reward seams; P2-B-1a/1b; `test/P2-B-1a-move-profiles.test.mjs`, `test/P2-B-1b-move-pips.test.mjs` |
| 11 | delivered | `shared/features/arena-props.js`, `public/js/features/arena-props.js`; P2-D-1a; `test/P2-D-1a-arena-props.test.mjs` |
| 12 | delivered | `shared/features/active-field-traits.js`; P2-C-1b; `test/P2-C-1b-active-field-traits.test.mjs` |
| 13 | delivered | `shared/features/ace-tier.js`, `shared/rules-bots.js` 4 tiers, `shared/aiProfiles.js`; P2-C-1a; `test/P2-C-1a-ace-tier.test.mjs` |
| 14 | delivered | `shared/features/recast-chain.js`, `public/js/features/recast-chain.js`; P2-B-2a, P2-E2-3a; `test/P2-B-2a-recast-tempo.test.mjs`, `test/P2-E2-3a-recast-chain-client.test.mjs` |
| 15 | delivered | `shared/features/comeback-mods.js`, `public/js/features/comeback-mods.js`; P2-A-3a/4a; `test/P2-A-3a-comeback-mods.test.mjs`, `test/P2-A-4a-comeback-ui.test.mjs` |
| 16 | delivered | `shared/features/matchup-sheet.js`, `public/js/features/matchup-sheet.js`; P2-E1-1a; `test/P2-E1-1a-matchup-sheet.test.mjs` |
| 17 | delivered | `shared/features/bout-summary.js`, `public/js/features/bout-summary.js`; P2-E1-1b; `test/P2-E1-1b-bout-summary.test.mjs` |
| 18 | delivered | `shared/features/tower-boons.js`, `public/js/features/tower-boons.js`; P3-B-1a; `test/P3-B-1a-tower-boons.test.mjs` |
| 19 | delivered | `shared/event-bus.js` + core/combat dispatch seams; P1-F1-1a/1b/2a/2b; `test/P1-F1-*.test.mjs` |
| 20 | delivered | `shared/ability-hooks.js`, `shared/features/trait-forge.js`, `shared/abilities.js`/`items.js`; P1-F6-1a/2a; `test/P1-F6-1a-ability-hooks.test.mjs`, `test/P1-F6-2a-trait-forge.test.mjs` |
| 21 | delivered | `shared/conditions.js`, `shared/world/conditions.js`, `shared/features/condition-registry.js`; P1-F6-1b/2b; `test/P1-F6-1b-conditions.test.mjs`, `test/P1-F6-2b-condition-registry.test.mjs` |
| 22 | delivered | `shared/rulesets.js`, `shared/features/rule-table.js`, `public/js/features/clause-forge.js`, `shared/rules-*.js`; P1-F3-1a/2a/2b; `test/P1-F3-1a-rulesets.test.mjs`, `test/P1-F3-2a-rule-table-feature.test.mjs`, `test/P1-F3-2b-clause-forge.test.mjs` |
| 23 | delivered | `shared/rng.js` forked streams (`fork`, serialized state); P1-F2-1a/2a; `test/P1-F2-1a-rng-streams.test.mjs`, `test/P1-F2-2a-rand-seam-sites.test.mjs` |
| 24 | delivered | `shared/data-overlay.js`; P1-F3-1b; `test/P1-F3-1b-data-overlay.test.mjs` |
| 25 | delivered | `shared/data-schema.js`, `tools/data-contract.mjs` check; P1-F4-1a/2b; `test/P1-F4-1a-data-schema.test.mjs`, `test/P1-F4-2b-data-contract-tool.test.mjs` |
| 26 | delivered | input epochs in `shared/world/core-input.js`, `server/room.mjs`, `public/js/net.js`/`offline.js`, `shared/replay-player.js`; P1-F5-1a/1b/2b; `test/P1-F5-*.test.mjs` |
| 27 | delivered | `shared/features/roll-ledger.js` + labeled `roll` seams; P1-F2-1b/2a; `test/P1-F2-1b-roll-ledger.test.mjs` |
| 28 | delivered | `shared/features/combat-tape.js`, `public/js/features/combat-tape.js`, replay filter in `public/js/replayview.js`; P3-B-1b, P3-CG-2a; `test/P3-B-1b-combat-tape.test.mjs` |
| 29 | delivered | `shared/features/roll-fixture.js`, `test/fixtures/roll-corpus/*.json`; P1-F2-2b; `test/P1-F2-2b-corpus-roll-fixture.test.mjs` |
| 30 | delivered | `shared/features/data-contract.js`, `public/js/features/data-contract.js`, `tools/data-contract.mjs`; P1-F4-1b/2a; `test/P1-F4-1b-data-contract-client.test.mjs`, `test/P1-F4-2a-data-contract-feature.test.mjs` |
| 31 | delivered | `shared/features/aim-model.js`, threat-marker parts; P2-C-2a; `test/P2-C-2a-aim-model.test.mjs` |
| 32 | delivered | `shared/features/status-clock.js`, `public/js/features/status-clock.js`; P2-D-2a; `test/P2-D-2a-status-clock.test.mjs` |
| 33 | delivered | `shared/features/impact-stop.js`, `public/js/features/impact-stop.js`, juice-pack `impact.js`, core-tick freeze; P2-H-1a/1b/2a/2b; `test/P2-H-*.test.mjs` |
| 34 | delivered | `shared/features/ground-surfaces.js`, `public/js/features/ground-surfaces.js`; P2-D-2b; `test/P2-D-2b-ground-surfaces.test.mjs` |
| 35 | delivered | `shared/features/zone-widgets.js`, `public/js/features/zone-widgets.js`; P2-D-1b; `test/P2-D-1b-zone-widgets.test.mjs` |
| 36 | delivered | `shared/features/egg-gacha.js`, `public/js/features/egg-gacha.js`; P2-F-3a, P2-E2-2b; `test/P2-F-3a-egg-gacha.test.mjs`, `test/P2-E2-2b-egg-gacha.test.mjs` |
| 37 | delivered | `shared/features/coin-purse.js`, `public/js/features/coin-purse.js`; P2-F-1a; `test/P2-F-1a-coin-purse.test.mjs` |
| 38 | delivered | `shared/features/rarity-tier.js`; P2-C-2b; `test/P2-C-2b-rarity-tier.test.mjs` |
| 39 | folded | fold-only into #10/#31 (no separate row): `move-profiles`/`aim-model`; see rows 10, 31 |
| 40 | delivered | `shared/features/boss-momentum.js`, `public/js/features/boss-momentum.js`; P2-E1-2a; `test/P2-E1-2a-boss-momentum.test.mjs` |
| 41 | delivered | `shared/features/item-snatch.js`, `public/js/features/item-snatch.js`; P2-A-3b/4b; `test/P2-A-3b-item-snatch.test.mjs`, `test/P2-A-4b-snatch-ui.test.mjs` |
| 42 | delivered | `shared/daily.js` parseContract, `server.mjs` route, `data/events/` fallback, `public/js/features/daily-contract.js`; P2-F-3b, P2-E2-4a; `test/P2-F-3b-daily-contract.test.mjs`, `test/P2-E2-4a-daily-contract-client.test.mjs` |
| 43 | delivered | `public/js/features/coat-markings.js` (client `entityTint` + panel over state seed); P2-E1-tail4-1a; `test/P2-E1-tail4-1a-coat-markings.test.mjs` |
| 44 | delivered | `shared/features/field-permits.js`, `public/js/features/field-permits.js`, movement seam; P2-D-3a/4b; `test/P2-D-3a-field-permits.test.mjs`, `test/P2-D-4b-permits-ui.test.mjs` |
| 45 | delivered | `shared/features/evo-rites.js`, `public/js/features/evo-rites.js`, `featureHoldEvo` seam in `prog-grow.js`; P2-F-2a; `test/P2-F-2a-evo-rites.test.mjs` |
| 46 | delivered | `shared/features/foe-doctrine.js` + `shared/aiProfiles.js`/ai-behave; P2-C-3a; `test/P2-C-3a-foe-doctrine.test.mjs` |
| 47 | delivered | `shared/features/trainer-rapport.js`, `public/js/features/trainer-rapport.js`; P2-E1-tail4-1b; `test/P2-E1-tail4-1b-trainer-rapport.test.mjs` |
| 48 | delivered | `shared/contracts.js`, `shared/features/contract-dag.js`, `public/js/features/contract-dag.js`; P2-E1-2b; `test/P2-E1-2b-contract-dag.test.mjs` |
| 49 | delivered | `shared/features/move-tempo.js`, `public/js/features/move-tempo.js`; P2-B-2a/2b, P2-E2-3b; `test/P2-B-2a-recast-tempo.test.mjs`, `test/P2-E2-3b-move-tempo-client.test.mjs` |
| 50 | delivered | `shared/features/stride-ailments.js`, `public/js/features/stride-ailments.js`, movement seam; P2-D-3b/4a; `test/P2-D-3b-stride-ailments.test.mjs`, `test/P2-D-4a-stride-ui.test.mjs` |
| 51 | delivered | `shared/features/trainer-stables.js`, `shared/trainers.js`/`shared/world/trainers.js`; P2-C-3b; `test/P2-C-3b-trainer-stables.test.mjs` |
| 52 | delivered | `shared/features/boss-segments.js`, `public/js/features/boss-segments.js`; P2-B-2b; `test/P2-B-2b-boss-segments.test.mjs` |
| 53 | delivered | `public/js/features/respawn-card.js` overlay opt-out; P2-E1-tail4-2a; `test/P2-E1-tail4-2a-respawn-card.test.mjs` |
| 54 | delivered | `shared/features/ascension.js`, `public/js/features/ascension.js`; P3-B-2a; `test/P3-B-2a-ascension.test.mjs` |
| 55a | delivered | `shared/features/momentum-cast.js`, `public/js/features/momentum-cast.js`; P2-B-3a/4b; `test/P2-B-3a-momentum-cast.test.mjs`, `test/P2-B-4b-momentum-ui.test.mjs` |
| 55b | delivered | `shared/features/delayed-attacks.js`, `public/js/features/delayed-attacks.js`; P2-B-3b/4a; `test/P2-B-3b-delayed-attacks.test.mjs`, `test/P2-B-4a-delayed-markers.test.mjs` |
| 56 | delivered | `public/js/input.js`, shared emerald-controls parts dodge/aim/shared, `shared/features/emerald-controls.js`; P3-CG-1a; `test/P3-CG-1a-windup-input.test.mjs` |
| 57a | delivered | `shared/features/ranch-handoff.js`, `public/js/features/ranch-handoff.js`; P2-F-4a, P2-E2-4b; `test/P2-F-4a-ranch-passport.test.mjs`, `test/P2-E2-4b-ranch-handoff-client.test.mjs` |
| 57b | delivered | `shared/features/evo-defer.js`, `public/js/features/evo-defer.js`; P2-F-4b; `test/P2-F-4b-evo-defer.test.mjs`, `test/P2-E2-4b-ranch-handoff-client.test.mjs` |
| 57c | delivered | `shared/features/partner-passport.js`, `public/js/features/partner-passport.js`; P2-F-4a; `test/P2-F-4a-ranch-passport.test.mjs` |
| 58a | delivered | `shared/features/scene-scripts.js`, `public/js/features/scene-scripts.js`; P2-E1-tail3-1a; `test/P2-E1-tail3-1a-scene-scripts.test.mjs` |
| 58b | delivered | `shared/features/ace-sightcones.js`, `public/js/features/ace-sightcones.js`; P2-C-4b; `test/P2-C-4b-ace-sightcones.test.mjs` |
| 58c | delivered | `shared/features/training-vigour.js`, `public/js/features/training-vigour.js`; P2-E1-tail3-1b; `test/P2-E1-tail3-1b-training-vigour.test.mjs` |
| 58d | delivered | `shared/features/dialogue-reader.js`, `public/js/features/dialogue-reader.js`; P2-E1-tail3-2a; `test/P2-E1-tail3-2a-dialogue-reader.test.mjs` |
| 58e | delivered | `public/js/features/audio-handoff.js`, `public/js/audio.js`/`sound.js`, state.audio; P3-CG-1b; `test/P3-CG-1b-audio-handoff.test.mjs` |
| 58f | delivered | `shared/features/idle-cadence.js`, `public/js/features/idle-cadence.js`; P2-E1-tail3-2b; `test/P2-E1-tail3-2b-idle-cadence.test.mjs` |
| 59a | delivered | `shared/radio.js`, `shared/features/arena-radio.js`, `public/js/features/arena-radio.js`; P2-E1-tail1-1b; `test/P2-E1-tail1-1b-arena-radio.test.mjs` |
| 59b | delivered | `shared/features/trail-recipes.js`, `public/js/features/trail-recipes.js`; P2-E1-tail1-2a; `test/P2-E1-tail1-2a-trail-recipes.test.mjs` |
| 59c | delivered | `shared/scripts/scripts.js`, `shared/features/world-scripts.js`, `public/js/features/world-scripts.js`; P2-E1-tail1-2b; `test/P2-E1-tail1-2b-world-scripts.test.mjs` |
| 59d | delivered | `shared/profileMigrate.js` wired in `public/js/profile.js`; P3-CG-2a; `test/P3-CG-2a-profile-keycaps.test.mjs` |
| 60a | delivered | `shared/learnset-source.js`, `shared/features/provenance-codes.js`, `public/js/features/provenance-codes.js`; P2-E1-tail2-1a; `test/P2-E1-tail2-1a-provenance-codes.test.mjs` |
| 60b | delivered | `shared/team-code.js`, `shared/features/loadout-code.js`, `public/js/features/loadout-code.js`; P2-E1-tail2-1b; `test/P2-E1-tail2-1b-loadout-code.test.mjs` |
| 60c | delivered | `shared/world/state.js`, `shared/features/world-checkpoint.js`, `public/js/features/world-checkpoint.js`; P3-B-2b; `test/P3-B-2b-world-checkpoint.test.mjs` (optional rewind-duel deferred per card) |
| 61a | delivered | `shared/features/observe-sinks.js`, `public/js/features/observe-sinks.js`; P3-G-E2-tail-1a/1b; `test/P3-G-E2-tail-1a-observe-sinks.test.mjs`, `test/P3-G-E2-tail-1b-observe-sinks-client.test.mjs` |
| 61b | delivered | `shared/features/duration-odds.js`, `public/js/features/duration-odds.js`; P3-CG-2b; `test/P3-CG-2b-duration-odds-tools.test.mjs` |
| 61c | delivered | `tools/check-release.mjs`, `tools/release-allowlist.json`, `docs/FEEDBACK.md`, `test/player-reports/ledger.json`; P3-CG-2b; `test/P3-CG-2b-duration-odds-tools.test.mjs` |
| 61d | delivered | `test/player-reports/ledger.json` regression ledger; P3-CG-2b; `test/P3-CG-2b-duration-odds-tools.test.mjs` |
| 62a | delivered | `shared/features/counter-swap.js`, auto-swap pick part; P2-C-4a; `test/P2-C-4a-counter-swap.test.mjs` |
| 62b | delivered | `shared/features/drill-range.js`, `public/js/features/drill-range.js`; P2-E1-tail2-2a; `test/P2-E1-tail2-2a-drill-range.test.mjs` |
| 62c | delivered | `shared/features/status-primer.js`, `public/js/features/status-primer.js`; P2-E1-tail2-2b; `test/P2-E1-tail2-2b-status-primer.test.mjs` |
| 62d | delivered | `public/js/features/device-keycaps.js` + `public/js/index.html` only if needed; P3-CG-2a; `test/P3-CG-2a-profile-keycaps.test.mjs` |
| 63 | deferred (backlog) | #63a-g runners-up parked by `plan.md` P3-D (faction standing, catch charter, town stalls, park catch census, mentor offers, outbreak, stride quota); no cards, none merged |
