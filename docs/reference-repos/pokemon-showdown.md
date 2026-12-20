# pokemon-showdown — reference notes

## Repo overview and licence boundary

Pokémon Showdown (`C:\_GH\_insp\pokemon\pokemon-showdown`) is Smogon's TypeScript turn-based battle simulator, game server and data dex, about 49 MB shallow. MIT licence (`LICENSE`, Guangcong Luo and contributors, 2011-2026). The browser client and login server are separate repos; this clone holds the simulator (`sim/`, 22 files, ~0.78 MB), the data layer (`data/`, ~5.26 MB: `moves.ts` ~21k lines, `items.ts` ~8k, `abilities.ts` ~5.7k, a single-line `learnsets.ts`, `pokedex.ts`, `formats-data.ts` ~6.3k, `typechart.ts`, `conditions.ts`, `rulesets.ts`, `aliases.ts`, `scripts.ts`), `config/formats.ts`, `server/`, `test/` and design docs (`ARCHITECTURE.md`, `PROTOCOL.md`, `SIM-PROTOCOL.md`, `simulator-doc.txt`, `SIMULATOR.md`, `TEAMS.md`, `DEX.md`).

Boundary: the MIT licence covers code only. Move names, species names, learnsets, sprites, cries and text are Nintendo / The Pokémon Company IP. This document is ideas and schemas only; nothing from `data/`, `sim/`, `server/` or the test fixtures is copied, vendored or imported. Pokeio keeps its own fetched `data/game.json`, its own LCG and its own real-time sim.

Pokeio is a continuous, server-authoritative top-down arena, not a turn-based engine, so only structural patterns transfer: how Showdown declares effects as data, orders modifier hooks, resolves layered rulesets, scopes RNG and validates inputs.

## Ranked adoptable ideas

### 1. Move traits and effect bundle — P0, effort M

- Behavior: every move carries a tag set (`contact`, `sound`, `bullet`, `punch`, `bite`, `slicing`, `wind`, `powder`, `heal`, `drain`, `recoil`) plus a structured effect block (`chance`, `boosts`, `status`, `volatile`, `self`, `heal`, `drain:[n,d]`, `recoil:[n,d]`); consumers query tags instead of branching on move ids.
- Why pokeio benefits: pokeio's rows hold only raw numbers, and `move-depth.js` records ~131 status moves as dead no-ops; one trait table removes hand-coded branches in `world/combat.js` and feeds bots, `damage-preview` and `move-tags`.
- Sketch: `shared/move-traits.js` with `traitsOf(moveId)` merging over `data/game.json`; combat consults it; `shared/features/move-fx.js` exposes the block in snapshots.
- Player trigger: casting any tagged move, or opening a move tooltip.

### 2. Priority event bus with relay and veto — P1, effort L

- Behavior: named events (`BeforeDamage`, `ModifyDamage`, `OnHit`, `OnStatus`, `OnFaint`, `OnTickStart`, `OnTickEnd`, `ModifyCooldown`) collect handlers sorted by priority, then speed, with a stable tie-break. Each handler receives a relay value and context: `undefined` keeps it, another value replaces it, a falsy value stops the chain; depth and runaway counters guard loops.
- Why pokeio benefits: `shared/features/registry.js` hooks are an unordered fan-out with no relay or veto, so feature modules patch world methods to affect combat; one bus makes modifiers composable and unit-testable.
- Sketch: `shared/event-bus.js` plus call points in `combat.js` (`hit`, `damage`, `applyStatus`, KO) and `core.js` tick; existing feature event listeners migrate behind a flag.
- Player trigger: any passive effect altering a hit, status or KO without a bespoke patch.

### 3. Ability and item hook model — P1, effort L

- Behavior: abilities and held items share one declarative record with lifecycle hooks (`onStart`, `onBeforeHit`, `onBasePower`, `onDamagingHit`, `onModifySpeed`, `onEnd`), optional ordering numbers, flags (`breakable`, `unsuppressable`) and optional per-instance state.
- Why pokeio benefits: `shared/abilities.js` maps 314 fetched abilities down to a handful of flat keys and `shared/items.js` is 15 numeric flags; a unified hook contract lets new traits be data entries and closes silent coverage gaps.
- Sketch: `shared/ability-hooks.js` dispatcher layered on the event bus, `shared/features/trait-forge.js` for content modules to register hook traits, existing flat flags compiled into it unchanged.
- Player trigger: an ability or held item reacting to an event (pinch boost, contact punish, absorb).

### 4. Named condition lifecycle registry — P1, effort M

