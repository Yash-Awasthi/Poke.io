# Frame budget

`tools/frame-budget.mjs` answers one question: on this machine, in this browser, does one frame with 30 entities in view, their sprites, a stream of attack effects and the world HUD fit in 16 ms?

It boots the real static server, opens the real page in headless Chrome, and then measures two things:

1. The shipped `Renderer` from `public/js/render.js` driven on a harness loop on the real `#game` canvas, against the real `World` from `shared/sim.js` and the real `data/game.json` and `public/sprites` (the 30-entity scene below).
2. The shipped offline game itself: clicks `#offlineBtn`, waits for `window.__pokeio.playableMs` and live frames, then samples 180 `requestAnimationFrame` intervals while `loop()` updates the simulation, renderer and DOM HUD together.

## Run

```text
node tools/frame-budget.mjs          # printed summary
node tools/frame-budget.mjs --json   # same numbers as JSON
node tools/frame-budget.mjs --help   # usage
```

Baseline and after commands for the V1 art pass:

```text
# pre-V1 baseline (R0), already captured in .cache/v1/frame-before.json
node tools/frame-budget.mjs --json --save .cache/v1/frame-before.json
# R4 after V1 edits, run alone (no other Chrome)
node tools/frame-budget.mjs --json --compare .cache/v1/frame-before.json --save .cache/v1/frame-after.json
```

Flags:

- `--json`: print the JSON result object only on stdout.
- `--plain`: request plain (unstyled) sprites: sets `renderer.opts.spriteStyle = 'plain'` (and `renderer.spriteStyle = 'plain'` when that property exists). No-op on renderers that do not expose `spriteStyle`; recorded in `config.plain`.
- `--scenario <base|night|rain|heavy|cave>`: default `base`. Non-base mutates the harness snapshot: `night` sets `day = 0.15`; `rain` sets `day = 0.9` and all region skies to `'rain'`; `heavy` applies night plus rain plus the Cave biome vignette; `cave` sets the Cave biome vignette in daylight (orb clear discs). Recorded in `config.scenario`; `base` is the comparable default. Every scenario is gated on the same 16 ms frame p95. Unknown scenario exits 2.
- `--save <file>`: write the same JSON result object (UTF-8, 2-space indent, trailing newline) to `<file>`, with or without `--json`. Relative paths resolve from the repo cwd; parent directories are created.
- `--compare <file>`: read a saved baseline JSON before launching the browser (UTF-8 or UTF-16 with BOM; `.cache/v1/frame-before.json` is UTF-16LE with BOM). Unreadable or invalid baseline prints to stderr and exits 2. Adds the `compare` object to the JSON, gates the exit code on it, and in text mode prints a `PERF-COMPARE` line after `excludes`.
- `--gate`: explicit gate flag, recorded in `config.gate`. Exit-code gating applies to every normal run whether or not this flag is passed.
- `--self-test`: no browser or server; runs pure self-checks and prints `SELF-TEST pass=<n> fail=<n> verdict=<PASS|FAIL>`, exit 0 on PASS and 1 on FAIL.
- `--help`: print usage, exit 0.

A default run keeps the same method (1280x800 at dpr 1, 30 entities, 24 orbs, 360 timed harness frames after 24 warm-up frames, 180 live rAF intervals and 181 `loop()` work samples) and prints the same header lines, then `draw`, `frame`, `ingest`, `rAF`, `rAF idle`, `sprites`, `offline`, `live`, `work`, a blank line, `FRAME-BUDGET ...`, `LIVE-LOOP ...` and `excludes ...`. With `--compare` it adds `PERF-COMPARE ...` after `excludes`.

Exit codes:

- 0: only when the `FRAME-BUDGET` verdict is PASS (`frame.p95 <= 16`), live `work.p95 <= 16`, the offline loop started with no loop error, and, with `--compare`, the compare verdict is PASS.
- 1: any of those checks fails (the JSON is still printed with `exitCode: 1`). A scene-coverage guard failure or unexpected exception prints to stderr and exits 1.
- 2: usage error, unknown flag, bad `--scenario`, or unreadable/invalid `--compare` baseline.

The last summary lines are stable enough to quote:

