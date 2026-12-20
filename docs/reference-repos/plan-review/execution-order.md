# Execution-order review — reference-repo adoption graph

Review of `plan.md` "Reference-repo adoption graph" (lines 840-1017) against `.loop/RULES.md` and the
current tree, measured 2026-12-20. Read-only review: no repo code changed, no git run.

## 1. Measured inputs (drift from the plan)

| Input                                  | Plan says                      | Measured now                                                                            |
| -------------------------------------- | ------------------------------ | --------------------------------------------------------------------------------------- |
| `shared/world/combat.js`               | 1076                           | 1080                                                                                    |
| `shared/world/ai.js`                   | 882                            | 885                                                                                     |
| `shared/world/progression.js`          | 744                            | 747                                                                                     |
| `shared/world/core.js` / `snapshot.js` | 572 / 284                      | 573 / 285                                                                               |
| `public/js/render.js`                  | 2673                           | 2774; one `export class Renderer` (line 139-2774)                                       |
| `shared/sim.js`                        | hot file + mixin chain         | 73 lines: imports 16 world mixins, builds the chain, duplicate-method guard             |
| Shared / client feature modules        | 86 / 101                       | 86 files = 84 modules / 104 files = 102 modules (`registry.js` + `index.js` excluded)   |
| `.loop/api.md`                         | "about 300 lines" (RULES §4.5) | 2208 lines, 87,137 bytes                                                                |
| `.loop/cards/INDEX.md`                 | —                              | 219 rows; `.loop/pause` present (resume needs deletion)                                 |
| Test files                             | —                              | 92 `*.test.mjs`; baseline claim 859/859 (not recorded in plan/state with digest values) |
| P0-s7 client list                      | 32 modules listed              | 32 files = 12,019 lines                                                                 |
| P0-s6 shared list                      | 12 modules                     | 12 files = 3,762 lines                                                                  |

Capacity rules applied: 10 leads on keys `tr1..tr10`, each lead one pack per wave = 2 rounds × 2 cards = 4 cards;
carders write next wave's cards = 2 × 5 packs × 4 = 40 cards; max 40 cards/wave; card 300-450 lines; cards in one
round never share a file; hot files (`shared/sim.js`, `shared/world/core.js`, `shared/world/snapshot.js`,
`public/js/main.js`, `public/js/render.js`, both `features/registry.js`) orchestrator-only after wave 0;
`combat.js`/`ai.js` one lead per wave; any other existing file one owner per wave; max 4 streams/key (lead + 2
leaves + carder on `tr1`/`tr2` = 4 exactly).

## 2. Card arithmetic (estimate, ±15%)

| Stage                                                                   | Cards                                           | Packs (≤4 cards each) |
| ----------------------------------------------------------------------- | ----------------------------------------------- | --------------------- |
| R0 setup (ops + test helpers)                                           | 5 ops + 2                                       | orchestrator + 1 lead |
| Phase 0 megafile splits P0-w1..w5                                       | 20 (4 each)                                     | 5                     |
| Phase 0 tools P0-t                                                      | 4                                               | 1                     |
| Phase 0b feature splits P0-s1..s7                                       | 57 (s1 2, s2 2, s3 2, s4 3, s5 4, s6 10, s7 34) | 15                    |
| Phase 0 switch P0-z (split into Z1a/b, Z2a/b, Z3a/b)                    | 6                                               | 2 serial hot lanes    |
| Phase 1 F1..F6                                                          | 26 (F1 4, F2 5, F3 4, F4 3, F5 5, F6 5)         | 7                     |
| Phase 2 A 9, B 8, C 11, D 13, E-shared 26 + E-client 24, F 18, G 3, H 2 | 114                                             | ~30                   |
| Phase 3 A 4, B 12, C 6                                                  | 22                                              | 6                     |
| **Total**                                                               | **~254 cards**                                  | **~66 packs**         |

At 40 cards/wave this is 6.4 full waves if perfectly parallel; lane ownership and the hot-file serial chain make
it **9 execution waves + setup** (tables below). Total per key: `tr1`/`tr2` carry lead + 2 leaves + carder = 4
streams (at cap, no headroom for retry overlap); `tr3..tr10` carry 3.

## 3. Corrected wave table (summary)

`R1a/R1b/R2a/R2b` = cards in round 1/round 2. Each wave is one fan-out; carders card the next wave inside it.

