# pokemon-emerald-arena: reference notes for pokeio

Source studied: `C:\_GH\_insp\pokemon\pokemon-emerald-arena` (shallow clone, Dec 2026). Ideas only; no files, code or assets were taken.

## Overview

A patch project that modifies a retail Pokemon Emerald (USA/Europe) GBA ROM so supported wild and single-trainer encounters run as real-time arena fights inside the original game. The arena is a C overlay (`game/overlay/src/`, `realtime_arena.c` holds the controller, with ~25 `.inc` modules for physics, terrain, elements, guard, storm, rollout, toss, capture and HUD) linked against a pinned `pret/pokeemerald` checkout through `game/native-engine.patch`. Native battle routines stay the authority for damage, PP, status, XP, catching and saves; the overlay only supplies real-time movement, aiming, projectiles, timers and breakable scenery. Unsupported moves, abilities, items or formats fall back to classic turn-based battles, which is the honest scope boundary the project documents in `PLAY.md` and `release-0.13.0.md`.

Distribution is a browser/WASM installer (`release/installer.mjs`, `Prepare-Emerald-Arena.html`): it validates the user's own ROM by hash, applies a BPS patch, streams pinned graphics inputs, and checks the output byte for byte. Tests are split into ROM-free Node checks (`tests/installer.test.mjs`, `tests/player-journey.checks.mjs`), host-compiled geometry/navigation tests with sanitizers, and emulator-driven regression suites named after player reports (`game/FEEDBACK-TESTS.md`).

## Licence boundary

Code is MIT (Copyright 2026 German Burgardt): the overlay, patcher, installer and test tooling. Not covered: the Emerald base ROM, decompilation-derived graphics, Pokemon names/sprites/cries, and the PMD SpriteCollab animation sets (credited per file, CC BY-NC 4.0; see `CREDITS.md`). Anything ROM-derived or art-derived stays out of pokeio. MIT code ideas may be reimplemented from scratch in pokeio's own style; nothing is copied.

## Ranked adoptable ideas

Ranked by expected benefit to pokeio's browser arena (`shared/features/*.js`, `public/js/features/*.js`). Effort: S under a day, M one to three days, L a week or more. Priority: P1 next, P2 soon, P3 later.

### 1. Typed breakable arena props with fused pods and debris (L, P1)

- Behaviour: scenery pieces have kinds with small HP (rock, wood, bush, crystal, explosive pod), take hit strength by attack family (projectile 1, melee/rush 2, beam 3), break into pooled physics fragments (gravity, drag, bounces, restitution by material), and pods blink on a short fuse then blast neighbours within ~46 px and knock bodies back. Broken pieces clear collision through a one-bit mask so navigation, shots and AI all see the new layout instantly.
- Benefit: gives cover a real lifecycle and turns every arena fight into a destructible playground; pokeio's `battle-props.js` is currently RNG/battle proof logic, not spatial props.
- Sketch: `shared/features/arena-props.js` holding axis-aligned prop rects, hp, fuse timers and blast results in deterministic tick order (no RNG, no DOM); expose solid lookup to movement/projectiles; wiring in sim hooks; `public/js/features/prop-debris.js` renders cracks, blink and fragments from snapshot rows.
- Trigger: any attack landing on a prop; pods chain-react when hit or caught in a blast.
- Note: coordinate with existing terrain/cover handling rather than duplicating collision.

### 2. Real-time move action profiles with wind-up, active frames and recovery (M, P1)

- Behaviour: each move maps to an action archetype (melee, rush, projectile, cone, self) and a profile of wind-up, active, recovery, range, radius, cone width and speed. Wind-up halves movement then roots during active frames; cone hits use a dot-product fan test; beams grow reach over ticks; recovery ticks are shown under the fighter's HUD so the cost of a whiff is visible. One PP and one damage roll per cast.
- Benefit: pokeio's `move-depth.js` scores moves but does not give each move a distinct timing silhouette; this is the missing grammar that makes heavy hits feel heavy and fast moves feel safe.
- Sketch: `shared/features/move-profiles.js` exporting a small profile table keyed by pokeio move tags plus a resolver called from the cast path; `public/js/features/recovery-pips.js` draws wind-up/recovery from snapshot fields.
- Trigger: every move cast; player reads the pips to decide when to punish.

### 3. Level-scaled enemy aim and reaction curve with locked telegraph (M, P1)

- Behaviour: enemy think delay, aim error, wind-up lock and sidestep chance all derive from level through clamped curves (higher level reacts faster, aims tighter, locks longer, predicts lead up to a cap, and dodges visible incoming shots more often). While locking a shot the body shakes slightly and a cue under the enemy shows the committed direction; evading is a short perpendicular sidestep, not a teleport.
- Benefit: extends `arena-grammar.js` AI tiers from coarse tiers to a smooth, legible difficulty curve; telegraphing the lock makes enemy attacks fair and readable.
- Sketch: `shared/features/aim-model.js` returning per-think parameters and a lock record; client `threat-marker.js` already draws markers, so feed it the locked aim ray and countdown instead of adding a second overlay.
- Trigger: any enemy starting an attack; player learns to dodge during the wind-up.
- Note: keep curves deterministic (no per-tick RNG draws beyond existing seeded rolls).

