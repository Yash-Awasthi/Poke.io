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

`buildRelics(seed, map)` in `shared/story.js` derives each relic from a pure FNV-1a hash of the seed, its region index and a retry counter. A relic lands on walkable land inside its own 1200-tile region box; blocked tiles (solid objects, water, lava) are skipped. If the 16 hashed tries fail, a deterministic square-ring scan around the region centre runs, then a lattice fallback. Same seed, same relics; a different seed moves them. Placement costs no main-RNG draws and runs once when the world is constructed; discovery costs none either.

## Discovery and rewards

- A living human player in a normal world who comes within 60 px of an undiscovered relic discovers it once. Dead, wild, NPC, bot or finished players skip; Battle Royale does not hand out relics; quiet mode does.
- Each discovery grants `6 × level chunk` EXP through the normal `gain` path, using the player's current level capped at 50 as the reference level, and pushes a personal `txt` line such as `Ash uncovered the Ember Seal of Kanto!`.
- Every fifth relic (5th, 10th, 15th, 20th, 25th) leaves one Rare Candy orb next to the player.
- Finding all 25 adds one feed line: `Ash has uncovered every regional relic!`.
- Discovered relic ids stay on the player through respawn (`reset` keeps `p.relics` and still draws the usual 8 values), and each player has a separate list.

## Where to see it

- The Info panel shows `Relics discovered: <found>/<total>` once the snapshot carries relic counts (older snapshots simply omit the line).
- Snapshot rows carry `relics` (count) and `rs` (id list); `mine()` carries `relics` and `relicTotal`. Hidden relic coordinates are never sent to clients.

## Developer reference

- `shared/story.js`: `RELIC { count: 25, radius: 60, expMul: 6, expCapLvl: 50, candyEvery: 5, hashSalt: 0x2f6e2b1 }`, `RELIC_RULE`, `RELICS` (25 frozen `{ n, lore }` entries), `RELIC_FEED`, `hash32`, `buildRelics`.
- Opt-out: `new World(data, { story: false })` builds no relics and discovery is a no-op; `makeReplay({ story: false })` records it and `playReplay` forwards it. Tools with fixed baselines (playtest, dominance, tournament) and the replay variants pass `story: false`.
- `shared/world/story.js`: `WorldStory` mixin (`stepRelics`, `nearestRelic`), chained inside `WorldCore` in `shared/sim.js`.
- Wiring: `shared/world/core.js` (`story` option default true, `this.relics` built on construction, `stepRelics(p)` after `stepSites(p)` each tick), `shared/world/progression.js` (`reset` preserves `relics`), `shared/world/snapshot.js` (row `relics`/`rs`, `mine` `relics`/`relicTotal`), `public/js/main.js` (`relicCount`/`relicTotal` and the Info line).
- Tests: `node --test test/story.test.mjs` (11 tests covering the pure module, deterministic placement, discovery/EXP/no draws, every-fifth candy, eligibility, snapshot/mine, separate players, reset, completion, `nearestRelic` and the `story: false` opt-out/replay flag).
- Follow-ups: relic map markers/art, side-story quest chains tied to relics, regional mysteries, LAN visibility of relics found, relic trading.
