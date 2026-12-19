# Regional relic depth design (BR-STORY-S2)

Binding requirement: `user_requirement.md` item 21 - "Regional collectibles, mysteries and side stories."

Status: second slice landed in iteration 39. Core: `shared/story.js` (pure content, journal, compass, mystery tables, reach-aware placement), `shared/world/story.js` (`WorldStory` mixin: `stepRelics`, `stepMysteries`, `nearestRelic`, `relicHint`, `relicTrade`). Wiring: `shared/world/{core,progression,snapshot}.js`, `server/room.mjs`, `public/js/{offline,net,worldmap,render,main}.js`, `test/story-s2.test.mjs`. First slice record: `docs/loop/designs/regional-relics.md`.

## Why these pieces

The first slice (BR-STORY) left five gaps noted in `docs/STORY.md`: relics were invisible, the collection lived only in an Info count, `nearestRelic` had no caller, other LAN players saw only a lore line rather than a located find, and there was no side-story or trading layer. This slice closes them without adding new RNG draws, snapshot coordinates or client dependencies:

1. **Markers/art** - the renderer rebuilds relic positions client-side from the world seed with `buildRelics(seed, world)` (no snapshot leak) and draws token-coloured diamond markers on the ground, the local minimap and the world map; found relics dim and gain a check badge.
2. **Relic journal UI** - the Journey panel adds a Relic journal section and header count; the world map panel adds a relic summary line and per-region relic/mystery tags through an optional `regionRows` callback.
3. **Regional mysteries / side stories** - each region's relic starts a three-step chain (`relic` -> `keeper` -> `site`) stored on `p.myst` (25 values 0..3), ending in an original epilogue and `4 x level-chunk` EXP.
4. **Keeper hint NPCs** - existing town keepers (gym leaders, league champions, wanderers) answer `K` with the nearest undiscovered relic from `nearestRelic` (compass direction + paces) and advance chapter 2 of their region's mystery when the trainer carries that relic.
5. **LAN find visibility** - each discovery also emits a positioned `feed` line with finder name, relic name, region, x and y, so LAN clients show the same find in the feed; the existing personal `txt` line and lore feed stay.
6. **Relic trading** - `L` (LAN `{ t: 'story', op: 'trade', id }`) swaps each trainer's lowest-id relic the other lacks, using the shared 15 s trade cooldown, personal lines and a positioned feed, with zero RNG and no EXP.
7. **Enclosed placement fix and discovery pause** - `buildRelics` requires the candidate tile to sit in an open connected component of at least `RELIC.reachTiles` (128) tiles; `stepRelics` pauses while `p.prot > 0` or `p.duel`, matching hidden sites.

## Module additions (`shared/story.js`)

- `RELIC.reachTiles = 128`; `STORY = Object.freeze({ steps: 3, hintRange: 300, hintCd: 5, tradeRange: 220, tradeCd: 15, mysteryExpMul: 4 })`.
- `MYSTERY_STEPS` (`relic` Relic found, `keeper` Keeper consulted, `site` Site explored), `MYSTERY_EPILOGUES` (4 original builders), `MYSTERIES` (25 frozen `{ region, title: "<Region> Mystery", relic, epilogue, steps }` with the template chosen by `hash32('mystery', region) % 4`), `mysteryFor(region)`.
- `compassDir(dx, dy)`: eight-way compass word on screen axes (+x east, +y south), `nearby` for zero or non-finite input.
- `relicJournal(foundIds, mysterySteps)`: read-only 25-row journal with `found`, found-only `lore`, `mystery` clamped 0..3, `chapter` label and `epilogue` at 3/3.
- `RELIC_FEED` additions: `hint`, `hintNone`, `hintCool`, `mysteryStep`, `mysteryDone`, `mysteryAnnounce`, `relicTraded`, `tradeDone`, `tradeNone`, `tradeCool`, `tradeFar`.
- `buildRelics` now tests each candidate with `open` plus a depth-limited BFS over open cardinal neighbours capped at `reachTiles`; the first open tile is kept as a fallback if no reachable candidate exists (so a relic still lands on walkable land).

## World additions (`shared/world/story.js`)

