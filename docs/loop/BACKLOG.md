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
- [x] T3/R-1-3 Species-accurate, level-independent normalized body sizes (binding user requirements 1-3; iteration 9).
  - verified-here: `node --test test/body-size.test.mjs test/body-size-world.test.mjs test/body-size-render.test.mjs` -> 40 pass / 0 fail / 0 skipped; full `npm test` -> 438 pass / 0 fail / 0 skipped; `npm run typecheck` exit 0; `npm run lint:syntax` -> 139 files parse; `npm run format:check` clean. `shared/world/util.js` `bodySize(h, _lvl)` ignores level and maps clamped PokeAPI height (dm, [1,1000]) through `10 + 46*log1p(x/10)/log1p(100)` (`BODY_SIZE_RANGE` 10.949979..56, logCap 1000; 1351 forms, 0 inversions); `shared/world/progression.js` `recalc` uses current form `pokemon[form].h` (form-specific gmax/mega heights; fallback base form) with no level factor, no boss x1.3, no gmax x1.8/x1.2/130 inflation; `public/js/render.js` tail uses `bodySize(pk.h)*0.8`. Independent QA harness `.loop/swarm/9/qa/verify-size.mjs` -> 269 pass / 1 fail (only the stale brief anchor 36.63 vs formula 43.56 at h=280; formula/doc/test agree on 43.56). Balance/dominance re-run on final sizes: `node tools/tournament.mjs --matches 1000 --md docs/BALANCE.md` -> 858 decided/142 draws, digest 81cc3cd8..., position A 0.512; `node tools/dominance.mjs` -> position A 0.484, orb-farm 0.700, ranged-kite 0.669, melee-chase 0.232 (verdict unchanged). After screenshots recaptured 9/9 `DETERMINISM identical=9/9 verdict=PASS`; `VISUAL-CHECK pairs=9 pass=9 fail=0 contrast_pass=254 contrast_fail=0 verdict=PASS`; `VERIFY sets=2 shots=18 ok=18 fail=0 verdict=PASS`; `ui-audit` PASS; `contrast-audit` 357 pairs fail 0 min 4.68. No shared/server unrelated changes; no tracked assets.
  - design/docs: `docs/loop/designs/body-size-normalization.md`, `docs/REQUIREMENTS_AUDIT.md` (all 15 binding requirement gaps mapped to BR items).
- [x] T3/BR-TYPEMOVES Strict type-matched movesets: authored 18-type tutor table, deterministic fallback ladder, evolve and temp-form enforcement (binding user requirement 4, merged old 4 + old 12; iteration 10).
  - verified-here: `node --test test/typed-moves-table.test.mjs test/typed-moves.test.mjs test/typed-forms.test.mjs` -> 35 pass / 0 fail / 0 skipped; full `npm test` -> 473 pass / 0 fail / 0 skipped; `npm run typecheck` typecheck exit 0; lint:syntax 187 files parse; format:check clean; `npm run lint:syntax` -> 187 files parse; `npm run format:check` clean. `shared/typedMoves.js` TYPE_NAMES/TYPE_TUTOR (18 types, existing data move ids only, >=1 damaging own-type at L1, >=4 own-type by L50, `growl` the only status entry) + `shared/world/progression.js` own-type pool/set construction with a deterministic fallback ladder and enforcement on start/level-up/evolve/load and Mega/Dynamax/Gmax restore (`ownTypePool`/`typePool`/`enforceTypes`), `shared/world/movement.js`, `shared/world/util.js`. Balance/dominance re-run: `node tools/tournament.mjs --matches 1000 --seed 20260815 --level 20 --md docs/BALANCE.md` -> 1000 matches, 861 decided / 139 draws, digest f34ec0ef..., Position A 0.496 [0.463, 0.529] (2 dominant moves: water-pulse 0.824, confusion 0.742); `node tools/dominance.mjs` -> 600 games / 141 draws, Position A 0.495 [0.449, 0.540], orb-farm 0.693 [0.636, 0.745], ranged-kite 0.620 [0.563, 0.674], melee-chase 0.246 [0.204, 0.294] (verdict unchanged) (pre-change baseline: BALANCE 858 decided / 142 draws, digest 81cc3cd8..., position A 0.512; DOMINANCE position A 0.484, orb-farm 0.700, ranged-kite 0.669, melee-chase 0.232; own-type slots before: L50 68.15% with 19 zero forms, L5 44.78% with 247 zero). CI: GitHub Actions (4 test jobs + GitGuardian; status in PR).
  - design/docs: `docs/loop/designs/type-matched-movesets.md`, `docs/TYPE_MATCHED_MOVESETS.md`; `CHANGELOG.md` records the change.
