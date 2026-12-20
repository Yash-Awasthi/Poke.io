# Arena-2D — reference notes

Source read: `C:\_GH\_insp\pokemon\Arena-2D` (shallow clone, 14 Dec 2026). Notes only: no code, data tables, text, art or audio were copied into pokeio.

## Repo overview

Arena-2D is a browser 6v6 real-time action battler: 163 monsters, four moves each, keyboard/mouse, gamepad, touch and local two-player, French UI, no build step. About 4,300 lines of plain scripts in `js/` sharing globals: `donnees.js` (types, moves, roster, teams, difficulty rows), `jeu.js` (match start, input, damage), `attaques.js` (per-move behaviour and signature-move routines, by far the largest file), `ia.js` (opponent brain), `simulation.js` (one tick, KO, match end), `rendu.js` (canvas draw loop), `arenes.js` (arena backdrops), `modes.js` (end stats, tutorial, 25-floor tower), `ligue.js` (eight regional leagues, unlocks), `succes.js` (achievements), `menu.js`, `audio.js`. It is worth reading because it is a complete, proven answer to "what does an action battle need to feel fair": softened type multipliers (immunity 0.33, double resist 0.5, single resist 0.75, super 1.33, double weakness 1.66, STAB 1.25), three team-shared dash charges recharging every 3 s with invulnerability frames, a 4 s swap cooldown with a short entry protection, sudden death from 3 minutes, and one difficulty row of nine knobs driving four AI levels.

## Licence boundary

There is no LICENSE file. The README calls it an unofficial non-commercial fan project, so the code, CSS and prose are all rights reserved. Sprites and cries are fetched from PokeAPI and PMD SpriteCollab (CC BY-NC 4.0, per-sprite credit), the arena images are AI-generated with no stated licence, and the music includes a CC BY-SA track. RULES.md section 12 therefore applies in full: ideas and numeric rule patterns only, never code, artwork, French move descriptions, stat tables or asset URLs. Anything adopted is re-expressed in pokeio's own feature-module contract (`shared/features/<id>.js` plus `public/js/features/<id>.js`, registered in the feature index) against pokeio's own data and simulator.

## Where pokeio already stands

pokeio's `shared/rules.js` already records the `ARENA` block (dash charges, swap cooldown, softened multipliers, 180 s sudden-death trial, four AI tiers, 25 tower stages) and `shared/features/arena-grammar.js` plays back the dash, swap and sudden-death parts. `emerald-controls.js` adds directional rolls and hold-to-aim, `auto-swap.js` covers low-HP switching, `run-nodes.js`/`camp-gauntlet.js` cover node paths, and `daily-draft.js`/`daily-modifiers.js` cover seeded daily runs. The gaps below are the parts of Arena-2D's design that are neither wired nor represented yet.

## Ranked adoptable ideas

### 1. Arena soft-wire — P0, effort S

- Behaviour: make the declared softening real. Today `arenaSoftMul` sits unused; damage still resolves through the raw type multiplier and a 1.5 same-type bonus.
- Why pokeio benefits: rules text and actual damage disagree, and softened multipliers are the single lever that stops a resisted hit from one-shotting in an action fight.
- Sketch: extend `shared/features/arena-grammar.js` (or add `shared/features/arena-soft.js`) to pass a softened type multiplier and same-type bonus into the damage path in `shared/world/combat.js` only when the arena trial room flag is on; default off keeps replays, tests and base balance unchanged. Add a small pure helper in `shared/rules.js` next to the existing one.
- Trigger: host starts an Arena Trial or toggles softened bout rules.

### 2. Aim template with fire-on-release — P0, effort M

- Behaviour: holding an attack button or stick aims; the move's real footprint is drawn on the ground (lane for projectiles, wedge or lunge arc for melee and cones, disc at the cursor for zones, ring for self) in the type colour. Releasing casts at that point; a press shorter than ~150 ms casts immediately as auto-aim so veterans lose nothing.
- Why pokeio benefits: pokeio casts on key-down and shows no footprint, so range, lunge and zone coverage are invisible. A footprint makes melee lunge, steady-aim and zone moves readable and teaches spacing.
- Sketch: pure `shared/features/aim-template.js` exporting `footprint(kind, range, style, from, to)` shaped by the existing `KIND` table and melee style, unit-tested without DOM; client `public/js/features/aim-template.js` hooks the held slot and pointer/pad aim from `input.js`, draws on the canvas layer, and only delays the existing cast message.
- Trigger: holding any attack input.

### 3. Four-tier "Ace" AI with per-shot committed reactions — P1, effort M