- `storyReady(p)`: living human, unfinished non-BR world, not in a duel or race.
- `storyMyst(p)`: lazily creates a sanitized 25-length array (0..3).
- `stepRelics(p)`: existing once-only discovery plus the `p.prot > 0 || p.duel` pause, the positioned LAN feed line, and `myst[region] = max(myst[region], 1)`.
- `stepMysteries(p)`: called after `stepRelics(p)` in `WorldCore.tick`; any region at step 2 whose own-region site id (`floor(id / 2)`) is in `p.disc` advances to step 3, pays `lvlChunk({ lvl: clamp(p.lvl, 1, 50) }) * 4` through `gain`, emits a personal `k: 'relic'` line with the epilogue and a positioned `mysteryAnnounce` feed. Returns the completed region ids or `null`.
- `relicHint(p, npcId)`: validates readiness, world relics, an alive NPC in range (`STORY.hintRange`), a `STORY.hintCd` (5 s) cooldown tracked by `p.hintAt` against world `time`; computes `nearestRelic(p, Infinity)`; advances chapter 2 when `p.relics` includes the NPC's region and its chain is at step 1; emits `RELIC_FEED.hint` (or `hintNone` when every relic is found) as a personal `k: 'relic'` fx; calls `stepMysteries(p)` so a region whose site is already discovered completes immediately; returns `{ relic, distance, dir, paces, region, keeper, advanced }`.
- `relicTrade(p, id)`: validates readiness, range (`STORY.tradeRange`), both sides off `p.tradeCd`; finds the lowest-id exclusive relic on each side (none -> `tradeNone`, no mutation); swaps them (arrays stay sorted), sets `p.tradeCd = q.tradeCd = STORY.tradeCd`, emits personal `Traded the X for the Y!` lines and a positioned `relicTraded` feed; returns a boolean. Zero RNG and zero EXP.

## State, snapshot, room and client

- `progression.reset` saves `p.myst.slice()` and restores it alongside `p.relics`; the usual 8 reset draws are unchanged.
- `snapshot().mine(p)` adds `myst` (25 values 0..3) only when at least one step is above 0, so idle `mine()` payloads and existing tests stay byte-identical. Root `snapshot()` carries no mystery state; rows keep `relics`/`rs` so LAN clients can see each other's collections and marker checks.
- `server/room.mjs` adds schema `story: m => (m.op === 'hint' || m.op === 'trade') && Number.isInteger(m.id) && m.id > 0` and action `story: (m, p) => (m.op === 'hint' ? world.relicHint(p, m.id) : world.relicTrade(p, m.id))`. Spectators never reach actions; malformed messages are rejected and counted.
- `public/js/offline.js` adds `story(op, id)` calling `relicHint`/`relicTrade`; `public/js/net.js` sends `{ t: 'story', op, id }`.
- `public/js/render.js` imports `buildRelics, RELIC`, caches `this.relics` via `storyRelics()` (reset in `setMap`), draws ground markers (`drawRelicMarker`), world-map diamonds (`drawRelicMapMarker`) and minimap pips (`drawRelicMiniMarker`) using only `FX_TOKENS`/`OUTLINE`/`rgbaCss` tokens; reduced motion freezes the pulse.
- `public/js/worldmap.js` adds optional `relics` callback producing `relic: { found, step }` only when supplied.
- `public/js/main.js` imports `STORY, relicJournal`, adds `nearestKeeper(range)`, `relicHintWith()`, `relicTradeWith()`, `KeyK`/`KeyL` bindings, `k: 'relic'` narration in `onFx`, keeper prompt suffix `K: relic hint`, the Journey Relic journal section plus `| Relics n/25` header, the map-panel relic summary line, per-region relic/mystery tags, and passes the `relics` callback to `regionRows`. No HTML, CSS or dependency changes.

## Determinism and balance

Placement, discovery, hints, mystery completion, rewards and trades draw zero main-RNG values. Mystery completion pays 4x level-chunk EXP once per region (25 one-time payouts, capped reference level 50) only after finding the relic, consulting a keeper in that region and exploring a regional site. Relic trading is a pure ownership swap with a 15 s cooldown and pays nothing. `story: false` builds no relics and makes every S2 action a no-op, so existing harnesses are unaffected.

## Tests and limits

`test/story-s2.test.mjs` (8 tests): pure module constants/mysteries/compass/journal/feeds/source purity; reachable placement across four seeds plus a synthetic enclosed-pocket map where the first hashed tile is a 3x3 pocket; discovery pause under `prot`/duel plus positioned LAN feed and chapter 1; keeper hints through `nearestRelic`, cooldown, range/dead/BR/opt-out guards, chapter 2; mystery chapter 3 completion, capped EXP, zero RNG, tick wiring and reset preservation; relic trade swap/cooldown/guards/feed/zero RNG; snapshot/mine privacy, room actions/rejections/spectator; and client/renderer/map/room/docs wiring. Updated `test/story.test.mjs` separate-lists case to clear spawn protection on the second player (discovery now pauses under `prot`).

Limits: relic markers are vector tokens rather than per-relic sprites; relic trades have no confirmation prompt and swap one relic per side; mystery progress is per-world state (like relics) rather than saved in the browser profile; keeper hints name the region and direction but not the relic name. Follow-ups: per-relic art, trade confirmation/multi-relic offers, mystery steps tied to climates/trainers/questlines, cross-session persistence.
