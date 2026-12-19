# Regional relics and lore

Every world hides 25 regional relics, one in each of the 25 regions. Walking within 60 px of a relic uncovers it, prints a short original lore line and pays bonus EXP. Design record: `docs/loop/designs/regional-relics.md`.

## Relics

| #   | Region            | Relic            | Lore                                                                |
| --- | ----------------- | ---------------- | ------------------------------------------------------------------- |
| 0   | Kanto             | Ember Seal       | A scorched clay seal stamped with a mountain that no longer smokes. |
| 1   | Johto             | Bell Tower Chime | A bronze chime that hums when the wind crosses old towers.          |
| 2   | Hoenn             | Tideglass Lens   | Sea-polished glass that shows a second horizon.                     |
| 3   | Sinnoh            | Rift Shard       | A splinter of pale stone that feels older than the mountains.       |
| 4   | Unova             | Bridge Lantern   | A wind-worn lantern from a bridge that never sleeps.                |
| 5   | Kalos             | Garden Cameo     | A carved rose cameo whispering of a royal garden.                   |
| 6   | Alola             | Sunlit Conch     | A conch that holds the warmth of an island morning.                 |
| 7   | Galar             | Heath Emblem     | A wool-and-copper badge left in the open hills.                     |
| 8   | Paldea            | Crater Coin      | A tilted coin minted around a great crater.                         |
| 9   | Hisui             | Ancient Carving  | A carved wooden figure from a time before records.                  |
| 10  | Orange Islands    | Driftwood Map    | A salt-bleached chart to islands that move.                         |
| 11  | Sevii Islands     | Volcano Charm    | A ruby chip cooled in island surf.                                  |
| 12  | Orre              | Dust Compass     | A compass whose needle points at old ruins.                         |
| 13  | Fiore             | Ranger Knot      | A braided cord tied in a promise to protect.                        |
| 14  | Almia             | Snowflake Pin    | A silver pin shaped like a crystal that never melts.                |
| 15  | Oblivia           | Sky Temple Key   | A bronze key to a temple that floats in stories.                    |
| 16  | Ransei            | Warlord Fan      | A folded fan painted with a circle of banners.                      |
| 17  | Isle of Armor     | Armor Rivet      | A rivet from a tower where champions trained.                       |
| 18  | Crown Tundra      | Frozen Crown     | A thin circlet of ice-blue metal found in the snow.                 |
| 19  | Kitakami          | Mask Fragment    | A painted mask piece from a festival of masks.                      |
| 20  | Blueberry Academy | Terarium Ticket  | A student ticket stamped with four glass domes.                     |
| 21  | Pasio             | Sync Stone       | A smooth stone that warms when friends stand close.                 |
| 22  | Lental            | Illumina Crystal | A crystal glowing faintly like a strange flower.                    |
| 23  | Ferrum            | Battle Disc      | A metal disc marked with a ring of pale light.                      |
| 24  | Decolore Islands  | Compass Rose     | A brass rose that points to a chain of quiet islands.               |

## Placement

`buildRelics(seed, map)` in `shared/story.js` derives each relic from a pure FNV-1a hash of the seed, its region index and a retry counter. A relic lands on walkable land inside its own 1200-tile region box; blocked tiles (solid objects, water, lava) are skipped. A candidate tile must also sit in an open connected component of at least `RELIC.reachTiles` (128) tiles, so a relic never lands in a tiny pocket enclosed by trees, rocks, water or walls; enclosed candidates are rejected and the next hash or the ring scan runs. If every candidate is enclosed the first open tile is kept as a last resort. If the 16 hashed tries fail, a deterministic square-ring scan around the region centre runs, then a lattice fallback. Same seed, same relics; a different seed moves them. Placement costs no main-RNG draws and runs once when the world is constructed (and once client-side for map markers); discovery costs none either.

## Discovery and rewards

- A living human player in a normal world who comes within 60 px of an undiscovered relic discovers it once. Dead, wild, NPC, bot or finished players skip; Battle Royale does not hand out relics; quiet mode does. Spawn protection (`p.prot > 0`) and a catch duel (`p.duel`) pause relic discovery until the trainer is exposed again, matching hidden sites.
- Each discovery grants `6 × level chunk` EXP through the normal `gain` path, using the player's current level capped at 50 as the reference level, and pushes a personal `txt` line such as `Ash uncovered the Ember Seal of Kanto!`.
- Every discovery also posts the same found line as a positioned `feed` entry at the finder's coordinates, so other LAN trainers see who found which relic and where; the lore line follows as a world feed line.
- Every fifth relic (5th, 10th, 15th, 20th, 25th) leaves one Rare Candy orb next to the player.
- Finding all 25 adds one feed line: `Ash has uncovered every regional relic!`.
- Discovered relic ids stay on the player through respawn (`reset` keeps `p.relics` and still draws the usual 8 values), and each player has a separate list. Chapter progress for regional mysteries (`p.myst`) also survives respawn with the same 8 draws.

## Regional mysteries and side stories (BR-STORY-S2)

Each region's relic starts a three-step regional mystery chain stored per player in `p.myst` (25 values, 0..3 steps):

1. **Relic found** — uncover the region's relic. Chapter 1 starts automatically on discovery.
2. **Keeper consulted** — ask a keeper in the relic's region for a hint (`K` near a town keeper). The hint itself always points at the nearest undiscovered relic in the world via `nearestRelic`, using the eight-way compass direction and the distance in paces (32 px each).
3. **Site explored** — discover either hidden exploration site of that region (`floor(siteId / 2) === region`). Any studied region completes automatically on the next tick (or in the same hint call), paying `4 × level chunk` EXP (reference level capped at 50) through the normal `gain` path and announcing the region's original mystery epilogue.

