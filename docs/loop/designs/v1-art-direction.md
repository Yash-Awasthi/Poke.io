# V1 Art direction pass — design specification

Status: approved for the build tick (iteration 6 design, iteration 7 build).
Baseline: `ba1fb08` (master clean, `npm test` 145 pass / 0 fail, typecheck, lint:syntax 88 files, format:check clean).
Scope: one coherent look for terrain, mons, effects, pickups, buildings, HUD and menus, with before/after screenshots at 1280×800 and 360×640.

## 1. Decision

Adopt **Daylight Field Guide** as the master identity: a bright top-down diorama under one top-left sun, cut-out pixel sprites and props inked with one dark contour, quiet field-guide terrain, stamped-ink effects, and warm paper HUD cards with indigo borders, burnished trim and hard down-right shadows.

Four scene languages sit inside that identity and share one token set:

| Layer                 | Language                | One-line contract                                                                                                                                |
| --------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Terrain               | Sunlit Storybook Atlas  | Muted authored biome floors, teal water with foam rims, inked solid props, pixel-snapped camera, cached 16×16-tile chunks.                       |
| Props, towns, pickups | Field-Guide Ink         | Ink means solid; shadow means obstacle; halo means pickup. 64×64 building art at 128×128, village hamlets, static shape-coded pickups.           |
| Mons                  | Field-guide sticker cut | One cached offscreen variant per sprite: alpha-cut ink contour, warm top-left rim, one indigo ground shadow; no `ctx.filter`.                    |
| Effects               | Stamped Ink             | Ink keylines, type-colour fills, Impact Stamp bursts, screen-space paper-rimmed 8/16 px labels, hard caps and a reduced-motion fallback.         |
| HUD and menus         | Field-guide cards       | 81 `--pk-*` tokens, paper cards with indigo ink and gold trim, per-type light/deep cards with ink text, 8/16 px typography, two-tone focus ring. |

### 1.1 Scope inside the build tick

In scope:

- `public/js/tokens.js`; `public/js/art/{geom,props,mons,fx}.js`; `public/js/terrain-palette.js`; `public/js/terrain-tiles.js`; `public/js/env-theme.js`; `public/js/sprite-style.js`; `public/js/fx-theme.js` (one definition per value; no duplicate constant tables).
- `public/js/render.js`, `public/js/main.js`, `public/css/app.css`, `public/index.html`, `public/js/feedback.js` (additive only; existing four exports stay compatible), `public/js/net.js` and `public/js/offline.js` (event backlog cap only).
- Terrain repaint, chunk cache and edge rims; prop/building/pickup restyle; sprite contour/rim/shadow/cache/depth sorting; FX palette, keylines, labels, layer order, caps and motion policy; HUD token migration, 360 px layout fixes, focus/reduced-motion CSS, minimal dialog/ARIA hooks.
- New tests and visual/browser tooling listed in §10; tracked before/after PNG evidence under `docs/screenshots/v1/{before,after}/`; docs updates.

Explicitly deferred to later items:

- V2: motion trails, projectile/orb glow sprites, rim/outline shader polish beyond the V1 sprite treatment, tree/building depth-sorted canopies, projectile depth list.
- V3: camera look-ahead, zoom punch, respawn snap.
- V4: animated tiles, weather particles motion, biome tint overrides, orbit/pulse pickups, lighting rewrite.
- V5: pooled FX allocator, geometry rewrite beyond the V1 effect contract, extra glow bank.
- U2/U4: full keyboard path and key map, per-player persistence, complete mobile safe-area/landscape prompt pass, global body type floor above 8 px.
- Known follow-ups: night overlay frame cost, minimap refresh hitch, photo stamp restyle, self-hosted webfont.

## 2. Current state and defects

All counts were measured on `ba1fb08`; evidence lives in the per-slice notes under `.loop/swarm/6/`.

| Area         | Defect                                                                                                                                                                                                                                                         | Evidence                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Tokens       | Only four CSS variables (`--ink`, `--line`, `--paper`, `--red`); 248 unique colour literals across CSS/JS; 9 hex values repeated in 3+ files; role collisions (`#f8d030` is electric, logo, focus-like highlight, HP-mid and more).                            | `public/css/app.css:1-6`; `public/js/render.js:9-18,77-96,422-448`; `public/js/main.js:80-89`                                            |
| Contrast     | 19 CSS text pairs fail 4.5:1 (white on primary red 4.16, HP tag 1.87, team red 2.44); 13/18 types and 7/8 status chips fail with white text.                                                                                                                   | `app.css:68-71,196-203`; `main.js:725`; `render.js:9-18`                                                                                 |
| Typography   | 58 font-size declarations, 50 below 10 px, minimum 6 px; canvas labels 6–14 px; bold synthesis on a 400-only face.                                                                                                                                             | `public/css/app.css` (all); `render.js:737,1364,1378,1397,1410,1635`                                                                     |
| HUD geometry | At 360×640 `#tools` is offscreen (right 420), `#touchBar` overlaps `#moves`, `#ballBtn` is 43.6 px tall; no `:focus-visible` rules; 0 `aria-*`/`role`; viewport blocks zoom.                                                                                   | `docs/screenshots/after/game-360.png`; `public/index.html:5-8`; headless baseline in `.loop/swarm/6/verification-architecture/REPORT.md` |
| Motion       | Only three CSS transitions, none guarded; `prefers-reduced-motion` not present in CSS; canvas triggers only flash/shake/wobble.                                                                                                                                | `app.css:0` matches for reduce; `public/js/feedback.js:10-17`                                                                            |
| Terrain      | 1 `world.tile()` + nearest-neighbour tile blit per visible tile (672–6,076/frame); water `#5098f8`, grass `#88d070` compete with type colours; 2-frame water/lava/swamp flip in lockstep; T.HOUSE rows 14–15 transparent over `#306830`; T.BUILD aliases PATH. | `render.js:193-308,422-448,715-730`; `shared/map.js:14-42`                                                                               |
| Props        | 8 different outline inks on props/buildings/text; no prop shadows; 64×48 buildings stretched non-uniformly to 128×112; 550 villages drawn as full Centres; e/x orbs differ by colour only (1.11:1).                                                            | `render.js:203-307,365-420,736,995-1016`                                                                                                 |
| Mons         | No outline or rim; centred black shadow alpha 0.25; hit flash uses `filter='brightness(3)'`, faint tail uses `filter='grayscale(1)'`; 3.18 Hz protect flicker; Y-sort by body center; tails drawn before all bodies.                                           | `render.js:766-768,926-963,1287-1330`                                                                                                    |
| Effects      | Worlds FX/particles draw under night/weather overlays; labels use 6–14 px with `#202020` stroke; no cap on `fx` shape list; `parts` splice; `life` table grows; `addFx` mutates inputs.                                                                        | `render.js:52-75,614-675,1512-1674`                                                                                                      |
| Screenshots  | `tools/shots.mjs` checks signature/dim/20 KiB/9 distinct bytes only; errors are printed, not fatal; fixed output dir; `after/` predates `6c5dd6e`.                                                                                                             | `tools/shots.mjs:13-24,179-197,234-244`                                                                                                  |
| Performance  | Daytime harness baseline 3.8–4.8 ms p95, live work 5.5 ms p95; night overlay p95 ≈ 28 ms and minimap refresh 20.8 ms are pre-existing unfixed costs; harness has no night/stress scenario.                                                                     | `docs/FRAMEBUDGET.md:55-56`; `.loop/swarm/6/perf-frame-budget/REPORT.md`                                                                 |

## 3. Master token system (`public/js/tokens.js`)

DOM-free ESM, imports only `TYPE_COLORS` from `../../shared/rules.js`; no top-level `document`, `window`, `performance` or DPR sizing. It is the single source for CSS variables, type cards, status chips, contrast helpers and canvas role tokens.

### 3.1 Canonical `:root` block

`CSS_VARS` / `cssVars(THEME)` must equal this block string-for-string. Legacy `--ink`, `--line`, `--paper`, `--red` are removed. `--pk-world-void` is set to `#54806c` (terrain TREE shade and border forest) from the initial `#306830`.

```css
:root {
  --pk-ink: #2b2338;
  --pk-ink-soft: #4a4159;
  --pk-muted: #6a6078;
  --pk-paper: #fbf6e4;
  --pk-surface: #fffdf6;
  --pk-sunken: #e7dcc0;
  --pk-trim: #b5810c;
  --pk-scrim: rgba(28, 22, 44, 0.72);
  --pk-scrim-top: rgba(28, 22, 44, 0.34);
  --pk-scrim-bottom: rgba(28, 22, 44, 0.84);
  --pk-red: #c4302f;
  --pk-red-hover: #cf3837;
  --pk-blue: #3060b0;
  --pk-blue-deep: #203878;
  --pk-gold: #f8d030;
  --pk-gold-tint: #fdf1b5;
  --pk-amber: #f8b030;
  --pk-amber-ink: #8a5200;
  --pk-green: #4fc46a;
  --pk-green-ink: #1f6b38;
  --pk-info: #40c8f8;
  --pk-info-ink: #0b5c78;
  --pk-purple: #7838c8;
  --pk-purple-hover: #8848d8;
  --pk-purple-deep: #56268a;
  --pk-slate: #565e7a;
  --pk-hp-high: #4fc46a;
  --pk-hp-mid: #f8d030;
  --pk-hp-low: #f0564a;
  --pk-xp: #40c8f8;
  --pk-quest: #f8b030;
  --pk-stat-low: #f08a3c;
  --pk-track: #3d3348;
  --pk-on-dark: #fffdf6;
  --pk-disabled-fg: #5a5168;
  --pk-overlay-danger: #a32240;
  --pk-overlay-feed: #4a3f60;
  --pk-rule: rgba(43, 35, 56, 0.26);
  --pk-cd-mask: rgba(43, 35, 56, 0.62);
  --pk-cd-mask-deep: rgba(255, 253, 246, 0.55);
  --pk-toast-bg: rgba(43, 35, 56, 0.94);
  --pk-feed-bg: rgba(43, 35, 56, 0.88);
  --pk-chat-plate: rgba(43, 35, 56, 0.78);
  --pk-focus: #f8d030;
  --pk-stamp-mid: #cfc8de;
  --pk-stamp-low: #a79fba;
  --pk-world-void: #54806c;
  --pk-shadow-dom: 2px 3px 0 rgba(43, 35, 56, 0.42);
  --pk-shadow-lip: 2px 3px 0 #2b2338;
  --pk-shadow-pressed: 1px 1px 0 #2b2338;
  --pk-shadow-ground: rgba(24, 16, 40, 0.3);
  --pk-shadow-ground-soft: rgba(24, 16, 40, 0.22);
  --pk-shadow-chat: 1px 1px 0 #2b2338;
  --pk-glow-gold: 0 0 12px #f8d030;
  --pk-sp-1: 2px;
  --pk-sp-2: 4px;
  --pk-sp-3: 6px;
  --pk-sp-4: 8px;
  --pk-sp-5: 10px;
  --pk-sp-6: 12px;
  --pk-sp-8: 16px;
  --pk-sp-10: 20px;
  --pk-sp-12: 24px;
  --pk-r-xs: 2px;
  --pk-r-sm: 4px;
  --pk-r-md: 6px;
  --pk-bw-1: 1px;
  --pk-bw-2: 2px;
  --pk-bw-3: 3px;
  --pk-bw-4: 4px;
  --pk-font: 'Press Start 2P', 'Courier New', monospace;
  --pk-text: 8px;
  --pk-text-lg: 16px;
  --pk-leading: 1.5;
  --pk-dur-fast: 100ms;
  --pk-dur-press: 80ms;
  --pk-dur-bar: 150ms;
  --pk-dur-feed: 500ms;
  --pk-dur-sign: 350ms;
  --pk-ease-out: cubic-bezier(0.2, 0.8, 0.2, 1);
  --pk-ease-step: steps(2, end);
}
```

### 3.2 Shared role reconciliation

All slices consume these values; slice-local tokens may alias them but must not redefine the hexes.

| Role                     | Canonical value                                           | Consumers                                                                                                                                                                                    |
| ------------------------ | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ink                      | `#2b2338`                                                 | DOM borders/text, canvas text strokes, HP/status frames, terrain prop ink, FX keylines, pickup rings, town label strokes. One ink; no `#202020`, `#141d18`, `#1b1626`, `#1b1630` in V1 code. |
| Ink on dark ground       | `#cfc7e8`                                                 | Sprite contour only on Cave/dark tiles (CAVE, ASH, SWAMP, DEADGRASS). Pale ink is never used on light ground.                                                                                |
| Highlight                | `#fff3c4` (warm rim `#ffe08a` for shiny/boss)             | Sprite rim; terrain highlight may use `#fff3c4`.                                                                                                                                             |
| Ground shadow            | `#181028` = rgb(24, 16, 40); CSS `rgba(24, 16, 40, 0.30)` | All cast shadows: mons, tails, projectiles, buildings, props, orb falloff. No pure black shadows.                                                                                            |
| World void               | `#54806c`                                                 | Renderer clear colour, matching TREE shade / border forest.                                                                                                                                  |
| Paper / surface / sunken | `#fbf6e4` / `#fffdf6` / `#e7dcc0`                         | DOM panels, cards, inputs; FX label rim uses paper; table/card fills.                                                                                                                        |
| Trim                     | `#b5810c`                                                 | Inset 2 px panel ring; `#areaSign` 5 px ring; contrast ≥ 3.0 on paper/surface.                                                                                                               |
| Focus                    | `#f8d030` + inner ink ring                                | `:focus-visible` only; 2 px gold outline, 2 px offset, 2 px ink inner box-shadow.                                                                                                            |
| Text roles               | ink / ink-soft / muted                                    | Body and interactive labels / secondary / hints and placeholders; primary ratios on paper: 13.86 / 9.41 / 5.45.                                                                              |

