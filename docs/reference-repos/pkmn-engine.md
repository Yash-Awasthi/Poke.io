# pkmn-engine — adoptable techniques for pokeio

## Repo overview

`C:\_GH\_insp\pokemon\pkmn-engine` is pkmn's minimal, spec-driven turn-based battle engine: a Zig core (`src/lib`, generations implemented separately, Gen 1 complete and Gen 2 partial) with a TypeScript driver package (`src/pkg`, Node addon plus WASM), generated JSON manifests under `src/data`, and a test tree (`src/test`) covering scripted unit battles, cross-implementation integration, fuzzing and benchmarks. Version 0.1.0, explicitly work-in-progress and pinned to Zig master. Design priorities are data-oriented fixed-size value state, no dynamic allocation, no strings in core logic, compile-time options, and exact determinism.

What is worth reading is not "how to simulate Pokémon turns" but how the project makes a random, rule-heavy system inspectable: every random draw has a name and can be replayed or overridden, damage calculation can emit a trace, an optional `choices` call enumerates legal inputs, and encoded event logs drive UI and tests from one ordered stream.

## Licence boundary

- Code and documentation are MIT (Copyright 2021-2026 pkmn contributors). Reading them and independently reimplementing described techniques in JavaScript is permitted.
- This document is a prose research note. Do not copy source lines, Zig enum orders, generated manifests, log fixtures, team fixtures, test cases or documentation tables into pokeio.
- Pokémon names, species/move/item/type data, stat tables, learnsets, type charts, RNG lookup tables, Showdown protocol strings and fixture logs are game data/fixtures outside the MIT grant and belong to their respective rights holders. pokeio keeps its own data sources and vocabulary.
- No Zig, WASM build, Showdown fork or generated file from this repo becomes a pokeio dependency.

## Ranked adoptable ideas

### 1. Why-This-Hit (calc trace) — M — P0

- **Behavior.** Run damage calculation through an optional trace sink that records each ordered step: base level term, power/attack/defense inputs, critical flag, STAB, type multiplier, weather/terrain/event modifiers and final roll band.
- **Why pokeio benefits.** `damage-preview.js` reports only a coarse band and `battle-props.js` checks values after the fact. A trace explains sudden deaths and KOs in the HUD, exposes additive vs multiplicative stacking bugs, and gives tests a readable fixture.
- **Sketch.** New `shared/features/hit-explain.js` holds a pure traced mirror of `calcDamage` (kept honest by a cross-check test against `shared/rules.js`), stores the last few traces per world in a WeakMap and exposes a compact snapshot fragment. New `public/js/features/hit-explain.js` renders the breakdown under the existing damage-preview card and as an "Explain" affordance on damage feed lines.
- **Player trigger.** Tap or hover the damage preview, or activate "Explain" on a recent hit in the fight feed.

### 2. Exact Odds Card (outcome partition) — L — P0

- **Behavior.** For one chosen action against one target, enumerate the named random checkpoints (accuracy, crit, secondary effect, damage roll) and their possible ranges, prune branches that collapse to the same observable outcome, and add probabilities into a small exact table instead of sampling many fights.
- **Why pokeio benefits.** Today's preview gives type band and hit rhythm, not "chance to KO now", "chance to survive one hit" or "chance to apply status". Exact tables are explainable, cheap at HUD scale, and deterministic in tests even though real combat still rolls normally.
- **Sketch.** New `shared/features/odds-card.js`: a table of checkpoint descriptors with range helpers, a bounded breadth-first branch walk with shape pruning, and a damage histogram; outputs `{ ko, survive, status, buckets[] }`. `public/js/features/odds-card.js` shows it when the player holds the preview target; server never computes it for hidden enemies.
- **Player trigger.** Hold-to-scan (or an "Odds" toggle) on the damage preview card.

### 3. Legal Action Oracle (server-checked choices) — M — P0

- **Behavior.** A pure `legalActions(world, player)` call returns the complete list of currently valid inputs — moves with slot, direction/aim bounds, cooldown state, swap targets, interact actions — in the same encoding the server accepts.
- **Why pokeio benefits.** Plan M1.2/R1 flags untrusted client input going straight into the simulation. One oracle shared by client hinting and server validation removes "no-op because illegal" ambiguity, shrinks the accepted message surface and yields a property test: every listed action is accepted, everything else is rejected without state change.
- **Sketch.** New `shared/features/action-oracle.js` with pure predicates per action type and a single `validate(world, player, msg)` entry; wire it into the server room message boundary before simulation. New `public/js/features/action-oracle.js` disables illegal buttons and surfaces a short reason. Compute per requesting player only so hidden state (traps, cooldowns, items) is not leaked.
- **Player trigger.** Immediate: illegal controls grey out with a tooltip; rejected forged packets produce a visible "invalid action" notice instead of silence.