```text
FRAME-BUDGET entities=<n> p50_ms=<x> p95_ms=<y> max_ms=<z> target_ms=16 verdict=<PASS|FAIL> margin_ms=<m> sprites=<s> frames=<f>
LIVE-LOOP p50_ms=<x> p95_ms=<y> max_ms=<z> work_p50_ms=<x> work_p95_ms=<y> work_max_ms=<z> frames=<n> offline_frames=<f>
PERF-COMPARE baseline=<path> frame_p95_ms=<cur> base_frame_p95_ms=<base> frame_delta_ms=<delta> frame_delta_limit_ms=4 work_p95_ms=<cur> base_work_p95_ms=<base> work_delta_ms=<delta> work_delta_limit_ms=5 frame_limit_ms=16 work_limit_ms=16 verdict=<PASS|FAIL>
```

`p50_ms`, `p95_ms` and `max_ms` on `FRAME-BUDGET` are per-frame main-thread CPU for the renderer's per-frame work (`addFx` stream plus `Renderer.draw`), not the rAF interval. `LIVE-LOOP` is the wall-clock interval between successive `requestAnimationFrame` callbacks in the live offline game, including the DOM HUD, simulation and renderer, so it includes the browser's frame pacing; its `work_p50_ms`, `work_p95_ms` and `work_max_ms` fields are the main-thread duration of `loop()` (simulation, renderer and DOM HUD) over the 181 samples. When the renderer exposes `prepStats()`, an optional line is printed right after the `sprites ...` line and before `offline`: `SPRITES prepared=<n> variants=<n> bytes=<n> hits=<n> builds=<n> max_variants=<n> max_bytes=<n>`; it is absent on renderers without that hook. The `PERF-COMPARE` line is printed in text mode only when `--compare` is passed.

## JSON output

`--json` prints one JSON result object on stdout. The existing keys keep their order: `frames, entities, orbs, sprites, parts, draw, frame, ingest, raf, idle, offline, live, work, verdict, marginMs`. The tool appends:

| key            | contents                                                                                                                                                                         |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tool`         | `name` (`frame-budget`) and `version` (`2`)                                                                                                                                      |
| `env`          | `node`, `platform`, `arch`, `cpus`, `totalmemMB`, `date`                                                                                                                         |
| `config`       | `view`, `frames`, `entities`, `warmup`, `targetMs`, `plain`, `scenario`, `gate`, `compare`, `save`, `json`                                                                       |
| `runs`         | one summary object per run: `frames`, `entities`, `orbs`, `sprites`, `parts`, `draw`, `frame`, `ingest`, `raf`, `idle`, `live`, `work`, `offline` summary, `verdict`, `marginMs` |
| `timings`      | `startedAt`, `finishedAt`, `durationMs`, `serverStartMs`, `liveMs`, `harnessMs`                                                                                                  |
| `prepStats`    | result of `renderer.prepStats()` if the renderer exposes it, else `null`; expected shape `{ prepared, variants, bytes, hits, builds, maxVariants, maxBytes }`                    |
| `terrainStats` | result of `renderer.stats()` if the renderer exposes it, else `null`                                                                                                             |
| `compare`      | `null` unless `--compare` is passed                                                                                                                                              |
| `exitCode`     | 0 on PASS, 1 when a gate check fails (the JSON is still printed)                                                                                                                 |

`--save <file>` writes the same JSON result object (UTF-8, 2-space indent, trailing newline), whether or not `--json` is passed. Relative paths resolve from the repo cwd and parent directories are created.

With `--compare`, `compare` has this shape:

```text
{
  baseline: <path>,
  base: { frameP95, workP95 },
  current: { frameP95, workP95 },
  delta: { frameP95, workP95 },
  limits: { frameP95: 16, frameP95Delta: 4, workP95: 16, workP95Delta: 5 },
  checks: { frameP95, frameP95Delta, workP95, workP95Delta },
  verdict: <PASS|FAIL>
}
```

Compare and pass rules:

- Harness: `delta.frameP95` must be ≤ +4.0 ms (`limits.frameP95Delta`) and current `frame.p95` must be ≤ 16 ms (`limits.frameP95`).
- Live: `delta.workP95` must be ≤ +5.0 ms (`limits.workP95Delta`) and current `work.p95` must be ≤ 16 ms (`limits.workP95`).
- `checks` holds one boolean per rule; `compare.verdict` is PASS only when all four checks pass. With `--compare`, overall exit 0 also requires the compare verdict to be PASS.
- The baseline is read as UTF-8 or UTF-16 with BOM before the browser launches; an unreadable or invalid baseline prints to stderr and exits 2.
- Text mode prints the same comparison on one `PERF-COMPARE` line after `excludes`.

## Scene

- 30 players: the player at the centre of the viewport and 29 bots on a 6x5 grid around it, with a small walk cycle so the sprite bob, dust and feet interpolation run. All 30 are inside the visible rectangle, and the tool refuses to print a verdict if the scene does not cover all 30.
- 24 orbs inside the same viewport.
- Two attack effects per frame (120 per second), cycling the kinds the server really sends: melee, beam, aoe, quake, self, boom, dmg, ko, catch, pop, roll, splash, rustle, lvl, evo. Each goes through `renderer.addFx(...)` with the same fields `shared/world/combat.js` sends, so particle bursts, hurt flashes, attack animations and shake all fire.
- Sprites: the tool waits for every unique sprite (front, back, shiny, plus the party tail forms) to load before timing, and reports how many are cached and loaded. The 147 count is that preloaded set, not 147 entities.
- The world map, towns, biome tiles, day/night sky and minimap are the real ones from the seeded `World`.
- Live loop: the real start screen, `#offlineBtn` click, the real offline game with bots, the real `loop()` in `public/js/main.js` and the real DOM `#hud` (including the move and dodge cooldown bars), including the main-thread duration of each `loop()` frame timed inside the page (`__pokeio.frameMs`).