`SHADOW` contract exported by `tokens.js`: `{ dx: 0.18, dy: 1.10, alpha: 0.34, color: '#181028', ground: { rgb: [24,16,40], alpha: 0.30, dx: 0.18, dy: 1.10, rx: 0.90, ry: 0.30, stepRx: 0.10, stepRy: 0.06, stepAlpha: 0.08, bossAlpha: 0.34, tailAlpha: 0.30, faintAlpha: 0.20, rollAlpha: 0.26, softAlpha: 0.22 }, dom: { dx: 2, dy: 3, alpha: 0.42, color: '#2b2338' }, lip: { dx: 2, dy: 3, color: '#2b2338' }, pressed: { dx: 1, dy: 1, color: '#2b2338' }, light: [-1, -1] }`. `SHADOW.dy > 0` and `dx > 0` enforce down-right cast shadows from one top-left light.

### 3.3 Type cards and status chips

`TYPE_COLORS` in `shared/rules.js` stays byte-identical (world/canvas raw hue table). DOM move cards, badges, move lists and type labels use `TYPE_UI`; raw-fill compatibility uses `TYPE_STYLE` (black/white ink, min 5.62, unique marks).

`TYPE_UI` — 18 entries `{bg, fg, sub, deep, code, polarity, mask}`:

| Type     | Code | Polarity | bg        | fg        | sub / deep | mask       |
| -------- | ---- | -------- | --------- | --------- | ---------- | ---------- |
| normal   | NRM  | light    | `#e5e4d0` | `#2b2338` | `#635f55`  | ink 0.62   |
| fire     | FIR  | light    | `#fbd8bb` | `#2b2338` | `#8e5234`  | ink 0.62   |
| water    | WAT  | light    | `#d2dcf4` | `#2b2338` | `#4a5a94`  | ink 0.62   |
| electric | ELC  | light    | `#fdf0bb` | `#2b2338` | `#7d6835`  | ink 0.62   |
| grass    | GRS  | light    | `#d7edc4` | `#2b2338` | `#4e6d43`  | ink 0.62   |
| ice      | ICE  | light    | `#e0f2ed` | `#2b2338` | `#576b78`  | ink 0.62   |
| fighting | FGT  | deep     | `#9a241e` | `#fffdf6` | `#ecc0b8`  | paper 0.55 |
| poison   | PSN  | deep     | `#7c2a78` | `#fffdf6` | `#d9b1d4`  | paper 0.55 |
| ground   | GND  | light    | `#f6ebcb` | `#2b2338` | `#73624b`  | ink 0.62   |
| flying   | FLY  | light    | `#e5dcf4` | `#2b2338` | `#6a5a94`  | ink 0.62   |
| psychic  | PSY  | light    | `#fdccd5` | `#2b2338` | `#923e60`  | ink 0.62   |
| bug      | BUG  | light    | `#e5e8b6` | `#2b2338` | `#63662d`  | ink 0.62   |
| rock     | ROC  | deep     | `#6f5a12` | `#fffdf6` | `#e3d8aa`  | paper 0.55 |
| ghost    | GHO  | deep     | `#52407a` | `#fffdf6` | `#c6bbd0`  | paper 0.55 |
| dragon   | DRA  | deep     | `#4a24c0` | `#fffdf6` | `#c6aef7`  | paper 0.55 |
| dark     | DRK  | deep     | `#4a3a30` | `#fffdf6` | `#b8ab9f`  | paper 0.55 |
| steel    | STL  | light    | `#eae8eb` | `#2b2338` | `#6a667c`  | ink 0.62   |
| fairy    | FRY  | light    | `#fadfe0` | `#2b2338` | `#83586c`  | ink 0.62   |

All `fg:bg` ≥ 6.56, `sub:bg` ≥ 4.53, `deep:surface` ≥ 5.29.

`STATUS_UI` — 8 entries `{bg, fg, dot, label}` replacing both local `STATUS` copies:

| Status     | Label / code | bg        | fg        | dot       |
| ---------- | ------------ | --------- | --------- | --------- |
| burn       | BRN          | `#fbdabf` | `#2b2338` | `#8e5234` |
| poison     | PSN          | `#e4c8de` | `#2b2338` | `#7d3781` |
| paralysis  | PAR          | `#f4eab1` | `#2b2338` | `#79661f` |
| sleep      | SLP          | `#dee1e0` | `#2b2338` | `#5e6376` |
| freeze     | FRZ          | `#d5eef2` | `#2b2338` | `#466d87` |
| confusion  | CNF          | `#fdcfd7` | `#2b2338` | `#9c4064` |
| trap       | TRP          | `#e7e5d3` | `#2b2338` | `#6a6658` |
| leech-seed | SED          | `#d9eec8` | `#2b2338` | `#4e6d43` |

Min `fg:bg` 9.72; min `dot:bg` 4.53. Status badge is the primary cue; canvas status rings use `dot` colour plus the 3-letter code and dash pattern so state is never colour-only.

### 3.4 Module contract

Exports: `CSS_VARS`, `COLORS`, `SPACE`, `TYPE_SCALE`, `RADIUS`, `BORDER`, `OUTLINE` (`{color:'#2b2338', tilePx:1, spritePx:1, fxPx:2, hudPx:3, textPx:3, darkColor:'#cfc7e8'}`), `SHADOW`, `MOTION`, `TYPE_UI`, `STATUS_UI`, `TYPE_STYLE`, `TYPE_VARS` (`--pk-type-bg/-fg/-sub/-mask`), `CONTRAST` (≥ 54 checked pairs), `THEME` (colors, terrain, fx, shadow, canvas, type, space, radius, border, motion), and functions `cssVars`, `cssTokens`, `cssVar`, `token`, `parseColor`, `toHex`, `luminance`, `contrastRatio`, `composite`, `rgba`, `mix`, `typeUi`, `statusUi`, `typeStyle`, `typeColor`, `paintType`, `clearType`. `token('nope')` and `typeStyle('nope')` throw; all colour tokens are lowercase `#rrggbb` or `rgba(...)`.

`THEME.terrain = { void: '#54806c', grade: 'rgba(255, 243, 214, 0.05)', halo: '#f8d030' }`. `THEME.fx` aliases the FX tokens in §7; `THEME.canvas` holds screen-space label/HP/status/reticle values; `THEME.type.font` equals `--pk-font` and the renderer `FONT`.

### 3.5 Typography, outline, shadow and motion grammar

- Font stack: `"Press Start 2P", "Courier New", monospace`; keep Google Fonts `display=swap`. Offline fallback is monospace and no layout depends on exact glyph advance.
- DOM scale: 8 px floor, 16 px display tier; clamps: `#logo clamp(32px, 7vw, 56px)`, `#banner clamp(16px, 3vw, 32px)`; no `font-weight: bold`; no 6/7/9/10/11/12/13 px literals. HUD chips, status codes and type labels obey the same 8 px floor; no 10 px exception.
- Canvas text: 8 px normal labels and tags, 16 px primary values/callouts, screen-space and never divided by zoom; stroke first with ink (plus paper under-rim for FX labels).
- DOM outlines: 3 px ink on `.box`, `.btn`, `.move`, inputs, `#prompt`, `#spectate`, `#mini`, `.mapPanel`; 4 px on `#areaSign`/`#worldCanvas`; 2 px soft border on cells; 1 px separators only. Panel inset: 2 px paper + 2 px trim; `#areaSign` 3 px paper + 3 px trim.
- Focus: `:focus-visible { outline: 2px solid var(--pk-focus); outline-offset: 2px; box-shadow: 0 0 0 2px var(--pk-ink), var(--pk-shadow-lip); }` on every focusable element; ring pair 12.1:1 and gold ≥ 3.69:1 against tested surfaces.
- Shadows: DOM panels `2px 3px 0 rgba(43,35,56,.42)`, button lip `2px 3px 0 #2b2338`, pressed `1px 1px 0` + `translate(1px, 2px)`; no other blur except `#ups.has` gold glow.
- Space 2–24 px (2/4/8/12/16/20/24; half step 6/10); radii 2/4/6; borders 1/2/3/4.
- Reduced motion: `document.documentElement.dataset.motion = 'reduce' | 'full'`; CSS media query plus `:root[data-motion='reduce']` neutralise transitions/animations to `0.01ms`/`none`; canvas honours `opts.motion` via `feedback.js` and `motionPolicy`.

## 4. Terrain — Sunlit Storybook Atlas

Owner: terrain workstream (`public/js/terrain-palette.js`, `public/js/terrain-tiles.js`, terrain portion of `render.js`, `test/terrain.test.mjs`, `tools/terrain-stats.mjs`).

### 4.1 Rules

1. 16×16 grid art, 1 grid pixel = 2 world pixels at TILE 32, `imageSmoothingEnabled=false`; camera zoom formula unchanged.
2. One sun top-left; every cast shadow falls down-right (+x, +y).
3. One ink `#2b2338` (1 grid px) on all 8 solid tile props and building art; never on TALL, FLOWER, grounds, WATER, LAVA, SWAMP.
4. Grounds are quiet: HSL S ≤ 0.45 and channel spread ≤ 60 (LAVA base exempt from spread only); authored motifs replace RNG speckle; ground tile ≤ 4 colours, prop ≤ 6 paint colours plus ink and contact shadow.
5. Water is teal `#527d8c`; water/land edges get a 6 px shallow shelf `#6f9fa6` and 2 px foam line `#eef3e6` on the water side. PATH gets 2 px rim `#9a8166` against non-PATH/PAVE; PAVE gets 2 px rim `#8a8598` against non-PATH/PAVE/BUILD.
6. V1 is static (`fps: 0` everywhere, no `now` in tile selection). V4 flips `fps` (WATER 2.0, LAVA 1.2, SWAMP 0.8) and overlays animated cells over cached chunks.
7. `T.HOUSE` uses its own 4-roof art with PAVE underlay; `T.BUILD` has its own slab entry; `TREE/TALL/FLOWER` underlay the biome base so no grass flashes under palms/snow trees/dead trees.
8. Clear colour `#54806c`; tile art is drawn at exact TILE (drop `TILE + 0.5`); transform translation is rounded to whole device pixels: `setTransform(dpr*z,0,0,dpr*z, Math.round(dpr*(W/2-cx*z+sx)), Math.round(dpr*(H/2-cy*z+sy)))`. If build screenshots show seams with exact TILE, keep `+0.5` as the single documented exception; never combine inflated tiles with unnecessary offsets.

### 4.2 Ground palette (base / shade / light / accent 1 / accent 2)

| Ground    | base      | shade     | light     | accent 1  | accent 2  |
| --------- | --------- | --------- | --------- | --------- | --------- |
| GRASS     | `#9cbd84` | `#7da173` | `#b9d39a` | `#6d9370` | `#d3e3ba` |
| HILL      | `#b6b684` | `#919a74` | `#d1cf9d` | `#7e8a6a` | `#e0dfb3` |
| PATH      | `#c8ad8d` | `#a08a6e` | `#ddc5a6` | `#8f7659` | `#eaddc8` |
| SAND      | `#e0d0b0` | `#c2b193` | `#f1ecde` | `#b39f80` | `#f5f0e5` |
| PAVE      | `#bdb9c3` | `#9c98a9` | `#d6d2d9` | `#8f8b9c` | `#e5e1e5` |
| SNOW      | `#e8edf0` | `#c5d2dc` | `#f8faf9` | `#b7c8d8` | `#ffffff` |
| ICE       | `#b5d5dd` | `#92bbcb` | `#d8ecf0` | `#86b0c2` | `#f2f9f9` |
| ASH       | `#908187` | `#74676e` | `#a99aa0` | `#685b64` | `#bcadb2` |
| CAVE      | `#8f8174` | `#72665f` | `#a89b8d` | `#665b56` | `#b8ab9d` |
| SWAMP     | `#869b7c` | `#687f6b` | `#a0b494` | `#5c7464` | `#b6c6a6` |
| MUD       | `#a39277` | `#84755f` | `#bcab8f` | `#74664f` | `#cbbca1` |
| DEADGRASS | `#9b93a6` | `#7d768c` | `#b6afc0` | `#6c6580` | `#cac4d2` |
| LAVA      | `#a84a44` | `#834852` | `#d6aa9a` | `#6b3748` | `#f0e8da` |
| WATER     | `#527d8c` | `#426a7a` | `#7da7ae` | `#3a6072` | `#d6e7e2` |
| SHALLOW   | `#6f9fa6` | `#5c8d97` | `#93bcbe` | `#4f7f8b` | `#d6e7e2` |
| BUILD     | `#a8a3b3` | `#88849a` | `#c4bfcd` | `#7a7690` | `#d9d4dc` |

Contrast rule with master ink `#2b2338`: 14 prop-bearing grounds ≥ 3.5:1 (CAVE 3.97 and ASH 4.05 are the tightest), WATER 3.93 and LAVA 3.13 exempt from prop-ink rule but ≥ 3.0 for hazard/marker readability. Lava has no ink contour. No ground colour may match high-chroma (`S ≥ 0.70 && V ≥ 0.55`); base/shade HSV V ∈ [0.30, 0.94], light accents may reach 1.0.

