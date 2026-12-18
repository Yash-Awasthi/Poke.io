# Frontier backlog — pokeio

`plan.md` is the corrective-to-enterprise backlog with evidence. This file is the forward queue: the open `plan.md` items, the known blocker, and the state-of-the-art tracks that come after them. Rules: pick one item per iteration; tick `[x]` in place with a `verified-here:` line; prefix a stuck item with `blocked:`; add newly discovered work at the bottom of the owning track.

## P0 — blockers

- [x] **B0.1 First-frame crash kills the render loop.** `public/js/main.js:735` does `$('#dodgeBtn').lastChild.style.height = ...`; when the last child is the whitespace text node after `<div class="cd">`, `style` is undefined and the rAF loop stops after one frame. `docs/FRAMEBUDGET.md` and `docs/LATENCY.md` both record the dead loop. Fix the HUD cooldown nodes to hold dedicated elements, guard every HUD lookup, and add a headless regression check that `window.__pokeio.frames` advances past 30 in an offline game. Then re-shoot `tools/shots.mjs`, `tools/frame-budget.mjs` and `tools/latency.mjs` so the three partial rows in `plan.md` M5.2 have real in-game numbers.
  - verified-here: `public/index.html` dodge button now owns `<div class="cd" id="dodgeCd">`; `public/js/main.js` writes HUD text/styles through null-safe `setText`/`setStyle`, selects move `.cd` per button, guards every HUD lookup in `hud()`, `renderParty()` and `loop()`, exposes `__pokeio.aim` and `__pokeio.frameMs`, and times `loop()` main-thread work. `node --test test/playloop.test.mjs` -> 1 pass (offline loop `frames > 30`, no page errors, HUD visible, `#dodgeCd` updated; skips only when data/ or Chrome is absent). `node tools/frame-budget.mjs` -> 30-entity harness p95 3.8 ms PASS; live offline game 191 frames with HUD, `loop()` work p50 2.6 ms / p95 5.5 ms, rAF p50 16.7 / p95 16.71 ms. `node tools/latency.mjs` -> live click -> frame consumed p50 16.7 ms / p95 23.635 ms, 30/30 consumed; synchronous path p50 0.0210 ms. `node tools/shots.mjs` -> 4/4 after shots in `docs/screenshots/after/`, loop `2 -> 25 frames`, no page errors. Docs `docs/FRAMEBUDGET.md`, `docs/LATENCY.md`, `docs/SCREENSHOTS.md` and plan.md M5.2/M5.4 rows updated; `CHANGELOG.md` records the fix.

## P1 — open plan.md items (file order)

These stay owned by `plan.md`; listed here only so the queue is visible in one place.