### 4. Elemental ground surfaces with sliding and conduction (L, P2)

- Behaviour: water moves paint pools (capped at a handful, only on clear ground); ice freezes water; electric turns water or ice charged; fire melts ice or evaporates water. Adjacent surfaces chain; an electric projectile reaching chained water jumps once to a grounded target that is not dashing. Ice makes grounded non-ice bodies slide with low friction and crash into props above a speed threshold for bonus damage.
- Benefit: makes terrain remember what happened; pokeio's `terrain-react.js` only charges pips, while this turns ground state into a shared tactical layer for both sides.
- Sketch: `shared/features/arena-surfaces.js` storing cells with kind, life and age, stepped deterministically; expose move-speed and friction multipliers through world hooks; `public/js/features/surface-overlay.js` draws pools, ice and charge arcs.
- Trigger: water/ice/electric/fire projectiles hitting the ground; sliding when crossing ice.

### 5. Active-time status clock (S, P1)

- Behaviour: burn, poison, toxic, sleep, freeze, sandstorm/hail chip and healing held items tick on active ticks (e.g. every 300 active ticks, burn/poison take an eighth of max HP, toxic escalates, freeze and sleep have gradual recovery chances). Pause, menus and hitstop freeze every timer, and statuses survive switches and menus without refreshing their duration.
- Benefit: pokeio has status tags but no real-time cadence; an active-time clock makes residual damage legible and consistent with the existing pause contract.
- Sketch: `shared/features/status-clock.js` with per-world counters and a pulse event on the wire; `public/js/features/status-ring.js` shows time to next pulse on status badges.
- Trigger: automatic after any status lands; visible pulses on the target.

### 6. Temporary zone widgets: Substitute, smoke, screens, Protect (M, P2)

- Behaviour: Substitute pays a quarter max HP to place a movable blocker ahead of the user with HP equal to the cost; Smokescreen blocks enemy sight tracking and auto-aim for a duration; Reflect and Light Screen last ten active seconds, bypassed by crits and blink before expiry; Protect blocks damage only for a second and heavily extends a Hyper-Beam-style attacker's recovery when it absorbs one.
- Benefit: gives status moves a physical presence on the field and creates counterplay around cover and timing; pokeio has no timed field objects of this kind.
- Sketch: `shared/features/zone-widgets.js` with a small array of entities (kind, x, y, hp, life, age) checked by projectile and sight queries; `public/js/features/zone-visuals.js` draws each widget and its blink-out.
- Trigger: status/screen moves cast by player or AI.

### 7. Hitstop on impact and prop breaks (S, P1)

- Behaviour: a landed hit, broken prop, rollout impact or slam freezes world updates for a few ticks (longer for heavy events); burn/status clocks and particles wait during the freeze, and input buffers survive it.
- Benefit: a cheap, large boost to game feel that makes damage weight readable; sits naturally beside `juice-pack.js` but operates on simulation time, so replays stay deterministic.
- Sketch: `shared/features/impact-stop.js` holding a pending freeze count emitted by hit/break hooks; the sim tick decrements it and skips world updates; `public/js/features/impact-snap.js` pauses interpolation for the same frames and adds a one-frame shake.
- Trigger: automatic on hit, break, KO finisher.

### 8. Rollout-style momentum ramp (S, P2)

- Behaviour: the user spins in place during wind-up, then rolls in the facing direction, accelerating and gaining power stages every ~40 px travelled; passing over a target flattens it briefly without stopping the roll; fast rolls smash props, slow rolls stop; a prior Defense Curl-style buff doubles the payoff.
- Benefit: a signature move that converts positioning into damage and showcases the distance-travelled mechanic; currently pokeio's melee lunge is a fixed step, this adds a committed movement attack.
- Sketch: `shared/features/rollout-ramp.js` accumulating distance per tick while a roll flag is active and returning power shifts and prop strength; `public/js/features/roll-squash.js` draws spin and flatten squash.
- Trigger: Rollout-tagged move cast; player steers slightly during the roll.

### 9. Committed delayed attacks: burrow, dive, stored damage, lifted rocks (M, P2)

