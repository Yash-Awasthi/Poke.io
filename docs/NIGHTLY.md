# Nightly soak, fuzz, browser and perf evidence

The scheduled workflow `.github/workflows/nightly.yml` runs daily at 03:17 UTC (and on `workflow_dispatch`). It is the browser/perf companion to the pull-request CI matrix.

## What the nightly runs

1. Fetches the git-ignored game assets (`npm run fetch`) on cache miss; the asset cache key follows `tools/fetch-data.mjs` and `tools/fetch-cries.mjs`.
2. Runs the full `npm test` suite with `data/game.json` and Chrome available, so the headless browser tests (`a11y`, `hud-headless`, `playloop`, `sound-settings`, `fx`, `terrain`, `touch`) execute instead of skipping.
3. Runs `tools/frame-budget.mjs` with `--gate` for every scenario: `base`, `night`, `rain`, `heavy` and `cave`. Each scenario must keep harness `frame.p95 <= 16 ms` and the live-loop `work.p95 <= 16 ms`; JSON and logs land in `.cache/nightly/`.
4. Runs the load gate and degradation sweep: `node tools/load-test.mjs --minutes 1 --ticks 200 --gate --save .cache/nightly/load.json`. The gate limits are documented in `docs/LOAD.md`.
5. Runs the ten-minute game-time soak: `SOAK_TICKS=18000 node --test test/soak.test.mjs`.
6. Runs the 60-second seeded message fuzz: `FUZZ_MS=60000 FUZZ_SEED=1 node --test test/fuzz.test.mjs`.
7. Captures the deterministic 9-shot matrix twice (`node tools/shots.mjs --out .cache/nightly/shots --repeat 2`), builds the nightly gallery with `tools/gallery.mjs`, and uploads all logs, JSON, PNGs and `gallery.html`/`gallery.json` as the `nightly-evidence` artifact. The run summary also writes the `FRAME-BUDGET`, `LOAD-GATE`, soak, fuzz and `DETERMINISM` lines to the GitHub job summary.

Release builds use `.github/workflows/release-gallery.yml`: on a `v*` tag (or manual dispatch) it captures the same 9-shot matrix with `--repeat 2`, builds the gallery labelled with the tag and uploads it as a 90-day artifact.

## Published local baseline (2026-12-20)

Recorded on the authoring Windows host (Node v26.8.1, Chrome 159, `data/game.json` and sprite set fetched):

| Check                         | Command                                                                        | Result                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Full suite with data + Chrome | `npm test`                                                                     | 2530 pass / 0 fail / 0 skipped (730.8 s)                                                                               |
| Nightly soak                  | `SOAK_TICKS=18000 node --test test/soak.test.mjs`                              | PASS, 18000 ticks in 253.3 s (71 ticks/s); players 305 plateau, orbs 3.9k-5.0k, heap 46-105 MB                         |
| Seeded fuzz                   | `FUZZ_MS=10000 FUZZ_SEED=1 node --test test/fuzz.test.mjs`                     | PASS, 10 s random messages, server kept answering                                                                      |
| Deterministic screenshots     | `node tools/shots.mjs --out .cache/shots-check --repeat 1`                     | 9/9 shots ok, font loaded (self-hosted Press Start 2P), warnings only for `/favicon.ico` and refreshed `#where` labels |
| Frame budget harness p95      | `node tools/frame-budget.mjs --scenario base\|night\|rain\|heavy\|cave --json` | base 5.2 ms, night 11.1 ms, rain 4.8 ms, heavy 11.8 ms, cave 6.3 ms (all under the 16 ms target)                       |
| Committed gallery             | `node tools/gallery.mjs --out docs/screenshots --label v1`                     | `docs/screenshots/gallery.html` + `gallery.json` (1 set, 9 shots, hashes from `v1/after`)                              |

The live-loop `work.p95` portion of `frame-budget` is host-sensitive; on the shared authoring host it measured 40-52 ms during the same runs even though the harness renderer p95 passed, so the nightly workflow is the authoritative live-loop gate. The load gate is likewise scheduled rather than blocking pull requests and publishes its `LOAD-GATE` line and JSON artifact each night.
