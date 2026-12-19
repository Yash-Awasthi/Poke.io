# Tuxemon — reference research (ideas only)

Reference: `C:\_GH\_insp\pokemon\Tuxemon` (shallow clone, 14 Dec 2026), version 0.4.35 per `pyproject.toml`.
Turn-based, single-player monster RPG in Python 3.10+ on pygame-ce, Tiled maps, data-driven mod layer.
About 750 Python files in `tuxemon/`; shipped content under `mods/tuxemon/db` and top-level `mods/*.yaml`
has roughly 411 monsters, 274 techniques, 243 items, 125 NPC definitions, 62 maps, 35 statuses and 35
encounter tables. Useful docs: `docs/mods.md`, `docs/save_system.md`, `docs/handcrafted/scripting.rst`
(186 event actions, 66 conditions). Plan anchor: T7 R6 (progression, quests, NPC/partner structure,
content pipeline); also feeds R8.

## Licence boundary

Tuxemon is GPL-3.0 (vendored `lib/` may carry other terms). pokeio takes behaviour-level ideas only.
Nothing here is a code translation, data row, string table, creature name, art asset or sound file
from Tuxemon. Tuxemon is turn-based and largely single-player; each idea below is reshaped for
pokeio's deterministic, real-time shared arena.

## Ranked adoptable ideas

**1. Kill-share ledger** — P0, effort M. `shared/features/kill-share.js`.
Behavior: Tuxemon splits combat reward across every participant by hit count and damage share, with a finisher bonus, a slice forwarded to benched allies and a reserved share for a held item.
Why pokeio: `ko()` credits only the last hitter, so players who soften a wild or boss and lose the last tap get nothing; contribution pay keeps shared fights fair and still rewards finishing.
Sketch: per-target WeakMap rows `{attackerId: {dmg, hits}}` fed by damage fx; on KO split a fixed integer pool fractionally among contributors inside a tick window (floor, lowest-id tie-break), paid through the existing gain path with one txt per payout; zero `world.rand()`, expiry on world tick time.
Trigger: automatic on KO; optional breakdown on the info card.

**2. Evolution rites** — P1, effort M. `shared/features/evo-rites.js`.
Behavior: Tuxemon gates evolution on more than level — held item, location, known moves, party composition, bond and other state — and can defer or block a pending evolution.
Why pokeio: `levelUp` evolves on level alone, so evolution ignores the world the player stands in; rites make it a place-and-party choice (matching climate tile, partner type on the team, a bond tier, a held item).
Sketch: frozen table `{species: {to, rite}}`; evaluate on level-up and on a slow player-tick recheck, call the existing evolve routine for recalc/learn/fx, keep deferred rows per player in a WeakMap, suppress in Battle Royale; zero RNG.
Trigger: automatic, plus an "evolve now / wait" prompt in the feature panel.

**3. Wanderer doctrines** — P1, effort L. `shared/aiProfiles.js` + `shared/features/foe-doctrine.js`.
Behavior: Tuxemon drives AI from data tables — target-scoring weights, per-trainer moves guarded by HP bands, status and opponent type, move-scoring weights, item-use thresholds — with different strategies for wilds and trainers.
Why pokeio: every wanderer runs the same think routine and named trainers feel interchangeable; a few readable doctrines (closer, bulwark, harrier, duelist) give each a recognisable opening, mid-fight rule and finisher without per-NPC code.
Sketch: frozen doctrine table (ordered first-match guards, pure-arithmetic target weights, nearest/id tie-break); wrap the pick method once per world, key doctrine by `hash32(seed, slot)`, fall back to current behaviour when no guard matches; snapshot exposes the doctrine label for the threat marker/boss bar.
Trigger: automatic in wanderer battles; label only.

**4. Trainer rapport** — P1, effort S–M. `shared/features/trainer-rapport.js` + `public/js/features/trainer-rapport.js`.
Behavior: Tuxemon relationships hold 0–100 strength with named tiers, gain/loss/decay modifiers and decay after a distance threshold; higher tiers unlock dialogue and events.
Why pokeio: `rival-pact` counts only player-vs-player results and `bond-gifts` covers monsters, so nothing remembers how a player treats a given wanderer; rapport gives a social reason to rematch or spare recurring characters.
Sketch: WeakMap keyed by world, player and wanderer slot storing `{s, last, cd}`; rematch wins, declined duels and gifts move the meter; decay driven by dt-scaled distance; tiers `Wary`, `Curious`, `Friendly`, `Trusted`, `Sworn` each change one concrete thing (rematch cooldown, hint line, bonus pickup, friendly spar). Tier lines picked by `hash32(seed, slot, tier)`; zero main-RNG draws.
Trigger: rematch, declining or gifting near a wanderer; tier shown in the info card.