| Wave      | Leads (keys)                 | Packs                                                                                                  | Cards  | Exit gate                                                  |
| --------- | ---------------------------- | ------------------------------------------------------------------------------------------------------ | ------ | ---------------------------------------------------------- |
| R0a       | orchestrator only            | baseline + cut map + api slim (no fan-out)                                                             | 0      | baseline note written                                      |
| R0b       | carder1/2 (tr1/tr2) + 1 lead | 40 cards for W1; test helpers 2 cards                                                                  | 2      | W1 cards ready                                             |
| W1 (P0-A) | 10 (tr1..tr10)               | W1-W5 splits (5), T1 tools (1), S1-S4 feature splits (4)                                               | 40     | smoke 84, check, typecheck; full suite green               |
| W2 (P0-B) | 10                           | Z1/Z2+Z3 hot lanes (2), 0b packs (8)                                                                   | 40     | full P0 gate after merge (Z4, orchestrator)                |
| W3 (P0-C) | 10                           | F1 (1), F2.1 (1), F3 (1), F4 (1), F5.1 (1), 0b tail (2), no-dep P2 fillers (2), P2-F.1 (1)             | 40     | Phase 0 gate + Phase 1 smoke; api refresh                  |
| W4 (P1-A) | 10                           | F6.1 (1), F2.2 (1), F5.2 (1), P2-B1 (1), P2-C1 (1), P2-F2 (1), P2-H (1), P2-Esh1-3 (3)                 | 34     | smoke, api refresh; F6.1 merges (unblocks A, D)            |
| W5 (P2-A) | 10                           | F6.2 (1), P2-A1, P2-D1, P2-B2, P2-C2, P2-F3 (5), P3-B1 combat-tape (1), P2-Esh4-6 (3)                  | 40     | smoke                                                      |
| W6 (P2-B) | 10                           | A2, B3, C3, D2, F4, P2-Esh7-8, E-client1, P3-A1 (#5 after #4), P3-C1, P3-B2                            | 36-40  | smoke, api refresh                                         |
| W7 (P2-C) | 10                           | A3, B tail, D3, F5, E-client2-4, P3-A tail, P3-B3 ascension, P3-C2, P2-G1                              | 36-40  | smoke, api refresh, review sample                          |
| W8 (P2-D) | 10                           | D4, F tail, E-client tail (2), P2-G2, P3-B4 world-checkpoint + tail                                    | 28-36  | full batch gate: npm test, typecheck, check, format, smoke |
| W9 (P3)   | orchestrator (+ test agent)  | R8 synthesis doc, CONSOLIDATED ticks with verified-here, plan ticks, README/CHANGELOG, live browser QA | 0 code | P2/P3 exit gate                                            |

After W2 a lane may start in any later wave only when its listed deps are merged; because cards are capped at 40
per wave, the orchestrator fills leftover slots with the next eligible pack from the backlog of W6-W8.

## 4. Detailed schedule

### R0a — orchestrator prep (blocking, no leaf work)

| Card  | Work                                                                                                                                                                                                                                                                                               | Why                                                                                                             |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Ops-0 | Delete `.loop/pause`; record baseline in `.loop/baseline.md`: `npm test` count (expect 859/859), `node tools/smoke-features.mjs` (expect 84), `npm run typecheck`, `node tools/check.mjs`, `npm run format:check`, determinism/replay/playtest/snapshot digest values; list hash-pinned test files | plan/state carry no digest values; P0 gate compares against them                                                |
| Ops-1 | Re-verify every cut against current line counts and symbol names; write `.loop/notes/p0-cuts.md` (per chunk: start/end method names, not raw lines); design render seam                                                                                                                            | drift in §1; `render.js` is one class, line cuts are method bodies                                              |
| Ops-2 | Slim `.loop/api.md` (2208 lines -> ~300 lines or `.loop/api/<domain>.md` sections); update `tools/api-map.mjs` output; add target client-seam contract text (see Z3b)                                                                                                                              | each leaf reads `.loop/api.md` whole (RULES §6); 87 KB is about half a leaf's 50k budget before its card        |
| Ops-3 | Reconcile plan "Loop fix cards" rows (0-3a..0-11b open) against `.loop/notes/review.md` (0-11a/b merged, wave 11) and state.md; close or promote rows                                                                                                                                              | stale open rows corrupt the P0 gate                                                                             |
| Ops-4 | Declare the hot-file rule for Phase 0: either the orchestrator runs Z1/Z2/Z3 itself or one named lead gets exclusive hot-file ownership for W2 only, in writing                                                                                                                                    | RULES §7 says hot files orchestrator-only after wave 0; the plan says "one serial card/lane" without naming who |

### R0b — carding + test seams (fan-out: carder1, carder2, one lead on tr3)

| Lead/key      | Round 1                                                                                  | Round 2                                                                | Cards |
| ------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ----- |
| carder1 (tr1) | W1 cards for W1-W5 split packs + T1                                                      | 20 cards total                                                         | 20    |
| carder2 (tr2) | W1 cards for S1-S4 + parity tests                                                        | 20 cards total                                                         | 20    |
| lead tr3      | `test/helpers/` (fixture-vs-full-data loader, bootWorld, fake player/event, JSON digest) | new-test policy note + pinned-suite list (read-only note path allowed) | 2     |

Carders in R0b can read Ops-1/Ops-2 output because R0a has ended. This is the only way W1 starts with cards in hand.

### W1 — Phase 0 splits + tools (10 leads, 40 cards)

| Lead/key | Pack                | R1a                                                                                       | R1b                                                                                          | R2a                                                       | R2b                                                                                                |
| -------- | ------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| tr1      | P0-w1 combat        | `combat-duel.js` + `combat-math.js` (279+102)                                             | `combat-cast.js` (389)                                                                       | `combat-hit.js` + `combat-reward.js` (221+85)             | parity test (old vs new mixin)                                                                     |
| tr2      | P0-w2 ai            | `ai-spawn.js` + `ai-boss.js` + `ai-util.js` (312)                                         | `ai-behave.js` (301)                                                                         | `ai-herd.js` + `ai-leader.js` (269)                       | parity test                                                                                        |
| tr3      | P0-w3 progression   | `prog-create.js` + `prog-moves.js` (384)                                                  | `prog-items.js` + `prog-grow.js` (360)                                                       | parity test                                               | s6 card `type-font.js`                                                                             |
| tr4      | P0-w4 core+snapshot | `core-state.js` + `core-lookup.js` + `core-players.js` + helper (347)                     | `core-input.js` + `core-tick.js` + `core-weather.js` + `core-sites.js` (304)                 | `snap-player.js` + `snap-world.js` + `snap-mine.js` (272) | type-chain + parity test                                                                           |
| tr5      | P0-w5 render        | `render-terrain.js`                                                                       | `render-world-art.js` part 1                                                                 | part 2                                                    | part 3                                                                                             |
| tr6      | T1 tools            | `gen-features.mjs`: atomic write, duplicate-id error, skip `parts/`, `_*.js`, `*.part.js` | `smoke-features.mjs`: fail on `off.size>0`, dup ids, total `snap.f` budget, honor `on:false` | `check.mjs` parallel + `api-map.mjs` parts/hook refresh   | `.github/workflows/ci.yml` smoke step (name owner on card) + audit `load-report`/prettier/tsconfig |
| tr7      | S1 (s1+s2)          | `arena-grammar.js`                                                                        | `arena-league.js`                                                                            | `emerald-controls.js`                                     | `slot-cast.js`                                                                                     |
| tr8      | S2 (s3+s4)          | `move-depth.js`                                                                           | `move-tags.js`                                                                               | `damage-preview.js`                                       | `battle-props.js` + `fight-rhythm.js`                                                              |
| tr9      | S3 (s4+s5)          | `clause-duel.js`                                                                          | `threat-marker.js`                                                                           | `ability-link.js`                                         | `lure-module.js`                                                                                   |
| tr10     | S4 (s5+s6)          | `auto-swap.js`                                                                            | `daily-modifiers.js`                                                                         | `run-nodes.js`                                            | `team-audit.js`                                                                                    |

Notes: each split card writes only new chunk files plus its own `test/p0-*.test.mjs`; old files stay untouched
until Z1/Z2. P0-s cards edit the parent module in-lane (recommended, see conflict 1) or only write parts.

### W2 — hot switch + 0b bulk (10 leads, 40 cards)

| Lead/key | Pack                             | R1a                                                                                                                                                                  | R1b                                                                                                                                                        | R2a                                                                                                                                         | R2b                                                                     |
| -------- | -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| tr1      | Z1 shared switch (hot)           | `sim.js` chain imports new chunks; keep old files as thin re-export shims (`WorldCombat` etc. still exported)                                                        | update 18 source-text reads in 10 test files (assist, climate, climate-s2, coop, eggs, hosted, questline, social, story-s2 + `types.test.mjs` group names) | delete old chunk files if shims removed; update any remaining importers                                                                     | digest parity test + `npm run typecheck` clean                          |
| tr2      | Z2/Z3 render + client seam (hot) | Z2: `render.js` imports `render-terrain.js` / `render-world-art.js`                                                                                                  | Z2b: fix source-grep suites (static, sprite-style, theme-static, body-size-render, a11y)                                                                   | Z3: client seam in `public/js/features/registry.js` + `main.js` + `render.js`: `onEvent(ev)` frame fx, `state.seed/life/runMode/underWorld` | Z3b: client-hook smoke tool + registry contract text for `.loop/api.md` |
| tr3-tr10 | 0b packs 1-8                     | 32 cards: remaining s6 (6 cards: social-chronicle, radar-sonar, biome-native, weather-fronts, sustain-aura+terrain-react, juice-pack+learnset-audit) + s7 cards 1-26 |                                                                                                                                                            |                                                                                                                                             |                                                                         |

After W2 merges the orchestrator runs **Z4** (not a leaf): run `tools/gen-features.mjs`, regenerate `.loop/api.md`,
run full gate (`npm test` 859/859, smoke 84 modules, check, typecheck, format), compare `.loop/baseline.md` digests,
write `.loop/notes/p0-gate.md`. Z1 must land before W3 Phase 1 can compile against chunk paths.

### W3 — Phase 1 foundations + 0b tail + early P2 (10 leads, 40 cards)

| Lead/key | Pack                                 | R1a                                   | R1b                            | R2a                                                                  | R2b                                        |
| -------- | ------------------------------------ | ------------------------------------- | ------------------------------ | -------------------------------------------------------------------- | ------------------------------------------ |
| tr1      | F1 event bus (#19)                   | `shared/event-bus.js` core relay/veto | `core-tick.js` seam            | `combat-hit.js` seam                                                 | `combat-cast.js` + `combat-reward.js` seam |
| tr2      | F2.1 rng/ledger/corpus (#23,#27,#29) | `shared/rng.js` forked streams        | named roll ledger              | `core-state.js` rand seam                                            | scenario corpus harness + fixtures         |
| tr3      | F3 rulesets/overlay (#22,#24)        | `shared/rulesets.js`                  | `shared/data-overlay.js`       | `rules.js` default profile (+ constructor seam already placed in Z3) | tests                                      |
| tr4      | F4 schema/lint (#25,#30)             | `shared/data-schema.js`               | `tools/data-contract.mjs`      | `tools/check.mjs` integration                                        | tests                                      |
| tr5      | F5.1 epoch/oracle (#26,#6)           | `core-input.js` epoch                 | `server/room.mjs` typed errors | `public/js/net.js`                                                   | `shared/features/action-oracle.js`         |
| tr6      | 0b tail                              | s7 4 cards                            |                                | s7 4 cards                                                           |                                            |
| tr7      | 0b tail                              | s7 4 cards                            |                                | (spare)                                                              |                                            |
| tr8      | no-dep P2 filler                     | #2 aim-template shared                | #2 client                      | #16 matchup-sheet shared frag                                        | #16 client                                 |
| tr9      | no-dep P2 filler                     | #43 coat-markings seed/shared         | #43 client                     | #53 respawn-card                                                     | #53 client                                 |
| tr10     | P2-F1 (critical path)                | #37 coin-purse shared                 | `prog-items.js` seam           | #37 client                                                           | test                                       |

F1/F2/F3/F4/F5 packs are 4 cards each with their tests inside the card-owned `test/<id>.test.mjs`. F5's oracle
client card moves to F5.2 (W4). F2's fifth card (ledger feature) moves to F2.2 (W4).

### W4 — F tails + Phase 2 lane starts (10 leads, ~34-40 cards)

| Lead/key | Pack                 | R1a                                   | R1b                             | R2a                                                                         | R2b                               |
| -------- | -------------------- | ------------------------------------- | ------------------------------- | --------------------------------------------------------------------------- | --------------------------------- |
| tr1      | F6.1 hooks (#20,#21) | `shared/ability-hooks.js`             | `shared/conditions.js`          | `combat-hit.js` + `combat-math.js` hook seams (last F6 edit to these files) | `shared/features/trait-forge.js`  |
| tr2      | F2.2                 | roll-ledger feature module (new file) | ledger state serialization test | spare                                                                       | spare                             |
| tr3      | F5.2                 | action-oracle client                  | room/fuzz regression test       | spare                                                                       | spare                             |
| tr4      | P2-B1 (#10, #39)     | `combat-cast.js` seam                 | `move-profiles` shared          | #10 client pips                                                             | #10 test                          |
| tr5      | P2-C1 (#12, #13)     | `active-field-traits` shared          | #12 test                        | `ai-behave.js` seam + ace-tier shared                                       | #13 test/client hook              |
| tr6      | P2-F2 (#8)           | #8 reward-draft shared                | #8 test                         | #8 client                                                                   | `prog-grow.js` seam               |
| tr7      | P2-Esh1              | #17 bout-summary shared               | #17 client                      | #48 contracts shared                                                        | contract-dag client               |
| tr8      | P2-Esh2              | #40 boss-momentum shared              | #40 client                      | #58 scene-scripts shared                                                    | #58 client                        |
| tr9      | P2-Esh3              | #59 arena-radio shared                | #59 client                      | #60 provenance-codes shared                                                 | #60 client                        |
| tr10     | P2-H (#33)           | impact-stop shared                    | #33 client                      | #33 test                                                                    | spare (next eligible P2-Esh card) |

F6.1 must merge at end of W4 before P2-A/P2-D start in W5. F6's last card (W5) is new-file only.

### W5 — Phase 2 main lanes (10 leads, 40 cards)

| Lead/key | Pack             | R1a                                                                                 | R1b                    | R2a                                             | R2b                        |
| -------- | ---------------- | ----------------------------------------------------------------------------------- | ---------------------- | ----------------------------------------------- | -------------------------- |
| tr1      | F6.2             | condition-registry feature (new file)                                               | tests                  | spare                                           | spare                      |
| tr2      | P2-A1            | `combat-hit.js` + `combat-math.js` seam card (arena flag, move-traits, trace calls) | #1 arena-soft shared   | #3 `shared/move-traits.js`                      | move-fx feature + tests    |
| tr3      | P2-D1 (#11)      | `movement.js` seam (props)                                                          | #11 arena-props shared | #11 client                                      | test                       |
| tr4      | P2-B2 (#14, #49) | #14 recast-chain shared                                                             | #14 client             | `combat-reward.js` seam + #49 move-tempo shared | #49 client                 |
| tr5      | P2-C2 (#31, #46) | `ai-behave.js` seam (aim-model)                                                     | #31 aim-model shared   | #31 threat client                               | #46 `aiProfiles.js` shared |
| tr6      | P2-F3 (#9, #45)  | #9 arena-vows shared                                                                | #9 client              | #45 evo-rites shared                            | #45 client                 |
| tr7      | P2-Esh4          | #47 trainer-rapport shared                                                          | #47 client             | #62 drill-range shared                          | #62 client                 |
| tr8      | P2-Esh5          | #58 training-vigour shared                                                          | #58 client             | #58 dialogue-reader shared                      | #58 client                 |
| tr9      | P2-Esh6          | #59 trail-recipes shared                                                            | #59 client             | #60 loadout-code shared                         | #60 client                 |
| tr10     | P3-B1 (#28)      | combat-tape shared stream                                                           | combat-tape client     | tape tests                                      | spare                      |

### W6-W8 — lane completion (orchestrator assigns eligible packs to 10 leads per wave)

| Lane        | Packs left    | Per-pack cards (R1a,R1b / R2a,R2b)                                                                                                                                                                       | Earliest wave                                                      | Notes                                                                                           |
| ----------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| P2-A        | A2, A3        | A2: #4 trace shared, #4 client, #7 kill-share shared, #7 test; A3: #15 comeback-mods, #41 item-snatch, tests (4)                                                                                         | W6                                                                 | #4 must merge in W6 to unblock P3-A W7                                                          |
| P2-B        | B3            | #55 momentum-cast shared, client; #52 boss-segments shared, client (4)                                                                                                                                   | W6                                                                 | #39 folded into #10, no separate card                                                           |
| P2-C        | C3            | #38 rarity-tier shared, client; #46 foe-doctrine feature; #51 trainer-stables shared, client; #62 counter-swap, #58 ace-sightcones (4+spill)                                                             | W6                                                                 | 2 packs                                                                                         |
| P2-D        | D2, D3, D4    | D2: `movement.js` seam (surfaces) + #34 ground-surfaces shared/client + test; D3: #32 status-clock shared/client; D4: #35 zone-widgets, #50 stride-ailments, #44 field-permits, tests                    | W6                                                                 | serial seam edits, 3 waves                                                                      |
| P2-F        | F4, F5        | F4: #36 egg-gacha shared, `prog-create.js` seam, #36 client, test; #42 daily-contract + `room.mjs` meta + client; F5: #57 ranch-handoff, evo-defer, partner-passport + client (4)                        | W6                                                                 | F5 finishes W7 (unblocks #18/#54, P3-B)                                                         |
| P2-E shared | Esh7, Esh8    | #58 idle-cadence, #58?/scene scripts tail, #62 status-primer/device-keycaps, #40/#47 client halves if not paired (4 each)                                                                                | W6                                                                 | all new files                                                                                   |
| P2-E client | Ec1..Ec6      | client halves gated per item: Ec1 (#4,#7,#15,#10/#14/#49/#52 pip extensions), Ec2 (#8,#9,#36,#37), Ec3 (#35,#50,#42,#57), Ec4 (#5 after W7, #54 after W7/W8), Ec5 (#48,#60,#62 tail), Ec6 spill (4 each) | W6 (per-item dep)                                                  | never card a client half before its shared half merged                                          |
| P3-A        | PA1, PA2      | PA1: #5 odds-card shared, tree, client, test; PA2: spill/test                                                                                                                                            | W7                                                                 | dep #4 merged W6                                                                                |
| P3-B        | PB2, PB3, PB4 | PB2: #18 tower-boons shared, client, test, integration; PB3: #54 ascension shared, client, test; PB4: #60 world-checkpoint (+ evo-defer if not in P2-F), client, test                                    | W6 (PB2; #8/#37 merged W4), W7 (PB3 after #38), W6 (PB4 after #23) | #28 done in W5/W6                                                                               |
| P3-C        | PC1, PC2      | PC1: #56 wind-up `public/js/input.js`, #58 audio-handoff `public/js/audio.js`, #59 profileMigrate `public/js/profile.js`; PC2: #62 device-keycaps if `index.html` edit, #28 replayview filter, tests     | W6                                                                 | serial hot-client lane: one lead, round2 follows round1 push; names existing files on each card |
| P2-G        | G1, G2        | G1: #61 observe-sinks (after #4, W6 -> W7), duration-odds memo (after #5 -> W7/W8); G2: drift gate/allowlist (after #28 W6), player-report ledger (4)                                                    | W7-W8                                                              | plan's "depends F4" is wrong; item map needs 4,5,27,28                                          |

### W9 — exit

Orchestrator: tick `docs/reference-repos/CONSOLIDATED.md` items with `verified-here:` evidence, update
`docs/REPO_SYNTHESIS.md` (R8), tick `plan.md` + BR-13/BR-15, README/CHANGELOG, run full suite + typecheck +
lint:syntax + format:check + smoke, live browser QA (boot, HUD, panels hidden default, one trigger per new
feature). Test agent only here (polish phase).

## 5. Lane-order conflicts

1. **Phase 0b "new chunk files only, switched in P0-z" vs "parent re-exports moved pure functions and calls
   chunk hooks"** (plan lines 883-889). Both cannot hold. If parents wait for P0-z, P0-z rewrites ~40 feature
   parents serially in one card. Fix: P0-s cards edit their own parent in-lane (parent stays the registered
   feature id, thin composition shell); P0-z does not touch feature parents. P0-s work then has no dependency on
   Z1-Z3 and runs during W1-W3.
2. **`shared/rules.js` is claimed by P1-F3 (`rules.js`), P2-A (read/ARENA flag) and P2-C (`rules.js`
   BOT_TIERS) in the same Phase 2 window.** RULES §7 allows one owner per existing file per wave. Fix: P2-A
   reads ARENA through `shared/rulesets.js` or a new lane-owned file; BOT_TIERS lands in a new
   `shared/ai-tiers.js` (or a single rules.js seam card sequenced in one lane before both start).
3. **P1-F3 "owns `sim.js` constructor seam"** vs hot-file orchestrator-only rule. Fix: Z3 pre-adds the
   pass-through constructor/opts seam; F3 owns only `rules.js` + new files.
4. **Existing-file handoff chain on combat chunks:** F1 (W3) edits `combat-hit/cast/reward` + `core-tick`;
   F6 (W4) edits `combat-hit/math`; P2-A owns `combat-hit/math`; P2-B owns `combat-cast/reward`; P2-H owns
   `core-tick` "after F1". If any F1/F6 seam card slips past its pack, P2-A/P2-B/P2-D collide with it. Fix:
   all F1 seams in W3 pack F1; all F6 seam edits in W4 round 2 of F6.1; F6.2 (W5), F2.2 (W4), F5.2 (W4) are
   new-file only. Gate P2-A/P2-B/P2-D on the seam card's merge, not on "F6 lane".
5. **Per-round shared-file trap in every Phase 2 owning lane.** P2-A, P2-B, P2-C, P2-D, P2-F cards each want to
   add hook calls to the lane's existing files (`combat-hit.js`, `combat-cast.js`, `ai-behave.js`,
   `movement.js`, `prog-*.js`). Two such feature cards cannot sit in one round. Fix: one **seam card per lane per
   wave** owns all existing-file edits for that wave (round 1a); all feature cards are new-files-only.
6. **P2-E list mixes stages and deps.** P2-E lists #18 tower-boons (item map: P3-B, depends on #8,#37), #60
   provenance/loadout while world-checkpoint is P3-B, client cards for #4 (P2-A), #5/#54 (P3), #8/#9/#36/#37/#42/#57
   (P2-F), #10/#14/#49/#52 (P2-B), #35/#50 (P2-D), yet P2-E's deps say only "F5 for oracle/UI, F1 for event
   consumers". Fix: delete #18 from P2-E; split P2-E into **E-shared** (new modules, deps per item) and
   **E-client** (Phase 2.5 packs carded only after the shared half merges); move #5/#54 client cards to Phase 3.
7. **Duplicate item ownership:** `evo-defer` appears in P2-F #57 and P3-B; `world-checkpoint` only in P3-B and
   item map but #60 row says "P2-E (+P3-B)"; `combat-tape` (#28) lists deps 19,27 which are P1-only and is
   therefore startable in W5, not Phase 3. Give each item one stage-lane and one card owner.
8. **P2-G deps:** lane says F4; item map says 4,5,27,28 (P2-A, P3-A, F2, P3-B). Treat as partially startable:
   observe-sinks after #4 (W6), duration-odds after #5 (W7+), drift gate after #28 (W6), report ledger last.
9. **`server/room.mjs` handoff:** F5.1 owns it (W3), P2-F owns its meta afterwards (W5+). Keep all F5 room edits
   in F5.1; F5.2 only new files.
10. **Unowned existing files:** `.github/workflows/ci.yml` (P0-t says "add smoke to CI"), `public/index.html`
    (P3-C "if edit needed"), `public/css/app.css`, `package.json`/`tsconfig.json` (if a card touches them),
    `public/js/features/zz-panel-dock.js` (seam: who edits it when a client feature needs a dock entry?). Each
    must be named on a card in the wave it is edited.
11. **Z1 deletion breaks source-text tests:** 10 test files contain 18 `fs.readFileSync`/`src()` checks against
    `shared/world/{core,combat,ai,progression,snapshot}.js` (assist, climate, climate-s2, coop, eggs, hosted,
    questline, social, story-s2, duel-comment); `types.test.mjs` asserts `WorldCore/Combat/Ai/Progression/Snapshot`
    appear in `sim.js`; `test/types.test.mjs` + `tsconfig` type-check every new chunk. Z2 similarly: 12 test files
    read `public/js/render.js` as text (sprite-style 13 refs, body-size-render 11, theme-static 10, a11y 9,
    static 5). Z1/Z2 cards must budget for test edits, not just the switch.
12. **Phase 1 regressions repeated from waves 2-6 history:** typecheck (`tsc` over `shared/**`) and `snap.f`
    key-presence assertions (`clubs.test.mjs:312`, `achievements.test.mjs:337`) broke on new features. Plan P0-t
    covers fragment size only. Add `npm run typecheck` to each lead's round gate (shared/features/parts are
    type-checked) and make those two assertions key-agnostic in R0/Ops-3 before Phase 2.

## 6. Under-parallelized stages

- **P0-z** is one serial card in the plan and gates all of Phase 1 and all client features. Split into Z1
  (shared world), Z2 (render), Z3 (client seam), Z4 (orchestrator gate); Z1 and Z2 are independent leads in W2,
  Z3 follows Z2 in the same lead (both edit `render.js`), and Z4 is an orchestrator post-merge step.
- **P0-s7** is one lane of 32 files / 12,019 lines = 34 cards = 9 waves for one lead. It is not a lane, it is
  9 disjoint packs; put it on 8-9 leads in W2-W3 (already done in the table) and do not block Phase 1 on it.
- **P0-s6** is 3,762 lines = 10 cards; same treatment.
- **Critical path is P2-F** (18 cards, 5 waves) because #18 tower-boons needs #8+#37 and #54/#57 follow it, and
  P2-F's client halves are gated. Start #37 coin-purse in W3 (no deps), then F2-F5 in W4-W7. Without that, P3-B
  slips one wave.
- **No-dep Phase 2 items** (#2, #12, #16, #17, #37, #43, #47, #48, #53, #58 scene/dialogue/idle, #59 radio/trail,
  #60 provenance/loadout, #62 small ones) are deferred to Phase 2 in the plan while W3/W4 have spare rounds.
  Fill spare slots with their packs; do not wait.
- **P3-B** is five independent features (tower-boons, ascension, combat-tape, world-checkpoint, evo-defer) in
  one lane. Combat-tape and world-checkpoint are startable in W5/W6; run them as separate packs, not behind W8.
- **Phase 1 wave has only 5 active lanes** (F1-F5) with 10 leads available; F6 is the only F-lane that must
  wait. Use the other 5 leads for P0-s7 tail and no-dep P2 packs, as scheduled.
- **Docs/api refresh:** "orchestrator updates docs and api.md every 5 merges" means 8 refresh points per full
  40-card wave. With 40-card waves, `.loop/api.md` is stale for cards carded mid-wave unless carders read the
  refreshed map after each merge batch. Schedule api-map regen at Z4 and after every wave merge, before carders
  finish the next-next wave.

## 7. Missing setup cards

1. **Baseline capture (Ops-0)** — digest values, exact test/smoke/typecheck counts, pinned-suite list. Gates
   compare against values that are not written anywhere (plan/state only say "859/859, smoke 84").
2. **Cut-map verification (Ops-1)** — every line count in §1 drifted; `render.js` ranges 951-1148/1913-2774 are
   method bodies inside `class Renderer` (line 139-2774), not extractable free functions. P0-w5 needs a seam
   design (art mixin or free functions over a renderer facade) before 4 cards can be carded; otherwise it is the
   likeliest split to stall.
3. **`.loop/api.md` slimming/sectioning (Ops-2)** — 2208 lines / 87 KB vs RULES "about 300 lines"; every leaf
   reads it whole. Also refresh the two registry contract sections to include the Z3 client seam (`onEvent(ev)`
   frame events, `state.seed/life/runMode/underWorld`) and count `parts/` exports.
4. **Test-seam helpers (R0b, `test/helpers/`)** — fixture vs full `data/game.json` behavior differs (documented
   in `quiet.test.mjs`), boot helper, fake player/event, digest helper, JSON-serializable snapshot check. Every
   card must add `test/<id>.test.mjs`; without a shared loader, new tests drift between fixture and full data.
5. **Seam cards per Phase 2 lane** (see conflict 5) — one existing-file edit card per lane per wave; feature
   cards new-files-only. Missing entirely from the plan.
6. **gen-features `parts/` / `_*.js` / `*.part.js` skip must be explicit in P0-t and must land before any
   top-level helper** (`parts/` dirs are skipped today only because `isFile()` is true for files; `_*.js` and
   `*.part.js` at the top level would be imported as features). Also `tools/check.mjs`, `tools/load-report.mjs`,
   `tools/api-map.mjs`, `smoke-features.mjs` and the client index need the same skip rule; currently none has it.
7. **Client feature harness + boot budget gate** — 102 client modules today; adding ~24-34 client features
   (P2-E client, P3-B/C) repeats the wave 8-10 boot timeouts (a11y/hud/fx/playloop page-load) and `#tools`
   button-count checks. Add a per-wave browser boot test (`a11y.browser`, `hud-headless`) and a client-hook smoke
   with a fake state; plan only counts shared modules in `smoke-features.mjs`.
8. **Contract/api refresh cards** — orchestrator-owned after Z4 and after each wave; plus a docs/review cadence
   card: every 5 merges (README/CHANGELOG/plan ticks/api-map/review sample 1-in-5), R8 `docs/REPO_SYNTHESIS.md`,
   and the exit card ticking `CONSOLIDATED.md` with `verified-here:` evidence.
9. **Carder cold start (R0b)** — the loop is paused with no in-flight wave to hide next-wave carding behind.
   W1's 40 cards must be written in R0b after Ops-1/Ops-2 finish; otherwise the first fan-out has no cards.
10. **Hash-pinned list and re-baseline card** — plan says existing hash-pinned suites are never edited in a
    parallel lane and "re-baseline only on explicit declared change" (#23 routing, #26 ack). Name the exact
    files (determinism, replay, playtest, invariants, room, server, fuzz, plus types/static/hud/a11y) and put the
    re-baseline rule + old/new digest on the declaring card.

## 8. Open questions

- Does P0-w5 accept a class-mixin extraction of `Renderer` (which changes `render.js` structure) or should the
  art extraction be deferred to Phase 3? Deferring removes the highest-risk split from the W1 gate.
- Are Phase 2 A-F lanes intended to be single-lead (existing-file exclusivity) or can a lane's new-files-only
  feature cards be farmed to other leads? The schedule above assumes single-lead for A-F, multi-pack for E-shared,
  E-client and P3-B.
- Should `combat-*` / `ai-*` chunk files inherit the RULES §7 "one lead per wave" restriction? The schedule
  assumes yes.
