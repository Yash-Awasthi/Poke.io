# Regional relics design (BR-STORY, first slice)

Binding requirement: `user_requirement.md` item 21 - "Regional collectibles, mysteries and side stories."

Status: first slice (regional relics and lore) landed in iteration 24. Core: `shared/story.js` (pure table, feeds and placement) and `shared/world/story.js` (`WorldStory` mixin). Wiring: `shared/sim.js`, `shared/world/{core,progression,snapshot}.js`, `public/js/main.js`, `shared/replay-player.js`, `public/js/replayview.js`, `tools/{playtest,dominance,tournament}.mjs`, `test/story.test.mjs`.

## Why relics and lore

The world already has hidden exploration sites (BR-EXPLORE) and world events (BR-WORLDEVENTS); item 21 asks for regional collectibles, mysteries and side stories. The first slice adds one collectible per region, each with an original lore line, so exploration across all 25 regions has a long-horizon goal that works offline and on the LAN. Side-story chains, regional mysteries and questline hooks stay as follow-ups (`BR-STORY-S2`) so this slice stays deterministic, small and CI-safe.

## Constants and content

`RELIC = { count: 25, radius: 60, expMul: 6, expCapLvl: 50, candyEvery: 5, hashSalt: 0x2f6e2b1 }`; `RELICS` is a frozen list of 25 `{ n, lore }` entries, one per region index (Ember Seal, Bell Tower Chime, Tideglass Lens, Rift Shard, Bridge Lantern, Garden Cameo, Sunlit Conch, Heath Emblem, Crater Coin, Ancient Carving, Driftwood Map, Volcano Charm, Dust Compass, Ranger Knot, Snowflake Pin, Sky Temple Key, Warlord Fan, Armor Rivet, Frozen Crown, Mask Fragment, Terarium Ticket, Sync Stone, Illumina Crystal, Battle Disc, Compass Rose). All names and lore lines are original text. `RELIC_RULE` documents the rule; `RELIC_FEED` holds `found(who, name, regionName)`, `lore(lore)` and `complete(who)`.

## Placement

`story` defaults to true; `new World(data, { story: false })` skips `buildRelics` (`this.relics = []`), makes `stepRelics` a no-op and is recorded by `makeReplay({ story: false })` and forwarded by `playReplay`/`replayview.js`. The playtest, dominance and tournament harnesses pass `story: false` to keep their fixed baselines, as they already do for `events: false`.

`buildRelics(seed, map)` is pure and reads only `map.tile(tx, ty)`, optional `map.isSolid` and `map.regionBox(r)` (falling back to a 5x5 grid of 1200-tile boxes). For each region `r` it hashes `(seed, 'relic', r, k, 'x'|'y')` for up to 16 attempts, keeping a tile inside the region box that is not blocked (solid, water or lava). If all hashed tries land on blocked tiles it scans square rings around the region centre up to radius 24, then walks a 24-step lattice offset by a hash. Coordinates are converted to pixels at tile centres; `id` and `region` are both `r`; `radius` copies `RELIC.radius`. The builder runs once in `WorldCore` construction inside a try/catch that leaves `this.relics = []` on a malformed map. `hashSalt` is kept as a documented constant; placement mixes the seed directly as a string part.

## Discovery lifecycle

`WorldCore.tick` calls `this.stepRelics(p)` right after `this.stepSites(p)` for each player. `stepRelics` returns `null` for missing/dead/wild/NPC/bot players, finished worlds (`over`) and Battle Royale; quiet mode is allowed. On a fresh player `p.relics` is initialised to `[]`; for each hidden relic within `r.radius` not already in `p.relics`, it appends the id, grants `lvlChunk({ lvl: clamp(player.lvl, 1, 50) }) * 6` EXP via `gain`, spawns one `rare-candy` orb at `(p.x + 30, p.y)` when the found count is a multiple of 5, pushes a personal `txt` fx with the found line, and pushes a feed line when the last relic falls. It returns the array of newly found relics (or `null`), draws no main-RNG values, and pushes no fx on revisits. `nearestRelic(p, maxDist)` returns `{ relic, distance }` for the closest undiscovered relic within `maxDist` (used by tools/tests and future hints).

## Rewards and balance

Relic EXP uses the same level-chunk curve as other rewards, capped at level 50, so late-game relics do not pay runaway EXP; five Rare Candy orbs over a full collection are a modest bonus. Rewards flow through `gain` (normal level-up, evolution and move learning) and `spawnOrb` (normal orb pickup rules, ambient/recycle caps), and discovery does not touch `rand`, so seeded determinism, replays and playtest/balance/dominance baselines stay unchanged.

## Snapshot, room and client

`shared/world/snapshot.js` adds `relics` (found count) and `rs` (id list) to each player row and `relics`/`relicTotal` to `mine(p)`. No relic coordinates are sent to clients. `server/room.mjs` already forwards `world.mine(me)` for the local player row, so private `relicTotal` reaches the Info panel without changing the room protocol. `public/js/main.js` adds `relicCount(live)` / `relicTotal(live)` (falling back to 25) and appends `Relics discovered: n/total` to `showInfo`; a `setOnce('rs', ...)` watcher refreshes an open Info panel when the count changes. Legacy snapshots without the fields omit the line.

## Reset and persistence

`reset` saves the player's `relics` list alongside `disc` and restores it after the default reset, so death and respawn never lose progress; the normal reset RNG sequence (8 draws) is unchanged. Each player carries their own list, so LAN players collect independently.

## Tests and follow-ups

`test/story.test.mjs` (11 tests) covers frozen pure constants/25 unique entries/DOM-and-clock-free source, deterministic placement in bounds on walkable land in each relic's own region while seeds differ, first-discovery EXP/lore/once-only/zero RNG draws, every-fifth Rare Candy orb, eligibility (human only, dead/wild/bot/finished/BR skip, quiet allowed, non-finite position), snapshot row and `mine` fields with room encoding, separate player lists, reset preservation and draw count, full-collection completion feed with 5 candy orbs, the `story: false` opt-out with replay flag, and `nearestRelic`. Local: 11/11 pass; `tsc` exit 0. Follow-ups (`BR-STORY-S2`): relic map markers and art, side-story quest chains tied to relics (item 22 hook), regional mysteries, LAN visibility of other players' relic finds, relic trading, hint NPCs using `nearestRelic`.