- [x] M2.1 CI workflow verified on GitHub (PR + master push). `verified-here: gh run view 50269682958 -> success, 4/4 matrix jobs green; gh run view 50269892804 -> success, 4/4 jobs green; CI runs npm ci, audit, lint:syntax, format:check, typecheck and npm test (FUZZ_MS=10000) on ubuntu/windows x node 20.x/24.x.`
- [x] M2.1 syntax/format gate row: `verified-here: npm run lint:syntax -> syntax: 86 files parse; npm run format:check -> All matched files use Prettier code style!; gh run view 50270439895 -> success, 4/4 CI jobs show Syntax check every source file: success and Format check: success.`
- [x] M4.3 "Join my game" link with LAN address and copy button on the start screen. `verified-here: node --test test/join.test.mjs -> 3 pass; headless Chrome on the real server: /join returns http://192.168.1.5:<port>, visible readonly #joinLink holds that URL, clicking #joinCopyBtn flips COPY -> COPIED and clipboard writeText receives the LAN URL.`
- [x] M5.2 Frame budget: HUD included, p95 <= 16 ms with 30 entities. `verified-here: plan.md M5.2 frame budget row -> node tools/frame-budget.mjs: harness addFx+draw p95 3.8 ms PASS, live loop() work incl. HUD p95 5.5 ms, rAF p50 16.7 ms; test/playloop.test.mjs 1 pass.`
- [x] M5.2 Input latency: click-to-turn and key-to-turn measured in the live loop. `verified-here: plan.md M5.2 input latency row -> node tools/latency.mjs: live click -> frame consumed p50 16.7 ms, p95 23.635 ms, 30/30 clicks consumed; key-to-turn path shares input.read() in the same loop.`
- [x] M5.2 Hit feedback: damage numbers, screen shake toggle, hit flash that respects reduced motion. `verified-here: public/js/feedback.js + render.js/main.js/index.html wiring; node --test test/feedback.test.mjs -> 4 pass; headless Chrome: #setMotion defaults from prefers-reduced-motion, toggles with #setShake persist in localStorage and survive reload.`
- [ ] M5.2 Onboarding: three-step first-run overlay (move, attack, catch) shown once.
- [ ] M5.4 HUD readable at 360 px without overlapping the play area.
- [ ] M5.4 Design tokens for colour, type scale and spacing; no inline magic values.
- [ ] M5.4 Colour-blind safe type colours plus a letter or icon per type.
- [ ] M5.4 Reduced motion and screen-shake toggles persisted per player.
- [ ] M5.4 Keyboard-only path through every menu; focus visible; no mouse-only action.
- [ ] M5.4 Mobile layout: landscape prompt, safe-area insets, 44 px targets.
- [ ] M6.1.1 `/health` endpoint (data loaded, players, tick duration p50/p99) and a per-minute log line without player identifiers.

## P2 — frontier tracks

Goal: make the game look and feel state of the art, not only correct. Every item must be provable by a command or a headless run and must keep the determinism hash and the full suite green.

### T1 — Visual identity and rendering

- [x] V1 Art direction pass: one look for terrain, mons, effects, HUD (palette, outline language, shadow direction). Produce before/after screenshots at 1280x800 and 360x640.
  - design: `docs/loop/designs/v1-art-direction.md` (iteration 6, approved 2026-12-18; baseline `ba1fb08`, 145/145 tests). Scope: Daylight Field Guide tokens, HUD restyle and 360/landscape layout, terrain repaint + chunk cache, 64×64 buildings and static shape-coded pickups, sprite ink contour/rim/shadow cache, Stamped Ink FX palette/keylines/labels/caps/motion, deterministic 9-shot before/after evidence, and perf/a11y gates.
  - verified-here: `npm test` -> 331 pass / 0 fail / 0 skipped; `npm run typecheck` exit 0; `npm run lint:syntax` -> 116 files parse; changed docs Prettier-clean. `node tools/shots.mjs --out docs/screenshots/v1/before --repeat 2 --allow-baseline` (clean base worktree 1261963) and `--out docs/screenshots/v1/after --repeat 2` -> 9/9 shots captured, `DETERMINISM identical=9/9 verdict=PASS`, errors 0, font loaded; historical screenshots byte-identical. `node tools/visual-check.mjs ... --write-manifest docs/screenshots/v1/manifest.json` -> `VISUAL-CHECK pairs=9 pass=9 fail=0 contrast_pass=253 contrast_fail=0 checks_pass=6 checks_fail=0 verdict=PASS` (before contrast 224/31 recorded non-gating); `--verify` -> `VERIFY sets=2 shots=18 ok=18 fail=0 verdict=PASS`. `node tools/ui-audit.mjs` and `--allow-fallback-font` -> `verdict=PASS` (overlap 0, offscreen 0, 360 under-44 0, focus/reduce/fonts PASS, play band 30.3%; 9 landscape controls recorded as U4 warnings). `node tools/contrast-audit.mjs` -> 357 pairs, fail 0, min ratio 4.80. `node tools/frame-budget.mjs --json --compare .cache/v1/frame-before.json --save .cache/v1/frame-after.json` -> exit 0, PASS: harness p95 3.1 ms (base 3.5, delta -0.4), live work p95 9.5 ms (base 6.8, delta +2.7 within +5), 30/30 entities, prepStats 29 prepared / 30 variants / 0.62 MiB / 30 builds. `node tools/sprite-check.mjs` -> PASS 4/4 module checks. No tracked assets under `data/`, `public/sprites|items|cries/`; `shared/` and `server/` untouched (determinism 5 pass). New tests: tokens 8, theme-static 4, a11y 17, a11y.browser 6, art 7, terrain 8, env-art 43, sprite-style 27, fx-theme 11, fx 43, visual-check 9, hud-headless 3. Spec section 13 follow-ups recorded below; V2 keeps trails, glow sprites and canopy depth overlays.