**5. Branching contract graph** — P1, effort M. `shared/contracts.js` + `shared/features/contract-dag.js` (optional client panel view).
Behavior: Tuxemon missions are pending/completed/failed with ordered, optional and repeatable steps forming a graph, prerequisites over missions/items/monsters/variables, failure conditions checked first.
Why pokeio: `courier-tales`, `hunt-board` and the questline are linear chains; a contract with optional side steps and an expiry clock makes routes a planning choice in an open map.
Sketch: pure table of DAG definitions picked by hash from region/town, cycle-validated in tests; per-player WeakMap `{missionId, done:Set, status, startedAt}`; a slow tick unlocks steps from existing world signals (region entered, badge, relic, site id, counter). Client draws the step graph in the journey panel. dt timers and hash32 only; snapshot carries active contract id and progress.
Trigger: accept at the town board or panel.

**6. Move tempo** — P1/P2, effort M. `shared/features/move-tempo.js`.
Behavior: Tuxemon cooldowns carry separate modifiers — shield (next use starts no recharge), delay, freeze, haste, lock, charge and swap — toggled by technique effects.
Why pokeio: cooldown is one fixed formula, so a strong move can be spammed whenever it is up; repeat-slot heat pushes move rotation, and a shield token from a status move is a readable skill reward.
Sketch: wrap the move-cast entry once per world, remember the last slot per player; casting the same slot inside a short window adds a deterministic multiplier to that slot's cooldown until heat decays; status moves grant one shield token; an auto-swap partner enters with one hasted cast. Snapshot exposes heat and shield for action-bar pips. No RNG.
Trigger: automatic on casts; pips on slots.

**7. Stride ailments** — P1, effort M. `shared/features/stride-ailments.js` + `public/js/features/stride-ailments.js`.
Behavior: Tuxemon statuses can tick on distance walked rather than turns, carry remainders, react to an incoming status (block, replace, stack) and be blocked by a held-item immunity.
Why pokeio: ailments are one wall-clock timer slot and walking does not interact with them; distance ticking fits a movement game, adds no RNG and gives held items a defensive job.
Sketch: accumulate actual displacement per player in the tick (ignore large jumps, dead players, Fly); every N px apply a small deterministic tick or shorten the timer; a held immunity item clears one named ailment once; a positive "poise" status absorbs the next negative one. HUD chips show stride progress and poise. WeakMap state, no clock or dice.
Trigger: automatic while moving.

**8. Persistent wanderer stables** — P1/P2, effort M. `shared/features/trainer-stables.js`.
Behavior: Tuxemon NPCs are full persistent characters with parties, boxes, bags and variables carried across saves, plus routing policies for overflow.
Why pokeio: wanderer parties are rebuilt from a formula at each challenge, so a rival never grows; a small ledger makes a beaten or victorious wanderer evolve as a character over a session.
Sketch: per-world WeakMap keyed by wanderer slot holding `{roster: [{species, level, held}], wins, kennel}`; a win over the player adds one level capped relative to the player; a loss retires the lowest-level member by a fixed overflow rule (never RNG); roster chosen with `hash32(seed, slot, wins)`.
Trigger: passive across rematches; roster shown in the journey panel after first contact.

**9. Arena radio and overhead emotes** — P2, effort S–M. `shared/features/arena-radio.js` + `public/js/features/arena-radio.js`.
Behavior: Tuxemon puts named emote bubbles above characters, keeps dialogue profiles with context-dependent lines, and has radio stations that play the first matching conditional bulletin with a fallback.
Why pokeio: the world already produces story-worthy state (weather fronts, bosses, world goals, streaks, sites) that nothing narrates, and wanderers show only a fixed bang mark; state-driven emotes (ellipsis while dwelling, question on cooldown, heart after a gift, note when challenging) make the world legible, and a two-station region radio turns live state into ambient flavour.
Sketch: feature maps actor state to an emote id in the snapshot fragment; client draws the bubble. Ordered rule table `{region?, flag?, line}` in `shared/radio.js`, first match wins, line chosen by `hash32(seed, ruleIndex, period)`, one-shot per rule per period per player, read-only.
Trigger: passive; latest bulletin on the info card or a small tuner panel.

**10. Scripted zone triggers** — P2, effort L. `shared/features/world-scripts.js` (+ `shared/scripts/`).
Behavior: Tuxemon map events pair a spatial box and composable, negatable conditions (item, flag, mission state, a cooldown that stamps itself on success, once-per-entry movement) with an ordered action list run with delay and timeout.
Why pokeio: world events are a fixed set of types and each new trigger needs feature code; a tiny data script ("in a town, if carrying X, say a line, trade, pay, set a flag once") lets content be data without touching sim RNG.
Sketch: script record `{at, radius, once|cooldown, when:[...], then:[say, feed, giveOrb, startDuel, setFlag, choice]}`; runtime keeps running scripts per player in a WeakMap, advances one action per tick with a timeout guard; cooldown stamps a player flag when it passes; zero RNG.
Trigger: enter the radius or press the interact key; uses existing say/feed effects.