Each region has one title (`<Region> Mystery`) and one of four original epilogue templates picked by hashing the region index, never by world RNG (`MYSTERIES`, `mysteryFor`). Keeper hints, chapter 2 progress, chapter 3 completion, rewards and announcements all draw zero main-RNG values. A keeper refuses with a cooling line while on the 5-second hint cooldown; hints are unavailable in Battle Royale, finished worlds, sealed duels/races and `story: false` worlds.

## Relic trading

Stand within 220 px of another ready trainer and press `L` (LAN message `{ t: 'story', op: 'trade', id }`; offline calls `relicTrade`). Each trainer gives the lowest-id relic the other lacks and receives the other's in return; identical collections are refused with `Both trainers need a relic the other lacks to trade relics.`. A successful swap sets the shared 15-second trade cooldown on both trainers (the same cooldown partner trading uses), posts personal `Traded the <A> for the <B>!` lines and a positioned feed `<A> traded the <X> to <B> for the <Y>!`. Trades draw zero RNG and pay no EXP; the received relic counts as owned in the journal and Info count, while the traded-away relic leaves your collection.

## Where to see it

- The Info panel shows `Relics discovered: <found>/<total>` once the snapshot carries relic counts (older snapshots simply omit the line).
- The Journey panel carries the **Relic journal**: `found/25` relics, `solved/25` regional mysteries, one row per region (`[x] <Relic> - <Region>: <lore>` or `[ ] ??? - <Region>`), and a mystery progress line (`Mystery n/3 - <chapter>` or the epilogue at 3/3); the Journey header appends `| Relics n/25`.
- The world map panel shows a relic summary line (`Relics: n/25 found - m mysteries solved - K ask a keeper for a hint, L trade relics with nearest trainer`) and per-region `| Relic found|hidden | Mystery n/3` tags; the local minimap, world map canvas and ground under the player draw token-coloured relic markers (gold diamond hidden, heal-green check once found; static under reduced motion).
- Keeper hint lines, mystery chapter lines and epilogues are delivered as `k: 'relic'` fx and narrated only to the owning trainer; LAN relic finds use the positioned `feed` line.
- Snapshot rows carry `relics` (count) and `rs` (id list); `mine()` carries `relics`, `relicTotal` and, once a regional mystery has started, `myst` (25 step values 0..3). Hidden relic coordinates are never sent to clients; the renderer rebuilds them from the world seed.

## Developer reference

- `shared/story.js`: `RELIC { count: 25, radius: 60, expMul: 6, expCapLvl: 50, candyEvery: 5, hashSalt: 0x2f6e2b1, reachTiles: 128 }`, `STORY { steps: 3, hintRange: 300, hintCd: 5, tradeRange: 220, tradeCd: 15, mysteryExpMul: 4 }`, `MYSTERY_STEPS`, `MYSTERY_EPILOGUES`, `MYSTERIES`, `mysteryFor`, `compassDir`, `relicJournal`, `RELIC_RULE`, `RELICS` (25 frozen `{ n, lore }` entries), `RELIC_FEED` (found, lore, complete, hint, hintNone, hintCool, mysteryStep, mysteryDone, mysteryAnnounce, relicTraded, tradeDone, tradeNone, tradeCool, tradeFar), `hash32`, `buildRelics`.
- Opt-out: `new World(data, { story: false })` builds no relics and discovery, hints, trades and mysteries are no-ops; `makeReplay({ story: false })` records it and `playReplay` forwards it. Tools with fixed baselines (playtest, dominance, tournament) and the replay variants pass `story: false`.
- `shared/world/story.js`: `WorldStory` mixin (`storyReady`, `storyMyst`, `stepRelics`, `stepMysteries`, `nearestRelic`, `relicHint`, `relicTrade`), chained inside `WorldCore` in `shared/sim.js`.
- Wiring: `shared/world/core.js` (`story` option default true, `this.relics` built on construction, `stepRelics(p)` and `stepMysteries(p)` after `stepSites(p)` each tick), `shared/world/progression.js` (`reset` preserves `relics` and `myst`), `shared/world/snapshot.js` (row `relics`/`rs`, `mine` `relics`/`relicTotal`/conditional `myst`), `server/room.mjs` (`story` schema/action), `public/js/offline.js` and `public/js/net.js` (`story(op, id)`), `public/js/worldmap.js` (optional `relics` callback), `public/js/render.js` (`storyRelics`, ground/minimap/world-map relic markers), `public/js/main.js` (`relicCount`/`relicTotal`, Info line, `nearestKeeper`, `relicHintWith`, `relicTradeWith`, `KeyK`/`KeyL`, `k: 'relic'` narration, Journey Relic journal, map lines and per-region relic tags).
- Tests: `node --test test/story.test.mjs` (11 first-slice tests) and `node --test test/story-s2.test.mjs` (8 tests covering the pure module, reachable placement and enclosed-pocket rejection, discovery pausing plus LAN feed, keeper hints and cooldown, mystery completion/reward/tick/reset, relic trading, snapshot/mine and room story actions, and client/renderer/map/docs wiring).
- Follow-ups: per-region relic art sprites (markers are vector tokens today), relic trade confirmation UI and multi-relic/multi-partner trades, mystery chain steps tied to other systems (climates, trainers, questlines), and cross-session profile persistence for mystery progress (currently per-world state like relics).