### 4.3 Tile table and detail rules

Tile entries are `{ frames: [canvas…], fps: 0, edge: EDGE, under: null | 'biome' | tileId }`; `frames.length ∈ {1,2,4}`. `BASE_OF_BIOME = [GRASS, GRASS, ASH, SNOW, MUD, CAVE, SAND, GRASS, GRASS, GRASS, DEADGRASS, SAND]` indexed by `B.*`. `EDGE = {NONE:0, WATER:1, PATH:2, PAVE:3}`.

| T id         | kind    | frames  | edge  | under | notes                                              |
| ------------ | ------- | ------- | ----- | ----- | -------------------------------------------------- |
| GRASS 0      | ground  | 4       | 0     | null  | 15 detail px each                                  |
| TALL 1       | overlay | 1       | 0     | biome | soft palette, no ink, transparent                  |
| TREE 2       | prop    | 1       | 0     | biome | ink contour + contact row                          |
| WATER 3      | ground  | 2       | WATER | null  | static in V1                                       |
| SAND 4       | ground  | 2       | 0     | null  | 15 detail px                                       |
| FLOWER 5     | overlay | 2       | 0     | biome | no ink                                             |
| PATH 6       | ground  | 2       | PATH  | null  | rim on exposed sides                               |
| ASH 7        | ground  | 2       | 0     | null  | 18 detail px                                       |
| LAVA 8       | ground  | 2       | 0     | null  | static, no ink                                     |
| ROCK 9       | prop    | 1       | 0     | biome | ink contour + contact row                          |
| SNOW 10      | ground  | 2       | 0     | null  | 17 detail px                                       |
| SNOWTREE 11  | prop    | 1       | 0     | biome | snow palette                                       |
| SWAMP 12     | ground  | 2       | 0     | null  | static                                             |
| CAVE 13      | ground  | 2       | 0     | null  | 20 detail px                                       |
| CACTUS 14    | prop    | 1       | 0     | biome | new 16-row pattern                                 |
| MUD 15       | ground  | 2       | 0     | null  | 18 detail px                                       |
| BUILD 16     | ground  | 1       | 0     | null  | own slab entry (not PATH alias)                    |
| HILL 17      | ground  | 2       | 0     | null  | 18 detail px                                       |
| ICE 18       | ground  | 2       | 0     | null  | 14 detail px                                       |
| PAVE 19      | ground  | 2       | PAVE  | null  | slab grid                                          |
| HOUSE 20     | prop    | 4 roofs | 0     | PAVE  | slate/terracotta/moss/plum, fixes transparent rows |
| GRAVE 21     | prop    | 1       | 0     | biome | ink contour + contact row                          |
| DEADGRASS 22 | ground  | 2       | 0     | null  | 15 detail px                                       |
| DEADTREE 23  | prop    | 1       | 0     | biome | purple-grey palette                                |
| PALM 24      | prop    | 1       | 0     | biome | 2-tone trunk + shadow                              |

Ground rows are authored 16×16 motif strings (no RNG `speckle`); every base variant crosses all 8 edge lines, no 2-row/col empty run except slab patterns, largest flat all-base square ≤ 5×5; ground detail fraction 5–20% (PAVE/BUILD slab exempt). Exact row strings live in `.loop/swarm/6/terrain/leaf-2.md` §4.2/4.3 (workspace artifact); a build tick that starts without it authors rows against the same palette and D1–D5 checks.

### 4.4 Chunk cache, edges and minimap

- Chunk = 16×16 tiles = 512×512 canvas (1.0 MiB world-space, dpr-independent), key `${seed}:${TERRAIN_VERSION}:${cx},${cy}`, cleared in `setMap()`.
- LRU cap 40 chunks (40 MiB worst); evict farthest from camera. Bake ≤ 1 new chunk per frame after the visible set, except first frame after `setMap` may bake the visible set synchronously (typically 4–6 chunks ≤ 5 ms); missing chunks draw the inline per-tile fallback that frame (no holes).
- Bake recipe: underlay (biome base or tile id) → static frame by coordinate hash `((tx*73856093) ^ (ty*19349663)) >>> 0 & (frames.length-1)` → edge rects. Draw `g.drawImage(chunkCanvas, cx*512, cy*512)` with no scaling args.
- Edge helper `edgeRects(t,n,e,s,w)` returns `[x,y,w,h,color]` tile-local world px; WATER shelf 6 px `#6f9fa6` + foam 2 px `#eef3e6`; PATH rim `#9a8166`; PAVE rim `#8a8598`; sides N,E,S,W with 6×6 corners overwritten in order.
- `this.stats = { tiles, tileBlits, chunkBlits, chunkBuilds, lastChunkBuildMs }` reset each draw; `useChunkCache=false` forces inline path for tests; both paths pixel-identical.
- `TERRAIN_MINIMAP` 25 entries (6-digit hex): GRASS `#9cbd84`, FLOWER `#9cbd84`, HILL `#b6b684`, TALL `#7cab77`, PATH `#c8ad8d`, ICE `#b5d5dd`, TREE `#54806c`, ASH `#908187`, PAVE `#bdb9c3`, WATER `#527d8c`, LAVA `#a84a44`, HOUSE `#7189a6`, SAND `#e0d0b0`, ROCK `#9a8d84`, GRAVE `#c9c2d2`, SNOW `#e8edf0`, CAVE `#8f8174`, DEADGRASS `#9b93a6`, SNOWTREE `#8ea9bf`, CACTUS `#6fa373`, DEADTREE `#5d5474`, SWAMP `#869b7c`, MUD `#a39277`, PALM `#6fa373`, BUILD `#c07a5c`. Precompute `MINI_RGB` once; no per-tile `parseInt`.
- Town/prop/building minimap markers get a 1 px ink keyline or fill contrast ≥ 3.0 against all MINI colours; gym marker differs from BUILD.

## 5. Props, towns and pickups — Field-Guide Ink

Owner: environment-props workstream (`public/js/art/props.js`, `public/js/env-theme.js` or constants in `art/props.js`, building/town/orb parts of `render.js`).

### 5.1 Ownership decision

Tile-level props (TREE, SNOWTREE, DEADTREE, PALM, CACTUS, ROCK, GRAVE, HOUSE) use the terrain table and palette in §4 (one prop table only; the duplicate Field-Guide Ink prop rows are not shipped). Environment-props owns buildings, villages, town labels/glow, pickup orbs and minimap markers, plus the prop-adjacent token aliases. All values read master tokens from §3.

### 5.2 Buildings and villages

- `makeCenter(mk)` and `makeGym(roof, emblem, mk)` return **64×64** canvases drawn at **128×128** (`4*TILE × 4*TILE`) with top-left unchanged at `((t.tx - 2) * TILE, (t.ty - 3) * TILE - 16)`. Center and league are prebuilt in the constructor; gym art stays lazy keyed by type, max 18.
- Center palette: roof `#f87a68/#e8483c/#b82c24/#7c1c1c`, wall hi/wall/shade/base `#ffffff/#f8f8f0/#d0d0d8/#c0c0cc`, glass `#c8e8ff/#5890f8/#3868c8`, door `#e0f4ff/#a8d0f8/#7c9cd0/#3868c8`, sign `#f8f8f0/#e8483c`, step `#e8e8e0/#b8b8c0`, ink frame; 2 px rounded top corners, roof ribs (`veil rgba(0,0,0,0.20)`), `inkSoft #2a3a32` eave.
- Gym palette: wall `#d0d0dc/#a8a8b8/#888898`, glass as Center, door `#d8d8e8/#a8a8c0/#8888a0`, step `#d0d0dc/#9c9cac`, roof = `TYPE_COLORS[type]` (fallback `#888888`), gloss row `rgba(255,255,255,0.26)`, veil ribs, 13×13 ink-ringed emblem grid (`EMBLEM` rows in `.loop/swarm/6/environment-props/leaf-b.md` §5.9; `o`=ink, `E`=emblem, `W`=`#f8f8f0`; min contrast 5.27 across 18 roofs). League roof `#7838c8`, emblem/trim `#f8d030`.
- `townTier(t)` is the single classifier: `league` → leagueArt; `gyms.length` → gymArt; `village` → village hamlet; else Center. Seed-7 counts `{league 25, gym 114, town 44, village 550}`. Village = 4×3 HOUSE mosaic (cycling 4 roofs, no equal neighbours) on 64×64, rows 0–7 transparent, rows 56–63 apron shadow only, 2×2 minimap dot, night light r 120 a 0.6.
- Building cast shadow: apron baked in the 64×64 canvas (rows 56–63, offset +6/+8 art px, `rgba(24,16,40,0.28)`); no separate draw call.
- Town label: `10/z` px Press Start 2P (fallback `8/z` if wider than 240 CSS px, then truncate at 29 chars), backing plate `rgba(24,16,40,0.78)` rounded 3/z with 1/z `#f8f8a0` stroke, text stroke ink `2/z` fill `#f8f8a0`; anchor `(t.x, (t.ty-3)*TILE - 24)`. Glow `#f8a0c0`, radius 170, static alpha `0.12 + 0.05*townPulse(now)` where `townPulse` returns 0 in V1; no glow for villages. Town cull pad `Math.max(200, 132/z)`.
- Buildings draw before entities (unchanged); town labels/plates are drawn with buildings, never over mons.

### 5.3 Static pickups (orbs)

Geometry is static in V1 (`orbPulse(now,o)` returns 0; mega/dmax hue cycling removed, fixed accents). Draw order per orb: halo → accent ring (mega/dmax) → ink ring → plate/core low → core high → spec → icon/fallback.

| Kind           | Shape cue                                  | Halo                                    | Ink ring                                      | Core / plate                                                   | Spec / icon                                |
| -------------- | ------------------------------------------ | --------------------------------------- | --------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------ |
| energy `e`     | disc r 4                                   | r 7.6 `rgba(248,232,120,0.38)`          | disc r 6.0 ink                                | core r 4.0 `#f8d848`; hi r 3.2 at (−0.5,−0.5) `#f8e878`        | disc r 1.2 at (−1.5,−1.5) `#ffffff`        |
| experience `x` | rhombus r(v) = min(12, 4 + log10(v+1)·1.6) | half-diag 1.9r `rgba(120,200,248,0.42)` | rhombus half-diag r+2.0 ink                   | core rhombus r `#4c9cf0`; hi 0.6r at (−0.18r,−0.18r) `#9cdcff` | rhombus 0.28r at (−0.35r,−0.35r) `#ffffff` |
| item badge     | coin badge                                 | disc r 18 `rgba(255,255,255,0.40)`      | disc r 15.5 ink                               | plate r 14 `#f8f8f0`                                           | 28×28 icon at (x−14,y−14)                  |
| mega           | badge + accent ring                        | disc r 19 `rgba(224,96,232,0.45)`       | accent r 17.5 `#e060e8` → ink 15.5 → plate 14 | plate `#f8f8f0`                                                | 28×28 icon                                 |
| dmax           | badge + accent ring                        | disc r 19 `rgba(248,64,96,0.45)`        | accent r 17.5 `#f84060` → ink 15.5 → plate 14 | plate `#f8f8f0`                                                | 28×28 icon                                 |

`e` disc vs `x` rhombus share envelope r+2 with silhouette IoU 0.635–0.640 (≤ 0.70); tests assert shape/IoU, not core hue contrast. Missing icon: 9×9 ink chip + 3×3 `#fffbe6` dot, never an empty halo or throw. Dual-ring contrast over 25 MINI colours worst 3.54 (`x` MUD) / 3.89 (`e` MUD) ≥ 3.0. No per-frame allocations; cap draw at 96 orbs (48 full + 48 simple) in V1. Seams `orbGlow()` returns null; V2 replaces halo with pre-rendered glow sprite.

### 5.4 Minimap markers and lighting hand-off

Markers get 1 px ink keyline; my-player diamond, boss purple, NPC gold, battle orange, wild red, league gold, gym red, town white, village 2×2 dot; use one `townTier` classification in `drawWorld` and `drawMini`. Day/night: keep current `drawSky` overlays in V1 to avoid new per-frame cost, but replace the dead dusk branch with the continuous tint from `.loop/swarm/6/environment-props/REPORT.md` §8.4 (`nightA = 0.55*clamp((0.55-day)/0.45,0,1)`, `warmA = 0.16*max(0,sin(π*(day-0.10)/0.50))` for day in [0.10,0.60]) and seed weather drops from `rng()`; orb light pools and performance rewrite of night lighting are follow-ups (BACKLOG).

## 6. Mons — Field-guide sticker cut

Owner: sprites-mons workstream (`public/js/sprite-style.js`, mon portion of `render.js`, `test/sprite-style.test.mjs`, `tools/sprite-check.mjs`).

### 6.1 Treatment values

