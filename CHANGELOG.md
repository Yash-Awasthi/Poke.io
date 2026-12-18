# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Versions are tagged per playable build, identified by the SHA-256 hash of the
data manifest.

## Unreleased

### Fixed

- The game loop no longer stops after its first in-game frame: HUD cooldown bars use dedicated nodes and all HUD writes tolerate a missing element.

### Changed

- V1 art direction pass: one "Daylight Field Guide" look across terrain, pickups, buildings, mons, effects and HUD. Adds 81 `--pk-*` design tokens, type/status cards with accessible ink and letter codes, a restyled paper-and-ink HUD with fixed 360 px/landscape layouts and 44 px phone targets, muted authored biome terrain with cached 16×16 chunks and water/path rims, 64×64 building and village art, ink-ringed disc/rhombus pickups, cached sprite ink contours with top-left rim light and down-right shadows, stamped-ink effect labels/caps/reduced-motion fallbacks, and deterministic 9-shot before/after evidence with contrast and frame-budget gates.
- T2 G2 sound design pass ("Field Guide Sound"): cries now shift pitch by evolution stage (base 0.9×, middle 1.0×, final 1.12×), hit/super/resist, ball throw/shake/caught/breakout and level-up/evolution cues are distinct, and Options gains persisted Music/Sound effects/Cries mix sliders alongside the existing master volume and mute.
- Pokémon body sizes now follow each species/form's real PokeAPI height on a log-like normalized scale (10.95–56): level no longer changes size, bigger species still render bigger without extreme sizes, and bosses/Gigantamax no longer inflate a Pokémon beyond its actual form height.
- Type-matched movesets (binding requirement 4): every Pokemon's move slots now come only from moves whose type is one of its current form's types. Sets are built from the form's own-type learnset, an authored 18-type tutor table and a deterministic fallback ladder, filling sets from the own-type learnset plus tutor while staying valid on sparse fixture data; level-up learning, evolution and Mega/Dynamax/Gigantamax forms enforce the rule, and temporary forms restore their previous moveset when they expire.
- Balance and dominance tables refreshed after the moveset change (`docs/BALANCE.md`, `docs/DOMINANCE.md`): 1000 matches, 861 decided / 139 draws, digest f34ec0ef..., Position A 0.496 [0.463, 0.529] (2 dominant moves: water-pulse 0.824, confusion 0.742); 600 games / 141 draws, Position A 0.495 [0.449, 0.540], orb-farm 0.693 [0.636, 0.745], ranged-kite 0.620 [0.563, 0.674], melee-chase 0.246 [0.204, 0.294] (verdict unchanged);
- Catch duels replace ball throwing (binding requirement item 10): hold C (or gamepad LB / touch CATCH) and attack a wild Pokemon to start a 1v1 duel; no other Pokemon can damage, status, push or assist into either duelist, and defeating the wild catches it into your party or PC (PC_MAX 30). Ball throw, catch chance rolls, 5% refusal and trainer copy-catches are removed; timeout, leash, loss, Fly and disconnect release the wild; ball rewards/quests now grant bonus EXP.
- Balance and dominance tables remain the iteration-10 measurements; catch-duel change is behavior-neutral for bot tournaments (bots carry no catch intent) and will be re-measured with the next balance iteration.
- Partner assists (binding requirement item 11): benched party members no longer fire a fixed 2.5 s volley; every 0.5 s each living partner in range has a seeded 25% chance to add a damaging own-type move when it can supplement the active Pokemon (super-effective, a type the active lacks, or its matching slot on cooldown). Shots use the partner's move, STAB types and level-scaled power, have a 3 s per-partner cooldown, fire at most once per tick, pause during catch duels, and show a dashed ring, burst, own-assist message and ASSIST READY/CD badge.
- Over-time healing and own-party AOE (binding requirement item 12): all 16 healing moves are now heal-over-time casts (4 s, two ticks per second, three stacks max, same-move refresh) that never heal instantly; self heals hit the caster, Life Dew/Jungle Healing cover the active Pokemon and every living bench partner, and Heal Pulse/Floral Healing/Purify mend the most-injured own-side member. Heal-over-time timers tick for active and benched Pokemon, survive swaps/pack/load and show as REGEN badges. Damaging AOE/quake moves also hit the caster's living bench partners for typed capped collateral (15% base, scaled by weakness/resistance, fainted at 0 with no EXP/KO/streak credit), skipped in quiet mode and when a cast starts inside a catch duel.
- Signature moves and ability interactions (binding requirement item 5): every species line gets one deterministic own-type signature attack from its learnset/tutor pool (highest power, earliest level, id tie-break; alternate forms share their species signature) that deals 25% more damage and rolls crits one stage higher without extra RNG draws. Move buttons mark the active signature with a star, own casts are narrated, and casts show a token burst/plate. Four real ability interactions land: Unaware ignores the foe's relevant stat stages, Arena Trap slows nearby foes to 0.45x and blocks Fly, Rain Dish/Ice Body heal only in matching weather, and Dry Skin heals in rain, burns in sun and keeps its Fire weakness.
- Environmental combat reactions (binding requirement item 13): Electric moves hitting a water tile or water biome (Islands/Beach/Marsh) deal 25% more damage, soak the target and arc to up to two nearby foes for half power. Fire moves on grass tiles or Forest/Route/Volcano leave a burning patch (4 s, 8% max HP ticks plus burn, no kill credit, caster excluded). Ice moves on water tiles or Snowfield leave a frozen patch that slows non-Ice Pokemon to half speed. Fields are drawn with token-based zone overlays; ability selection now prioritizes Arena Trap, Rain Dish, Ice Body, Dry Skin and Unaware so those species receive their interactions.
- Personalities (binding requirement item 14): every player and partner gets one of six traits from a deterministic hash of seed, species, form, IVs and id (no extra RNG draws): Aggressive (+8% own damage, hunts weakest foe, notices foes 15% farther), Protective (-8% damage taken), Bold (+1 crit stage at half HP or more), Timid (+12% speed below half HP, flees below 35%), Curious (+25% orb pickup radius, wanders toward orbs) and Calm (notice radius 75%). Traits persist through swaps and respawns, appear in snapshots and the Info/HUD/party UI.
- Friendship and bonding (binding requirement item 15): each individual carries a bond (new humans 50, wilds 25, cap 255) built by walking (+1 per 400 px), levelling (+2), knocking out foes (+3) and catching (+5). Friendly partners (100+) gain 8% max HP, 5% more damage on their own attacks and a 20% shorter partner-assist cooldown; Bonded partners (180+) also gain a crit stage. Bonds persist through swaps, packs and respawns, caught Pokemon keep their bond and trait, and the Info panel, HUD badge and party tooltips show bond tier progress.
- Deeper early movesets (requirement 4 follow-up): the 18-type move tutor now has 127 entries, adding 52 low-level own-type attacks so every Pokemon starts level 5 with four own-type moves and fills four slots at levels 5, 20 and 50 (previously 959 forms at Lv 5 and 177 at Lv 20 had fewer than four). Balance table refreshed (1000 matches, 861 decided, digest e4e33109..., Position A 0.491) and dominance rerun (Position A 0.466; orb-farm 0.751, ranged-kite 0.624, melee-chase 0.185).
- Exploration sites (binding requirement item 18): every world seed hides 50 deterministic sites (`shared/sites.js`, two per region) across four types - hidden caves, ancient ruins, underwater grottoes and secret islands - placed on open tiles from pure seed hashes (no RNG draws, map read-only, tile-first typing with an all-four-types fallback). Walking within 70 px as a human player discovers a site once (`p.disc`, kept across respawn and party swaps; paused while spawn-protected or in a duel): caves leave a rare-candy orb, ruins a held-item orb, underwater grottoes grant 1.5x experience and islands a rare-candy plus held-item cache, with bonus EXP orbs. Each discovery also triggers its hazard: a cave rockfall for 8% max HP (skipped by Magic Guard and quiet mode), a 1.2 s ruin sleep ward, an underwater current that wets and pushes up to 120 px safely away, or a secret island ambush of up to 2 wild Pokemon (capped by the world wild limit). Wild Pokemon, NPCs and bots never discover sites. Sites and per-player discovery counts/ids appear in snapshots (forwarded over LAN by `server/room.mjs`), drawn on the world map as CAVE/RUIN/GROTTO/ISLAND markers and plates with a discovered check badge, and counted on the Info card with a discovery message and level cue.