- Behaviour: a burrow or fly move hides the user, tracks the target for most of its duration, then commits to a landing at a fixed impact tick with a small radius; a miss is real if the target dashes away or finds cover. Bide stores damage taken over a fixed active window and returns double at close range, blocked by walls or a dodge. A psychic lift raises up to three rock props and launches them on staggered ticks with auto-aim locked at first launch.
- Benefit: gives slow, high-commitment moves a fair counterplay loop (dodge on the impact tell) and makes props part of movesets.
- Sketch: `shared/features/delayed-moves.js` with per-caster state records (phase, age, target snapshot, impact tick) stepped deterministically; `public/js/features/landing-tell.js` draws ground rings that fill toward the impact tick.
- Trigger: Dig/Fly/Bide/Psychic-style move tags, or AI use of them.

### 10. Wind-up commitment, PP at release, landing-aware dodge and input buffer (S, P2)

- Behaviour: an attack spends PP only when wind-up ends and the shot fires, so dodging during wind-up cancels it for free; after release the projectile lives on. Buffered attack and dodge inputs survive a few active ticks (including hitstop) and clear on pause. A dodge whose destination is clear bursts instantly across a prop or opponent instead of being stopped by swept collision, while blocked landings keep swept behaviour.
- Benefit: sharpens the controls pokeio already has in `emerald-controls.js` (hold-to-aim, dodge) without adding a new system; removes the feel-bad of paying for a cancelled shot and of clipping on cover.
- Sketch: extend `shared/features/emerald-controls.js` with a wind-up/released phase and a small input queue, plus a landing scan in dodge resolution; property-test landing against obstacle grids.
- Trigger: dodge or attack pressed during a wind-up or near an obstacle.

### 11. Player-report regression ledger (M, P2)

- Behaviour: every accepted player report becomes a named, real-input test pinned to a fixture state, listed in a single `FEEDBACK-TESTS` style index and linked to the release note that fixed it; reports that could not be reproduced with available saves are explicitly labelled unverified rather than quietly dropped. Reports ask for version, steps and explicitly discourage attaching saves.
- Benefit: turns bug fixing into a durable regression corpus; pokeio's `test/feedback.test.mjs` covers hit-flash logic only, and `CHANGELOG.md` is a running log with no per-report trail.
- Sketch: `docs/FEEDBACK.md` table (report, status, test path, release) plus `test/player-reports/<slug>.test.mjs` driving the sim or room from existing fixtures; a CI check that every row's test file exists.
- Trigger: a report is fixed and referenced in the changelog.

### 12. Release drift gate, public-file allowlist and open-gates record (S, P2)

- Behaviour: a single machine-readable release manifest is the source for version, counts and hashes; a check script verifies docs, UI copy and package metadata against it. A second check walks tracked files and rejects ROM/save/binary artifacts, permitting only explicitly SHA-256-listed assets. Release notes carry a Verification and limits section with measured numbers and an Open gates list for unverified devices or saves.
- Benefit: pokeio spreads version strings across `package.json`, `CHANGELOG.md` and docs with no drift check, and rely on `.gitignore` alone to keep fetched data out; Emerald Arena itself shows both the value and the failure mode (its landing page and installer HTML drifted from the manifest).
- Sketch: `tools/check-release.mjs` (version, doc links, start-hub copy, asset hashes) run by `npm test` or CI; `docs/releases/` template with Verified/Open gates; no runtime feature module needed.
- Trigger: every PR and release.

## Already covered, skipped, or deferred

- Already in pokeio, do not re-import: dash charges with i-frames, swap cooldown, softened type multipliers, sudden-death timer (`arena-grammar.js`); directional dodge and hold-to-aim steady shots (`emerald-controls.js`); aim lookahead, dash trails, threat markers (`aim-lookahead.js`, `dash-trails.js`, `threat-marker.js`); menu/keymap/onboarding/start-hub/touch/contrast/sound options modules; replay version refusal; atomic data fetch with checksum manifest; CI, accessibility and screenshot tooling.
- Not applicable to pokeio: GBA ROM patching and the `native-engine.patch` hook technique, EWRAM/VRAM/OAM and tile-dictionary budgets, mGBA lab harness, BPS codec, wrong-ROM refusal, GBA button bindings, native bag/party menu reconstruction, GBA hardware cadence targets.
- Deferred lower-value ideas worth keeping on a list: practice sandbox entered from the start hub with an unsaved team and a next-opponent chord; no-dead-end temporary Struggle-style fallback slot when no usable move has PP; results-while-walking toast feed for XP/level/catch; save backup-and-migrate flow with stable storage key; hold-drag-release catch aim with slow motion for touch/gamepad; Rain Dance flood grid with electric conduction; Ghost-type wall phasing and edge wrap.

## Clean-room note

This note records mechanics, tuning shapes and process ideas observed in an MIT-licensed repository. No source files, C code, patch data, graphics, palettes, animation sets, ROM content, names or audio were copied into pokeio. Any idea promoted above is to be written from scratch in pokeio's own JavaScript modules, with pokeio's own constants, data, names and UI, validated against pokeio's determinism and fixture conventions. Emerald Arena's art and ROM-derived material are not reusable regardless of the code licence.
