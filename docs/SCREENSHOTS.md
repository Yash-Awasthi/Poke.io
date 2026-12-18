# Screenshots

Two records live here:

- Top-level `before/` and `after/` are the historical M5.4 captures (first-frame HUD crash, then fixed build), kept
  untouched as a historical record. They were taken with the old non-deterministic tool on random scenes, so they
  are **not** a controlled before/after pair.
- `v1/before/` and `v1/after/` are the V1 art-direction evidence: the same tool, seeds, starter, frame timings,
  viewport and media settings on both sides, captured with `tools/shots.mjs` and verified by
  `tools/visual-check.mjs`.

## V1 evidence protocol

### Capture (Tier 0, zero game-code edits)

`tools/shots.mjs` boots `server.mjs` on `PORT=0`, drives headless Chrome over a private raw-CDP client (it keeps
its own client; `tools/browser.mjs` is used by the browser audits and headless tests), and writes the shot set plus
`meta.json`. Every pass injects a `Page.addScriptToEvaluateOnNewDocument` harness:

- `Math.random` replaced by a seeded mulberry32 PRNG (seed in `SIM`); reseeded on a capture-phase click of
  `#offlineBtn`, after audio noise draws are neutralised.
- Virtual clock: `performance.now`, `Date.now`, timers and `requestAnimationFrame` advance exactly 15.625 ms per
  virtual frame (60 sim ticks per 64 frames). The clock starts frozen so no attract frames run before the driver
  asks.
- Mandatory 16 virtual-frame pre-click settle so the attract loop has drawn once before `#offlineBtn` is clicked.
- `localStorage` pinned per shot (`settings`, `sp`, `shiny`); storage is cleared before every navigation.
- CSS transitions and animations disabled during capture.

Per shot the tool pins viewport, `deviceScaleFactor: 1`, `mobile`/touch emulation and media features
(`prefers-reduced-motion` is `reduce` only for `motion.png`, `prefers-color-scheme: light`, `forced-colors: none`),
awaits `Press Start 2P` (fails closed unless `--allow-fallback-font` is passed and recorded), waits for network
quiescence, asserts page state, captures with `Page.captureScreenshot` and validates the PNG with `pngStats` from
`tools/visual-check.mjs` (8-bit RGB/RGBA, dimensions equal to the viewport, ≥ 20 KiB, > 8 exact colours, > 8 distinct
IDAT bytes).

Hard failures: any page exception/console error, HTTP ≥ 400 or failed request for `/data/`, `/sprites/`, `/items/`,
`/js/`, `/shared/`, `/css/`, `/join`, font not loaded without the fallback flag, missing asset preflight (exit 2),
stalled loop (30 s real-time cap per wait), state mismatch (starter, `biome.png` same `#where` as `game.png`,
`settings.png` hidden, `motion.png` without reduced motion), PNG sanity failure, determinism mismatch on
`--repeat`.

### Shot matrix (9 per set, dpr 1)

| File                   | Viewport | Status      | Frames   | What it shows                                                       |
| ---------------------- | -------- | ----------- | -------- | ------------------------------------------------------------------- |
| `start.png`            | 1280x800 | required    | 64       | Start screen: logo, panel, picker, mode buttons.                    |
| `start-360.png`        | 360x640  | required    | 64       | Start screen at phone width.                                        |
| `game.png`             | 1280x800 | required    | 200      | Offline free-for-all, desktop: terrain, mons, HUD, minimap.         |
| `game-360.png`         | 360x640  | required    | 200      | Same run at phone width.                                            |
| `battle.png`           | 1280x800 | required    | 200 + 4  | Scripted slot-1 cast at frame 200, captured 4 virtual frames later. |
| `biome.png`            | 1280x800 | recommended | 200      | Same setup with the second seed (different biome).                  |
| `settings.png`         | 1280x800 | required    | 200 (+2) | Settings overlay open over a paused run.                            |
| `motion.png`           | 1280x800 | recommended | 200      | Reduced-motion media + setting, same seed as `game.png`.            |
| `mobile-landscape.png` | 844x390  | optional    | 200      | Phone landscape.                                                    |

Menu shots capture at virtual frame 64; in-game shots at virtual frame 200 (spawn-protection blink is over);
`battle.png` advances 4 virtual frames after the cast starts.

### Commands

```powershell
# prereqs: data/game.json, public/sprites/, public/items/ (npm run fetch); Chrome via CHROME_BIN
node tools/shots.mjs --out docs/screenshots/v1/before --repeat 2 [--allow-baseline]   # on pre-art-pass code
node tools/shots.mjs --out docs/screenshots/v1/after --repeat 2
node tools/visual-check.mjs --before docs/screenshots/v1/before --after docs/screenshots/v1/after ^
  --expect 1280x800,360x640,844x390 --require-diff 5 --palette "<declared palette>" ^
  --write-manifest docs/screenshots/v1/manifest.json
node tools/visual-check.mjs --verify docs/screenshots/v1/manifest.json
node tools/visual-check.mjs --stats docs/screenshots/v1/after/game.png
node tools/ui-audit.mjs
node tools/contrast-audit.mjs
node --test test/visual-check.test.mjs test/hud-headless.test.mjs
```