### Added

- Reduced motion option: defaults from the system preference, persists per player, and turns off screen shake, hurt wobble and the white hit flash while damage numbers stay readable.
- Browser visual evidence tooling: deterministic `tools/shots.mjs` capture (seed, starter, virtual clock), zero-dependency `tools/visual-check.mjs` PNG diff/contrast/manifest verifier, `tools/ui-audit.mjs` layout/focus/reduced-motion audit, `tools/contrast-audit.mjs`, and expanded `tools/frame-budget.mjs` compare/JSON/save modes.
- G2 audio reference docs: `docs/loop/designs/g2-sound-design.md` (cue/pitch/mix spec) and `docs/AUDIO.md` (controls, cue table, cry pitch, mix math, persistence keys and testing).
- Binding-requirements gap audit: `docs/REQUIREMENTS_AUDIT.md` maps all 15 `user_requirement.md` items to existing evidence and open BR gap items.
- Body-size normalization design note: `docs/loop/designs/body-size-normalization.md`.
- Type-matched moveset docs: `docs/loop/designs/type-matched-movesets.md` (design spec: rule, tutor table, fallback ladder, enforcement, tests) and `docs/TYPE_MATCHED_MOVESETS.md` (player and developer reference).
- Catch duel docs: `docs/loop/designs/catch-duel.md` (design spec: trigger, isolation matrix, lifecycle, PC storage) and `docs/CATCH_DUEL.md` (player and developer reference).
- Sustain reference docs: `docs/loop/designs/over-time-sustain.md` and `docs/SUSTAIN.md` (heal-over-time, own-party AOE, examples and tuning).
- Signature docs: `docs/loop/designs/signature-moves.md` (selection rules, combat effects, ability interactions, tests).
- Environment docs: `docs/loop/designs/environmental-combat.md` and `docs/ENVIRONMENT.md` (terrain reaction table, fields, examples, tests).
- Exploration docs: `docs/EXPLORATION.md` (player and developer reference: site types, rewards, hazards, protection, constants, hooks, tests) and `docs/loop/designs/exploration-sites.md` (design spec: placement, discovery lifecycle, rewards, hazards, determinism, snapshot/client surface, tests and follow-ups).
- Play-feel audit and playtest harness (binding requirement item 6, BR-FUN): deterministic `tools/playtest.mjs` with seven scripted scenarios (solo 60 s, sampled or all 453 starters, 3-mon multi fight, party assists, gym leader, legendary boss, catch duel), canonical sha256 digests, 30+ feel metrics (time-to-KO/catch, hit rates with and without assist attribution, 35% cap share, slot entropy, cooldown dead time, partner/bench/heal-over-time shares, duel outcome counts, interruption/status counts, EXP rate, mechanism counters) and `--json`/`--md` output. `test/playtest.test.mjs` covers determinism, metric keys, scenario shares, duel counters, argument validation, the flat-spot register and the static RNG/clock guard. `docs/PLAYTEST.md` holds the generated seed-20261219 baseline (digest 949d7afe..., about 20 s) and `docs/loop/designs/play-feel-audit.md` records the scenario/metric dictionary and the FS-01..FS-15 flat-spot register with falsifiers, proposed targets and sign-off boxes; generated PLAYTEST.md is excluded from Prettier.

## 1.0.0 - 2026-11-26

Data manifest: `0c6f255bbf51e46a7ab5d1c907ae9954c6319ebfa3cb7c36b74de6164df29a02`

### Added

- A slither.io-style Pokémon battle game in the browser, including every Pokémon
  form (megas, Gigantamax and regional forms) and every move.
- `npm run fetch`, which downloads the game data and public assets from PokéAPI
  to the local machine.
- `data/MANIFEST.json`, which records the source URLs and checksums of the
  downloaded data and assets.

### Notes

- `data/` and the `public/` assets are git-ignored and are not redistributed in
  this repository. They are regenerated on each machine with `npm run fetch`.