- Key light from upper-left (`LIGHT = {azimuthDeg:-135, x:-√½, y:-√½, travel:[√½,√½]}`), unit vector; shadow travel (+x, +y).
- Alpha cut 96; working buckets `B ∈ {32,64,96,128,160}` from `S0 = 2.7·r·z` (tails 2.6): `B = clamp(ceil(S0/32)*32, 32, 160)`. Pad 2 working px; canvas `(w+4)×(h+4)`.
- Ink contour: 2 working px (21 offsets = 5×5 minus corners) around the alpha-cut silhouette; ink `#2b2338` on light ground, pale `#cfc7e8` on Cave/dark tiles (`biome === 'Cave'` or tile in CAVE, ASH, SWAMP, DEADGRASS). Working thickness maps to 1.07–2.21 CSS px across zoom/dpr range.
- Rim light: inside silhouette, 2 working px toward the light (`#fff3c4` normal alpha 0.55, dark ground 0.85; warm `#ffe08a` alpha 0.78/0.85 for shiny/boss). Skip rim for faint. Source RGB otherwise unchanged.
- Ground shadow `#181028` (rgb 24,16,40): centre `(p.x + 0.18r, p.y + 1.10r)` from `(p.x,p.y)`; `rx = 0.90r·(1−0.10·step)`, `ry = 0.30r·(1−0.06·step)`, `alpha = 0.34·(1−0.08·step)`; `step = |sin(e.ph)|`. Tail alpha 0.30 (faint 0.20); boss ×1.06/×1.05 alpha 0.38; roll ×0.86 alpha 0.26; ball r_eff 12 at `(x+2.16, y+0.5r+13.20)` radii 10.80/3.60 alpha 0.34. All shadows draw in a ground pre-pass before any body, in feet-keyed order.
- Depth order: key `y + 0.85r` (feet), then x, then id, then kind (tail −1 < body 0 < grass +1); replaces `a.y - b.y`; tails mapped per snapshot and pruned.
- Hit flash: pre-baked `#fff8e8` silhouette at alpha 0.82, 80 ms pulse, edge-triggered only, ≥ 334 ms between starts (≤ 3 Hz); off under `opts.motion`; no `ctx.filter` anywhere.
- Faint: cached grayscale variant, rim off, body alpha 0.45; no runtime `grayscale()` filter.
- Protect: alpha `0.55 + 0.15·sin(now·8)` (1.27 Hz) instead of 3.18 Hz; static 0.60 under motion; ring `#fff8e8` 2 px r 1.30r. Shield star 1.45r/1.30r `#78f8c8`; rotation frozen under motion. Mega hue frozen 285° under motion; gmax/boss static aura unchanged.
- Status: no body tint; under-ring at shadow centre, radii `0.98r × 0.34r`, 2 CSS px stroke alpha 0.90, colour `STATUS_UI.dot` + dash per status; 3-letter badge 30×11 ink panel `rgba(43,35,56,0.92)` with `#fff8e8` text and 3×6 swatch. Precedence flash > faint > roll > protect > status > shiny.
- Shiny: alternate image + warm rim + 4-point glint `#ffe08a` 7 CSS px, one 180 ms window per 1.8 s (0.56 Hz), static alpha 0.85 under motion; no body recolour. Glint suppressed during flash.
- Fallback (missing/broken sprite or build budget spent): plain-crop source this frame; if no image, type-colour disc + 2 px ink ring + code; never throw.

### 6.2 Cache and performance

Prepared entry per loaded image: `{status, box:{x,y,w,h}, mask}` computed once with one pixel read. Variant key `src|B|inkMode|rimSide|warm|faint` for ink, `src|B|F` for flash; include `SPR_TREATMENT_VERSION`. LRU caps 256 canvases and 24 MiB; build at most 2 variants per frame; plain-crop fallback while pending. Harness 30 entities ≈ 1.2 MB, live 10 s session target ≤ 6 MiB. No per-frame `getImageData`, gradients, filters, `shadowBlur` or new full-canvas pass. `prepStats()` returns `{prepared, variants, bytes, hits, builds, maxVariants, maxBytes}`.

### 6.3 Module contract

`public/js/sprite-style.js` exports frozen `SPRITE_STYLE` and `LIGHT`, `PULSE_MAX_HZ=3`, `SPR_TREATMENT_VERSION=1`, pure helpers `zFor(r,W,H)`, `bucketFor(S0)`, `spriteScale(r,w,h,factor=2.7,sc=1)`, `snapAnchor(ax,ay,{cx,cy,z,W,H,dpr,sx,sy})`, `darkGroundFor({biome,tile})`, `rimAlphaFor({warm,dark,faint})`, `shadowFor(r,{step,kind})`, `statusRingFor(status)`, `flashGate({motion,fl,prevFl,hurtAge,sinceStart})`, `modulationFor({flash,faint,roll,protect,status,shiny,boss},now,{motion})`, `glintAlpha(now,id,{motion,flash})`, `depthOrder(a,b)`. `tokens.js` imports/aliases ink/shadow for consistency; `sprite-style.js` must not read DOM at import. Add to `tsconfig.json` include and runtime scan compatibility (ES2022, no `toSorted`, etc.).

## 7. Effects — Stamped Ink

Owner: fx-vfx workstream (`public/js/fx-theme.js`, `public/js/art/fx.js`, FX portions of `render.js`, `public/js/feedback.js`, `public/js/net.js`, `public/js/offline.js`, tests).

### 7.1 Tokens and primitives

- Master aliases: `ink #2b2338`, `paper #fbf6e4`, `white #ffffff`, `ballRed #e83030`, `super #f86030`, `resist #c8c8c8`, `level #f8d030`, `capture #f8e030`, `captureRed #f85858`, `heal #4fc46a`, `healCore #d8f8e0`, `buff #f8b030`, `debuff #6090f8`, `shield #78f8c8` (fill alpha 0.15), `danger #c4302f` (use master red for telegraph/lock rings where readable, or `#f83838` only inside thin rings with ink under-stroke), `br #c060ff`, `brFill rgba(110,30,160,0.30)`, focus `#5890f8`, magic `#d8a8ff`, orbExp `#f8f0a0`, orbXp `#c0e8ff`, orbMega fixed `#e060e8`, orbDmax `#f84060`, reticle `rgba(255,253,246,0.85)`. No `#202020`, `#383838`, `#e83838` in FX.
- Label fills vs ink all ≥ 4.5: white 15.00, paper 13.86, level 10.04, resist 8.96, heal 6.74, buff 8.03, debuff 4.89, super 4.79. `TYPE_COLORS` fills for 13 light types ≥ 4.88 vs ink; five deep types (fighting 2.64, poison 2.67, ghost 2.53, dragon 2.58, dark 2.27) keep their fill but must carry a white/paper core detail and ink keyline.
- Impact Stamp device: outer star `(R, ratio·R, n, rot)` filled core, ink stroke 3 screen px, inner star at 0.58R ratio .42 filled type fill rotated `rot+0.3`, centre dot 0.16R core. Used by pop/melee/KO/catch/raid.
- Every shape has ink keyline: filled paths stroke ink `+4/z` then fill; stroke paths ink under-stroke then colour; beam ink `w+4/z`, body `w`, core `0.35w`. Keyline widths (screen px): fine ink 4 / colour 2; standard ink 7 / colour 3; bold ink 10 / colour 6; text16 paper 6 / ink 4; text8 paper 4 / ink 2. No `shadowBlur`, bloom or additive blending; flat halo discs only.
- `TYPE_FX`: 18 type entries with fill = `TYPE_COLORS[t]`, core = `LIGHT[t]` from existing renderer map, deep flag for fighting/poison/ghost/dragon/dark, unique codes N,F,W,E,G,I,FT,P,GD,FL,PS,B,R,GH,D,DK,S,FA, and silhouette families (star/disc/triangle/bolt/leaf/pebble/arcs/rings/wobble etc.) defined in `.loop/swarm/6/fx-vfx/REPORT.md` §3.4. Unknown type falls back to normal without throwing.
- Per-class specs (lifetimes, geometry, particle counts) follow `.loop/swarm/6/fx-vfx/REPORT.md` §3.6–3.7, with `FX_LIFE` keys: ball .4, free .55, catch 1.6, raid 1.6, melee .28, aoe .45, quake .7, self .6, shield .4, weather 1.2, beam .32, strike .5, boom .6, zone .3, pop .3, dmg .9, ko .9, evo 1.4, lvl 1.2, stat .8, txt min(1.7, 1.0+0.03·max(0,len−12)), form 1.4. `lifeFor(f)` implements it. Server/shared simulation is untouched; `addFx` does not mutate inputs.

### 7.2 Layer order (back to front)

1. Clear `#54806c` + terrain chunks/inline + edges.
2. Buildings, town labels/plates, static town glow, building shadows.
3. Hazard zones `snap.z` (floor decals).
4. BR ring decal `snap.br` moved here from after entities; floor decal with ink keyline.
5. Orbs (static §5.3).
6. Ground pre-pass: entity/tail/ball shadows and auras, feet-keyed order.
7. Tails and bodies (with sprite treatment, tall grass overlays, shield/protect/glint/HP/name/status).
8. Projectiles + ball-in-flight moved above mons (trail up to 6 samples, reduced 3; halo + silhouette).
9. Screen-space overlays: biome dark/vignette, continuous day/dusk/night, weather.
10. World FX shapes + particles moved after overlays; re-enter camera transform.
11. Screen-space labels (damage numbers, callouts, stat plates, zone/strike code plates) with safe-rect clamp.
12. Reticle, touch stick, minimap.

State hygiene after each draw: `globalAlpha=1`, `globalCompositeOperation='source-over'`, `filter='none'`, `textAlign='left'`, empty line dash, transform `[dpr,0,0,dpr,0,0]`.

### 7.3 Labels, outcome grammar and typography

- Screen-space only; tiers: T1 16 px for primary values/callouts (`9999!`, `No effect`, `(6)`, `Lv UP!`, `Gotcha!`, `RAID CLEAR!`), T0 8 px only for tags and long auxiliary text. `Press Start 2P`; cached measureText map.
- Outline stack: T1 paper 6 / ink 4 then fill; T0 paper 4 / ink 2 then fill; `lineJoin='round'`; snapped integer origin.
- `damageStyle(f)` and unchanged `damageLabel(f)` semantics: normal `v` white; super `v!` `#f86030` + `CRIT`/`xN` tags (8 px gold); crit neutral `v` white + `CRIT`; combo `v` fill base + `xN`; resisted `(v)` `#c8c8c8`; immune `No effect` `#c8c8c8`; heal `+v` heal (reserved). Non-colour cues: `!`, `(v)`, `No effect`, `CRIT`, `xN`, `UP`/`DOWN` triangle, type codes and silhouettes. Resisted marker in `feedback.damageLabel` (`6▽` or equivalent ASCII-safe suffix documented in tests) keeps existing strings for `24!`, `33! CRIT`, `5 x3`, `No effect` unchanged.
- Rise 28 px over first 45% of life, hold 0.55, fade after; reduced motion rise 0. Per-target stack max 6 slots; global label cap 32 (8 priority + 24 dynamic).
- T1/T0 safe rects: desktop `[272,46,1030,730]` (chat `[320,486,1030,730]`), 360×640 `[8,258,352,478]`; labels never overlap HUD panels; long text truncates with `...`.

### 7.4 Caps and motion policy

`FX_CAPS = { shapes:48, priorityShapes:16, labels:32, priorityLabels:8, labelSlots:6, partsHigh:1000, partsLow:400, perEvent:24, emitPerFrame:240, trails:6, trailReduced:3, detailedProj:24, drawnProj:96, detailedZones:12, drawnZones:64, fullOrbs:48, drawnOrbs:96, entities:48, weatherHigh:160, weatherLow:50, nightLights:20, mapEntries:256, backlog:96, dialogQ:12 }`.

- Shapes: pushCapped/priority eviction (priority kinds: strike, zone, shield, self, catch, raid, lvl, evo, form, ko); labels 8 priority + 24 dynamic, per-target 6 slots; particles replace oldest in place at 1000/400 cap, per-event max 24, per-frame emission cap 240; `net.js`/`offline.js` fx backlog cap 96; stale maps (`hurt`, `ent`, `tails`, `anim`, `shakes`) cap 256 and prune; `dialogQ` cap 12. No pooled allocator yet (V5); V1 must cap and compact in place.
- `motionPolicy(opts)` matrix: high default all on; `particles:'low'` keeps flash/shake/wobble, hit particles ×1/3 (≤8/event), decor particles ×1/3, parts cap 400, weather drops 50; `motion:true` disables flash/shake/wobble/expand/spin/bob/pulse, sets final geometry/fade only, hit particles ×1/3, decor 0, parts 400, weather drops 0 (tint only), trails 3, label rise 0; `shake:false` disables shake/wobble only. Gameplay is identical in every mode.
- Flash: sprite silhouette 80 ms, ≥ 334 ms rearm, edge-triggered; `v=0`/`e=0` shows label but no flash, hurt, sparks or shake. Pulses ≤ 2 Hz: strike ring 2 Hz, zone bubbles 0.8 Hz, lock reticle 1.27 Hz, protect 1.27 Hz, fog 0.08 Hz, form hue 1.43 Hz, mega orb fixed in V1. No full-screen flashes.
- Particle counts per event: dmg 7 (14 super/crit); beam 12; aoe 24; quake/boom 22 (18+4 dust); self 18; zone cast 6; pop 10; ko 20 (boss +4 = 24); catch/raid 24; free 12; lvl 14; evo/form 24; decor roll 10/rustle 4/splash 4/shake 6; fire spark 1 (gated); pick 6. `particleBudget(n, opts, cls)` clamps and returns 0 for invalid input.
- `feedback.js`: keep `prefersReducedMotion`, `shakeAllowed`, `damageLabel` semantics; extend `hitFlash({motion,fl,hurtAge,flashAge=0,rearm=Infinity})`; export `FLASH={ms:80,rearmMs:340}` and `motionPolicy(opts)`; add `motionOK`, `motionMode`, `nextMotion` for the DOM dataset; existing four tests stay green (update only if resisted marker added; announced in test changes).

### 7.5 FX tokens module