- Behavior: statuses, auras, zones, tethers and marks become condition records `{id, duration, onStart, onRestart, onTick, onEnd, onModifyStat, flags, linkedId}` with source recorded and explicit tick-order fields; linked pairs handle caster-target effects symmetrically.
- Why pokeio benefits: burn/poison ticks, weather fronts, terrain zones and relic effects currently scatter timing across `combat.js`, `movement.js` and per-feature `WeakMap`s; a registry gives one serializable, inspectable contract and deterministic ordering.
- Sketch: `shared/conditions.js` table plus `shared/world/conditions.js` mixin (`addCondition/removeCondition/hasCondition`), ticked from the event bus; hardcoded paths stay as fallback.
- Player trigger: standing in a zone, being burned or tethered, or a status ticking down.

### 5. Rule table with ruleset inheritance — P1, effort M

- Behavior: a format or duel is a declarative overlay (`ruleset` list, banlist, unbanlist, restrict entries, value rules, categories `move:`, `item:`, `basepokemon:`); rulesets inherit recursively and resolve once into one lookup table, and each problem records the rule that caused it.
- Why pokeio benefits: `clause-duel.js` hardcodes three checks and numeric codes; `team-audit`, `learnset-audit`, `daily-draft`, `arena-league`, `tourney-board` and `spar-circuit` could share one validator and presets, with errors that name the offending rule.
- Sketch: `shared/rule-table.js` (`buildRuleTable`, `validateTeam` returning coded problems), rewrite `clause-duel.js` presets on it, add `shared/features/clause-forge.js` and a client preset picker.
- Player trigger: choosing a duel preset or custom clauses before a friendly duel.

### 6. Forked RNG streams with serializable state — P1, effort S

- Behavior: derive an independent stream per `(world seed, tag)` where tag is the subsystem or feature id (`spawn`, `loot`, `crit`, `weather`); each stream exposes its integer state for snapshot and restore and a clock-free seed derived from the world seed.
- Why pokeio benefits: `shared/rng.js` is one 32-bit LCG shared by every subsystem, so one new feature draw shifts every later outcome and churns replay digests; per-tag forks let a feature self-seed reproducibly and leave existing digests intact.
- Sketch: extend `shared/rng.js` with `fork(seed, tag)` and `state()/restore()`, add a `streams` map on `World`, migrate call sites one module at a time.
- Player trigger: none direct; players see it as reproducible daily worlds and stable replays after feature updates.

### 7. Data overlays per format or feature — P1, effort M

- Behavior: per-id patch semantics over the base dataset: absent key inherits, `null` removes, `{inherit:true, ...}` merges onto the parent record; overlays compose and run an optional init after load.
- Why pokeio benefits: today features wanting changed mechanics monkey-patch world methods; overlays let daily modifiers, league tiers or clause formats alter move, species or item records as data without mutating `game.json` or editing combat.
- Sketch: `shared/data-overlay.js` (`createDex(base, overlays)`); features export an optional `dataPatch` read at world construction in `shared/sim.js`.
- Player trigger: entering a daily-modifier world or a format whose rules tweak a move's numbers.

### 8. Typed data schema and coded diagnostics — P1, effort S

- Behavior: typed shapes per data table validated at load or build; validators return problem objects `{code, message, rule, id, path}` instead of anonymous counters, and audits aggregate them.
- Why pokeio benefits: `learnset-audit.js` reports raw counts and `team-audit.js` has its own checks; one schema layer fails fast on `data/game.json` updates and gives the client stable codes to render as readable lines.
- Sketch: `shared/data-schema.js` (`validateData(data)`); `learnset-audit` and `team-audit` delegate and add rule names; data tests import it.
- Player trigger: opening the learnset or team audit panel, or a malformed fetch showing locatable errors instead of silent gaps.

### 9. Input epoch and typed per-side errors — P1, effort S

- Behavior: each client input carries a monotonic sequence plus last-seen server tick; the server drops stale, duplicate or out-of-window inputs with a structured error code, bumps an epoch on respawn or scene change, and echoes it so old packets never drive the new body.
- Why pokeio benefits: `room.mjs` `intent()` already clamps shape, but a delayed packet after respawn or duel end still applies; Showdown's request-id and `|error|[Invalid choice]` pattern shows how to reject stale decisions without leaking state.
- Sketch: extend `intent()` with `q`/`t`, track `lastQ` and `epoch` per player in `server/room.mjs`, send `{t:'err', c:'stale'|'bad-input'}` consumed by `public/js/net.js`; log `q` in the replay action list.
- Player trigger: a laggy or replayed movement/cast packet arriving just after a respawn or zone change.

### 10. Learnset provenance codes — P2, effort S