### 4. Named Roll Ledger — M — P1

- **Behavior.** Every random draw goes through named sites (`crit`, `accuracy`, `damage-roll`, `status`, `secondary`, `spawn`, `loot`) that record label, value, range and consumer in order; a fixed-sequence RNG can substitute for the seeded stream in tests and assert all supplied rolls were consumed.
- **Why pokeio benefits.** `shared/rng.js` is already a deterministic LCG but draws are anonymous. Naming them makes wasted or reordered draws visible, lets a post-fight summary say which rolls actually decided a duel, and turns RNG regressions into labelled diffs rather than mysterious digest changes.
- **Sketch.** New `shared/features/roll-ledger.js` wraps the world's random function with a labelled seam and keeps a bounded ring buffer per fight; snapshot fragment carries counts only. `public/js/features/roll-ledger.js` adds a "Rolls" tab to the duel summary. Pair with a test helper offering scripted rolls plus an exhaustion assertion.
- **Player trigger.** After a duel, open the battle summary and select "Rolls" to see misses, crits and major rolls with labels.

### 5. Ruleset Profiles (declared rule switches) — M — P1

- **Behavior.** Bundle tunable combat rules (crit enabled, damage spread, swap cost, cooldown scale, revive rules) into named immutable profiles; a battle carries one profile digest and all systems read their knobs from it instead of scattered constants.
- **Why pokeio benefits.** `daily-modifiers.js` and `clause-duel.js` already vary rules piecemeal; a profile object makes variants explicit, lets the server and client agree on a digest, and allows one seeded scenario to be replayed under every profile to verify only intended deltas appear. It mirrors the repo's discipline of making behavioural toggles deliberate rather than accidental branches.
- **Sketch.** New `shared/features/ruleset-profiles.js` exporting frozen profiles, a resolver that merges base rules with mode overrides, and a stable hash; combat/movement read from the resolved profile through a small accessor. Expose profile id and hash in snapshots and lobby payloads. Avoid changing existing defaults.
- **Player trigger.** Lobby or duel setup shows the active profile card; daily and event fights display which profile is in force.

### 6. Combat Tape (ordered event stream with per-view filter) — L — P1

- **Behavior.** Combat emits a compact ordered tape of semantic records (move start, miss/hit with flags, damage, heal, status change, faint, swap, zone tick) with a turn/frame index; a sticky modifier flag can attach to the previous record instead of emitting a separate one. Consumers derive feed text, FX triggers and digests from the tape, and a filter projects an omniscient tape into per-player or spectator views.
- **Why pokeio benefits.** Feed text, FX and tests currently each interpret state changes, so narration and visuals can drift. A tape gives one canonical narration, a natural replay/recap artifact that complements the existing input-log replay viewer, and a compact digest for golden tests. Per-view filtering supports fair spectating without exposing hidden cooldowns or items.
- **Sketch.** New `shared/features/combat-tape.js` with record schema, ring buffer, stable digest and `view(tape, seat)` filter; adapt combat event emission to write tape records while existing consumers migrate incrementally. New `public/js/features/combat-tape.js` renders a scrollable recap and spectator view toggle.
- **Player trigger.** End-of-duel "Battle tape" recap; spectators switch between omniscient and seat views.

### 7. Seed-Fixed Scenario Corpus — M — P1

- **Behavior.** A test runner and fuzz tool that construct a battle from a seed plus scripted rolls, drive inputs, compare a canonical state/event digest, and auto-discover saved fixtures by file type. Every fixed bug adds a tiny seed-and-rolls case; a time-budgeted random-input run saves a reproducing seed on failure.
- **Why pokeio benefits.** Existing replay stores input logs but not injected randomness, making rare crit/miss bugs awkward to pin down. Fixed-roll fixtures give one-line regression cases that survive refactors, and a checksum comparison makes "same playout after this optimization" checkable.
- **Sketch.** Test-only helpers under `test/helpers/` plus a `tools/` fixture runner; new `shared/features/roll-fixture.js` owns the pure encode/decode of `{seed, rolls[], inputs[]}` so fixtures are portable. Runner script discovers `test/fixtures/*.json`; CI fuzz job uses a short seeded budget and prints the replay command on mismatch.
- **Player trigger.** Indirect: shareable "replay code" can carry the fixture, and fixed regressions keep live duels stable.

### 8. Data Contract Lint and Compatibility Manifest — S — P1