`public/js/fx-theme.js` is pure ESM, no DOM/window/performance at top level, no imports (or imports `tokens.js` if kept pure); it exports `FX_TOKENS`, `FX_STROKE`, `FX_SHADOW`, `FX_TEXT`, `FX_FLASH`, `FX_CAPS`, `FX_LIFE`, `FX_LIGHT`, `FX_STATUS`, `TYPE_FX`, `FX_CLASS`, plus `fxColors`, `typeCode`, `lifeFor`, `alphaAt`, `easeOutCubic`, `easeOutQuad`, `pulse`, `damageStyle`, `textStyle`, `labelTier`, `particleBudget`, `damageSlots`, `safeRect`, `fxTier`, `pushCapped`. Type copies are parity-tested against `shared/rules.js`; `LIFE`/`LIGHT`/`STATUS`/type maps have one source. Any FX ink constant must equal `OUTLINE.color` `#2b2338`.

## 8. HUD and menus — Field-guide cards

Owner: hud-ui workstream (`public/css/app.css`, `public/index.html`, `public/js/main.js`, `test/theme-static.test.mjs`). Accessibility-motion appends the focus/reduce CSS after EOF in R3.

### 8.1 Token consumption and surface grammar

- `public/css/app.css` `:root` becomes exactly the 81 `--pk-*` variables from §3.1 (string-equal to `cssVars()`); no extra `:root` variables; z-index values are literal integers; old `--ink/--line/--paper/--red` and all `--hud-*` fallback names are removed. No raw hex/rgb outside `:root` in `app.css`; no raw hex/rgb in `main.js` or `index.html`; no inline `style=`.
- Panel `.box`: paper `#fbf6e4`, ink `#2b2338` 3 px border, radius 6, `inset 0 0 0 2px var(--pk-paper), inset 0 0 0 4px var(--pk-trim)`, `2px 3px 0 rgba(43,35,56,.42)` shadow, padding 10×12. `#areaSign` uses a 3 px paper + 3 px trim inset; `#worldMap`/`#areaSign` 4 px ink border where specified.
- Buttons `.btn`: paper, 3 px ink, radius 4, 8×12 padding, `2px 3px 0 #2b2338` lip; hover `--pk-gold-tint`; active `translate(1px, 2px)` + `1px 1px 0`; `.primary` red `#c4302f` + `#fffdf6` (hover `--pk-red-hover`); `.br` purple `#7838c8` + paper (hover `--pk-purple-hover`); `.sel` gold + ink; `:disabled` sunken + `--pk-disabled-fg` (5.48:1) + muted border, no shadow. Only Free-for-all is red primary and Battle Royale purple primary; the four other modes are secondary. `.btn.small` 8 px.
- Move cards `.move`: `paintType(el, t)` sets `--pk-type-bg/-fg/-sub/-mask` from `TYPE_UI`; defaults for dodge are `--pk-slate`/`--pk-on-dark`/`--pk-gold-tint`/`--pk-cd-mask-deep`. Background `--pk-type-bg`, colour `--pk-type-fg`, 3 px ink border, radius 6, 8 px text, 4 px `--pk-type-sub` bottom strip, `2px 3px 0` shadow, no text-shadow, `isolation:isolate; overflow:hidden`. `.k`/`.ty` 8 px `--pk-type-sub` opacity 1; `.ty` margin-top 4, 2-line clamp on phone. `.cd` absolute full-width bottom, `background: var(--pk-type-mask)`, `z-index:-1` (behind text); no transition on height. `.move.empty` sunken/disabled-fg.
- Badges `.badge`: `--pk-type-bg`/`--pk-type-fg` from `TYPE_UI` or `STATUS_UI`, padding 1×4, radius 2, 8 px, uppercase; status badges print 3-letter code; weather badge uses `paintType`; streak badge `.amber` (amber + ink). `.jBadge.got` uses `typeUi(t).deep` (≥5.29 on surface), `.jBadge` rest `--pk-muted`.
- HP/XP/quest/stat bars: track `--pk-track` `#3d3348`; fills `--pk-hp-high/mid/low` (`#4fc46a/#f8d030/#f0564a`), `--pk-xp` (`#40c8f8`), `--pk-quest` (`#f8b030`), stat hi/mid/lo (`#4fc46a/#f8d030/#f08a3c`); thresholds DOM `ratio > 0.5` ok, `> 0.2` warn, else low; `.hpbar b` amber chip with ink text (7.19:1), no shadow; `.bar` 8 px tall; `.q .qb` 6 px; pips track + `--pk-info` on.
- Feed/toast/BR/chat: `#feed div` `--pk-feed-bg` + on-dark radius 4, `.boss` overlay-feed; `#toast` `--pk-toast-bg` + on-dark; `#brBox` purple-deep + on-dark with 2 px ink; `.hot` overlay-danger; `#prompt` gold + ink 3 px border, radius 4, shadow, max-width `min(92vw, 520px)`; `#chatLog` `--pk-chat-plate` + on-dark + 1 px ink shadow, padding 4×6, radius 4; `.sys` gold-tint; `#spectate` paper panel with name in `--pk-blue`.
- Overlays `#settings`, `#death`, `#worldMap`, `#dex`, `#journey`: fixed inset 0, `place-items: safe center`, `--pk-scrim`, padding 16, overflow auto. Z-index scale: HUD 1, feed 2, area sign/ups 3, prompt/brBox/spectate/info/chat 4, dialog 5, banner 6, toast 7, learn 8, dex/journey/worldMap 10, settings 20, death 30.
- `#worldCanvas`: 4 px ink border, radius 6, shadow-dom, pixelated; `#mini` same frame at 160×160 desktop / 100×100 phone / 84×84 landscape; `#mapPanel` paper panel with inset ring; `.mapRow` separator `--pk-rule`; `.mapRow.here b` red; `.mapStat/.mapList` ink-soft.
- `#death`: `#deathMsg` 16 px 1.5 ink (inline style removed, class `death-msg` or id rule), `#lifeStats` 8 px ink-soft, `#deathSub` 8 px ink, `#death h3` 16 px, `#bestRuns` 8 px with `.mine` red; picker follows menu rules; `#respawnBtn` primary with min-height 44 and disabled style.
- Typography: 8 px floor everywhere; 16 px display tier (`#dialog` desktop, `#deathMsg`, `.box h3`, `.card .head b`, `.setBox > b`, `#areaSign b`, `.jBadge` glyph, `#menu` logo clamp 32–56, `#banner` clamp 16–32). No 6/7/9/10/11/12/13 px literals; no `font-weight: bold`; no letter-spacing. Exact 8/16 swap may shrink some measured boxes; re-measure in R2/R4.

### 8.2 Start screen

- `#menu` uses `place-items: safe center`, radial scrim `--pk-scrim-top` → `--pk-scrim-bottom`, panel width `min(720px, 100%)`; `.box.stack` replaces the inline grid style on the menu box; `.pickWrap` grid `1fr 300px` (1 col ≤ 900), `.picker .grid` `repeat(auto-fill, minmax(88px, 1fr))`, gap 6, max-height 148 desktop / 164 phone; `.mon` surface, 2 px soft border, radius 6, 8 px, hover blue border/gold-tint, `.sel` red border + `#ffe8e0` + inset, `.locked` dim.
- `.actions3` 3 cols (1 col ≤ 900); `.profileRow`, `.pickTop`, `.joinRow` flex/grid with 8 px labels; `#joinLink` 8 px, `min-height` 38, selectable; `#joinCopyBtn` small; `#menuErr` red with `:empty { display: none }`; `.hint` 8 px ink-soft.
- Target at 1280×800: panel top visible and bottom ≤ 800 with all 6 mode buttons visible at scrollTop 0 (measured 720×762 at y 19..781 with leaf skeleton; re-check after 8/16 swap). At 360×640: no horizontal overflow, top visible, mode buttons reachable by scrolling; at 844×390 menu scrolls with safe center.

### 8.3 In-game HUD layout

Desktop 1280×800 anchors: `#me` top/left 10, width 260, padding 10×12; `#tools` top 10 left 282, `max-width: calc(100vw - 282px - 252px)`, flex-wrap, 6 px gap, buttons 32 px min-height; `#lb` top/right 10 width 232, padding 8×10, rows 8 px, `h3` 16 px; `#questBox` top 190 right 10 width 232; `#info` top 254 left 10 width 300, `max-height: calc(100vh - 464px)`; `#chat` bottom 240 left 10 width 300; `#ups` bottom/left 10 width 232; `#moves` bottom 10 centred `repeat(4, 150px)` gap 6; `#dodgeBtn` left `calc(50% + 320px)` width 90 height 72; `#mini` bottom/right 10 160×160; `#prompt` bottom 176 centred; `#dialog` bottom 84 centred width `min(560px, 92vw)` 16 px; `#learn` centred 460 wide; `#banner` top 30% with 8-way 2 px ink outline + `0 4px 0`; top-centre stack `#spectate`/`#brBox`/`#toast` at top 50, `#brBox` top 88 while `#spectate` visible (`:has`), `#areaSign` top 130, `#feed` top 200. Start panel fits 800; clear play rect x 10..1038, y 250..718 with `#ups`/`#chat` hidden; centre clear.

Phone block `@media (max-width: 900px), (pointer: coarse)` (flat, last occurrence of that literal, exact prelude, literal px, no nested braces/colon-in-values; keep `#moves` `repeat(2, 100px)`, `#me 186`, `#lb 144`, `#ups 136`, base `.move` padding literal):

| Selector                                      | Declarations                                                                                                                                                                |
| --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `#me`                                         | top/left 8; width 186; padding 6×8                                                                                                                                          |
| `#lb`                                         | top/right 8; width 144; padding 6×8; `h3` 8 px; `li:nth-child(n+6)` hidden                                                                                                  |
| `#questBox`                                   | display none                                                                                                                                                                |
| `#mini`                                       | top 122; right 8; bottom auto; 100×100                                                                                                                                      |
| `#moves`                                      | left auto; right 8; bottom 8; transform none; `repeat(2, 100px)`; gap 6 → x 146..352, y 498..632                                                                            |
| `#moves .move`                                | min-height 44; height 64; padding 6×6; `.ty` 2-line clamp; `.k` 8 px                                                                                                        |
| `#dodgeBtn`                                   | left 8; bottom 8; 80×64; min-height 44; no `right`                                                                                                                          |
| `#tools`                                      | top 240; left 8; right auto; bottom auto; width 138; max-width none; wrap; gap 4; buttons padding 4×2, min-height 44, line-height 1.25; `.kbd` hidden → 3×2 rows y 240..380 |
| `#ups`                                        | top 386; left 8; bottom auto; width 136; padding 6; max-height 126; overflow-y auto; `.up` padding 2×4, min-height 22                                                       |
| `#touchBar`                                   | display flex; gap 4; bottom 76; left 8; right auto; buttons padding 10×4, min-height 44 → y 520..564                                                                        |
| `#ballBtn`                                    | min-height 44                                                                                                                                                               |
| `#party`                                      | `repeat(2, 1fr)`; `.slot .key` hidden                                                                                                                                       |
| `#areaSign`                                   | top 240; left 148; right 8; width auto; translateY(-8px) → `.show` 0                                                                                                        |
| `#prompt`                                     | top 308 (use 314 if `#areaSign` 16 px title reaches past 300); bottom auto; left 148; right 8; transform none; white-space normal; max-width none                           |
| `#dialog`                                     | bottom 152; left/right 8; width auto; transform none; 8 px                                                                                                                  |
| `#feed`                                       | top auto; bottom 180; left/right 8; transform none; width auto; `div:nth-child(n+5)` hidden                                                                                 |
| `#chat`                                       | bottom 152; left/right 8; width auto                                                                                                                                        |
| `#info`                                       | top 328; left/right 8; width auto; max-height 142                                                                                                                           |
| `#learn`                                      | left/right 8; width auto; translateY(-50%)                                                                                                                                  |
| `#spectate`, `#toast`                         | top 8; left/right 8; transform none; max-width none; centered; nowrap ellipsis                                                                                              |
| `#brBox`                                      | top 240; left 148; right 8; transform none; padding 5×8; `#hud:has(#spectate:not([hidden])) #brBox { top: 240px }`                                                          |
| `.actions3`, `.row2`, `.actions`, `.pickWrap` | 1 column                                                                                                                                                                    |
| `.picker .grid`                               | max-height 164                                                                                                                                                              |

Phone clear rect target: x 148..352, y 240..498 (204×258) plus secondary band when `#ups` hidden; no persistent overlap among `#me`, `#lb`, `#mini`, `#tools`, `#ups`, `#touchBar`, `#moves`, `#dodgeBtn`; accepted transient overlaps: `#learn` over `#tools` (blocking), `#toast`/`#spectate` over top row, `#dialog` over `#ups`/`#chat`, `#info` over `#ups`, `#feed` under transient layers. Re-measure after 8/16 type; if `#me` grows to 240, shift `#tools`/`#ups` down or shrink `.slot img` to 32 while keeping `#touchBar` bottom 76 and `#dodgeBtn` bottom 8; adjust `#prompt` to 314 if `#areaSign` reaches past 300.

Coarse-pointer block `@media (pointer: coarse)` after phone block: `min-height: 44px` on `.btn`, `.btn.small`, `#tools button`, `#touchBar .btn`, `.setBox .actions .btn`, `.learn .opts .btn`; do not break layout.test parsing.

