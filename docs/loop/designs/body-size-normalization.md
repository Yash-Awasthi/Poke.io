# Body size normalization — design specification

Status: build-tick specification (iteration 9), branch `loop/iter-9-body-size-normalization`.
Baseline: `3104ad2` (iteration 8 audio landed; `npm test` 398 pass / 0 fail, typecheck, lint:syntax, format:check clean).
Scope: binding `user_requirement.md` items 1–3 — size must not change with level; size is the Pokémon's actual species size from PokeAPI data; the scale is relative, log-like and order-preserving with no absurdly huge or tiny bodies.

## 1. Decision

Adopt the species height itself as the single body radius, passed through one normalized log-like function:

```
bodySize(h) = 10 + 46 * Math.log1p(clamp(h, 1, 1000) / 10) / Math.log1p(100)
```

`h` is the current form's PokeAPI height in decimetres (`data/game.json` → `pokemon[form].h`). The second argument is ignored. There is no level factor, no boss multiplier and no gmax multiplier: `p.r = bodySize(current form height)`. Gmax and mega forms use their own form height from data.

## 2. Problem

The old `bodySize(h, lvl)` in `shared/world/util.js` was `clamp(8 + 16 * ((h || 10) / 10) ** 0.6, 11, 80) * (0.85 + lvl * 0.003)`, and `recalc` in `shared/world/progression.js` added a gmax block (`min(max(r, bodySize(base.h, lvl) * 1.8) * 1.2, 130)`) and a boss multiplier (`r * 1.3`).

- Size grew with level: the `0.85 + lvl * 0.003` factor added +34.8% between level 1 and level 100 for every form, violating item 1.
- Width and boss flags inflated size beyond the species: gmax Charizard reached 96 at level 50 (124.8 as a boss); Wailord reached 92 at level 100 (119.6 as a boss). A player's size depended on progress, not species, violating item 2.
- The power-law shape with level, gmax and boss multipliers distorted hitboxes, melee/AOE reach, passive evade, dodge cooldown, pickup radius, camera zoom, sprite bounds and readability (violating item 3).

| form (h dm)          |       old r lvl 1 | old r lvl 20 | old r lvl 50 | old r lvl 100 | old special         |
| -------------------- | ----------------: | -----------: | -----------: | ------------: | ------------------- |
| joltik (1)           |             10.25 |        10.94 |        12.02 |         13.82 | —                   |
| pikachu (4)          |             14.70 |        15.68 |        17.23 |         19.82 | —                   |
| charizard (17)       |             25.59 |        27.30 |        30.00 |         34.50 | —                   |
| wailord (145)        |             68.24 |        72.80 |        80.00 |         92.00 | boss lvl 50: 104.00 |
| charizard-gmax (280) | 81.89 (gmax path) |        87.36 |        96.00 |        110.40 | boss lvl 50: 124.80 |

## 3. Formula, range and anchors

### 3.1 Landed implementation (`shared/world/util.js:99-105`)

```js
export const bodySize = (h, _lvl) => {
  void _lvl; // Compatibility arity: level must never affect size.
  const x = clamp(Number.isFinite(h) && h > 0 ? h : 10, 1, 1000);
  return 10 + (46 * Math.log1p(x / 10)) / Math.log1p(100);
};
export const BODY_SIZE_RANGE = Object.freeze({ min: bodySize(1), max: bodySize(1000), logCap: 1000 });
```

- The log term is 0 at `h = 1` and 46 at `h = 1000`, so the scale spans `10.95..56` world units, span 45.05, max/min ratio 5.114 (the old scale spanned 11..80 before level multipliers, ratio 7.27, and up to 169 with gmax/boss).
- Strictly increasing: proven over every integer height 1..1000 and over fractional grids. Equal heights give equal sizes; sorted order over all 1351 shipped forms is preserved exactly.
- Landed sanitisation: non-finite or `<= 0` input (`0`, negatives, `NaN`, `±Infinity`, `undefined`, `null`, numeric strings) falls back to 10 dm (`16.9088`), then the value is clamped to `[1, 1000]`. `0 < h < 1` clamps to 1; `h > 1000` clamps to 1000. The pure formula as written without the `Number.isFinite` guard would propagate `NaN` for `NaN`/`undefined`; the landed guard removes that path.
- `BODY_SIZE_RANGE` is frozen: `{ min: 10.949979151140278, max: 56, logCap: 1000 }`. `shared/sim.js:38` re-exports it; `render.js:1` imports `bodySize` from `/shared/sim.js`.