`--out` is mandatory. The tool refuses a path with a `before` segment or a `.baseline` marker unless
`--allow-baseline` is given, and always refuses the historical `docs/screenshots/before` and
`docs/screenshots/after` directories. With `--allow-baseline` the tool writes a one-line `.baseline`
do-not-overwrite marker into the output directory when it is absent.

Seeds and starter (`SIM` in `tools/shots.mjs`, chosen by a read-only scan of `data/game.json` and `shared/sim.js`
for a default-unlocked starter whose slot 1 is a beam move, alive at frame 200 with at least one other living mon
in the centre 60% of the 1280x800 camera): starter `popplio`; seed A `rngSeed 0x712c` → worldSeed `2106302080`
(`Alola · Route`); seed B `rngSeed 0x84ae` → worldSeed `935129797` (`Alola · Volcano`). `meta.json` records the
actual seed, `#where`, frame counts and state per shot.

`--repeat 2` runs a second pass into a temp directory and prints per-shot `DETERMINISM` lines ending in
`DETERMINISM identical=<n>/<total> verdict=PASS|FAIL`; with `--keep-repeat` the temp directory survives a mismatch.
Other flags: `--allow-fallback-font`, `--json`, `--help`.

### Determinism promise

- **L1 state equality** (seed, starter, biome/`#where`, motion state, chosen starter, settings state) and **L3
  structural metrics** (palette coverage, quantised clusters, luminance, outline share, actor presence) are the
  promised levels.
- Same-machine pixel identity is verified by `--repeat 2`, not assumed; committed `sha256` values are provenance
  hashes, not cross-machine equality. Font rasterisation and Chrome versions differ between machines.

### Visual check (`tools/visual-check.mjs`)

Pure Node built-ins (no `ws`, no Chrome, no data). Exports `crc32`, `decodePng`, `pngStats`, `dhash64`, `ahash32`,
`hammingHex`, `diffImages`, `paletteShare`, `parseCssColor`, `contrastRatio`, `auditContrast`, `main` (plus helpers
`sha256`, `lumaGrid`, `relativeLuminance`, `regionContrast`, `comparePng`, `actorShare`, `centreBox`,
`rubricChecks`, `verifyManifest`, `DEFAULT_PALETTE`).

- **Decoder**: PNG signature, chunk bounds and CRC32 validation, IHDR checks, 8-bit RGB (type 2) / RGBA (type 6)
  only, rejects palette/16-bit/interlaced with explicit messages; filters None/Sub/Up/Average/Paeth.
- **Stats**: bytes, sha256, dimensions, exact colours, 5-bit quantised colours, top colours, mean RGB/luma/
  saturation, luma entropy, dark share (luma < 64), dark-edge share, distinct inflated IDAT byte values.
- **Hashes**: `dhash64` (16 hex, primary similarity), `ahash32` (256 hex, diagnostic), `hammingHex`.
- **Diff**: changed share (any channel differs by > threshold, default 16), mean absolute channel delta, 3×3 zone
  attribution (or `--heat n`), dimension mismatch is a FAIL.
- **Palette**: proximity share (Euclidean RGB distance ≤ tolerance, default 24) and exact share against the
  declared palette.
- **Actor presence**: centre box (half width × half height) pixels outside the declared palette or matching HP-bar
  green (`#4fc46a`, loose green fallback only outside the palette) must reach the actor floor (default 0.005) on
  game-like after shots; a terrain-only frame against the declared palette fails. Note: the before set's old
  terrain colours are not in the V1 palette, so the probe is calibrated for the after set (R11 records before
  numbers but does not gate on them).
- **Comparability**: scene fields from both `meta.json` (seed, starter, frames, font state, virtualStepMs; per-shot
  width, height, dpr, mobile, frames, media flags) must match. `--require-diff` on an uncomparable pair fails unless
  `--allow-uncomparable`.
- **Contrast**: `parseCssColor`, WCAG 2.x luminance, `contrastRatio`, `auditContrast` over DOM samples collected by
  `shots.mjs`; `large` = ≥ 24 px or ≥ 18.66 px bold; missing/translucent background = SKIP.
- **Manifest** (`schema: "pokeio-screenshots/1"`): written with `--write-manifest`; carries protocol, palette,
  `sets.before` / `sets.after` (meta summary, shots with bytes/sha256/dims/hashes/metrics, contrast samples),
  per-pair comparisons, checks `R1`–`R14` (computed where feasible from PNG + meta, skipped with a note where the
  probe needs DOM/source data) and a summary.