- Behavior: each learnable move records compact source codes (level, machine, tutor, egg, event index, regional transfer) instead of a bare level list; audits can say how a move is legal and which source a rule excludes.
- Why pokeio benefits: `data/game.json` stores only `[level, moveId]`, while `typedMoves.js` overlays one tutor ladder; provenance distinguishes level-up, tutor and egg moves for audits and future per-format rules.
- Sketch: `shared/learnset-source.js` (`sourcesOf(species, move)`, backfill tutor codes from `typedMoves.js`), consumed by `learnset-audit` and `move-depth` tooltips.
- Player trigger: checking a species' learnset in the audit panel or level-up move prompt.

### 11. Shareable packed loadout code — P2, effort S

- Behavior: a compact delimited string encodes a team or build (species, level, ability, item, moves) reversibly, validated on unpack with readable errors, pasteable in chat or a URL.
- Why pokeio benefits: pokeio has trade offers, club sharing and tourneys but no short build code; Showdown's packed-team pattern gives copy-paste sharing and a compact replay fixture without new storage.
- Sketch: `shared/team-code.js` (`packLoadout/unpackLoadout`) with validation through the rule table, plus `shared/features/loadout-share.js` and a client paste box in `trade-offers`/`team-audit`.
- Player trigger: sharing a build with a friend or pasting one into a duel.

### 12. World checkpoint serialize and restore — P2, effort L

- Behavior: deterministic snapshot of full world state (skipping transient caches, circular refs by id, RNG stream states included, normalized log ignoring wall clock) with `toState()` / `fromState()`.
- Why pokeio benefits: `snapshot.js` builds only a public view, so rooms cannot resume after a restart, roll back a tick or replay from mid-run; a checkpoint also gives a stronger determinism test than a final hash.
- Sketch: `shared/world/state.js` mixin, a `shared/features/rewind-duel.js` demo toggle, and a test that runs two same-seed worlds, round-trips one every N ticks and asserts equality.
- Player trigger: host resumes a room after a restart, or a practice duel rewinds to an earlier tick.

## Already delivered or skip

- Plan T7 R1: untrusted `in` handling is already mitigated in tree: `server/room.mjs` `intent()` whitelists and clamps `{ix,iy,aim,ad,use,dodge,throw}`, `core.js` `setInput` re-clamps, rejected inputs are counted.
- Plan T7 R5 is done: `shared/sim.js` is a short mixin composition over `shared/world/`. R6 is partly done via `encodeSnapshot` stringify-once filtering. R7 has `test/determinism.test.mjs`, `test/invariants.test.mjs` and `hashWorld`. R8 has `tools/playtest.mjs`, `tools/tournament.mjs`, `tools/dominance.mjs` plus `docs/BALANCE.md`, `docs/DOMINANCE.md`, `docs/PLAYTEST.md`.
- Type chart, effectiveness, type colors, stat calculation, weather tables: already in `shared/rules.js` and `data/game.json`.
- Basic move tagging, bot move scoring, damage forecast, type tutor ladders: already in `move-tags`, `move-depth`, `damage-preview`, `typedMoves.js`; only the trait/effect schema above is new.
- Basic legality checks, clause presets, team coverage, replays (seed plus input log), daily seeds, playtest digests, balance tournaments: already feature modules; only ruleset inheritance, coded diagnostics and packed codes extend them.
- Turn-based mechanics: PP, speed brackets, choice strings, team preview, switching, forced switches, accuracy/evasion rolls, hazards, screens, Baton Pass, Z/Mega/Dynamax/Tera turn rules, bench size validation, EV/IV legality.
- Generational mods (`data/mods/gen*`, natDex), tier/rating metadata, random-battle generators, ladders and matchmaking flags, chat-command parsing, timers, translations and text pipelines: not relevant to a LAN arena.
- Showdown's specific PRNG algorithms, its clause list and banlists, and its `|split|` channel mechanism (pokeio's per-client snapshot filter already covers visibility).
- Any copied Showdown source, dex/move/ability/item/species/learnset data, fixtures, sprites or names.

## Clean-room note

This file is a reading note only. No Showdown code, data rows, learnset strings, type chart entries or assets were copied into pokeio, and the ideas above re-implement general patterns (tagged effects, ordered event hooks, ruleset inheritance, scoped RNG, request sequencing) sized to pokeio's own modules and its own PokeAPI-derived dataset. Pokeio's LCG, its real-time tick model and its existing feature names remain the base. Where an idea names a Showdown concept, only the structural contract is borrowed; identifiers, constants and wording must be written fresh, and no Pokémon names, sprites or text from Showdown may be shipped.