### 3.2 Anchor table (computed from the formula and confirmed bit-identical to landed `bodySize`)

| form                | h (dm) | h (m) | exact 4 dp | radius (2 dp) |
| ------------------- | -----: | ----: | ---------: | ------------: |
| joltik              |      1 |   0.1 |    10.9500 |         10.95 |
| pikachu             |      4 |   0.4 |    13.3537 |         13.35 |
| bulbasaur           |      7 |   0.7 |    15.2889 |         15.29 |
| charizard           |     17 |   1.7 |    19.9000 |         19.90 |
| wailord             |    145 |  14.5 |    37.3186 |         37.32 |
| charizard-gmax      |    280 |  28.0 |    43.5626 |         43.56 |
| eternatus-eternamax |   1000 | 100.0 |    56.0000 |         56.00 |

More forms for calibration: charizard-mega-x 17 → 19.90, venusaur 20 → 20.95, venusaur-mega 24 → 22.20, gyarados 65 → 30.08, gyarados-mega 65 → 30.08, magikarp 9 → 16.40, mew 4 → 13.35, celebi 6 → 14.68, snorlax 21 → 21.28, onix 88 → 32.75, steelix 92 → 33.15, dialga 54 → 28.50, giratina-origin 69 → 30.60, wishiwashi-solo 2 → 11.82, wishiwashi-school 82 → 32.12, exeggutor-alola 109 → 34.68.

Any rounded placeholder values that differ from this table are not contract; the formula output is.

### 3.3 Shipped data facts (`data/game.json`)

- 1025 species, 1351 `pokemon` forms, 86 distinct heights, all finite positive integers in `[1, 1000]`; 0 invalid heights.
- Smallest: 8 forms at `h = 1` (`joltik`, `flabebe`, `cutiefly`, `comfey`, `cosmoem`, `sinistea`, `poltchageist`, `gimmighoul-roaming`) → 10.95. Largest: `eternatus-eternamax` at `h = 1000` → 56.
- Forms with their own height different from the species base form's height: 181 / 1351 (13.4%) — all 34 `-gmax` forms, 70 of 97 `-mega` forms, and 77 other alternate/regional forms. Examples: charizard-gmax 280 vs charizard 17; eternatus-eternamax 1000 vs eternatus 200; venusaur-mega 24 vs 20; steelix-mega 105 vs 92; exeggutor-alola 109 vs 20; wishiwashi-school 82 vs wishiwashi-solo 2. Forms whose data height equals the base (for example charizard-mega-x/y 17, blastoise-mega 16, gyarados-mega 65) keep the base radius.
- `d.species.eternatus` has `gmax: null` even though `eternatus-eternamax` exists as a form; this is pre-existing data shape and does not affect `recalc`.

## 4. Height data source

`tools/fetch-data.mjs:211` writes `h: j.height` from PokeAPI `GET /api/v2/pokemon/{name}` (base `https://pokeapi.co/api/v2/`, line 8) into `data/game.json` (`pokemon[form].h`, integer decimetres). `data/` is git-ignored, so fetched assets are never committed; the committed `test/fixtures/game.fixture.json` carries the same `h` fields for its 70 forms (charizard 17, charizard-gmax 280; no joltik or eternatus-eternamax). No reference-repo code is used: the formula is plain `Math.log1p` arithmetic defined in this repo; reference repos under `C:\_GH\_insp\pokemon` are ideas only and nothing from them is copied into `util.js` or `progression.js`.

## 5. Gameplay consequences

### 5.1 Radius is the single size value