## Pre-V1 baseline (R0, 2026-12-18)

Captured by the director on clean base commit `1261963` on 2026-12-18, before any V1 edits, with:

```text
node tools/frame-budget.mjs --json --save .cache/v1/frame-before.json
```

The file is `.cache/v1/frame-before.json`. It is UTF-16LE with a BOM (`FF FE`, the PowerShell redirection default on this machine); `--compare` reads both UTF-8 and UTF-16 with BOM, so the file is used as-is without conversion.

Scene and verdict:

| field      | value                   |
| ---------- | ----------------------- |
| `frames`   | 360                     |
| `entities` | 30 total / 30 visible   |
| `orbs`     | 24                      |
| `sprites`  | 147 cached / 147 loaded |
| `parts`    | 1389                    |
| `verdict`  | PASS                    |
| `marginMs` | 12.5                    |

Timings in ms:

| what                               | n   | p50  | p95   | max  |
| ---------------------------------- | --- | ---- | ----- | ---- |
| `draw` (`Renderer.draw` only)      | 360 | 3    | 3.5   | 14.1 |
| `frame` (`addFx` stream + `draw`)  | 360 | 3.1  | 3.5   | 14.2 |
| `ingest` (one `addFx` call)        | 360 | 0    | 0.1   | 0.2  |
| `raf` (harness rAF interval)       | 359 | 16.7 | 16.8  | 33.3 |
| `idle` (harness nothing drawn)     | 60  | 16.7 | 16.8  | 16.8 |
| `live` (offline game rAF interval) | 180 | 16.7 | 16.71 | 50   |
| `work` (live `loop()` incl. HUD)   | 181 | 2.8  | 6.8   | 53.8 |

Offline page: `started` true, `frames` 191, `playableMs` 438, `sprites` 40, `hudVisible` true, `error` null.

This file is the reference for `--compare` deltas: harness `frame.p95` delta ≤ +4.0 ms and `frame.p95` ≤ 16 ms; live `work.p95` delta ≤ +5.0 ms and `work.p95` ≤ 16 ms. The `## Result` section below is an earlier single-run measurement (3.8 ms p95 / work 5.5 ms) kept as historical context; this pre-V1 baseline is the fresh reference for V1 comparisons.

## V1 after (R4, measured 2026-12-18)

Measured after all V1 edits landed, run alone on the repo tree with no other Chrome running:

```text
node tools/frame-budget.mjs --json --compare .cache/v1/frame-before.json --save .cache/v1/frame-after.json
```

Exit 0, `verdict PASS`; the JSON is saved at `.cache/v1/frame-after.json`.

