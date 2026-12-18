# Exploration sites

Every world hides 50 exploration sites with rewards and hazards. Landed on branch `loop/iter-19-br-explore` (BR-EXPLORE, `user_requirement.md` item 18). Design notes: `docs/loop/designs/exploration-sites.md`.

## How it plays

- **Sites:** each of the 25 regions hides 2 sites, 50 per world, of four types: hidden caves, ancient ruins, underwater grottoes and secret islands. A site's position comes from a hash of the world seed, so the same seed always places the same sites in the same spots. Sites never sit on a blocked tile (map solid tiles such as trees, rock and buildings, and lava); water is allowed, so underwater grottoes can sit on a water tile. The type follows the terrain (water tile = underwater grotto, sand tile = island, cave rock/biome = cave, desert/forest/city/haunted = ruin, coastal land = island), and a fallback pass makes sure all four types appear in every world. Site placement draws nothing from the world's random-number generator.
- **Discovery:** walk within 70 px of a site to discover it. Only a living human trainer can discover a site; bots, wild Pokémon and non-player characters ignore them. Discovery pauses while spawn protection is active or while you are in a catch duel: the site waits and triggers on the first tick you are exposed again. A site is discovered once per player and its id is recorded in `p.disc`, which survives respawn and party swaps, so a site never pays out twice to the same player.
- **Rewards:** a hidden cave leaves a Rare Candy orb and 2 EXP orbs. An ancient ruin leaves a held item orb and 2 EXP orbs. An underwater grotto grants bonus EXP equal to 1.5x the base value of an EXP orb, plus 1 EXP orb. A secret island leaves a Rare Candy orb, a held item orb and 2 EXP orbs. Orbs land 40 to 63 px from the site, at positions derived from the seed and site id (resampled off solid, water and lava tiles); the held item is picked the same way. The underwater EXP is granted straight away; orbs are picked up as usual.
- **Hazards:** each type also triggers one hazard on discovery. A hidden cave drops rocks for 8% of max HP (skipped by Magic Guard and in explore mode). An ancient ruin lulls you to sleep for 1.2 s (skipped if you already have a status; abilities that prevent status block it too). An underwater grotto soaks you (wet for 4 s) and pushes you up to 120 px away from the site, stopping at the last open tile. A secret island ambushes you with up to 2 wild Pokémon of one starter species at your level + 1 (up to 100; limited by the world's wild cap); they aggro on you for 10 s.
- **Where to see it:** the world view draws a site marker with a type glyph and a `CAVE`, `RUIN`, `GROTTO` or `ISLAND` plate above it. Undiscovered sites have a dashed ring, with a pulse when motion is enabled; discovered sites have a solid ring, a green check badge and a dimmed plate with a check tag. Your own discovery plays a dialog line (`Discovered Hidden Cave!` and so on) with the level-up sound, and the Info card (`I`) gains a `Sites discovered: N` line that updates as you find more.

## Numbers

| Constant (`shared/sites.js`) | Value                                                                        |
| ---------------------------- | ---------------------------------------------------------------------------- |
| `SITE_COUNT_PER_REGION`      | `2` (50 sites over 25 regions)                                               |
| `DISCOVER_RADIUS`            | `70` px                                                                      |
| `SITE_TYPES.cave`            | reward `rare-candy`; hazard `rockfall`, `dmg` `0.08` (8% of max HP)          |
| `SITE_TYPES.ruin`            | reward `held-item`; hazard `sleep`, `sleep` `1.2` s                          |
| `SITE_TYPES.underwater`      | reward `exp`, `expMul` `1.5`; hazard `current`, `wet` `4` s, `push` `120` px |
| `SITE_TYPES.island`          | reward `island-cache`; hazard `ambush`, `wilds` `2`                          |

## Developer reference

- `shared/sites.js`: `SITE_COUNT_PER_REGION`, `DISCOVER_RADIUS`, `SITE_TYPES`, `hash32(...parts)` (32-bit FNV-1a over the stringified parts joined by `|`), `buildSites(seed, map)`. Each frozen site is `{ id, type, n, x, y, tile, biome, region, radius, reward, hazard, d }`, with `id = region * 2 + slot` (0..49) and `radius` 70. `buildSites` only reads the map: up to 16 seed-hash offsets within ±1600 px of each region centre hop over blocked tiles (`BLOCKED`, map solid plus lava, and `map.isSolid` when present; water is allowed), then a ring and lattice fallback runs when all 16 are blocked; a reassignment pass guarantees all four types.
- `shared/world/core.js`: the constructor builds `this.sites = buildSites(seed, this.world)` and falls back to an empty array. `tick()` calls `stepSites(p)` after each player's `step()`. `stepSites()` returns early while `p.prot > 0` or `p.duel`, tracks discovery in `p.disc`, emits `{ k: 'disc', id, site, ty, x, y, s }` and then runs the reward and hazard; `siteReward()`, `siteHazard()`, `siteSpot()`, `siteHeld()` and `siteEdge()` apply the payouts. `server/room.mjs` forwards `sites` in the snapshot meta so LAN clients see the markers too.
- `shared/world/progression.js`: `reset()` carries `p.disc` over, so respawn keeps it; `pack()` and `load()` never touch `p.disc`, so party swaps keep it too.
- `shared/world/snapshot.js`: the root snapshot carries `sites` (`[{ id, x, y, t, n, r }]`); each player row carries `disc` (discovered count) and `ds` (discovered id list); `mine(p)` carries `disc` (id list) and `sites` (site count, 50).
- `public/js/render.js`: `SITE_STYLE`, `drawSiteMarker()` and `drawSiteLabels()` draw the markers and plates from `snap.sites`, and `siteDiscovered()` reads the local player's `ds`. `public/js/main.js`: `siteCount()` feeds the Info card line, and the `disc` branch of `onFx()` narrates the local player's own discovery with `say()` and the level-up cue.
- Determinism: placement, orb spots and held items are pure hashes of the seed; the only world-RNG draws come from the island ambush creating its wild Pokémon through `addPlayer` (8 per wild).
- Tests: `node --test test/explore.test.mjs` (5 tests, passing locally).
- Follow-ups: hidden cave interior maps, underwater traversal, a rewards balance pass, minimap icons, and a profile-wide site collection.