`shared/world/progression.js:161-185` sets `p.r` from the current form's height only: `pk = d.pokemon[p.form] || d.pokemon[d.species[p.sp]?.base]`, then `pk.h` with base-species height fallback, then `10` as final fallback, then `bodySize(h)`, then a finite/positive guard (`10.97` sentinel if ever non-finite). No level, gmax or boss term remains.

Boss and gmax keep their non-size identity: gmax still gets `mh * 2` (`progression.js:173`), damage ×1.3, red aura, HUD `DMAX` timer, 20 s duration and `swim`; boss still gets `mh * 3`, 1.5× move cooldown, 0.15× catch chance, 1.5× exp, 380 aggro radius, purple aura, boss shadow kind and ★ label. Only the radius is species-only.

| Mechanic                                  | Site                                         | Expression / effect                                                                             |
| ----------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Body hitboxes and overlap                 | `combat.js:69`, `:109`, `:221-222`           | Radius `p.r`/`q.r` drives melee disc hit, beam sideways/end-cap test, projectile–target overlap |
| Melee disc                                | `combat.js:87-91`                            | Centre offset `p.r + 40`, radius `45 + p.r * 0.6`                                               |
| AOE / quake radius                        | `combat.js:93-94`                            | `130 + p.r * 1.5` (round)                                                                       |
| Beam length and width                     | `combat.js:96-99`                            | `len = 400 + p.r`, `w = (12 + p.r * 0.3 + power / 12) * bigShot`                                |
| Projectile spawn and radius               | `combat.js:140`, `:152`, `:166`              | Spawn offset `p.r`; radius `(7 + pw / 12 + p.r * 0.12) * scale * big`                           |
| Assist auto-aim range and cone            | `combat.js:31`, `:38-39`                     | Melee range `p.r + 110`; aim cone `atan2(q.r, d) * 0.5`                                         |
| Bot move range gate                       | `ai.js:218`                                  | Melee `p.r + 85 + f.r`; AOE/quake `130 + p.r * 1.5 + f.r`                                       |
| Forage and drop offsets                   | `ai.js:117-125`, `progression.js:266`        | `p.r + 45`, `p.r + 70`, `p.r + 50`, `p.r * 0.6`                                                 |
| Passive size evade                        | `movement.js:242-244`                        | `clamp((24 - q.r) / 60, 0, 0.15)` on aimed hits (not zone/aoe/quake)                            |
| Dodge cooldown                            | `movement.js:238`, `snapshot.js:97` (`dmax`) | `clamp(1 + sqrt(kg) / 8 + p.r / 60, 1.2, 4.5)`                                                  |
| Pickup radius                             | `movement.js:210-214`                        | `p.r + 10`, magnet `p.r * 0.5` capped 20                                                        |
| Wall lookahead                            | `movement.js:220`                            | `min(p.r * 0.5, 20)`                                                                            |
| Snapshot radius                           | `snapshot.js:24`                             | `Math.round(p.r)`                                                                               |
| Partner tail radius                       | `render.js:506-510`                          | `bodySize(pk.h) * 0.8`; range 8.76..44.8; fallback `p.r * 0.8`                                  |
| Camera zoom                               | `render.js:403`, `sprite-style.js` `zFor`    | `zFor(mp.r, W, H)`; lower zoom for big forms, upper clamp for small                             |
| Sprite scale, shadow, feet, HP bar, rings | `render.js:523,956,967,971,1018-1022`        | All proportional to `p.r` through 2.7×r, 0.9r/0.3r shadow, `y + 0.85r`, 2.4r bar (floor 44)     |

### 5.2 Balance effect and re-run

Because radius feeds bot reach, hit hulls, passive evade and pickup radius, both balance docs were regenerated after the change:

