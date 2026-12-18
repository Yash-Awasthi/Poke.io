# Screenshots

Baseline captures for the M5.4 interface-craft pass, plus a re-shot set taken after the first-frame HUD crash was fixed. The before and after sets use the same tool and viewports so they compare pixel for pixel.

## Reproduce

```
node tools/shots.mjs
```

`tools/shots.mjs` boots the real `server.mjs` on `PORT=0`, reads its `READY <port>` line, drives the page with headless Chrome (Playwright's cached Chrome for Testing, `$CHROME_BIN`) over raw CDP, starts an offline free-for-all by clicking `#offlineBtn`, waits for `window.__pokeio.playableMs` and a non-zero sprite count (30 s cap), and writes the PNGs with `Page.captureScreenshot`. Each in-game shot reloads at its own viewport so the canvas is never resized under an existing frame. The capture code sits in `tools/shots.mjs` because `tools/browser.mjs` exposes only `goto`/`evaluate`/`close` and no `Page.captureScreenshot`.

## Shots

Before set (one frame: the loop crashed on its first in-game HUD update):

| File                          | Viewport | dpr | Bytes   | What it is for                                                                    |
| ----------------------------- | -------- | --- | ------- | --------------------------------------------------------------------------------- |
| `before/start.png`            | 1280x800 | 1   | 437,359 | Start screen: logo, menu panel, partner picker, mode buttons.                     |
| `before/game.png`             | 1280x800 | 1   | 67,950  | Offline free-for-all in play: world, sprites, HUD, quests, minimap.               |
| `before/game-360.png`         | 360x640  | 1   | 99,721  | The same run at phone portrait width, where the HUD covers most of the play area. |
| `before/mobile-landscape.png` | 844x390  | 1   | 45,113  | The same run at phone landscape, the tightest vertical room for the HUD.          |

After set (2026-12-18, loop running: `game loop 2 -> 25 frames` in each in-game shot, no page errors):

| File                         | Viewport | dpr | Bytes   | What it is for                                                                    |
| ---------------------------- | -------- | --- | ------- | --------------------------------------------------------------------------------- |
| `after/start.png`            | 1280x800 | 1   | 391,765 | Start screen: logo, menu panel, partner picker, mode buttons.                     |
| `after/game.png`             | 1280x800 | 1   | 63,067  | Offline free-for-all in play: world, sprites, HUD, quests, minimap.               |
| `after/game-360.png`         | 360x640  | 1   | 95,824  | The same run at phone portrait width, where the HUD covers most of the play area. |
| `after/mobile-landscape.png` | 844x390  | 1   | 41,258  | The same run at phone landscape, the tightest vertical room for the HUD.          |

In-game after shots: `game.png` playable in 454 ms with 37 sprites, `game-360.png` playable in 437 ms with 35 sprites, `mobile-landscape.png` playable in 426 ms with 35 sprites.

## Check

The tool verifies every file after writing it and fails the run on a mismatch:

- PNG signature `89504e47 0d0a1a0a` is present and the IHDR width/height equal the requested viewport.
- The file is at least 20 KB, so it is not a failed or empty capture.
- The inflated IDAT stream holds more than 8 distinct byte values; a single-colour frame leaves one or two.

Current run, all four `ok`: 1280x800 / 1280x800 / 360x640 / 844x390, colour type 2 (RGB), 8-bit, 256 distinct byte values each.

## State of the build these were taken from

The before set was captured on `b7fbf9c` plus the owner's uncommitted work in `public/`. Every in-game before shot shows the first-frame defect: `hud()` wrote `$('#dodgeBtn').lastChild.style.height` against a whitespace text node, throwing `TypeError: Cannot set properties of undefined (setting 'height')`, so `requestAnimationFrame(loop)` never rescheduled and `window.__pokeio.frames` stayed at 1.

The after set follows the fix: `#dodgeCd` is a dedicated element, move cooldown bars select `.cd`, HUD lookups guard missing nodes, and `test/playloop.test.mjs` checks the offline loop advances past 30 frames with the HUD live. Both sets are kept for comparison.