- **Verify** (`--verify`): re-hashes every committed PNG against the manifest, re-checks sizes/dims, `meta.json`
  consistency when present, re-runs the contrast audit from recorded samples, recomputes pair metrics and prints
  `VERIFY sets=2 shots=18 ok=18 fail=0 verdict=PASS`; any mismatch exits 1.

Exit codes: 0 PASS, 1 FAIL (assertion), 2 ERROR (usage, unreadable input, decode/CRC error). Stable lines include
`VISUAL`, `ZONES`, `PALETTE`, `SCENE-COMPARABLE`, `ACTOR`, `CONTRAST`, `CHECK`, `VERIFY` and the final
`VISUAL-CHECK … verdict=…` summary; `--json` emits one JSON document.

### Rubric R1–R14

- R1 palette cohesion (coverage, exact share, clusters) — PNG probe.
- R2 one ink across outline sites — source/static scan (skipped in PNG-only manifest).
- R3 HUD border/radius/colour tokens — DOM probe (`ui-audit`).
- R4 sprite/prop outline share — PNG outline share in the declared ink.
- R5 actor shadow vector — source unit test + diagnostic window.
- R6 HUD shadow direction — DOM probe.
- R7 text contrast ≥ 4.5:1 — DOM contrast samples in `meta.json` (gates).
- R8 panel edge and bars ≥ 3:1 — DOM ring probe.
- R9 type chips have code/icon and ≥ 4.5:1 — token/DOM probe.
- R10 no clipping/overlap at 1280x800, 360x640, 844x390 — `tools/ui-audit.mjs`.
- R11 after beats before on same seeds — pair diff, palette coverage, outline share, contrast and actor presence.
- R12 reduced-motion parity — `motion.png` white-flash share ≤ 1.5% and ≤ `game.png` + 0.5 pp; DOM rect parity in
  `ui-audit`.
- R13 non-regression gates — `npm test`, `typecheck`, `lint:syntax`, `format:check`, `frame-budget --compare`,
  `--verify`.
- R14 capture hygiene — meta presence, required shots, errors 0, local HTTP failures 0, font loaded or labelled
  fallback, PNG sanity.

### Browser audits and headless HUD tests

- `node tools/ui-audit.mjs`: viewports 1280x800, 360x640, 844x390; menu and in-game rects, offscreen, pairwise
  overlap, touch targets ≥ 44 px gated on the 360x640 phone viewport only (at 844x390 landscape under-44 controls
  are recorded as `UI-AUDIT-WARN … kind=under44-u4-seam`, deferred to U4 per design §9; desktop gates `.up` ≥ 24 px),
  focus-visible ring, reduced-motion emulation, play band ≥ 30% of height in-game only (largest vertical gap free
  of persistent HUD rects inside any horizontal strip at least 30% of the viewport width, matching the phone clear
  column x 148..352 of design §8.3; the menu `play_band` is informational), font loaded (or labelled fallback).
  Prints `UI-AUDIT` lines ending in `verdict=PASS|FAIL`; exit 1 on FAIL, 2 on missing prerequisites.
- `node tools/contrast-audit.mjs`: computed-style text contrast for menu, HUD and settings at 1280x800 and 360x640,
  using `auditContrast` from `visual-check.mjs`. Prints `CONTRAST-AUDIT` lines ending in `verdict=PASS|FAIL`.
- `test/hud-headless.test.mjs`: 3 skip-guarded browser tests (HUD layout/play band, reduced motion + live controls,
  404 sprite fallback). Skips when `data/game.json` or Chrome is absent, and when `POKEIO_SKIP_HEADLESS=1`; runs
  locally once HUD/render integration lands.

### V1 results and manifest calibration (2026-12-18)

- Manifest: `docs/screenshots/v1/manifest.json` (`schema: pokeio-screenshots/1`), written by the command above
  from `v1/before` (base 1261963) and `v1/after`.
- Gating checks: `R7` (after-set contrast), `R10` (meta horizontal overflow; DOM geometry in `ui-audit`), `R11`
  (beat-before), `R12` (reduced-motion white-flash share), `R14` (capture hygiene). Each check carries
  `gating: true|false` and the manifest summary lists `gating`.
- Before-set contrast failures are recorded baseline evidence and never gate: `sets.before.contrast` = 224 pass /
  31 fail, `sets.after.contrast` = 254 pass / 0 fail; the `VISUAL-CHECK` summary counts are the after (gating) set
  (`contrast_pass=254 contrast_fail=0`), `summary.contrastBefore` keeps the before counts. (After set re-captured at
  iterations 8/9 after the Cries slider and body-size normalization; the before set remains at base `1261963`.)