- `node tools/tournament.mjs --matches 1000 --seed 20260815 --level 20 --md docs/BALANCE.md` → `docs/BALANCE.md` dated 2026-12-18, digest `81cc3cd8…`: 1000 matches, 858 decided, 142 draws, position A 439/858 = 0.512, 95% CI [0.478, 0.545] (includes 0.5); no move or Pokémon flagged dominant (38 moves with ≥ 50 decided games). Tail effect (mean over the 453 starters, new vs old level 20): bot melee range 115.8 vs 123.8, AOE radius 153.1 vs 159.1, pickup radius 25.4 vs 29.4, passive evade 0.1295 vs 0.0911.
- `node tools/dominance.mjs` (defaults: 100 reps, seed 20261126, level 20) → `docs/DOMINANCE.md` dated 2026-12-18: position A 202/417 = 0.484, 95% CI [0.437, 0.532]; orb-farm 166/237 = 0.700 [0.639, 0.755], ranged-kite 172/257 = 0.669 [0.610, 0.724], melee-chase 79/340 = 0.232 [0.191, 0.280]. Verdict unchanged: orb-farm and ranged-kite dominant, melee-chase dominated.
- The documented run command must match the doc header. If the published 4000-match seed 20260826 run is required instead of the 1000-match default, rerun `--matches 4000 --seed 20260826 --level 20 --md docs/BALANCE.md` and let the tool rewrite the header and digest; do not hand-edit numbers.
- A 3.07 m threshold: `sizeEvade` is positive for `h < 30.739` dm (1248/1351 forms) and saturates at 0.15 for `h <= 6.514` dm (429 forms); 103 forms never get passive evade. Old level 20 gave positive evade to only 795 forms. Melee disc radius for Wailord falls from 85.9..100.2 to 67.4; AOE radius 232..268 to 186; projectiles 18.5..21.4 to 14.8.

### 5.3 Camera, sprite and readability bounds

- `zFor(r, W, H)` = `clamp(1.35 - (r - 18) / 80, 0.42, 1.3) * clamp(min(W, H) / 800, 0.65, 1.2)`. With radii in `[10.95, 56]`, zoom spans 0.875..1.3 at 800×800; the 0.42 lower clamp is no longer reachable from species radii (needs r ≥ 92.4).
- Sprite working size `S0 = r * 2.7 * z`; `bucketFor(S0)` clamps to 32..160. Own-camera worst cases: Joltik 38.4 CSS px → bucket 64; Eternamax 132.3 CSS px → bucket 160. Worst cross-view case (tiny local at z = 1.3 viewing Eternamax) is 196.56 CSS px drawn from the 160 bucket (1.23× upscale), better than the old worst case 456.3 CSS px (2.85× upscale). Big forms shrink in world units while zoom increases, keeping on-screen size comparable (Eternamax 147.4 → 132.3 CSS px).
- Ground shadows, tails, status/protect/shield rings, HP bars, name labels, tall-grass clips, weather/night light offsets and fallback discs all derive from `p.r` and stay finite and proportional. Tail radius range is 8.76..44.8. HP bar width keeps its 44 world-px floor for small forms.

## 6. File-level plan (landed)