**11. Trail recipes** — P2, effort M. `shared/features/trail-recipes.js`.
Behavior: Tuxemon recipes combine an ingredient multiset, required tools (consumed or reusable), a method gate and weighted outputs that can include a rare byproduct.
Why pokeio: camp stew is one fixed three-berry recipe, leaving berries and held items with few sinks; weighted variants with a reusable camp tool and an occasional held-item byproduct add a small thrill.
Sketch: read the existing camp pantry without changing it; outcome index picked by `hash32(seed, playerId, recipe, period)` over the weight table; method gate requires standing in own camp; the tool in the camp chest is not consumed. WeakMap state, zero main-RNG draws.
Trigger: interact key in own camp; recipe list in the feature panel.

**12. Profile migrations** — P2, effort S. `shared/profileMigrate.js`, wired into `public/js/profile.js`.
Behavior: Tuxemon saves carry a schema version mapped to ordered upgrade functions, plus universal rename maps for changed monster and technique ids and field moves between sections.
Why pokeio: browser profiles store ledgers keyed by species and move slugs and union saved JSON over defaults field by field; a data refresh that renames a slug strands old entries.
Sketch: `PROFILE_VERSION`, ordered upgrade table, frozen rename maps applied before per-field sanitizers; idempotent on load, pure function of the stored object, no RNG or clock.
Trigger: none, runs at profile load.

## Runners-up (considered, deferred)

- **Arena faction standing** — Tuxemon faction reputation with ranks, drift and expel sweep; P2, M; gives losses a consequence but overlaps club identity.
- **Catch charter** — Tuxemon routing policies for party/box overflow; P2, S; lets players pin or score-evict PC mons instead of silently losing the oldest of 30.
- **Town stalls** — Tuxemon price policies and finite shop stock; P2, M; plausible with medals as the token, but pokeio has no currency layer to hang tariffs on.
- **Park catch census** — Tuxemon park session tallying unique sightings, captures and failures; P2, S–M; closest companion to `photo-safari`, shares activity cooldowns.
- **Mentor move offers** — Tuxemon dojo choice of an unlearned technique or devolution; P2, M; turns a rematch reward into a choice, needs a clean prompt component first.
- **Contagious outbreak** — Tuxemon plagues (carriers, resistance, recovery); P2, L; a memorable world-event variant, but `shared/worldevents.js` already ships seasonal and sky events.
- **Stride quota** — Tuxemon step trackers with milestone latches and auto-reset cycles; P2, S; cheap movement errand, low novelty beside `trail-signs` and `hunt-board`.

## Already delivered or not applicable

- Seen/caught encyclopedia, counters, sketches — `field-journal`, `collection-gallery`, `wanderer-codex`, `photo-safari`, `discovery-keep`.
- Quest chains, journals, boards, discoveries — `questline`, `courier-tales`, `first-trail`, `hunt-board`, `site-trial`, `team-objectives`, `world-goals`, `relic-mystery`, `relic-offer`.
- Badges, leagues, ranks, titles, clubs — `region-badges`, `arena-league`, `tourney-board`, `hunt-rank`, `milestone-titles`, `club-*`.
- World events, weather, seasons, daily content — `shared/worldevents.js`, `sky-omens`, `weather-fronts`, `aurora-sky`, `climate-survey`, `biome-native`, `daily-draft`, `daily-modifiers`, `seasonal-bounty`.
- Bond, gifts, trading, monster and move depth — `friendship.js`, `bond-gifts`, `trade-offers`, `move-depth`, `move-tags`, `learnset-audit`, `type-aptitude`, `type-font`, `trait-field`.
- Status/weather/terrain hooks and held items — `combat.js`, `terrain-react`, `weather-fronts`, `items.js`; only the stride-tick and poise angles are new.
- Fishing/traps, capture devices, cooking one-shot — `lure-module`, `chunk-lairs`, `pickup-pulse`, `camp-stew`, `stew-boon`, `fossil-*`.
- Money bills, portfolios, shops, healing cost curves — pokeio has no currency; rejected.
- Turn queue, 2v2/3v3 combat layouts, capture shake math — turn-based or ball-throw mechanics removed from pokeio; rejected.
- Mod YAML tables with schema validation at load are a pattern note only; pokeio's frozen JS tables plus tests already fill that role.

## Clean-room note

Research was read-only: two passes over Tuxemon source, data and docs produced behaviour-level paraphrases
recorded above; no files were copied and no Tuxemon code was run. Implement every idea from pokeio's own rules,
names, numbers and tests; do not keep Tuxemon open while writing modules, and never import its YAML rows,
dialogue text, monster or move names, sprites, music or sounds. Because GPL-3.0 is copyleft, a close
line-by-line translation would still be a derivative work — re-derive behaviour and choose pokeio-native
wording and constants. Keep the deterministic-sim contract: no main-RNG draws for cosmetic or variant
choices (use pure `hash32` of seed and ids), no wall-clock `Date`, timers on dt or world time.