- `R1` palette coverage and `R4` outline share are recorded non-gating (PNG centre-box probes cannot isolate
  terrain from third-party sprites, actor ink/shadow blends and anti-aliased labels). Thresholds were calibrated
  from the V1 after measurements: R1 `nearShare >= 0.70 && exactShare >= 0.45 && clusters <= 80` (latest after measured
  near 0.8139–0.8885, exact 0.5477–0.7232, clusters 18–43; before near ≤ 0.1608, exact ≤ 0.0001); R4 outlineShare
  in `[0.003, 0.15]` (latest after 0.0584–0.1295, before 0; the original 0.04 design floor predated outlined sprites
  and inked props filling dense scenes).
- Browser audits on the final tree: `node tools/ui-audit.mjs` → `verdict=PASS` (overlap 0, offscreen 0, phone
  under-44 0, focus/reduce/fonts PASS, min play band 30.3%; 9 landscape controls recorded as U4 under-44 warnings);
  `node tools/ui-audit.mjs --allow-fallback-font` → `verdict=PASS`; `node tools/contrast-audit.mjs` → 357 pairs,
  `fail=0`, min ratio 4.68; `node --test` → 438 pass / 0 fail / 0 skipped; `node tools/frame-budget.mjs --compare
.cache/v1/frame-before.json` → PASS at V1 landing (harness p95 3.1 ms, live work p95 9.5 ms, deltas -0.4 / +2.7 ms);
  a later G2 re-run under heavier machine load still passed absolute budgets (frame 6.2 ms, work 15.3 ms < 16 ms) while
  the compare delta failed, with clean-master control at 18.1 ms work p95 under the same load.
- Scenes are comparable when the meta scene fields match by value (`seed`, `starter`, `frames` map `{start,game}`,
  `font.loaded`, `font.fallback`, `virtualStepMs`; per-shot `width`, `height`, `dpr`, `mobile`, `frames`, `seed`,
  `starter`, `where`, `media.reducedMotion`, `media.pointerCoarse`).
- Observed lines: `VISUAL-CHECK pairs=9 pass=9 fail=0 contrast_pass=254 contrast_fail=0 contrast_skip=0
checks_pass=6 checks_fail=0 verdict=PASS`; `VERIFY sets=2 shots=18 ok=18 fail=0 verdict=PASS`.
  After `--verify` re-hashes all 18 PNGs, cross-checks `meta.json`, re-runs contrast from stored samples and
  recomputes pair diff/palette/actor metrics; before-set contrast failures are a recorded warning there too.

## History (kept)

Baseline captures for the M5.4 interface-craft pass, plus a re-shot set taken after the first-frame HUD crash was
fixed. The old tool wrote only four shots (`start.png`, `game.png`, `game-360.png`, `mobile-landscape.png`) and
checked signature, IHDR dimensions, ≥ 20 KB and > 8 distinct IDAT bytes only; errors were printed, not fatal. The
before and after sets used different random seeds/biomes/starters, so they do **not** compare pixel for pixel; they
are kept as history only and are not the V1 evidence.

| File                          | Viewport | dpr | Bytes   | What it is for                                                                  |
| ----------------------------- | -------- | --- | ------- | ------------------------------------------------------------------------------- |
| `before/start.png`            | 1280x800 | 1   | 437,359 | Start screen: logo, menu panel, partner picker, mode buttons.                   |
| `before/game.png`             | 1280x800 | 1   | 67,950  | Offline free-for-all: world, sprites, HUD, quests, minimap (first-frame crash). |
| `before/game-360.png`         | 360x640  | 1   | 99,721  | Same run at phone portrait width.                                               |
| `before/mobile-landscape.png` | 844x390  | 1   | 45,113  | Same run at phone landscape.                                                    |
| `after/start.png`             | 1280x800 | 1   | 391,765 | Start screen after the crash fix.                                               |
| `after/game.png`              | 1280x800 | 1   | 63,067  | Offline free-for-all after the crash fix (no actor at centre; see V1 protocol). |
| `after/game-360.png`          | 360x640  | 1   | 95,824  | Same run at phone portrait width.                                               |
| `after/mobile-landscape.png`  | 844x390  | 1   | 41,258  | Same run at phone landscape.                                                    |

The before set was captured on `b7fbf9c` plus uncommitted work in `public/`. Every in-game before shot shows the
first-frame defect: `hud()` wrote `$('#dodgeBtn').lastChild.style.height` against a whitespace text node, throwing
`TypeError: Cannot set properties of undefined (setting 'height')`, so `requestAnimationFrame(loop)` never
rescheduled and `window.__pokeio.frames` stayed at 1. The after set follows the fix (`#dodgeCd` is a dedicated
element, move cooldown bars select `.cd`, HUD lookups guard missing nodes, `test/playloop.test.mjs` checks the
offline loop advances past 30 frames).