Landscape block `@media (max-height: 480px) and (orientation: landscape)` after coarse block (844×390): `#me` 240 wide at 8,8 with party slots 3×70×35 (img 26, `.slot` 2-col 26px/1fr, key hidden); `#lb` 200×109 at right 8; `#mini` 84×84 top 122 right 8; `#moves` 4×118 gap 6 bottom 44 centred (490×64 at x 177..667, y 282..346); `#dodgeBtn` 80×64 at 8, bottom 8; `#touchBar` at left 8 bottom 72 (38 px compact, U4 seam); `#tools` single row centred bottom 8 (25 px compact, U4 seam); `#ups` 240×74 top 202 left 8 scroll (2×3 grid); top strip `#spectate/#toast/#brBox` x 252..632 top 8 (`#brBox` top 48 when spectate visible); `#areaSign` x 324..520 y 48..108; `#feed` 338 wide y 112..182 (max 2 chips); `#dialog/#prompt/#chat` slot x 228..616 y 199..280; `#learn` x 252..632 y 8..168; `#info` 420×270 centred. Clear rect x 252..632 y 8..278 (380×270) plus band x 8..836 y 207..279; no persistent overlap. Safe-area insets and 44 px landscape targets are U4 seams.

### 8.4 JavaScript and HTML changes

- `public/index.html`: remove both inline `style=` (menu box → `class="box stack"`; `#deathMsg` → class/death rule); add `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />`; keep exact `/css/app.css` link, Google Fonts `display=swap`, all required ids, no `<style`. Wrap tool shortcut suffixes in `<span class="kbd">(I)</span>` etc. (needed for 360 tools fit; mute has no suffix). Add dialog roles/labels, canvas roles/labels, `aria-label` on `#chatIn`, `role="status"` on `#toast`/`#feed`, and viewport zoom per §9.
- `public/js/main.js`: import `THEME`, `MOTION`, `TYPE_UI`, `STATUS_UI`, `typeUi`, `statusUi`, `paintType`, `clearType` from `./tokens.js`; drop `TYPE_COLORS` import and local `STATUS`; card/moveList/weather badges use `paintType` + `code` text; stat/HP bars set class names (`hi/mid/lo`, `ok/warn/low`); status badges use `statusUi`; streak badge `.badge.amber`; team score uses `team-red`/`team-blue` classes with `--pk-red`/`--pk-blue`; move buttons use `paintType`/`clearType`; journey badge uses `typeUi(t).deep`; timers use `MOTION`; `applySettings()` and boot set `dataset.motion`; add `__pokeio.renderer`, `__pokeio.motion`, numeric FX telemetry additively. Keep inline width/% writes for bars/cooldowns and `#dodgeCd` height; keep frozen regions. After migration `main.js` has 0 hex/rgb and no `TYPE_COLORS`.
- `public/js/tokens.js` may expose `paintType`/`clearType`; `main.js` imports only tokens (not renderer helpers). `render.js` imports tokens in R3; `theme-static.test` accounts for import timing (test 2 runs after R3 or asserts both imports at final state).

### 8.5 HUD acceptance

- `node --test test/layout.test.mjs` passes after every phone-block edit; `test/theme-static.test.mjs` 4 pass; `node tools/ui-audit.mjs` PASS at 1280×800, 360×640, 844×390: zero persistent overlap/offscreen, zero under-44 targets on phone, play band ≥ 30% viewport height, focus ring pass, reduced-motion emulation pass, fonts-blocked pass; `node tools/contrast-audit.mjs` fail=0 min_ratio ≥ 4.5 both viewports; `hud-headless` 3 pass; `ui-audit` measures after 8/16 type swap so measured rects are final.
- Start screen at 1280×800 fits without scroll (panel bottom ≤ 800, all 6 mode buttons inside); 360×640 start has no horizontal overflow; phone persistent rects match §8.3 or better; accepted transient overlaps documented in `docs/SCREENSHOTS.md`.
- `shots` `start.png` and `start-360.png` visually reviewed: mode hierarchy clear (one red primary, one purple primary, four secondary), type chips legible, picker not clipping/overlapping hints, `joinRow` aligned.

## 9. Accessibility, focus and motion requirements

Required in V1; full keyboard map, roving tabindex, live regions and mobile safe areas remain U2/U4.

- Contrast: every V1-touched text/surface pair meets 4.5:1 (3:1 for large/UI/bars/focus) with ≥ 0.05 margin; `CONTRAST` table ≥ 54 pairs; all 18 `TYPE_UI` cards and 8 `STATUS_UI` chips checked by `test/tokens.test.mjs`; no white-on-amber/white-on-type regressions.
- Non-colour cues: `TYPE_UI.code` 3-letter marks, status codes, damage outcome grammar (§7.3), `YOU ` / `AI` name prefixes, `.mon.sel` check mark + `aria-pressed`, dex `aria-current`, leaderboard/end-list mine glyph, `HERE` map marker, `.mvRow.known` marker, `UP`/`DOWN` triangles, sound button unchanged. Colour alone is never the only state cue.
- Focus: append the `:focus-visible` rule from §3.5 after all other rules; ensure picker/dex scroll containers have 8 px padding so the ring is not clipped; never `outline: none` without replacement.
- Keyboard: un-hijack `Tab` (info stays `I`), guard hotkeys when target is input/select/textarea/button/anchor/dialog or settings is open, keep Esc overlay close working from inputs, LAN Enter-to-chat only from body/#game. Minimal overlay semantics: `#settings`, `#death`, `#dex`, `#journey`, `#worldMap`, `#learn` get `role="dialog" aria-modal="true" aria-labelledby`, focus moves into the dialog on open and returns to the opener on close; full trap/keymap stays U2.
- Zoom and labels: viewport `width=device-width, initial-scale=1, viewport-fit=cover` (remove `maximum-scale=1, user-scalable=no`); `#game` gets `role="img"` + text description; `#mini`/`#worldCanvas` labelled or `aria-hidden`; `#chatIn` aria-label; `#toast`/`#feed` `role="status"`; every generated `img` sets `alt`.
- Targets: `--tap: 44px`, `--tap-gap: 8px` tokens; V1 applies min-height 44 px on phone/coarse `.btn`, `.btn.small`, `#tools button`, `#touchBar .btn`, `.move`, `#dodgeBtn`, `#ballBtn`, inputs/selects, `label.chk`; desktop ≥ 24 px for `.up`; U4 retains safe-area, landscape prompt and remaining small targets.
- Motion: `applySettings()` sets `document.documentElement.dataset.motion = settings.motion ? 'reduce' : 'full'` (also at boot); add the CSS reduce block after all layout blocks (transitions/animations 0.01 ms/none, no button press transform, no area sign slide, no bar width transition) plus a first-paint `@media (prefers-reduced-motion: reduce)` fallback for `html:not([data-motion])` placed before the phone block. Keep `hitFlash` / `shakeAllowed` semantics; wobble gated by `shakeAllowed`; new V1 motion only via `motionPolicy` and `motionOK`. No full-screen flashes, pulses ≤ 2 Hz, no hue cycles faster than 3 Hz.
- Settings: existing `'settings'` key and keys preserved; safe try/catch parse; add `motionUser: true` only when the user toggles the checkbox; migration treats stored `motion` with no `motionUser` as user-overridden; one matchMedia change listener updates only when not user-overridden. Full per-player persistence stays M5.4.

## 10. Verification, screenshots and performance

### 10.1 Test layers and files

| Layer                 | Files                                                                                                                                                                                                                                                                                                                                                                                                                                 | Runs in CI                      | Contract                                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Pure unit / static    | `test/tokens.test.mjs` (8), `test/theme-static.test.mjs` (4), `test/a11y.test.mjs` (4+), `test/art.test.mjs` (4), `test/visual-check.test.mjs` (9), `test/terrain.test.mjs` (pure TER-01..05 + skip-guarded headless), `test/sprite-style.test.mjs` (15+), `test/fx-theme.test.mjs` (10+), `test/env-art.test.mjs` (pure prop/building/orb/orb-shape), plus existing `feedback`, `layout`, `load`, `static`, `runtime`, `determinism` | yes                             | No DOM or data imports in pure tests; ES2022 / Node 20 floor; read repo files with `fs`/`path.join(ROOT,...)`. |
| Headless skip-guarded | existing `test/playloop.test.mjs`; new `test/hud-headless.test.mjs` (3), `test/a11y.browser.test.mjs` (H1–H5), `test/terrain.test.mjs` headless parts (TER-05/06/08), `test/sprite-check` headless parts, `test/fx.test.mjs` (P1–P3, I1–I4)                                                                                                                                                                                           | skip when data or Chrome absent | Copy the `playloop.test.mjs` Chrome lookup, `PORT=0 QUIET=1 BOTS=0`, stdin `quit\n`, skip pattern.             |
| Local browser tools   | `tools/shots.mjs`, `tools/visual-check.mjs`, `tools/ui-audit.mjs`, `tools/contrast-audit.mjs`, `tools/frame-budget.mjs`, `tools/sprite-check.mjs`, `tools/terrain-stats.mjs`                                                                                                                                                                                                                                                          | no (runs locally)               | Run serially; never overlap two Chrome runs; exit 1 on own FAIL.                                               |

Expected local `npm test`: baseline 145 + at least 30 new Node/static tests + 3 HUD headless tests, zero fail and zero skipped when data+Chrome exist. CI has no data/Chrome and skips browser tests while all pure/static tests must pass. No new runtime dependency; only `ws` in `package.json`.

Core contract checks to encode:

- `tokens.test.mjs`: 81 CSS vars string-equal `CSS_VARS` and `:root`; zero unresolved `var(--pk-*)`; zero legacy `--ink/--line/--paper/--red`; zero raw hex/rgb in `app.css` outside `:root`, `index.html`, `main.js`; 54 contrast pairs ≥ min; `TYPE_UI`/`STATUS_UI`/`TYPE_STYLE` keys equal `TYPE_COLORS`, ratios pass, codes unique; luminance/contrast maths + seeded 2000-colour property loop. `theme-static.test.mjs`: single `:root`, no `@import`, font stack ends monospace, Google Fonts link keeps `display=swap`, `render.js`/`main.js` import tokens, no `getPropertyValue('--`, inline `style=` count 0, phone block flat/last with exact prelude, base `.move` padding literal px, raw colour budgets not increased. `a11y.test.mjs`: focus rule, reduce blocks, no unguarded `outline: none`, touch targets declare 44 px, motion helpers/dataset/matchMedia present, no Tab hijack, viewport zoom enabled, non-colour cues present, codes/contrast. `art.test.mjs`: `art/*` modules import without DOM and export contract; tile key set equals HEAD; animated frame arrays length 2; `SHADOW.dy > 0` and mons/props consume shared `SHADOW`; `LIFE` keys/bytes identical where frozen.
- Terrain tests TER-01..08 per `.loop/swarm/6/terrain/REPORT.md` §6: palette/tile contracts, contrast/chroma against master ink (≥3.5 prop-bearing, ≥3.0 water/lava, muted S ≤0.45, spread ≤60 except lava base), pixel invariants (opaque grounds, ≤4 ground colours, ≤6 prop paints, detail band, SOLID ink on four sides, TALL/FLOWER no ink, byte-identical rebuilds), edgeRects synthetic maps, seamless screenshot gradient ratio ≤1.25, readability shares (groundShare ≥0.50, highChroma ≤0.08, luma 0.28–0.82; tunable within 0.45–0.60/0.10/0.40–0.82), shots + terrain stats, frame budget/chunk stats, no regressions.
- Sprite tests: frozen constants/light vector; bucket table; shadowFor exact rows/kinds/no NaN; spriteScale; snapAnchor device-integer invariant across z/dpr/viewports; zFor; darkGroundFor/rimAlpha; flashGate edge-only/rearm/motion; modulation precedence; status ring codes/colours; glint alpha; depthOrder feet key; no `.filter=`/`grayscale`/`brightness` in render; cache byte cap; headless sprite-check pixels for ink ring (light and dark), rim upper-left after mirror, shadow offset/tint, flash 80 ms/334 ms/motion off, cache hits no rebuilds, cache ≤6 MiB live, styled-vs-plain delta ≤2.5 ms p95.
- FX tests: `fx-theme.test.mjs` U1–U10 (feedback legacy, type parity, damageStyle table, contrast/size, particle budget, motion matrix, tiers, caps/pushCapped, module hygiene, pure geometry/life); `fx.test.mjs` burst 5000 → caps (shapes 48, labels 32, parts 1000), overflow order deterministic, 600-frame stream expires to zero, reduced/low live offline, all kinds/types event pass, OS reduced motion, renderer does not mutate world/snapshot.
- Env-art pure tests: building canvases 64×64 (or metadata), emblem exact 13×13 and contrast, townTier counts, orb shapes IoU 0.635–0.640 ≤0.70, fallback chip, dual-ring contrast over MINI, MINI 25 entries 6-digit, no orb `now` dependence, `orbPulse`/`townPulse` return 0.
- `tools/*`: extend `browser.mjs` additively (`page`, `errors`, `send`, `metrics`, `screenshot`, `setMedia`, `setTouch`, `setCacheDisabled`, `intercept`, Chrome candidate list) for headless tests; `shots.mjs` keeps its private CDP client and gains flags `--out`, `--repeat 2`, `--allow-fallback-font`, `--keep-repeat`, `--json`, `--help`, the Tier 0 virtual-clock/seeded-PRNG harness, the 9-shot matrix, network/font/error/stall hard failures, `meta.json`, repeat gate, `.baseline` overwrite guard and terrain stats lines; `visual-check.mjs` is a zero-dep Node module/CLI exporting decoder (`crc32`, `decodePng`, `pngStats`, `dhash64`, `ahash32`, `hammingHex`, `diffImages`, `paletteShare`, `parseCssColor`, `contrastRatio`, `auditContrast`) with `--before/--after/--expect/--require-diff/--palette/--write-manifest/--verify/--stats`; `ui-audit.mjs` rects/overlap/play-band/targets/focus/reduce/font-blocked; `contrast-audit.mjs` computed-style contrast both viewports; `frame-budget.mjs` additive `--save/--compare/--json`, exit 1 on FAIL, `--plain` sprite mode, sprite prep stats, optional night/stress scenario, keep printed lines stable.