| what                                | p50     | p95     | max     |
| ----------------------------------- | ------- | ------- | ------- |
| harness `draw`                      | 2.1 ms  | 3 ms    | 4.4 ms  |
| harness `frame` (`addFx` + `draw`)  | 2.1 ms  | 3.1 ms  | 4.5 ms  |
| harness `ingest` (one `addFx` call) | 0 ms    | 0.1 ms  | 0.2 ms  |
| live `work` (loop + HUD)            | 2.5 ms  | 9.5 ms  | 43.6 ms |
| live rAF interval (`live`)          | 16.7 ms | 16.8 ms | 33.4 ms |

| what                           | JSON field                                                                                                                             | value                                                                                         |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `prepStats`                    | `prepStats` (`prepared`, `variants`, `bytes`, `hits`, `builds`, `maxVariants`, `maxBytes`; `null` if the renderer lacks `prepStats()`) | `prepared=29 variants=30 bytes=623392 hits=11280 builds=30 maxVariants=256 maxBytes=25165824` |
| `terrainStats`                 | `terrainStats` (result of `renderer.stats()`; `null` if the renderer lacks `stats()`)                                                  | `null` (renderer exposes `stats` as a plain object; `prepStats` is populated)                 |
| `PERF-COMPARE` verdict         | `compare.verdict` and `exitCode`                                                                                                       | `PASS`, `exitCode 0`                                                                          |
| `PERF-COMPARE` harness delta   | `compare.delta.frameP95` (limit ≤ +4.0 ms; current `frame.p95` ≤ 16 ms)                                                                | `-0.4 ms` (base 3.5 ms → after 3.1 ms)                                                        |
| `PERF-COMPARE` live work delta | `compare.delta.workP95` (limit ≤ +5.0 ms; current `work.p95` ≤ 16 ms)                                                                  | `+2.7 ms` (base 6.8 ms → after 9.5 ms; ≤ 10 ms preferred target)                              |

Offline page: `started` true, `frames` 192, `playableMs` 419, `sprites` 39, `hudVisible` true, `error` null; 181 live `loop()` samples. Harness: 30/30 entities, 24 orbs, 147/147 sprites, 345 particles at the last frame. The stable summary lines are:

```text
FRAME-BUDGET entities=30 p50_ms=2.1 p95_ms=3.1 max_ms=4.5 target_ms=16 verdict=PASS margin_ms=12.9 sprites=147 frames=360
PERF-COMPARE baseline=.cache/v1/frame-before.json frame_p95_ms=3.1 base_frame_p95_ms=3.5 frame_delta_ms=-0.4 frame_delta_limit_ms=4 work_p95_ms=9.5 base_work_p95_ms=6.8 work_delta_ms=2.7 work_delta_limit_ms=5 frame_limit_ms=16 work_limit_ms=16 verdict=PASS
```

The V1 art pass adds no full-canvas pass and keeps harness p95 at 3.1 ms (was 3.5 ms baseline); live loop work p95 rises by 2.7 ms to 9.5 ms (still under the 10 ms preferred target and 16 ms hard budget) with the new 8/16 px HUD and 44 px phone targets. Sprite preprocessing stays small (29 prepared sprites, 30 variants, 0.62 MiB, 30 builds, 11,280 cache hits, zero rebuilds on redraw). Pre-existing limits unchanged: night overlay and minimap refresh are not measured by this daytime harness; `terrainStats` stays `null` until the tool learns to read the plain-object `renderer.stats`.

## Result

Earlier single-run measurement, kept as historical context; the pre-V1 baseline above is the fresh reference for V1 comparisons. Measured on this machine, 2026-12-18, headless Chrome for Testing, 1280x800 CSS px at dpr 1, 360 timed harness frames and 180 live-loop intervals:

| what                                       | p50     | p95      | max     |
| ------------------------------------------ | ------- | -------- | ------- |
| `Renderer.draw` only (harness)             | 2.9 ms  | 3.8 ms   | 6.2 ms  |
| `addFx` stream + `draw` (harness)          | 3 ms    | 3.8 ms   | 6.3 ms  |
| one `addFx` call                           | 0 ms    | 0.1 ms   | -       |
| rAF interval, harness frame drawn          | 16.7 ms | 33.4 ms  | 33.5 ms |
| rAF interval, harness nothing drawn        | 16.7 ms | 16.7 ms  | -       |
| live `loop()` work incl. HUD (main thread) | 2.6 ms  | 5.5 ms   | 40.5 ms |
| live offline game rAF interval             | 16.7 ms | 16.71 ms | 33.4 ms |