| File                                                              | Change                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/world/util.js`                                            | New `bodySize(h, _lvl)` (second arg ignored, sanitised, clamp `[1, 1000]`, log1p formula), frozen `BODY_SIZE_RANGE`, JSDoc citing requirements 1–3. `shared/sim.js:38` re-exports both.                                                                                                                     |
| `shared/world/progression.js`                                     | `recalc` resolves form with base-species fallback, computes radius from current form `h` only (base-form then 10 fallback; finite/positive guard), removes `bodySize(pk.h, p.lvl)`, gmax `×1.8/×1.2` cap 130 and boss `×1.3`. `mh` gmax/boss factors stay.                                                  |
| `public/js/render.js`                                             | Tail helper `bodySize(pk.h) * 0.8` (level argument removed); `bodySize` still imported from `/shared/sim.js`; camera and sprite paths read `p.r`/`mp.r` unchanged.                                                                                                                                          |
| `test/body-size.test.mjs`                                         | 9 unit cases: formula anchors, strict compression, level independence (incl. junk levels), integer/fractional monotonicity, invalid/clamp behaviour, `BODY_SIZE_RANGE` frozen bounds and ratio, sorted-height sweep, real-data 1351-form order check (gated on `data/game.json`).                           |
| `test/body-size-world.test.mjs`                                   | World-level cases: level independence per form, boss flag no-op, gmax own height (form set and dmax pickup), strict monotonicity, 1351-form sweep, invalid heights, snapshot rounding, determinism/hash, `sizeEvade` bounds.                                                                                |
| `test/body-size-render.test.mjs`                                  | Pure renderer/pure-helper cases: `zFor`, `bucketFor`, `shadowFor`, `spriteScale`, `depthOrder`, `snapAnchor` across the normalized radius range, tail scale, static check that `render.js` passes one argument to `bodySize` and uses `zFor(mp.r, W, H)`.                                                   |
| `test/sim.test.mjs`                                               | Rewritten `'real heights make bigger pokemon bigger'`: ordered-height species, `r === bodySize(h)`, equal-height equality, level 1 vs 100, `recalc` at lvl 100, bounds, boss radius equality, gmax Charizard radius `bodySize(280)` and `< 130`. No other existing test encodes the old scaling.            |
| `docs/BALANCE.md`, `docs/DOMINANCE.md`                            | Regenerated by their tools on 2026-12-18; see §5.2.                                                                                                                                                                                                                                                         |
| `docs/screenshots/v1/after/`, `docs/screenshots/v1/manifest.json` | Recapture after-set with `node tools/shots.mjs --out docs/screenshots/v1/after --repeat 2`, then re-run `visual-check … --write-manifest docs/screenshots/v1/manifest.json` and `--verify`; in-game shots show the new radii and partner tails. `v1/before/`, top-level `before/` and `after/` stay pinned. |

Production call sites of `bodySize` are single-argument (`progression.js:180`, `render.js:509`); only tests pass a second argument, to prove it is ignored.

## 7. Acceptance checks

The test directory is `test/`, not `tests/`.

| Command                                                                                                                                                                                                                                  | Expected result                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `node --test test/body-size.test.mjs test/body-size-world.test.mjs test/body-size-render.test.mjs`                                                                                                                                       | 40 tests, 0 fail, 0 skipped with `data/game.json` present (the gated real-data unit test skips on a fresh clone)              |
| `node --test test/sim.test.mjs`                                                                                                                                                                                                          | 20 tests, 0 fail                                                                                                              |
| `npm test`                                                                                                                                                                                                                               | Full suite pass, 0 fail                                                                                                       |
| `npm run typecheck`                                                                                                                                                                                                                      | Exit 0, no diagnostics (`tsconfig.json` checks `shared/**/*.js`)                                                              |
| `npm run lint:syntax`                                                                                                                                                                                                                    | `syntax: N files parse`, exit 0                                                                                               |
| `npm run format:check`                                                                                                                                                                                                                   | `All matched files use Prettier code style!`, exit 0 (`docs/BALANCE.md` is in `.prettierignore`)                              |
| `node tools/tournament.mjs --matches 1000 --seed 20260815 --level 20 --md docs/BALANCE.md`                                                                                                                                               | Exit 0 (exit 2 means position-A bias and no write); header, digest, position-A CI and dominance block match the published doc |
| `node tools/dominance.mjs`                                                                                                                                                                                                               | Exit 0; seed 20261126, level 20, 600 games; position-A CI includes 0.5; verdict matches `docs/DOMINANCE.md`                   |
| `node tools/shots.mjs --out docs/screenshots/v1/after --repeat 2`                                                                                                                                                                        | 9 shots, `DETERMINISM identical=9/9 verdict=PASS`, `meta.json` written                                                        |
| `node tools/visual-check.mjs --before docs/screenshots/v1/before --after docs/screenshots/v1/after --expect 1280x800,360x640,844x390 --require-diff 5 --palette "<declared palette>" --write-manifest docs/screenshots/v1/manifest.json` | `pairs=9 pass=9 fail=0`, contrast fail 0, `verdict=PASS`                                                                      |
| `node tools/visual-check.mjs --verify docs/screenshots/v1/manifest.json`                                                                                                                                                                 | `sets=2 shots=18 ok=18 fail=0 verdict=PASS`                                                                                   |

Direct invariant probes: `node --input-type=module -e "import { bodySize, BODY_SIZE_RANGE } from './shared/world/util.js'; …"` must show 1351/1351 forms finite and in range, strict monotonicity over 1..1000, sorted order preserved, `bodySize(7, 1) === bodySize(7, 100)`, and `BODY_SIZE_RANGE` equal to `{ min: 10.949979151140278, max: 56, logCap: 1000 }`.

## 8. Non-goals

Only `user_requirement.md` items 1–3 are in scope. Items 4–15 (movesets, battle feel, weather, chunked map generator, biomes, duel catch, partner assist, AOE/heal mechanics, type-matched movesets, reference-repo absorption, eggs/GO-like systems, innovation) are out of scope here and are tracked separately in the requirements audit (`docs/REQUIREMENTS_AUDIT.md`). Also out of scope: weight/knockback changes, stat or HP changes, boss/gmax reward changes, new sprite assets, and making mega forms with equal data height larger.

## 9. Risks and mitigations

- Radius change shifts balance and AI: bot reach, hit hulls, passive evade and pickup radius all move. Mitigation: both balance docs were regenerated and must be regenerated again if any `shared/` code changes before landing; neither tool nor any test enforces doc freshness, so a stale doc would pass CI.
- Published balance parameters: the current working-tree `docs/BALANCE.md` is a 1000-match `--seed 20260815` run, whereas the previous published run was 4000 matches `--seed 20260826`. The landing owner must either keep the new header or rerun with the old parameters so the header command matches the published doc. `docs/DOMINANCE.md`'s committed 2026-11-26 version had an internal n-sum inconsistency; the 2026-12-18 rerun is consistent (600 games = 417 decided + 183 draws).
- No level-based catch-up size: a level-100 Joltik stays 10.95 (old 13.82) and a level-1 Wailord stays 37.32 (old 68.24). That is intended by items 1–2; players who expect growth from levelling will not see it.
- Boss and gmax are no longer mechanically larger by radius. Boss keeps `mh ×3`, aura, shadow, label and reward markers; gmax keeps `mh ×2`, damage ×1.3 and red aura, and grows only because all 34 gmax forms have taller data heights. 26 of 97 mega forms share their base height, so those megas evolve without a radius change; this follows item 2 but is a visible change.
- Tiny readability: Joltik at 10.95 draws 38.4 CSS px long side (old level 1: 36.0, old level 100: 48.5), bucket 64; 429 forms are at or below r 15. Small forms stay small forever, which is the requirement. Check the recaptured `game.png` for readability and add non-radius cues later if needed (outside this spec).
- Height data edges: heights above 1000 clamp to 56 and non-finite/non-positive heights default to 10 dm (r 16.91) before clamping. A future data refresh adding h > 1000 or non-integer h would silently clamp and fail the real-data tests (`minH == 1`, `maxH == 1000`, 1351 forms), which is the intended alarm; revisit the cap if PokeAPI adds larger forms.
- Fallback sentinel `10.97` in `progression.js:181` is unreachable while `bodySize` always returns a finite positive number; it is close to but not equal to `bodySize(1)` (10.949979…). Document as a defensive guard, or drop it if the owner prefers a single fallback.
- Test prose drift: `test/body-size-render.test.mjs` still names the normalized range `[10, 80]` in one test title/assertion while the landed bounds are 10.95..56 (the assertion passes as containment); `.loop/state.md` says `[10, 80]` too. Align the wording in the owning files.
- Comment nit in `shared/world/util.js` JSDoc: it calls Joltik "0.3 m" while `h = 1` dm is 0.1 m (PokeAPI height); code unaffected, fix in the owning file when convenient.
- Pre-existing data edges worth knowing: `eternatus-eternamax` has weight 0 so `(pk.w || 100) / 10` gives kg 10 (dodge cooldown 2.33 s, not heavy); `snapshot.js:97` duplicates the dodge-cooldown formula from `movement.js:238` for the HUD `dmax` ratio.
- Screenshot comparability: `visual-check` compares scene fields including `where` against the pinned `v1/before/meta.json`. Body radius changes can move bots and the nearest target in `battle.png`; recapture the after set and rewrite the manifest, and resolve `where` drift through the pinned-seed protocol, not `--allow-uncomparable` without recording why.