### 10.2 Screenshot and visual acceptance protocol

Adopt the deterministic capture protocol from the screenshots-qa workstream (supersedes the earlier 4-shot + reference-frame sketch). The protocol fixes the real defects in the old tool: different random seeds made before/after incomparable, `after/game.png` passed with no player mon at centre, errors were not fatal, and the 1280×800 menu clipped its bottom row.

- **Capture harness (Tier 0, zero game-code edits):** `tools/shots.mjs` injects a `Page.addScriptToEvaluateOnNewDocument` harness that pins `Math.random` to a seeded PRNG (mulberry32, seed in `SIM`), replaces `performance.now` / rAF timestamps / timers / `Date.now` with a virtual clock stepping exactly 15.625 ms (60 sim ticks per 64 frames), starts frozen, reseeds on the `#offlineBtn` click after neutralising audio noise draws, pins starter via `localStorage.sp`, sets `localStorage.settings` per shot, kills CSS transitions, and waits for `Press Start 2P` to load. Fresh profile and `Storage.clearDataForOrigin` before every `goto`. **Before clicking `#offlineBtn`, run a mandatory 16-frame virtual pre-click settle** (the attract loop must have drawn once; clicking before the first attract draw reproduces the old bug where the player was never drawn and could hang at 100% CPU). Every CDP wait/runUntil has a hard 30 s real-time timeout. If `--repeat 2` fails to reproduce identical state/pixels, use the Tier 1 fallback hook in `main.js` (`?seed=&sp=&stopAfter=`) owned by the HUD workstream; Tier 2 real-time tolerance only as a labelled last resort.
- **Determinism promise:** L1 state equality plus L3 metric tolerance; same-machine repeat identity is verified by `--repeat 2` → `DETERMINISM identical=N/N verdict=PASS`, never claimed across machines. Committed `sha256` values are provenance hashes.
- **Shot matrix (9 per set, dpr 1; canonical frame timing):** start/menu shots capture at virtual frame 64 (1.0 s); in-game shots capture at **virtual frame 200 (3125 ms, ~187 sim ticks)** so the 3 s spawn-protection alpha blink (`render.js:1326`) is over and the player is fully opaque. Required — `start.png` 1280×800, `start-360.png` 360×640 mobile, `game.png` 1280×800, `game-360.png` 360×640 mobile, `battle.png` 1280×800 (scripted slot-1 beam cast at frame 200, captured at castFrame + 4; fallback `game-120.png` documented if no default-unlocked starter has a beam slot 1), `settings.png` 1280×800 (settings overlay open at frame 200); recommended — `biome.png` 1280×800 (different biome, seed B), `motion.png` 1280×800 (reduced-motion media + setting, same seed A); optional — `mobile-landscape.png` 844×390. Seeds and starter are chosen from `data/game.json` by a read-only scan so at frame 200 the player is alive and ≥ 1 other living mon is inside the centre 60% of the 1280×800 camera rect; actual seed/biome strings are recorded in `meta.json` and asserted in shot state.
- **Before set:** capture `docs/screenshots/v1/before` in R1 on unmodified game code at `origin/master` with the new tool (same-tree two-step; no worktree needed because tooling changes do not alter game visuals). Do not write into historical `docs/screenshots/before/` or `docs/screenshots/after/`. Mark `v1/before/.baseline` with the base commit and a do-not-overwrite note; `--out` is mandatory and must refuse any `.baseline`/`before` overwrite unless explicitly capturing the baseline.
- **After set:** capture `docs/screenshots/v1/after` with the same tool, seed, starter and matrix after V1 lands. Historical sets stay byte-identical; new PNGs live only under `docs/screenshots/v1/`. Add `docs/screenshots/` to `.prettierignore` so generated `meta.json`/`manifest.json` do not trip `format:check`.
- **Hard failures:** any page error/exception/console error, HTTP ≥ 400 or failed local request for `/data/`, `/sprites/`, `/items/`, `/js/`, `/shared/`, `/css/`, `/join` (sprite 404s are fatal; missing-on-disk placeholders allowed only if recorded in `meta.json`), font not loaded and not explicitly labelled `--allow-fallback-font`, missing required shot, state mismatch (starter/`#meName`, `battle.png` without fx or < 1 other mon in view, `settings.png` hidden, `biome.png` same biome as `game.png`, `motion.png` without reduced motion), **actor-presence assertion** (in `game`/`game-360`/`battle`/`biome`/`motion` centre box, pixels outside the declared terrain palette or entity HP-bar green pixels must meet the floor; a terrain-only frame like the old `after/game.png` fails), PNG signature/IHDR mismatch, < 20 KiB, ≤ 8 distinct IDAT bytes, stalled loop, clipped/overlapped HUD/menu. Any recurring hang on the early-click path is logged as a P0 loop-spin defect in BACKLOG, not worked around in the tool.
- **Visual check:** `tools/visual-check.mjs` uses Node built-ins only and exports `crc32`, `decodePng` (8-bit RGB/RGBA, filters 0–4), `pngStats`, `dhash64`, `ahash32`, `hammingHex`, `diffImages`, `paletteShare`, `parseCssColor`, `contrastRatio`, `auditContrast`, `main`. Commands: `--before docs/screenshots/v1/before --after docs/screenshots/v1/after --expect 1280x800,360x640,844x390 --require-diff 5 --palette "<declared palette>" --write-manifest docs/screenshots/v1/manifest.json`, then `--verify docs/screenshots/v1/manifest.json`, plus `--stats <png>`. Expected tail: `VISUAL-CHECK pairs=9 pass=9 fail=0 contrast_pass=<n> contrast_fail=0 verdict=PASS`, `VERIFY sets=2 shots=18 ok=18 fail=0 verdict=PASS`.
- **Rubric (R1–R14, numbers recorded in `docs/screenshots/v1/manifest.json` and `docs/SCREENSHOTS.md`):** R1 palette coverage ≥ 0.90 terrain / ≥ 0.85 HUD with declared palette; R2 one ink token across all outline sites; R3 HUD border/radius/colour tokens uniform; R4 sprite/prop outline share 0.003–0.04 and contour rule met; R5 shadow vector matches declared down-right `(0.18, 1.10)` for actors; R6 HUD shadows sign-match ground shadows (`dx > 0, dy > 0`); R7 every audited DOM text pair ≥ 4.5:1; R8 panel outer border/fill and bar ≥ 3:1 on bright and dark biome; R9 18/18 type chips have code/icon and ≥ 4.5:1; R10 zero clipping/overlap at 1280×800, 360×640, 844×390 including start menu (panel bottom ≤ 800 and all 6 mode buttons visible at scrollTop 0); R11 after beats before on same seeds (palette/outline/contrast/geometry; intentional layout changes listed); R12 reduced-motion layout parity (`motion.png` vs `game.png` rects ±1 px, white-flash share ≤ threshold); R13 non-regression gates + `--verify`; R14 capture hygiene (font, network, errors, PNG sanity, state assertions).
- **Additional local audits:** `ui-audit.mjs` (overlap=0, offscreen=0, targets_under_44=0, focus ring pass, reduce emulation, font-blocked run, play band ≥ 30% height, both viewports); `contrast-audit.mjs` (computed-style text pairs both viewports, fail=0, min_ratio ≥ 4.5); `test/hud-headless.test.mjs` (3 local tests); plus a skip-guarded browser test asserting the centred player's HP bar/actor is drawn after 200 frames with the pre-click settle (the old early-click path failed this). These are kept alongside the 9-shot evidence and do not replace it.
- **Manual visual checklist:** teal water with visible foam against sand; muted authored grass/hill/cave/snow floors with no visible tile grid; inked solid props/buildings with down-right contact shadows and no transparent HOUSE rows; 64×64 village hamlets distinct from Centers; disc `e` vs rhombus `x` pickups with ink rings; every mon has a continuous ink contour (light/dark mode by tile) and warm upper-left rim; shadows sit down-right under every grounded entity and never paint over other sprites; damage/status labels legible at 360 px with ink/paper rims; HUD cards use paper/ink/gold grammar, type cards are legible, start screen fits 1280×800, 360 px persistent HUD has zero overlaps, 44 px touch targets, focus ring visible, reduced-motion state works, battle shot shows a cast effect and ≥ 1 other mon.

### 10.3 Performance acceptance

Baseline saved before edits: `node tools/frame-budget.mjs --json --save .cache/v1/frame-before.json` (documented 3.8 ms harness p50/p95, live work 5.5 ms; fresh runs 3.9–4.8 ms). After edits run alone (no other Chrome): `node tools/frame-budget.mjs --json --compare .cache/v1/frame-before.json --save .cache/v1/frame-after.json`.

| Metric                                             | Baseline                | PASS target                                                                                                                                              | Hard fail                                                |
| -------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Harness `draw` p95, 30/30 entities, 1280×800 dpr 1 | 3.8–4.8 ms              | ≤ 8.0 ms and delta ≤ +4.0 ms                                                                                                                             | > 16 ms or delta > +4.0 ms                               |
| Harness `draw` p99 / max                           | —                       | ≤ 12 / ≤ 25 ms                                                                                                                                           | > 16 / > 32 ms                                           |
| Ingest p95                                         | 0.1 ms                  | ≤ 0.3 ms                                                                                                                                                 | > 1.0 ms                                                 |
| Live `work.p95` (loop + HUD)                       | 5.5 ms                  | ≤ 10.0 ms and delta ≤ +5.0 ms                                                                                                                            | > 16 ms                                                  |
| Live rAF p95                                       | 16.71 ms                | ≤ 33.4 ms (advisory p50)                                                                                                                                 | > 50 ms                                                  |
| Sprites                                            | 147 loaded              | `loaded == cached`; prep bytes live ≤ 6 MiB; builds ≤ 2/frame; variants ≤ 256 / ≤ 24 MiB                                                                 | rebuild on redraw or memory cap breach                   |
| Terrain                                            | 672–6,076 tile blits    | chunk path: 4–40 chunk blits, tileBlits ≤ 120 settled, 0 chunk builds during settled 60 frames, bake p95 ≤ 8 ms; inline fallback ≤ 900 tileBlits desktop | chunk cap breach / missing chunk hole / bake p95 > 16 ms |
| FX caps                                            | none                    | shapes ≤ 48, labels ≤ 32, parts ≤ 1000 (≤ 400 low/motion), backlog ≤ 96, stale maps ≤ 256                                                                | any cap exceeded or NaN                                  |
| Offline                                            | HUD visible, 191 frames | started, no loop error, frames ≥ 60                                                                                                                      | loop error                                               |

Night overlay (`p95 ≈ 28 ms`) and minimap refresh (`20.8 ms`) are pre-existing costs outside the daytime harness; V1 must not add another full-canvas pass. If `frame-budget` fails after two focused fixes (e.g. outline caching, chunk cache, removing per-frame gradient/filter), roll back the offending wiring per §11.4; never merge red.

### 10.4 Required build-tick command summary

```
npx prettier --write <changed files>
npm run lint:syntax
npm run format:check
npm run typecheck
npm test
node tools/load-report.mjs                         # missing [], count >= 38, wire < bytes/2
node tools/shots.mjs --out docs/screenshots/v1/before --repeat 2   # R1, before game edits; 9/9 + DETERMINISM PASS
node tools/visual-check.mjs --verify docs/screenshots/v1/manifest.json   # after manifest written in R4
node tools/shots.mjs --out docs/screenshots/v1/after --repeat 2
node tools/visual-check.mjs --before docs/screenshots/v1/before --after docs/screenshots/v1/after --expect 1280x800,360x640,844x390 --require-diff 5 --palette "<declared>" --write-manifest docs/screenshots/v1/manifest.json
node tools/visual-check.mjs --verify docs/screenshots/v1/manifest.json
node tools/visual-check.mjs --stats docs/screenshots/v1/after/game.png
node tools/ui-audit.mjs
node tools/contrast-audit.mjs
node tools/frame-budget.mjs --json --compare .cache/v1/frame-before.json --save .cache/v1/frame-after.json
node --test test/playloop.test.mjs test/hud-headless.test.mjs
git diff --name-only origin/master -- shared/ server/          # empty
git ls-files data public/sprites public/items public/cries    # 0 paths
git diff --stat -- docs/screenshots/before docs/screenshots/after docs/screenshots/showcase.jpg  # empty
```

## 11. Build-tick execution plan

One PR from `origin/master` on `loop/iter-7-v1-art-direction`, built in four rounds inside one iteration with all ten workstreams active. Do not let two writers edit `render.js`, `app.css`, `main.js` or `index.html` concurrently.

### 11.1 Ownership matrix