Harness scene: 30/30 players inside the viewport, 24 orbs inside the viewport, 147 distinct sprites cached and loaded, 1108 particles live at the last frame.
Live page: offline game started, 191 frames drawn, playable in 448 ms, HUD visible, no loop error; 181 sampled `loop()` frames. The fixed 30-entity harness describes draw/fx CPU only; the live-loop rows cover the real page loop and DOM HUD but with the offline game's own entity count and without `addFx` injection.

Stable summary lines from that run:

```text
FRAME-BUDGET entities=30 p50_ms=3 p95_ms=3.8 max_ms=6.3 target_ms=16 verdict=PASS margin_ms=12.2 sprites=147 frames=360
LIVE-LOOP p50_ms=16.7 p95_ms=16.71 max_ms=33.4 work_p50_ms=2.6 work_p95_ms=5.5 work_max_ms=40.5 frames=180 offline_frames=191
```

Verdict: the renderer's per-frame main-thread work at p95 is 3.8 ms (12.2 ms under the 16 ms target), and the live `loop()` with the DOM HUD, simulation and renderer costs p50 2.6 ms, p95 5.5 ms per frame (one 40.5 ms outlier in the sample, likely GC or the once-per-second profile save). The live offline game holds the 60 Hz cadence (rAF p50 16.7 ms, p95 16.71 ms, one dropped-frame interval at 33.4 ms). Percentiles move a little between runs.

## What the number includes and excludes

Harness (`FRAME-BUDGET`, `draw` and `frame`) includes: the per-frame JavaScript of `Renderer.draw` plus the `addFx` work for the effect stream, on the main thread, with the real canvas 2D context, real tile map, real sprite blits, particle system, attack animations and minimap draw. It excludes:

- **The DOM HUD and simulation tick** in the 30-entity harness; those are exercised by the live-page row instead.
- **Chrome raster, compositing and display scanout.** Headless Chrome with `--disable-gpu` records canvas commands on the main thread; the actual pixel work happens off the timed section.
- **The network.** All data, sprites and modules come from a local server and are already loaded before timing.
- **Timer resolution.** `performance.now()` in a non-isolated page is clamped to 0.1 ms, so small percentiles carry that granularity.

Live-loop (`LIVE-LOOP`, `work`) includes: the shipped `loop()` frame (input read, offline world snapshot, renderer, DOM HUD writes) and its main-thread duration (`work`), plus the browser's frame pacing (`LIVE-LOOP`); excludes network and server latency because offline mode is local. Headless `--disable-gpu` pacing is still software-composited, so the single 40.5 ms `work` outlier and 33.4 ms rAF interval describe this harness browser rather than a guaranteed GPU-backed result.

## HUD note

The first-frame crash documented in the earlier revision (`$('#dodgeBtn').lastChild.style.height` hitting a whitespace text node) is fixed: the dodge button now carries a dedicated `#dodgeCd` element, move cooldown bars use `b.querySelector('.cd')`, and HUD lookups guard missing nodes. `test/playloop.test.mjs` starts the offline game headlessly and asserts `window.__pokeio.frames > 30` with no page errors and `#dodgeCd` updated; the live page row above shows 191 frames with the HUD visible.

## Method details

