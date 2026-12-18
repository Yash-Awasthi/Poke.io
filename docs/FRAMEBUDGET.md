# Frame budget

`tools/frame-budget.mjs` answers one question: on this machine, in this browser, does one frame with 30 entities in view, their sprites, a stream of attack effects and the world HUD fit in 16 ms?

It boots the real static server, opens the real page in headless Chrome, and then measures two things:

1. The shipped `Renderer` from `public/js/render.js` driven on a harness loop on the real `#game` canvas, against the real `World` from `shared/sim.js` and the real `data/game.json` and `public/sprites` (the 30-entity scene below).
2. The shipped offline game itself: clicks `#offlineBtn`, waits for `window.__pokeio.playableMs` and live frames, then samples 180 `requestAnimationFrame` intervals while `loop()` updates the simulation, renderer and DOM HUD together.

## Run

```
node tools/frame-budget.mjs          # printed summary
node tools/frame-budget.mjs --json   # same numbers as JSON
```

The last summary lines are stable enough to quote:

```
FRAME-BUDGET entities=<n> p50_ms=<x> p95_ms=<y> max_ms=<z> target_ms=16 verdict=<PASS|FAIL> margin_ms=<m> sprites=<s> frames=<f>
LIVE-LOOP p50_ms=<x> p95_ms=<y> max_ms=<z> frames=<n> offline_frames=<f>
```

`p50_ms`, `p95_ms` and `max_ms` on `FRAME-BUDGET` are per-frame main-thread CPU for the renderer's per-frame work (`addFx` stream plus `Renderer.draw`), not the rAF interval. `LIVE-LOOP` is the wall-clock interval between successive `requestAnimationFrame` callbacks in the live offline game, including the DOM HUD, simulation and renderer, so it includes the browser's frame pacing.

## Scene

- 30 players: the player at the centre of the viewport and 29 bots on a 6x5 grid around it, with a small walk cycle so the sprite bob, dust and feet interpolation run. All 30 are inside the visible rectangle, and the tool refuses to print a verdict if the scene does not cover all 30.
- 24 orbs inside the same viewport.
- Two attack effects per frame (120 per second), cycling the kinds the server really sends: melee, beam, aoe, quake, self, boom, dmg, ko, catch, pop, roll, splash, rustle, lvl, evo. Each goes through `renderer.addFx(...)` with the same fields `shared/world/combat.js` sends, so particle bursts, hurt flashes, attack animations and shake all fire.
- Sprites: the tool waits for every unique sprite (front, back, shiny, plus the party tail forms) to load before timing, and reports how many are cached and loaded. The 147 count is that preloaded set, not 147 entities.
- The world map, towns, biome tiles, day/night sky and minimap are the real ones from the seeded `World`.
- Live loop: the real start screen, `#offlineBtn` click, the real offline game with bots, the real `loop()` in `public/js/main.js` and the real DOM `#hud` (including the move and dodge cooldown bars), including the main-thread duration of each `loop()` frame timed inside the page (`__pokeio.frameMs`).

## Result

Measured on this machine, 2026-12-18, headless Chrome for Testing, 1280x800 CSS px at dpr 1, 360 timed harness frames and 180 live-loop intervals:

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

```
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

The first-frame crash documented in the earlier revision (`$('#dodgeBtn').lastChild.style.height` hitting a whitespace text node) is fixed: the dodge button now carries a dedicated `#dodgeCd` element, move cooldown bars use `b.querySelector('.cd')`, and HUD lookups guard missing nodes. `test/playloop.test.mjs` starts the offline game headlessly and asserts `window.__pokeio.frames > 30` with no page errors and `#dodgeCd` updated; the live page row above shows 194 frames with the HUD visible.

## Method details

- Harness frames: 24 warm-up frames (sprite crop boxes, image decode, camera settle), then 360 timed frames, one per `requestAnimationFrame`.
- Percentiles use linear interpolation between the two closest samples, `p = (n - 1) * q`.
- The start screen's attract loop is stopped before the harness measurement (its next `requestAnimationFrame` call is stubbed once).
- The camera is the real one: it lerps to the player on the first frames and then stays put.
- The scene is deterministic (fixed world seed, fixed entity grid, cyclic effect kinds), so reruns compare like with like. Absolute numbers still depend on the machine and on Chrome's scheduling; quote the p95, not the fastest frame.
- Live loop: fresh page load, `#offlineBtn` click, waits for playable and at least 10 frames, then timestamps 181 rAF callbacks (180 intervals).