- [x] T3/BR-CATCH + T3/BR-PARTY Catch duel + PC storage: C+attack starts an isolated 1v1 duel with a wild, win catches into party/PC, ball throw removed (binding user requirement item 10; iteration 11).
- [x] T3/BR-ASSIST Partner random assist: bench partners occasionally add an own-type attack when they can supplement the active Pokemon (binding user requirement item 11; iteration 12).
- [x] T3/BR-HOT + T3/BR-AOE Over-time healing and own-party AOE: 16 healing moves become heal-over-time casts for the caster/own side/most-injured ally; damaging AOE/quake also hits the caster's bench for typed capped collateral (binding user requirement item 12; iteration 13).
  - verified-here: `shared/rules.js` HOT/OWN_AOE/SUSTAIN_RULE/KIND.heal; `shared/world/combat.js` ownSide/applyHot/benchBlast/useMove heal branch/duelLocked guard; `shared/world/movement.js` active+bench HoT ticks; `shared/world/progression.js` reset/pack/load hots; `shared/world/snapshot.js` hots/ht/pr sup; `public/js/main.js` + `render.js` + `app.css` heal narration/fx/REGEN badge; `test/heal.test.mjs` + `test/aoe-party.test.mjs` 13 tests passing locally; docs `docs/SUSTAIN.md`, `docs/loop/designs/over-time-sustain.md`, README. Also iteration-12 fixes (followers quiet/busy/shot-null guard, pr sup, teams/leader legacy l reads). CI status in `.loop/state.md`.
  - verified-here: `shared/rules.js` ASSIST/ASSIST_RULE; `shared/world/movement.js` followers() rewrite; `shared/world/combat.js` shoot opts/stepProj/hit partner STAB; `shared/world/progression.js` supT/supCds reset/load/swapTo; `shared/world/snapshot.js` sup {cd,t}; `public/js/main.js` + `render.js` own-assist narration/hit cue/ring/burst/ASSIST badge; `test/assist.test.mjs` 20 tests passing locally; `test/duel.test.mjs` follower wait updated; docs `docs/loop/designs/partner-assist.md`, README. Also fixed leftover duel loop isolation break, duelTarget tie-break, bot poke-ball EXP skip, quiet duel AI, leader slide, room catch alias, lvl team totals. CI status in `.loop/state.md`.
  - verified-here: implementation in `shared/world/combat.js` (duelWith/duelOkay/startDuel/endDuel/loseDuel/winDuel + isolation guards), `shared/world/movement.js` (duelTarget/stepDuel/followers/fly), `shared/world/core.js`, `shared/world/ai.js`, `shared/world/snapshot.js`, `shared/world/progression.js` (makeMon/giveMon/PC), `shared/world/util.js` (PC_MAX 30), `shared/rules.js` (DUEL constants), client `public/js/{input,main,render,quests}.js`, `public/index.html`, `public/css/app.css`; tests `test/duel.test.mjs` + updated `test/limits.test.mjs`, `test/server.test.mjs`, `test/a11y*.test.mjs`, `test/theme-static.test.mjs`; docs `docs/loop/designs/catch-duel.md`, `docs/CATCH_DUEL.md`, README. Evidence counts and CI status recorded in `.loop/state.md`; follow-ups: duel balance, partner assist/AOE duel policies, replay fixture throw sweep, PC box viewer UI.
  - design/docs: `docs/loop/designs/catch-duel.md`, `docs/CATCH_DUEL.md`; `CHANGELOG.md` records the change.