- [ ] V2 Renderer polish: ground shadows, sprite outlines or rim light, motion trails on dash/projectiles, soft glow on projectiles and orbs; verify p95 frame time stays under 16 ms with 30 entities.
- [ ] V3 Camera: subtle look-ahead along aim, zoom punch on knockout, smooth respawn snap; keep interpolation and prediction intact.
- [ ] V4 Environment: animated water/grass tiles, biome tinting, pickups that pulse; no new asset commits (procedural or existing sprites only).
- [ ] V5 Hit flashes, damage numbers and death bursts with a pool cap (`BUDGET.fx`) so the effect stream cannot blow the frame budget.
- [ ] Reduce night-lighting cost: the night overlay measures ~28 ms p95 for 30 entities (day is ~2-5 ms), and the minimap `refreshLocalMini` call costs 20.8 ms cold every 700 ms; profile, cache light sprites/chunk rows, and add night/heavy scenarios to `tools/frame-budget.mjs` so the 16 ms budget covers the full day cycle. (Found during V1 design.)
- [ ] Reduce night-lighting cost: the night overlay measures ~28 ms p95 for 30 entities (day is ~2-5 ms), and the minimap `refreshLocalMini` call costs 20.8 ms cold every 700 ms; profile, cache light sprites/chunk rows, and add night/heavy scenarios to `tools/frame-budget.mjs` so the 16 ms budget covers the full day cycle. (Found during V1 design.)

### T2 — Game feel and audio