- Behaviour: grow `BOT_TIERS` from three rows (react + aim only) to four, adding a top tier and more knobs per tier: per-projectile notice chance, dash-dodge chance, movement lead fraction, pick noise, swap willingness and a mild damage scalar for NPC league trainers. Reaction is rolled once when a shot spawns (hashed, deterministic), not every tick.
- Why pokeio benefits: `ARENA.tiers: 4` is declared but only three tiers exist; bots today roll away from every incoming shot whenever their dodge is off cooldown, so a fourth tier built on commit-once reactions gives a real difficulty ladder without touching stats.
- Sketch: extend `BOT_TIERS` in `shared/rules.js` and read the new knobs in `shared/world/ai.js`; add `shared/features/ace-tier.js` if the change should be opt-in per room, hashing the roll from world seed, bot id, shot id and tier.
- Trigger: room difficulty selection / high-tier league trainers.

### 4. Recast chain — P1, effort M

- Behaviour: some moves carry two or three charges. After a cast the slot stays ready for a 2 s window; spending another charge skips cooldown, and letting the window lapse starts the cooldown shortened by the window. Works like Arena-2D's multi-use signature strikes.
- Why pokeio benefits: every pokeio move is one cast then a flat cooldown; a recast window adds burst timing and a hold-or-dump decision without new moves.
- Sketch: `shared/features/recast-chain.js` wraps the cast entry point, picks eligible single-hit dash or pulse moves deterministically from move id, tracks per-trainer slot state in a WeakMap, and in its tick hook clears the window and writes the shortened cooldown. Client module shows the remaining charges and window ring on the slot.
- Trigger: automatic on casting an eligible move.

### 5. Comeback and positioning damage modifiers — P1, effort M

- Behaviour: situational power multipliers on top of type maths: bonus when the attacker was hit in the last ~1.5 s, power that rises as the attacker's HP falls, bonus against targets at half HP or less, a speed-gap term, and bonus when knockback slams a target into a solid tile.
- Why pokeio benefits: pokeio only layers wet/conduct/chain style combos; comeback terms reward brawling and wall positioning, giving melee and low-HP play a reason to exist.
- Sketch: `shared/features/comeback-moves.js` wraps the power modifier hook per move name pattern or type, reads a last-hit timestamp stamped by the damage hook, and checks the tile behind the target after knockback. Pure, deterministic, zero new RNG.
- Trigger: automatic when the conditions hold.

### 6. Pre-fight matchup sheet — P1, effort S

- Behaviour: before accepting a leader, league or tournament challenge, show the opponent roster's attacking types, the three party members that hit it hardest with "n/N foes hit super-effectively" counts, the members most at risk, and a greedy six-pick suggestion with a duplicate-type penalty and one legendary cap.
- Why pokeio benefits: `team-audit` grades the squad against all types and `damage-preview` checks the nearest target in combat; nothing previews the specific fight about to start.
- Sketch: pure `shared/features/matchup-sheet.js` taking party and declared foe roster, reusing the existing type multiplier helper; client `public/js/features/matchup-sheet.js` renders inside the existing challenge prompt before confirm.
- Trigger: opening a leader/tournament challenge.

### 7. Bout summary with MVP — P1, effort M

- Behaviour: after a duel, room clear, tournament final or royale finish, show a card with damage dealt, KOs, hits landed, super-effective hits, duration, and an MVP scored as damage plus 40 per KO.
- Why pokeio benefits: bouts currently end with a feed line or best-run name only; a closing card gives closure and a reason to replay.
- Sketch: `shared/features/bout-summary.js` accumulates from existing damage and KO events (the same ones `juice-pack.js` reads), capped per bout and exposed in the snapshot; client `public/js/features/bout-summary.js` draws the overlay.
- Trigger: end of a tracked bout.

### 8. Tower boon market — P1, effort L