- **Behavior.** Validate data tables at load and in a test: each entry's index agrees with its array position, table length matches the registry count, every reference (type, status, move, ability, item, sprite key) resolves, numeric ranges are clamped or rejected, and a manifest of table sizes plus hashes is produced.
- **Why pokeio benefits.** `learnset-audit.js` checks movesets only. Generated worlds and hosted joins can silently diverge if one side has stale or malformed tables; the repo's generated-ordering asserts and layout manifest show how a cheap contract catches this before gameplay. A manifest hash also gives bug reports a concrete data version.
- **Sketch.** New `shared/features/data-contract.js` with pure validators and a manifest hash; call at boot, expose the result in snapshots and room join handshakes. New `public/js/features/data-contract.js` shows a compact status row in the existing diagnostics area and warns on mismatch. Add a `tools/` check that fails CI on violations.
- **Player trigger.** Joining a room with mismatched data shows "data version differs" before the first tick; healthy boot prints the short version tag in diagnostics.

### 9. Null-Object Observation Sinks — S — P2

- **Behavior.** Trace, roll accounting and tick counters are optional facets passed at a single seam; disabled facets use no-op implementations so hot paths pay nothing and leave state, RNG order and digests unchanged.
- **Why pokeio benefits.** Observability features (ideas 1, 2, 4, 6) must not alter simulation or slow every client. Making them explicit sinks, tested for zero behavioural delta when off, keeps determinism and frame-budget guarantees defensible while allowing diagnostics in development or spectating.
- **Sketch.** New `shared/features/observe-sinks.js` exporting `NOOP_SINK`, `createCollector(limit)` and a `withSinks` wrapper; feature modules register collectors only when enabled. Tests run the same seeded scenario with sinks off and on and compare digests plus RNG draws.
- **Player trigger.** Settings toggle "Battle diagnostics" off by default; no visible change during normal play when off.

### 10. Duration Odds Memo — S — P2

- **Behavior.** Track how many turns/ticks each timed effect has already lasted and, where duration is random, compute the conditional probability that it continues versus ends now, rather than showing a fixed countdown for a hidden random timer.
- **Why pokeio benefits.** If statuses, shields or weather timers ever use hidden rolls, players currently read either nothing or a misleading fixed number. A compact conditional-odds model teaches timing without revealing the exact future, and mirrors the repo's idea of multiplying per-turn continuation probabilities only for effects still active.
- **Sketch.** New `shared/features/duration-odds.js` with per-effect descriptors (max duration, continuation formula, observable channels) and a pure `remainingChance(elapsed)` helper; hook into existing status/weather timers only where randomness exists, leaving deterministic timers untouched. Client adds a small suffix to the status tooltip.
- **Player trigger.** Hover or long-press a status/weather badge to read "likely to end within N turns" odds.

## Already delivered or not worth porting

- `battle-props.js` (R3) already covers a roll helper, accuracy bounds, deterministic action ordering and damage event validation. Do not propose another generic correctness mirror; ideas 1 and 4 extend observability instead.
- `damage-preview.js`, `fight-rhythm.js`, `move-tags.js`, `learnset-audit.js`, `type-aptitude.js`, `daily-modifiers.js`, `clause-duel.js` and `weather-fronts.js` already occupy type bands, hit pacing, moveset tags, learnset auditing, deterministic daily contracts, clauses and weather. Avoid duplicate modules.
- Existing replay and replay-viewer code already records and plays input logs. The Combat Tape is an output narration stream, not another input replayer.
- Skip Zig-specific mechanics: value-struct sizes, bitpacked structs, fixed buffers, native-endian binary protocol, WASM/Node zero-copy bindings and compile-time feature flags. Their JavaScript lesson is the seam, not the layout.
- Skip cartridge/Showdown compatibility bugs, the patched Showdown oracle, Gen 1/2 rule minutiae, team/format validation and benchmark internals; pokeio is an action game with its own rules.
- Do not import any species, move, item, learnset, type-chart or fixture data, and do not copy Showdown protocol message names. Use pokeio's existing vocabulary and data sources.

## Clean-room note

The two research passes only read the repository's README, docs, build metadata and source structure; this page records techniques in original prose and no source, data or fixture was copied into pokeio. Any follow-up implementation should be written from these notes and pokeio's own conventions, in JavaScript, without opening the Zig source alongside the editor. If a contributor later consults the MIT source directly, that is permitted, but keep the work independent and record the consulted paths in the commit message. Do not vendor the engine, generated JSON manifests, or any Pokémon data. The ideas above are deliberately scoped so each can land as a normal feature module with a seeded test or measurement.
