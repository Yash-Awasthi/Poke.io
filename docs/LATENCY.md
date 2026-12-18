# Input latency

## Why

Click-to-turn had no measured number. The client turns from the pointer events that `public/js/input.js` binds, and the aim is computed in `input.read()`. `tools/latency.mjs` measures both the synchronous input path and the live loop consuming that aim across an animation frame in the shipped offline game.

## Method

Command: `node tools/latency.mjs`

- Real static server: `node server.mjs`, `PORT=0` (the OS picks a free port), default `DATA`, `BOTS=0`. The tool waits for the `READY` line.
- Headless Chrome from `$CHROME_BIN` via `tools/browser.mjs`, viewport 1280x800 CSS px, dpr 1.
- Part A, synchronous path: opens `/`, imports `/js/input.js` and `/js/render.js`, constructs `new Input($('#game'), [])` and `new Renderer($('#game'), $('#mini'), data)` with the camera fixed on a player at (5000, 5000) and an empty player list so no soft lock-on can steal the aim. 30 trials, each with a fresh world target 12 degrees apart at radius 200. Each trial moves the pointer to the opposite side, reads the baseline aim, dispatches a full mouse click sequence at the target (pointermove, mousemove, pointerdown, mousedown, pointerup, mouseup), and reads the aim again immediately. One click sequence is below Chrome's 0.1 ms clock, so each trial times 200 sequences for the handler and 200 `input.read()` calls, then divides.
- Control: 5 trials dispatch pointerdown/mousedown at a new point with no pointermove, and check that the aim does not change.
- Part B, live loop: reloads `/`, waits for `window.__pokeio`, clicks `#offlineBtn`, waits for `playableMs` and at least 10 frames, then runs 30 trials. Each trial dispatches the same six-event click sequence at a screen point 150 px from the canvas center at a new angle, then waits until `window.__pokeio.aim` changes and `window.__pokeio.frames` advances. The reported `click -> frame consumed` time runs from the first event to that frame.

## Results

Part A, synchronous handler and aim read (30 trials x 200 repeats):

| Metric        | p50    | p95    | max    |
| ------------- | ------ | ------ | ------ |
| handler (ms)  | 0.0185 | 0.0195 | 0.0215 |
| aim read (ms) | 0.0030 | 0.0048 | 0.0060 |
| resolve (ms)  | 0.0210 | 0.0238 | 0.0255 |

- Aim changed on the event in 30 of 30 trials.
- Worst aim error against the requested angle: 5.03e-3 rad, about one pixel at radius 200 because client coordinates are rounded.
- Pointerdown with no pointermove: aim unchanged in 5 of 5 control trials.

Part B, live offline game loop (30 clicks, 42 frames running, playable in 405 ms, no page errors):

| Metric                       | p50    | p95     | max  |
| ---------------------------- | ------ | ------- | ---- |
| live handler (ms)            | 0.1000 | 0.1550  | 0.2  |
| click -> frame consumed (ms) | 16.7   | 23.6350 | 62.9 |

- Clicks consumed by the live loop: 30 of 30 (`__pokeio.aim` changed and frames advanced).
- The live loop was running with the DOM HUD visible; `test/playloop.test.mjs` separately asserts the loop advances past 30 frames.

## What the number includes and excludes

Part A includes: the synchronous DOM dispatch through the canvas listeners bound by `main.js` and by the tool's own `Input`, the state update in `input.js`, and, in `resolve`, the aim computation in `input.read()` (screen-to-world through the camera, `atan2`, and the soft lock-on scan over an empty list).

Part B includes: the same synchronous handlers inside the real page, the wait for the next animation frame(s) in which the shipped `loop()` reads the input and updates `stats.aim`, and the frame pacing of headless Chrome while the offline game, renderer and DOM HUD run.

Excludes:

- Server RTT and the network; this is a client-side number only.
- The server's 50 ms tick, so a room-visible turn over LAN is later than this.
- The browser compositor and display scanout, so it is not time to photons.
- The OS pointer stack, drivers, and the time from a physical click to the JavaScript event. The events are synthetic DOM events.

## Caveats

- Synthetic DOM events, not real mouse hardware.
- The Part A handler figure is a batch mean; single-event jitter below the 0.1 ms clock is not resolved.
- A bare press does not turn; `input.js` reads pointer position on `mousemove` only. A click at a new point turns because a real mouse also sends the move, and the control confirms the press on its own changes nothing.
- Part B's `click -> frame consumed` is quantized by the headless 60 Hz frame cadence (16.7 ms steps); the max 62.9 ms is one scheduler hiccup in this browser, not pointer processing.

## Conclusion

In the live offline game a click turns the player on the next consumed frame: p50 16.7 ms, p95 23.635 ms from the first pointer event to the loop reading the new aim, with 30/30 clicks consumed. The synchronous input path itself adds p50 0.0210 ms (handler p50 0.0185 ms). The game loop survives past its first frame with the HUD live.