- [ ] G1 Juice pack: hit-stop on heavy hits, knockback vector, pickup magnet, level-up burst; each with a setting under Options.
- [x] G2 Sound design pass: distinct cry pitch per evolution stage, hit/catch/level-up cues, one master volume (already exists) and persisted per-category mix if added.
  - verified-here: `node --test test/sound.test.mjs test/audio.test.mjs test/sound-a11y.test.mjs test/sound-settings.test.mjs` -> 72 pass / 0 fail / 0 skipped (20 theory + 37 engine + 14 a11y + 1 headless persistence); full `npm test` -> 398 pass / 0 fail / 0 skipped. Implemented "Field Guide Sound": `public/js/sound.js` (CRY_PITCH [0.9,1.0,1.12], evolutionStage from species.from, normalizeMix/masterGain/channelGains/cryVolume, cueForEvent routing, 20 frozen cue profiles), `public/js/audio.js` (persisted `pokeio-mix` {music,sfx,cries}, legacy setVolumes compatibility, one master gain, stage-pitched cries via playbackRate + preservesPitch=false, new resist/throw/shake/caught/breakout cues, roll hiss-only, cryVolume<=0 guard, TYPE_PITCH own-key lookup), `public/js/main.js` (all 5 cry call sites pass evolutionStage, settings.cries default/clamp + #setCries sync/persist, cueForEvent routing with dmg 700px and weather near+say, live __pokeio.audio/mix), `public/index.html` + `public/css/app.css` (Cries slider 0..1 step .05; settings 440x430 desktop, 331x446 phone, 680x272 landscape with scroll clamp), `docs/loop/designs/g2-sound-design.md` (300 lines) and `docs/AUDIO.md` (427 lines). Independent QA harness `.loop/swarm/8/integration/verify-g2.mjs` -> 263 pass / 0 fail / 0 missing (incl. weather routing); `ui-audit` PASS, `contrast-audit` 358 pairs fail 0 min 4.68; `shots --out docs/screenshots/v1/after --repeat 2` -> 9/9 DETERMINISM PASS, `visual-check` pairs=9 pass=9 contrast 254/0 + `--verify` 18/18 PASS; typecheck, lint:syntax 126 files, format:check clean. No shared/server changes, no new assets/deps. Audio re-check under load: absolute frame-budget PASS (frame p95 6.2, work p95 15.3 < 16); compare-delta failed only because the machine was slower than the saved baseline, with clean master 58bc705 control showing work p95 18.1 under the same load.
- [ ] G3 Reduced-motion mode: disables shake, flashes and camera punch while keeping gameplay identical.
- [ ] Audio follow-ups from G2: mute button should reflect a muted reload immediately and expose aria-pressed; add a master volume slider (currently mute + saved master level only); pause music while Options is open; cut an already-playing cry on mute; add aria-live to #dialog/#banner; pass e.sp on Mega/Dynamax form fx so the cry updates; update README audio options wording.

### T3 — Mechanics and content depth

- [ ] M1 Boss mechanics: telegraphed moves, phases, reward table; covered by seeded simulations and dominance check.
- [ ] M2 Move identity: per-kind behaviour (projectile, beam, zone, dash, buff) with documented rules in `shared/rules.js`; tournament re-run to re-publish `docs/BALANCE.md`.
- [ ] M3 Biome and weather events: at least two seeded events per region with measurable impact and tests.
- [ ] M4 Progression: quest/champion loop on top of gyms; world map shows completion; persistence in localStorage.
- [ ] M5 Mode variety: team mode extensions, sudden-death timers, daily modifiers; each mode has a documented rule set and a test.

### T4 — Netcode and performance

- [ ] N1 Reconnect resilience: resume a run within 30 s without losing progress.
- [ ] N2 Binary or delta snapshot experiment behind a measurement: adopt only if `tools/bench-tick.mjs` shows a real wire or CPU win.
- [ ] N3 Load test gate in CI or a scheduled tool run; publish the degradation point after each netcode change.

### T5 — UX and accessibility

- [ ] U1 Start screen redesign: single dominant action, game-mode cards, join link, best runs.
- [ ] U2 Full keyboard navigation with visible focus rings and a documented key map.
- [ ] U3 Color-blind safe type system plus icon/letter fallback.
- [ ] U4 Mobile landscape and safe-area pass with 44 px touch targets.
- [ ] U5 Onboarding overlay (same as M5.2 row) plus contextual hints that never repeat.

### V1 design follow-ups (discovered in iteration 6)

- [ ] Orb readability in dark modes: add pickup light pools to the night canvas and clear discs through the Cave/Haunted vignette, gated by a night/cave frame-budget scenario. (V1 keeps the draw order and adds only the continuous day/dusk tint.)
- [ ] Photo stamp (`public/js/share.js`) restyle to the `--pk-*` token grammar; currently passes contrast but still uses the old dark band.
- [ ] Self-host Press Start 2P (licence/OFL check, asset policy) so LAN/offline runs do not depend on Google Fonts; keep a labelled fallback path for capture tools.
- [ ] Replay page (`public/replay.html`) inline CSS parity with the new token palette.
- [ ] Raw image cache LRU for `renderer.imgs` (up to ~158 MiB in a long offline session) and label/spin cache follow-ups listed in the V1 perf notes.
- [ ] Narrow desktop 901-960 px: wrapped two-row `#tools` can brush the top-centre chip slot; move chips below it if the final HUD layout keeps the overlap.
- [ ] Add a browser CI job (Chrome + fetched assets) or scheduled screenshot/perf workflow if runner cost is acceptable; CI currently runs pure/static tests only.
- [ ] Investigate the early-click defect found in the old screenshot tool: clicking `#offlineBtn` before the attract loop's first draw can leave the player undrawn and intermittently spin at 100% CPU. V1's capture protocol adds a 16-frame pre-click settle and an actor-presence assertion; fix the underlying client race if it reproduces after V1.

### V1 design follow-ups (discovered in iteration 6)

- [ ] Orb readability in dark modes: add pickup light pools to the night canvas and clear discs through the Cave/Haunted vignette, gated by a night/cave frame-budget scenario. (V1 keeps the draw order and adds only the continuous day/dusk tint.)
- [ ] Photo stamp (`public/js/share.js`) restyle to the `--pk-*` token grammar; currently passes contrast but still uses the old dark band.
- [ ] Self-host Press Start 2P (licence/OFL check, asset policy) so LAN/offline runs do not depend on Google Fonts; keep a labelled fallback path for capture tools.
- [ ] Replay page (`public/replay.html`) inline CSS parity with the new token palette.
- [ ] Raw image cache LRU for `renderer.imgs` (up to ~158 MiB in a long offline session) and label/spin cache follow-ups listed in the V1 perf notes.
- [ ] Investigate the early-click defect found in the old screenshot tool: clicking #offlineBtn before the attract loop's first draw can leave the player undrawn and intermittently spin at 100% CPU. V1's capture protocol adds a 16-frame pre-click settle and an actor-presence assertion; fix the underlying client race if it reproduces after V1.
- [ ] Narrow desktop 901-960 px: wrapped two-row `#tools` can brush the top-centre chip slot; move chips below it if the final HUD layout keeps the overlap.
- [ ] Add a browser CI job (Chrome + fetched assets) or scheduled screenshot/perf workflow if runner cost is acceptable; CI currently runs pure/static tests only.

### T6 — Engineering and release

- [ ] E1 Health endpoint and structured log line (same as M6.1.1 row).
- [ ] E2 Nightly soak and fuzz run with published results in `docs/`.
- [ ] E3 Reproducible screenshot gallery per release build in `docs/screenshots/`.

### T7 — Absorb the seven reference repos (`C:\_GH\_insp\pokemon`)

Adapt mechanics, data structures and techniques in pokeio's own code; never paste GPL/AGPL/unlicensed source or art. Each item ends with a working change in the game plus a seeded test or measurement.

- [ ] R1 Arena-2D action grammar: dash charges with i-frames, swap cooldown, softened type multipliers, sudden-death timer, four AI tiers with reaction delays and movement prediction, league/tower/daily structure. Start by comparing each value with pokeio's current rules and write the adopted rule set in `shared/rules.js`.
- [ ] R2 pokemon-showdown data layer: move/ability/item/learnset coverage, type chart and legality rules; use it to audit pokeio's fetched data for gaps (megas, regional forms, Gigantamax) and fill them with tests.
- [ ] R3 pkmn-engine battle correctness: RNG-correct damage calculation and protocol ideas; property tests for damage/accuracy/status ordering.
- [ ] R4 pokemon-emerald-arena real-time retrofits: aim-and-throw ball control, dodge direction, move slots on action controls; adopt what improves the current control scheme.
- [ ] R5 PokemonGameEngine overworld: map editor and region graph ideas; compare with pokeio's generated world map and improve town/route structure or authoring tools.
- [ ] R6 Tuxemon progression: quest chains, NPC/monster-partner structure, content pipeline; design a quest/achievement layer for pokeio.
- [ ] R7 pokerogue run structure: roguelike biome progression, node map, starter unlocks, daily runs, scaling curve; adopt a run-mode design that fits the slither arena.
- [ ] R8 Cross-repo synthesis: one page in `docs/` comparing the seven engines with pokeio and ranking the adopted mechanics by measured impact (doc only, no code changes needed beyond the doc).

## Done

Finished items move here only if removed from a track; the tracks above keep `[x]` items in place with their evidence.