| Workstream           | Rounds            | Create                                                                                                                                                                                       | Change (existing)                                                                                                                                                                                                                                                                                       | Must not touch                                                                            |
| -------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| art-direction        | R1, R4 review     | `public/js/tokens.js`, `public/js/art/geom.js`, `test/tokens.test.mjs`                                                                                                                       | none outside own files in R1                                                                                                                                                                                                                                                                            | `render.js`, `app.css`, `main.js`, `index.html`, `shared/`, `tools/`, `feedback.js`       |
| screenshots-qa       | R1, R2 review, R4 | `tools/visual-check.mjs`, `tools/ui-audit.mjs`, `tools/contrast-audit.mjs`, `test/visual-check.test.mjs`, `test/hud-headless.test.mjs`                                                       | `tools/browser.mjs` additive for headless tests; `tools/shots.mjs` Tier 0 harness + 9-shot matrix + `--out/--repeat/fail-on-error/meta/.baseline guard`; `docs/SCREENSHOTS.md`; `.prettierignore` adds `docs/screenshots/`                                                                              | `public/**`, other tests, `frame-budget.mjs`, historical screenshots                      |
| perf-frame-budget    | R0 baseline, R4   | `.cache/v1/*` (ignored)                                                                                                                                                                      | `tools/frame-budget.mjs` additive (`--save/--compare/--json/--plain`, exit 1 on FAIL, prep stats); `docs/FRAMEBUDGET.md`                                                                                                                                                                                | `public/**`, `shared/**`, screenshots                                                     |
| terrain              | R2                | `public/js/terrain-palette.js`, `public/js/terrain-tiles.js`, `test/terrain.test.mjs`, `tools/terrain-stats.mjs`                                                                             | none in R2                                                                                                                                                                                                                                                                                              | `render.js`, `tokens.js`, `app.css`, `main.js`, `shared/**`                               |
| environment-props    | R2                | `public/js/env-theme.js` (buildings/orbs/town constants), `public/js/art/props.js` (buildings/village/town label/orb drawing helpers), `test/env-art.test.mjs`                               | none in R2                                                                                                                                                                                                                                                                                              | `render.js`, `tokens.js`, `app.css`, `main.js`, `shared/**`                               |
| sprites-mons         | R2                | `public/js/sprite-style.js`, `public/js/art/mons.js` (prepared-sprite cache, contour/rim/flash/faint variants, shadow/depth helpers), `test/sprite-style.test.mjs`, `tools/sprite-check.mjs` | none in R2                                                                                                                                                                                                                                                                                              | `render.js`, `tokens.js`, `fx.js`, `terrain-tiles.js`, `shared/rules.js`                  |
| fx-vfx               | R2                | `public/js/fx-theme.js`, `public/js/art/fx.js` (ball/orb/zone/proj/melee/drawFx/particles helpers), `test/fx-theme.test.mjs`                                                                 | `public/js/feedback.js` (additive motion helpers/hitFlash extension/damage marker; single writer), `public/js/net.js` + `public/js/offline.js` backlog cap only                                                                                                                                         | `render.js`, `feedback.js` existing exports' semantics, `tokens.js`, `shared/**`          |
| hud-ui               | R2                | `test/theme-static.test.mjs`                                                                                                                                                                 | `public/css/app.css` (tokens + restyle + phone/landscape layout, flat phone block last), `public/index.html` (inline styles/classes/ids/labels), `public/js/main.js` (tokens, type cards, status, motion dataset, HUD helpers; frozen `__pokeio` keys, `loop()`, `setupCanvas` line, settings handlers) | `render.js`, `feedback.js`, `shared/**`, `tools/**`, `share.js`                           |
| accessibility-motion | R2 audit, R3      | `test/a11y.test.mjs`, `test/a11y.browser.test.mjs`                                                                                                                                           | R3 append-only `public/css/app.css` after EOF (focus ring, reduce blocks, first-paint fallback), `public/index.html` ARIA/dialog labels/viewport only if not already satisfied, `public/js/main.js` only via listed hooks owned by hud-ui in R2 or a follow-up single-writer patch                      | `render.js`, `tokens.js`, `tools/**`, phone block geometry                                |
| integration lead     | R3                | `test/art.test.mjs`, `test/fx.test.mjs`                                                                                                                                                      | `public/js/render.js` only in R3 (imports, delegate old draw paths to `art/{geom,props,mons,fx}.js`, camera snap/grade, depth order, layer order, token consumption, `__pokeio.renderer/motion` seam via hud-ui hook)                                                                                   | `shared/**`, `server/**`, `app.css`, `index.html` except seams, `feedback.js`, `share.js` |
| director             | R0, R5            | `docs/loop/designs/v1-art-direction.md` (this file)                                                                                                                                          | `plan.md`, `docs/loop/BACKLOG.md`, `CHANGELOG.md`, `.loop/state.md`; git/PR/CI/merge                                                                                                                                                                                                                    | `public/**`, `tools/**`, `test/**`                                                        |

### 11.2 Rounds and gates

- **R0 baseline (director + perf + QA):** clean tree at `origin/master`; run baseline gates; `frame-budget --json --save .cache/v1/frame-before.json`; confirm historical screenshots tracked.
- **R1 foundations (art-direction, screenshots-qa, perf):** add `tokens.js`, `geom.js`, `test/tokens.test.mjs`; add/modify browser/shots/visual-check/audit tools and `.prettierignore`; run `node tools/shots.mjs --out docs/screenshots/v1/before --repeat 2` on unmodified game code at HEAD (Tier 0 harness, 9 shots + `meta.json` + `.baseline`); capture baseline audits (expected FAIL) and store numbers. Gate G1: `npm test`, typecheck, lint, format, `load-report` clean; no existing `public/` file changed yet; `v1/before` has 9 shots and `DETERMINISM identical=9/9 verdict=PASS` (or documented Tier 1/2 fallback).
- **R2 parallel modules + HUD (all domain leads):** terrain files; env props files; `sprite-style.js`; `fx-theme.js` + feedback additions + backlog caps; hud-ui rewrites CSS/HTML/JS against tokens and implements layout; accessibility audit only; QA tooling review. Gate G2: `npm test` (existing 145 + new pure tests passing with old renderer), typecheck, lint, format, `theme-static`, `layout` green; new modules import in Node; render still old look.
- **R3 integration + a11y CSS + render tests (integration lead + accessibility + fx/sprites/terrain review):** wire `render.js` to tokens + `terrain-tiles.js`/`terrain-palette.js`, `art/props.js` + `env-theme.js` (buildings/orbs), `art/mons.js` + `sprite-style.js` (sprite treatment/depth), `art/fx.js`/`fx-theme.js` (layers/labels/caps); append a11y CSS and add `test/a11y.test.mjs`, `test/a11y.browser.test.mjs`; add `test/art.test.mjs`, `test/fx.test.mjs`, headless portions of terrain/sprite tests. Gate G3: full local gates green; playloop passes; smoke `frame-budget` PASS.
- **R4 verification and evidence (QA → a11y → perf → art-direction review, serial):** `node tools/shots.mjs --out docs/screenshots/v1/after --repeat 2`; `visual-check` compare/write manifest; `--verify`; `ui-audit`; `contrast-audit`; `hud-headless`; `frame-budget --compare`; update `docs/SCREENSHOTS.md` and `docs/FRAMEBUDGET.md` with measured numbers. Gate G4/G5: all rubric R1–R14 pass, `VISUAL-CHECK pairs=9 pass=9 fail=0 verdict=PASS`, `VERIFY sets=2 shots=18 ok=18 fail=0 verdict=PASS`, historical screenshots unchanged, no asset files tracked.
- **R5 bookkeeping and land (director):** update `CHANGELOG.md` (player-visible look), `docs/loop/BACKLOG.md` tick V1 with verified-here evidence, `plan.md` note (M5.4 rows only if proven; leave U2/U4 rows open), add follow-ups; final gates; commit; push; PR; wait green CI; squash-merge; ff master; state/journal; re-arm wake-up; release lock.

### 11.3 Conflict hot spots

- `public/js/render.js`: only integration writes in R3. New art lives in modules; render keeps thin delegations and frozen API (`Renderer(canvas, mini, data)`, `setMap`, `sprite`, `addFx`, `draw`, fields `imgs/parts/cam/W/H/dpr`). Keep static needles `setupCanvas(this.c` and `setupCanvas(canvas`; no new DPR sizing outside `canvas.js`/`setupCanvas`.
- `public/css/app.css`: hud-ui R2 writes once; accessibility appends only after EOF in R3. Phone block stays flat, last among `@media (max-width: 900px)`, exact prelude, literal px on measured selectors, base `.move` padding px. Run `node --test test/layout.test.mjs` after every edit. Landscape block comes after phone block before reduce block; reduced-motion block last.
- `public/js/main.js`: hud-ui only in R2; frozen regions `__pokeio` keys, `loop()`, `setupCanvas($('#worldCanvas')`, `saveShot`, settings handlers. Add `__pokeio.renderer`, `__pokeio.motion`, numeric FX telemetry additively.
- `tools/shots.mjs`: QA owns; keep existing callers (`frame-budget`, `latency`, `playloop`) working through additive flags/defaults; refresh the tool doc comment. Output `--out` is mandatory for V1 runs; default historical `after/` is never overwritten by a V1 run.
- Tile art: ship only the terrain table §4 for tile props; env-props ships buildings/village/orbs/markers only and must not add a second prop row table.
- Token aliasing: `fx-theme.js`, `terrain-palette.js`, `env-theme.js`, `sprite-style.js` may keep their slice constants for pure Node tests but values must alias master `#2b2338` / `#181028` / `#cfc7e8` / `#fff3c4` and be parity-tested; no duplicate ink/shadow literals in `render.js` draw paths.
- Screenshot baseline: capture `v1/before` in R1 after tooling lands but before any game-code edit; never run `shots.mjs` without `--out` against the historical dirs; `v1/before/.baseline` prevents overwrite.

### 11.4 Rollback and failure policy

No commit until G4; every rollback is local. Per workstream: `git checkout -- <owned files>` and delete only the new files listed above (`public/js/tokens.js`, `art/`, `terrain-*.js`, `env-theme.js`, `sprite-style.js`, `fx-theme.js`, new tests/tools, `docs/screenshots/v1`, `.cache/v1`). Never blanket `git clean -fd` because fetched assets in `data/` and `public/{sprites,items,cries}` are ignored and must stay. If a gate stays red after two focused repairs, revert the offending wiring or the whole uncommitted change per contract, record exact failure output in `.loop/state.md` and on the V1 line, release lock, and stop. If the full V1 cannot land cleanly in one build tick, split the PR by landing foundation + tokens + HUD/terrain first only if all V1 acceptance is re-scoped in BACKLOG explicitly; never merge a red or partially verified tree.

## 12. Definition of done for the build tick

1. All files in §11 exist, imported in the real client, no dead duplicate tables; `render.js` no longer contains local `LIFE`/`LIGHT`/`STATUS` maps or unfiltered `ctx.filter`; HUD has no raw colour literals outside tokens.
2. `npm test` local green (`fail 0`, `skipped 0` with data+Chrome), CI green (4/4 jobs), `typecheck`, `lint:syntax`, `format:check` clean, `load-report` clean, no new runtime dependency.
3. `docs/screenshots/v1/before` and `v1/after` each contain the 9-shot matrix + `meta.json` + (after) `manifest.json`; `shots --repeat 2` gives `9/9 ok`, `DETERMINISM identical=9/9 verdict=PASS`, `errors=0`, zero local HTTP failures, font loaded (or documented fallback); `visual-check` gives `VISUAL-CHECK pairs=9 pass=9 fail=0 verdict=PASS` and `VERIFY sets=2 shots=18 ok=18 fail=0 verdict=PASS`; rubric R1–R14 recorded; historical screenshots byte-identical.
4. `ui-audit` PASS (zero overlaps/offscreen/under-44/focus failures, play band ≥30%, both viewports); `contrast-audit` PASS (`fail=0`, min ratio ≥4.5); `hud-headless` 3 pass; visual checklist signed off with before/after notes.
5. `frame-budget --compare` PASS with harness p95 ≤8 ms preferred / ≤16 hard, live work p95 ≤10 preferred / ≤16 hard, deltas within +4/+5 ms, 30/30 entities, sprite cache within caps, terrain chunk stats within bounds.
6. `shared/` and `server/` untouched (determinism test 5 pass), zero tracked paths under `data/`, `public/sprites/`, `public/items/`, `public/cries/`; all reference-repo material remains idea-only.
7. `CHANGELOG.md`, `docs/loop/BACKLOG.md`, `plan.md` note, `docs/SCREENSHOTS.md`, `docs/FRAMEBUDGET.md` updated with verified-here commands and measured numbers; PR squash-merged; master fast-forwarded; state and wake-up updated.

## 13. Follow-ups recorded during design

- V2: glow sprites/trails, canopy/building depth overlays, projectile depth list, orb pickup pulse, full pooled FX allocator (V5).
- V4: animated tiles, biome tint overrides, orb light pools/vignette clear discs, night lighting performance rewrite, seed-based weather particles.
- Performance: minimap `refreshLocalMini` cold hitch (20.8 ms), pre-existing night overlay p95 ≈ 28 ms, raw `img` cache eviction.
- UI/accessibility: U2 full keyboard map/trap/live regions, U4 safe-area/landscape prompt/remaining targets, per-player settings persistence, global body type floor above 8 px, self-hosted font, photo stamp (`share.js`) restyle, replay page inline CSS parity.
- Cleanup: narrow desktop 901–960 px tools/chip overlap if retained by final HUD layout; `tsconfig` coverage for `public/js` pure modules; optional browser CI job if Chrome/data provisioning is acceptable.