- Harness frames: 24 warm-up frames (sprite crop boxes, image decode, camera settle), then 360 timed frames, one per `requestAnimationFrame`.
- Percentiles use linear interpolation between the two closest samples, `p = (n - 1) * q`.
- The start screen's attract loop is stopped before the harness measurement (its next `requestAnimationFrame` call is stubbed once).
- The camera is the real one: it lerps to the player on the first frames and then stays put.
- The scene is deterministic (fixed world seed, fixed entity grid, cyclic effect kinds), so reruns compare like with like. Absolute numbers still depend on the machine and on Chrome's scheduling; quote the p95, not the fastest frame.
- Live loop: fresh page load, `#offlineBtn` click, waits for playable and at least 10 frames, then timestamps 181 rAF callbacks (180 intervals).
- The V1 data additions do not change the default measurement: 1280x800 at dpr 1, 30 entities, 24 orbs, 24 warm-up frames plus 360 timed harness frames, 180 live rAF intervals and 181 `loop()` work samples, same fixed world seed, entity grid and cyclic effect kinds. `--json`, `--save`, `--self-test` and `--help` do not alter the measurement; `--compare` reads its baseline before launching the browser. `--plain` and `--scenario` do change what is drawn or the snapshot, so their runs are not comparable to the default baseline unless both sides use the same flags.
- Baseline decoding: `--compare` reads a saved baseline as UTF-8 or as UTF-16 with a BOM. `.cache/v1/frame-before.json` is UTF-16LE with a BOM (`FF FE`, from PowerShell redirection) and is decoded as-is; unreadable or invalid baseline input prints to stderr and exits 2 before the browser starts.
- Optional renderer hooks: `prepStats()` and `stats()` are read only when the renderer exposes them. The pre-V1 renderer exposes neither, so `prepStats` and `terrainStats` are `null` in the JSON and the `SPRITES` line is omitted. When `prepStats()` exists, the tool prints `SPRITES prepared=<n> variants=<n> bytes=<n> hits=<n> builds=<n> max_variants=<n> max_bytes=<n>` right after the `sprites ...` line and stores the result under `prepStats` (expected shape `{ prepared, variants, bytes, hits, builds, maxVariants, maxBytes }`).
- `--plain`: sets `renderer.opts.spriteStyle = 'plain'` and, when that property exists, `renderer.spriteStyle = 'plain'` on the page renderer. On a renderer without `spriteStyle` it is a harmless no-op and is still recorded in `config.plain`.
- `--scenario`: default `base` leaves the harness snapshot unchanged. Non-base snapshots (`night`: `day = 0.15`; `rain`: `day = 0.9` and all region skies `'rain'`; `heavy`: night plus rain plus Cave vignette; `cave`: Cave vignette in daylight) are recorded in `config.scenario`, are not the comparable default, and unknown values exit 2. Every scenario uses the same gate.
- `--gate`: explicit gate flag recorded in `config.gate`; exit-code gating applies to every normal run regardless of the flag.
- `--save <file>`: writes the same JSON result object as `--json` (UTF-8, 2-space indent, trailing newline), independent of `--json`; relative paths resolve from the repo cwd and parent directories are created.
- `--self-test`: runs pure self-checks without a browser or server and prints `SELF-TEST pass=<n> fail=<n> verdict=<PASS|FAIL>`, exiting 0 on PASS and 1 on FAIL. `--help` prints usage and exits 0.

## Night, cave and heavy-scenario pass (2026-12-20)

`--scenario` now covers `base | night | rain | heavy | cave`; `heavy` combines night tint, rain and the Cave biome vignette, and `cave` isolates the Cave vignette in daylight. Every scenario runs the same 16 ms harness gate.

Renderer changes measured by this pass:

- Night tint and Cave/Haunted vignette are composed on half-resolution offscreen canvases and upscaled once, with one cached radial light sprite reused for player, town, projectile and pickup light pools (no per-light gradients).
- Visible pickup orbs add light pools to the night canvas and punch clear discs through the Cave/Haunted vignette so orbs stay readable in dark modes.
- `refreshLocalMini` now computes 24-row slices per frame instead of one synchronous 14400-tile refresh every 700 ms, removing the cold minimap hitch.
- `renderer.imgs` is an LRU capped at 512 decoded images (oldest entry and its box entry evicted; active lookups refresh recency).

Measured harness `frame.p95` on the authoring host (1280x800 dpr 1, 30 entities, 24 orbs, 360 timed frames):

| Scenario                    | frame p95 | Result |
| --------------------------- | --------: | ------ |
| base                        |    5.2 ms | PASS   |
| night                       |   11.1 ms | PASS   |
| rain                        |    4.8 ms | PASS   |
| heavy (night + rain + cave) |   11.8 ms | PASS   |
| cave                        |    6.3 ms | PASS   |

The live-loop `work.p95` check is host-sensitive; see `docs/NIGHTLY.md` for the scheduled gate and baseline notes.