- Behaviour: a 25-floor gauntlet opened with two drafted partners; every fifth floor is a guardian (final floor has two bosses); HP carries between floors (+15% healing, KO'd partners return at 25%, full heal after a guardian); damage earns money; after each floor three random boons (attack, defence, max HP, cooldown, full heal, targeted 25% heal) with one free and extras bought at a price rising about 1.6x rounded to 5; a guardian win offers one of three recruits up to six.
- Why pokeio benefits: `ARENA.towerStages: 25` is only a text line today; `run-nodes.js` picks rooms but has no attrition, wallet or spend choice.
- Sketch: `shared/features/tower-market.js` keeps floor, party HP fractions, wallet and offer rows per world in a WeakMap and reuses the existing spar/gauntlet bouts for each floor; client `public/js/features/tower-market.js` renders the reward panel.
- Trigger: choosing Tower mode; advancing after a floor win.

### 9. Counter-swap AI — P2, effort M

- Behaviour: bots and NPC trainers with a bench re-evaluate every ~1.6 s (hashed cadence); if swapping is off cooldown, HP is above 20% and a bench member's matchup score beats the active one by more than 1.0, they roll a tier-scaled swap chance.
- Why pokeio benefits: `auto-swap` only reacts to low HP; matchup-driven switching is what makes Arena-2D's higher tiers feel tactical.
- Sketch: `shared/features/counter-swap.js` computes score from attack pressure, incoming pressure and HP ratio, and calls the existing swap path; `auto-swap` skips bots while this is enabled.
- Trigger: automatic for NPC trainers.

### 10. Drill range — P2, effort L

- Behaviour: a practice mode against a passive dummy that never faints, with six auto-detected steps (travel 250 px, land a hit, roll, use a signature move, swap partner, win a catch duel), device-aware prompt text, a skip button and a persisted completion flag.
- Why pokeio benefits: `onboarding-overlay` is a text modal; verified in-world practice is the tutorial Arena-2D actually ships.
- Sketch: `shared/features/drill-range.js` runs a reward-free dummy bout and derives step completion from snapshot deltas; client module draws the HUD step card and launches it from the start hub.
- Trigger: choosing Practice from the start hub.

### 11. Status primer toasts — P2, effort S

- Behaviour: the first time an ailment (burn, poison, sleep, freeze, paralysis) appears on your active partner or a nearby monster, show one toast naming it in plain words with its status colour; remember seen ids forever, throttle to one toast per 4 s.
- Why pokeio benefits: statuses appear as rings and badges with no explanation; `context-hints` covers only fixed first-time situations.
- Sketch: table in `shared/features/status-primer.js` for tests; client `public/js/features/status-primer.js` watches the snapshot and stores seen ids under its own localStorage key.
- Trigger: new status appears in the snapshot.

### 12. Device-aware keycaps — P2, effort S

- Behaviour: move buttons and hint chips show the glyph for the last-used device (number key, mouse button, pad face button or touch icon), and on keyboard use the real layout map so AZERTY shows its own letters.
- Why pokeio benefits: move buttons hardcode "1..4" and English key names; `keymap-help` is a static reference, not a live label.
- Sketch: client-only `public/js/features/hud-keycaps.js` tracks the last input device from pointer/key/pad events and swaps keycap text via small CSS chips; a pure label map in `shared/features/hud-keycaps.js` covers tests.
- Trigger: any input event that changes the active device.

## Considered, not ranked

- Stick aim grace (gamepad right-stick deadzone, eased angle, short hold after release, zone moves landing at foe distance) is a small `public/js/gamepad.js` polish, P2 effort S.
- Destructible pillar cover from rock/ground/steel moves adds dynamic obstacles to a static-tile world; high fun but the riskiest hook, P2 effort L.
- Speed-inverting warp field, hold-to-charge power cast, HP chip-trail bar: all sound, none urgent.

## Already delivered in pokeio / skip

- Dash charges, 4 s swap cooldown, invulnerability windows, 180 s trial: `arena-grammar.js`, `rules.js` `ARENA`. Softening itself is idea 1.
- Hosted brackets, purses, wagers, clause duels: `arena-league.js`, `tourney-board.js`, `spar-circuit.js`, `clause-duel.js`, `rival-pact.js`.
- Hold-to-aim steady shot and directional roll: `emerald-controls.js`, `slot-cast.js`. Fire-on-release is idea 2.
- Low-HP auto-swap: `auto-swap.js`. Damage preview, squad audit, danger marks: `damage-preview.js`, `team-audit.js`, `threat-marker.js`.
- Status-aware bot move scoring, move tags, signature moves: `move-depth.js`, `move-tags.js`, `signatures.js`, `type-aptitude.js`.
- Daily seeds/drafts/modifiers, roguelike nodes, wave gauntlets: `daily.js`, `daily-draft.js`, `daily-modifiers.js`, `run-nodes.js`, `camp-gauntlet.js`.
- Tutorial text, contextual hints, key map, focus nav: `onboarding-overlay.js`, `context-hints.js`, `keymap-help.js`, `keyboard-nav.js`, `first-trail.js`.
- Hit-stop, knockback, pickups, KO zoom, dash trails, shot glow, damage text: `juice-pack.js`, `juice-burst.js`, `ko-zoom-punch.js`, `dash-trails.js`, `proj-glow.js`, `feedback.js`, `fx-theme.js`.
- Achievements, records, galleries, badges, weather and ambience: `achievements.js`, `start-records.js`, `collection-gallery.js`, `region-badges.js`, `weather-fronts.js`, `aurora-sky.js`, `sky-omens.js`.
- Not applicable to pokeio: local shared-screen two-player, mega-evolution as a once-per-bout button (pokeio has timed temporary forms), PWA wrapper.

## Clean-room note

Every idea above is a rule statement, threshold or UX pattern re-derived in pokeio's own words and mapped onto pokeio's feature registry. Implementation must be written fresh against pokeio's data, rules helpers and test harness: do not transcribe Arena-2D's French move descriptions, roster, teams, difficulty rows, balance tables, CSS, HTML structure or any PokeAPI/PMD asset reference. Movement and balance numbers should be measured with pokeio's own harness before changing `shared/rules.js`. Regenerate the feature index after adding modules, and record adopted values in `docs/` alongside tests for each new module.