- [ ] Moveset scoring and depth (RA-04 follow-up from BR-TYPEMOVES): exclude dead status moves from `moveScore` (`if (m.hl > 0) return 55` still scores inert `heal-pulse`, `floral-healing`, `purify`; about 131 status moves are no-ops), keep weather scoring keyed on own-type rules (`isOwnType(pk.t, WEATHER[mv])` checks the species type against the weather's boosted type), and close any remaining under-4-move sets at L50 (28/1,351 forms before iteration 10) with tests. (Found in iteration 10.)
- [ ] Type tutor balance and depth tuning after BR-TYPEMOVES: review the 18-type `TYPE_TUTOR` rows for power, variety and status access (`growl` is the only status tutor entry; every other entry is damaging) and adjust rows or scoring where a type's four slots collapse to one pattern. (Found in iteration 10.)
- [ ] Status-move strictness: `enforceTypes`/`learn` restrict every slot, status moves included, to the current form's own types; confirm the owner wants no off-type status exception and record the rule in `docs/loop/designs/type-matched-movesets.md` and `docs/TYPE_MATCHED_MOVESETS.md`. (Found in iteration 10.)
- [ ] Dex movelist type annotation: mark or filter learnset rows in `public/js/movelist.js` by the current form's types so players can see own-type and tutor moves. (Found in iteration 10.)
- [ ] Balance run-parameter reconciliation: the BR-TYPEMOVES card (`plan.md:588`) asks for a 4000-match tournament while `docs/BALANCE.md` publishes a 1000-match run (`--matches 1000 --seed 20260815 --level 20`); either run the larger sweep or reword the card/audit row to the published parameters. (Found in iteration 10.)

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
- [ ] R4 pokemon-emerald-arena real-time retrofits: dodge direction, move slots on action controls, hold-to-aim for aimed actions; keep aim-and-throw only for non-ball controls because binding item 10 / BR-CATCH removed ball throwing. Depends on: none.
- [ ] R5 PokemonGameEngine overworld: map editor and region graph ideas; compare with pokeio's generated world map and improve town/route structure or authoring tools.
- [ ] R6 Tuxemon progression: quest chains, NPC/monster-partner structure, content pipeline; design a quest/achievement layer for pokeio.
- [ ] R7 pokerogue run structure: roguelike biome progression, node map, starter unlocks, daily runs, scaling curve; adopt a run-mode design that fits the slither arena.
- [ ] R8 Cross-repo synthesis: one page in `docs/` comparing the seven engines with pokeio and ranking the adopted mechanics by measured impact (doc only, no code changes needed beyond the doc).

## Binding requirements (user_requirement.md) - added 2026-12-18 (iteration 9)

`user_requirement.md` is now the revised 31-item file (2026-12-18): items 1-3 were delivered in iteration 9 (`T3/R-1-3`) and removed from the binding file; remaining items keep numbers 4-31. Items 4-31 map to the rows below plus the gap queue; new items 5 and 13-29 enter the gap queue as `BR-SIGNATURE` ... `BR-CLUBS`.

- [x] **BR-1** Pokémon size must not change with level. Covered by `T3/R-1-3`: `bodySize(h, _lvl)` ignores level, `recalc()` level-free, tail level-free.
- [x] **BR-2** Size = the Pokémon's actual size (species size from PokeAPI data), not per-level growth. Covered by `T3/R-1-3`: current form height `pokemon[form].h` (form-specific gmax/mega heights), sanitised fallback, no boss/gmax inflation.
- [x] **BR-3** Relative normalized size only: log-like/compressed scale preserving sorted order without absurd huge/tiny. Covered by `T3/R-1-3`: strictly increasing 10.95..56, 1351 forms ordered.
- [x] **BR-4** Improve Pokemon movesets. Covered by `T3/BR-TYPEMOVES` (iteration 10; user_requirement.md item 4, merged old 4 + old 12): strict own-type sets, authored 18-type tutor table and deterministic fallback ladder; proof in the T3 row below (``node --test test/typed-moves-table.test.mjs test/typed-moves.test.mjs test/typed-forms.test.mjs` -> 35 pass / 0 fail / 0 skipped`; `1000 matches, 861 decided / 139 draws, digest f34ec0ef..., Position A 0.496 [0.463, 0.529] (2 dominant moves: water-pulse 0.824, confusion 0.742)`; `600 games / 141 draws, Position A 0.495 [0.449, 0.540], orb-farm 0.693 [0.636, 0.745], ranged-kite 0.620 [0.563, 0.674], melee-chase 0.246 [0.204, 0.294] (verdict unchanged)`). Remaining depth (`T3 M2` move identity, RA-04 dead status moves and learnset depth) stays queued as follow-ups.
- [ ] **BR-5 (item 6)** Make mechanics fun to actually play; evaluate current battle mechanics (starter fights, multi-fights, everything) and redesign flat parts. - partial/measurement only (`M5.2`, `M5.3`, T2 G1/G3, T3 M1/M2/M5); gap `BR-FUN`.
- [ ] **BR-6 (item 7)** Add weathers with real gameplay effect. - core exists (regional sky, weather moves/abilities, boosts, `wSpeed`) but no direct weather tests, personal aura not field, unconditional rain-dish/ice-body regen; map to T3 M3 + T1 V4 + `BR-CLIMATE`.
- [ ] **BR-7 (item 8)** Vast randomized map generator like Minecraft: block-by-block/chunk-by-chunk deterministic seeded logic, not one pre-baked chunk. - partial: lazy 64×64 tile cache + seeded biomes; gap `BR-MAP` (precomputed noise/1849 seeds/733 towns/~0.54M overlays; fixed world).
- [ ] **BR-8 (item 9)** Climates/biomes and the Pokémon related to each environment. - partial: 12 biomes + native types + biome-filtered spawns; gap `BR-CLIMATE` (no climate layer, fallback can be off-type, regional-form typing missed).
- [x] **BR-9 (item 10)** Catch = trigger a 1v1 duel only with no other Pokemon interrupting; trigger with C+attack; defeating it causes the catch. Covered by `T3/BR-CATCH` + `T3/BR-PARTY` (iteration 11): ball throw/catchChance/resolveCatch removed, C+attack starts `p.duel={id,t}`, full isolation, win=catch (party or PC_MAX 30), timeout/leash/fly/disconnect release, client CATCH button/duel ring/badge/PC HUD, ball rewards -> EXP.
- [x] **BR-10 (item 11)** Helper/partner Pokemon can assist in attacks randomly when they can supplement the player. Covered by `T3/BR-ASSIST` (iteration 12): seeded 25% roll every 0.5 s per eligible bench partner, supplement gate (super-effective / missing type / matching slot on cooldown), own-type damaging move, partner level-ratio power + own STAB types, 3 s per-slot cooldown, one per tick, suppressed in duels, snapshot `sup {cd,t}`, client narration/ring/burst/ASSIST badge.
- [x] **BR-11 (item 12)** AOE attacks affect all our own Pokemon together; healing Pokemon can cast healing over time; many more such mechanics welcome. Covered by `T3/BR-HOT` + `T3/BR-AOE` (iteration 13): kind heal for 16 hl>0 moves with applyHot HoTs (4 s, 0.5 s ticks, max 3 stacks), self/own-side/most-injured targeting, active+bench ticking and persistence, snapshot hots/ht, client heal fx/REGEN badges, own-bench typed collateral for damaging AOE/quake (15% base, no credit, quiet/duel skips).
- [x] **BR-12 (retired, merged into item 4 / BR-4).** The 2026-12-18 revision of `user_requirement.md` merges old items 4 and 12 into item 4 ("Improve Pokemon movesets. Movesets must match the Pokemon's type."); there is no separate current binding item 12 for movesets (item 12 is AOE/healing: `BR-11` + `BR-AOE`/`BR-HOT`). Evidence lives in `T3/BR-TYPEMOVES` and the `BR-4` row.
- [ ] **BR-13 (item 30)** Study all 7 reference repos and bring good parts in. - T7 R1-R8 open, no synthesis doc; licence boundary in `docs/loop/CONTRACT.md`; keep T7 as owner; T7 R4 ball control conflicts with BR-9.
- [ ] **BR-14 (item 16)** More creativity/varied systems: eggs, Pokémon-GO-like features, others. - partial: daily/team/BR zone/gyms/leagues/items/abilities/mega/dmax/bosses/quests/mastery/share; absent eggs/incubator/hatching, GO-like stops/nearby; gaps `BR-EGGS-a`, `BR-EGGS-b`.
- [ ] **BR-15 (item 17)** Innovate more. - standing: track through `BR-FUN`, `BR-EGGS-a/b`, T7 R8, T3 M1-M5 and new frontier rows.

Gap queue (detail, files and acceptance in `plan.md` § Binding requirements and `docs/REQUIREMENTS_AUDIT.md`):

- [ ] `BR-FUN` - P0 - req 5 play-feel audit: deterministic harness (`tools/playtest.mjs`), flat-spot census, redesign verdicts (design tick; baseline for later items). Depends on: none.
- [x] `BR-TYPEMOVES` - P0 - req 4 (merged old 4 + old 12) type-matched movesets with type tutor/fallback ladder + balance rerun. Done in iteration 10; proof in `T3/BR-TYPEMOVES` verified-here (``node --test test/typed-moves-table.test.mjs test/typed-moves.test.mjs test/typed-forms.test.mjs` -> 35 pass / 0 fail / 0 skipped`; `1000 matches, 861 decided / 139 draws, digest f34ec0ef..., Position A 0.496 [0.463, 0.529] (2 dominant moves: water-pulse 0.824, confusion 0.742)`; `600 games / 141 draws, Position A 0.495 [0.449, 0.540], orb-farm 0.693 [0.636, 0.745], ranged-kite 0.620 [0.563, 0.674], melee-chase 0.246 [0.204, 0.294] (verdict unchanged)`; `GitHub Actions (4 test jobs + GitGuardian; status in PR)`). Follow-ups listed under T3. Depends on: none hard; BR-FUN soft.
- [x] `BR-CATCH` - P0 - req 10 C+attack 1v1 catch duel, no third-party interrupts, win=catch. Done in iteration 11; proof in `T3/BR-CATCH` verified-here. Follow-ups: assist/AOE duel rules, duel balance, replay throw-sweep.
- [x] `BR-PARTY` - P1 - party + real PC storage (PC_MAX 30) + shared `makeMon`/`giveMon` factory (prerequisite). Done in iteration 11; proof in `T3/BR-PARTY`.
- [x] `BR-ASSIST` - P1 - req 11 seeded random partner assists when they can supplement, own identity. Done in iteration 12; proof in `T3/BR-ASSIST` verified-here. Follow-ups: assist rate tuning after playtest, team-coordinated assists, raid share attribution, balance refresh.
- [x] `BR-AOE` - P1 - req 12a AOE affects all our own Pokemon (own active+bench collateral + own-side heals). Done in iteration 13; proof in `T3/BR-AOE`. Follow-ups: bench buffs, enemy-side collateral, balance rerun.
- [x] `BR-HOT` - P1 - req 12b healing-over-time moves, kind heal, ally heals live. Done in iteration 13; proof in `T3/BR-HOT`. Follow-ups: grassy-terrain heal zone, leech-seed self-heal, dead-move cleanup.
- [ ] `BR-MAP` - P1 - req 7 pure chunk-local deterministic generator, lazy overlay/towns, LRU, fast overview. Depends on: none; blocks BR-CLIMATE/BR-EGGS-b stops.
- [ ] `BR-CLIMATE` - P1 - req 8 climate fields + spawn ladder + sky weights + boost. Depends on: BR-MAP, T3 M3.
- [ ] `BR-EGGS-a` - P1 - req 14 eggs + incubator, walk distance, climate/biome hatch pool, party/PC. Depends on: BR-PARTY, BR-TYPEMOVES, BR-CLIMATE soft.
- [ ] `BR-EGGS-b` - P1/P2 - req 14/15 GO-like layer: deterministic daily research, species candy; optional research stops after BR-MAP. Depends on: BR-EGGS-a, BR-CATCH, BR-MAP/BR-CLIMATE optional.
- [ ] `BR-EARLYDEPTH` - P1 - req 4 follow-up compress tutor levels so early-level sets are deeper (L5 under-4 755->959, L20 38->177; L50 28->0); rerun balance. Depends on: none.
- [ ] `BR-SIGNATURE` - P1 - req 5 per-species signature moves and real ability interactions that change how a fight is played. Depends on: none hard; T3 M2 move identity.
- [ ] `BR-ENVCOMBAT` - P1 - req 13 terrain move reactions (Electric spreads through water, Fire affects/burns grass, per-biome reactions). Depends on: none hard; BR-CLIMATE soft.
- [ ] `BR-PERSONALITY` - P1 - req 14 individual traits (timid/aggressive/curious/protective) changing AI, movement, targeting and reactions. Depends on: none.
- [ ] `BR-FRIENDSHIP` - P1 - req 15 bonding from travel and battle giving real rewards (stat/ability/move perks, evolution or behaviour changes). Depends on: BR-PERSONALITY soft.
- [ ] `BR-EXPLORE` - P1 - req 18 hidden caves, ruins, underwater areas and secret islands with rewards and hazards. Depends on: BR-MAP.
- [ ] `BR-WORLDEVENTS` - P1 - req 19 seeded rare world events (meteor showers, legendary sightings, unusual weather, set-pieces). Depends on: T3 M3.
- [ ] `BR-NPCTRAINERS` - P1 - req 20 travelling NPC trainers who roam, battle wild Pokemon and challenge players. Depends on: none hard.
- [ ] `BR-STORY` - P1 - req 21 regional collectibles, mysteries and side stories. Depends on: none hard; public/js/quests.js exists client-side.
- [ ] `BR-QUESTLINE` - P1 - req 22 region-specific questlines alongside gyms and leagues. Depends on: BR-STORY soft.
- [ ] `BR-ACTIVITIES` - P1 - req 23 contests, races, fishing competitions and battle tournaments. Depends on: none hard.
- [ ] `BR-BASES` - P1 - req 24 player bases/camps that can be decorated and used to interact with the party. Depends on: BR-PARTY soft.
- [ ] `BR-ACHIEVEMENTS` - P1 - req 25 achievements, titles and collection milestones. Depends on: none hard.
- [ ] `BR-COOP` - P1 - req 26 co-op legendary raids and dungeon expeditions (boss crew reward exists; no instanced expedition). Depends on: BR-PARTY soft.
- [ ] `BR-SOCIAL` - P1 - req 27 trading, friendly duels and team challenges (team mode exists; duels need BR-CATCH duel state). Depends on: BR-CATCH for duels, BR-PARTY for trading.
- [ ] `BR-HOSTED` - P2 - req 28 player-hosted tournaments and shared exploration events on the LAN room. Depends on: BR-ACTIVITIES soft.
- [ ] `BR-CLUBS` - P2 - req 29 clubs/teams with collective goals (needs persistent identity beyond the LAN room). Depends on: none.

## Done

Finished items move here only if removed from a track; the tracks above keep `[x]` items in place with their evidence.
