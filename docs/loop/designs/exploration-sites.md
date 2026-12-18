# Exploration sites (BR-EXPLORE)

Binding requirement: `user_requirement.md` item 18 — "Hidden caves, ruins, underwater areas and secret islands to discover, each with rewards and hazards."

Implementation: `shared/sites.js` (new) plus hooks in `shared/world/core.js`, `shared/world/progression.js`, `shared/world/snapshot.js`, `public/js/render.js`, `public/js/main.js` and `test/explore.test.mjs`.

## Constants

`shared/sites.js` is a pure ESM module (no imports, no RNG, clocks or DOM) exporting `SITE_COUNT_PER_REGION = 2`, `DISCOVER_RADIUS = 70`, `SITE_TYPES`, `hash32` and `buildSites(seed, map)`.

- `cave` — `Hidden Cave`: reward `rare-candy`, hazard `rockfall`, `dmg: 0.08`
- `ruin` — `Ancient Ruin`: reward `held-item`, hazard `sleep`, `sleep: 1.2`
- `underwater` — `Underwater Grotto`: reward `exp`, `expMul: 1.5`, hazard `current`, `wet: 4`, `push: 120`
- `island` — `Secret Island`: reward `island-cache`, hazard `ambush`, `wilds: 2`

Each `SITE_TYPES` entry also carries `d` (description). Sites are frozen `{ id, type, n, x, y, tile, biome, region, radius, reward, hazard, d }` objects with `id = region * 2 + slot` (0..49), world-pixel coordinates and `radius: 70`. The description field is `d` (there is no `desc` field and no exported `siteAt` helper). `hash32(...parts)` is a 32-bit FNV-1a hash over `String(part)` parts joined with `|`.

## Placement

- `buildSites(seed, map)` reads `tile`, `biome`/`biomeAt`, `regionAt`/`regionOf`, `regionCenter` (or `regions`) and optional `isSolid` from the map and never mutates it. Regions are fixed at 25 (the 5×5 grid), each with two sites.
- Each site tries up to 16 deterministic offsets: `hash32(seed, 'site', r, j, k, 'x' | 'y') % 3201 - 1600` (±1600 px) around the region centre, clamped to `[TILE * 4, MAP * TILE - TILE * 4]` = `[128, 191872]` (`TILE = 32`, `MAP = 6000`). The first candidate whose tile is not in `BLOCKED = [2, 8, 9, 11, 14, 16, 20, 21, 23, 24]` (the map `SOLID` tiles plus lava) and not `map.isSolid(tx, ty)` wins; WATER is allowed. If all 16 are blocked, placement scans square rings out to 24 tiles around the region centre, then a 24-tile lattice from hash-chosen offsets.
- Type follows terrain, tile first: `underwater` on tile 3 (WATER); `island` on tile 4 (SAND); `cave` on tile 9/8/13 (ROCK, LAVA, CAVE) or biome 5/8/2 (Cave, Hills, Volcano); `ruin` on biome 6/1/10/9 (Desert, Forest, Haunted Grounds, City); coastal-biome land (biome 7/11/4: Islands, Beach, Marsh) is `island`; any other land tile is `ruin` (there is no hash-based type draw).
- A missing-type pass guarantees all four types for every seed: for each missing type, a donor site whose type count is at least 2 is reassigned, ranked by terrain fit (`fitFor`) then `hash32(seed, 'fallback', want, id)`. Type counts are terrain-weighted, not equal or two per type.

## Discovery lifecycle

- `WorldCore` builds `this.sites = buildSites(seed, this.world)` right after `genMap(seed)`, inside `try`/`catch` (`[]` on failure).
- `tick(dt)` runs `this.step(p, dt)` then `this.stepSites(p)` for every player. `stepSites(p)` skips missing or dead players, wilds, NPCs and bots, and pauses while `p.prot > 0` or `p.duel` is set, so discovery waits until the trainer is exposed.
- `p.disc` is created lazily as an array on the player. For every site not already in `p.disc`, `Math.hypot(p.x - s.x, p.y - s.y) <= radius` (70 px, `DISCOVER_RADIUS || 70` fallback) discovers it: the id is pushed to `p.disc`, fx `{ k: 'disc', id: p.id, site: s.id, ty: s.type, x, y, s: 'Discovered <name>!' }` is pushed (`id` is the player id, `site` the site id), `siteReward(p, s)` runs, then `siteHazard(p, s)` runs.
- Once per site per player: `p.disc` blocks any repeat reward, hazard or fx.
- Persistence: `reset()` in `shared/world/progression.js` preserves the existing `p.disc` array across the field reset and still draws the same 8 RNG values; `respawn()` calls `reset`. `pack()`, `load()` and `swapTo()` never touch `p.disc` (it is not in `MON_KEYS`), so discoveries stay on the player object across party swaps while a packed mon snapshot has no `disc` field.
- Spawn protection (`SPAWN_PROT = 3` s) and duels pause discovery: a protected or dueling trainer standing on a site discovers it (and takes its hazard) on the first tick after protection or the duel ends. `siteHazard()` also returns early for a duelist as a second guard.

## Rewards

`siteReward(p, s)` grants on discovery:

- `cave`: orbs `rare-candy`, `e`, `e`
- `ruin`: orb `siteHeld(s) || 'rare-candy'`, `e`, `e`
- `underwater`: immediate `gain(p, lvlChunk(p) * 1.5)` EXP plus one `e` orb
- `island`: orbs `rare-candy`, `siteHeld(s) || 'rare-candy'`, `e`, `e`

- `siteSpot(s, k)` places each orb from `hash32(seed, 'rw', s.id, k, j)`: angle `h % 360` degrees, distance `40 + ((h >>> 9) % 24)` px (40-63 px), clamped to `[TILE * 3, WORLD - TILE * 3]`. It tries `j = 0..5` and takes the first spot that is not solid, water or lava; if all six are blocked it keeps the `j = 0` spot.
- `siteHeld(s)` picks `HELD_NAMES[hash32(seed, 'item', s.id) % HELD_NAMES.length]` (`shared/items.js`), or `null` when the held-item table is empty (callers then fall back to `rare-candy`).
- Every site orb passes a truthy kind, so `spawnOrb` never runs its ambient `rollItem()` RNG branch. On pickup, `e` grants `lvlChunk(p) * v * boost` EXP, `rare-candy` fills EXP to the next level while `lvl < 100`, and a held item is equipped as `p.item`.

## Hazards

`siteHazard(p, s)` runs on discovery (after the `p.duel` guard):

- `cave`: skipped for Magic Guard (`p.A?.magicGuard`) and in quiet/explore mode (`this.quiet`); otherwise `damage(p, p.mh * 0.08, null)` (8% of max HP) and fx `Rockfall!`.
- `ruin`: skipped when `p.hp <= 0` or `p.status` is already set; otherwise `applyStatus(p, 'sleep', null)` (sleep for `AILMENT_TIME.sleep = 1.2` s; `SITE_TYPES.ruin.sleep` carries the same value but is not read) and fx `A trap seals your senses!`.
- `underwater`: sets `p.wet = 4` and pushes the player away from the site centre (`Math.atan2(p.y - s.y, p.x - s.x)`, or a hash-derived angle when standing exactly on the centre) in strides of 120, 60 then 30 px; each stride applies only if its destination is not solid, water or lava, the push stops at the first blocked stride, and it is clamped to `[TILE * 3, WORLD - TILE * 3]`; fx `The current sweeps you back!`. This is a discovery-time displacement, not a `movement.js` hook.
- `island`: spawns up to 2 wilds (`wilds`, truncated and clamped 0..4), capped by the world wild room `wildTarget + 20 - currentWilds`; they are `starters[hash32(seed, 'amb', id) % starters.length]` at level `clamp((p.lvl || 5) + 1, 2, 100)`, placed at 56, 70 then 42 px from the site centre (`siteEdge`, first non-solid non-lava probe, `null` when all three are blocked, probe skipped) around a hash-derived base angle; each gets `aggro = p.id` and `aggroT = 10`; fx `Ambush!` only when at least one wild spawned.

## Determinism

- Placement, type, orb spots (including the candidate index used to resample off solid or lava ground), held item and ambush species, level and angle all come from `hash32(seed, ...)`; `shared/sites.js` has no imports, `Math.random`, `Date`, clocks or DOM, and `buildSites` draws nothing.
- Discovery draws nothing from `this.rand()` except wild creation in the island ambush: each wild goes through `addPlayer` → `reset`, which draws 8 values (1 shiny, 6 IVs, 1 nature), so a full 2-wild ambush draws 16. Protected or dueling players do not discover at all, so they draw 0.
- Cave, ruin and underwater rewards/hazards and human level-ups from underwater EXP draw 0 (`autoUpgrade` runs only for bots).
- Same seed produces identical sites, discovery results, `disc` fx and snapshot `sites`; a different seed moves the layout.

## Snapshot and client

- `shared/world/snapshot.js`: `snapshot()` adds top-level `sites` (compact list `{ id, x, y, t, n, r }` with rounded coordinates, `t` = type, `n` = name or type, `r` = radius) and, per player row, `disc` (discovered count number) and `ds` (fresh id-array copy). `mine(p)` adds `disc` (id-array copy) and `sites` (count of world sites, 50). The shapes differ by channel: snapshot `disc` is a count and `mine(p).disc` is the list; snapshot `sites` is the list and `mine(p).sites` is the count.
- `public/js/render.js` draws ground markers from `snap.sites` (at most `SITE_DRAW_MAX = 48` per frame, culled with `SITE_CULL_PAD = 160`, radius clamped by `SITE_MIN_R = 24` and `SITE_MAX_R = 160`, default `SITE_DEFAULT_R = 48`). `SITE_STYLE` maps `cave` → `CAVE`/rock/arch, `ruin` → `RUIN`/psychic/pillar, `underwater` → `GROTTO`/water/wave, `island` → `ISLAND`/grass/palm, with fills from `typeColor()` and ink/paper from `FX_TOKENS`.
- Discovered state comes from `me.ds`/`me.disc` or the own snapshot row (`siteDiscovered`, string/number tolerant). Undiscovered sites draw a dashed ring (`SITE_RING_DASH = [12, 7]`) plus a pulse ring only when reduced motion is off (`!this.opts?.motion`); discovered sites draw a solid ring at `SITE_FADE_ALPHA = 0.5` and a check badge in `FX_TOKENS.heal`. Name plates are static (`drawSiteLabels`, at most `SITE_LABELS_MAX = 8` per frame, `px: 8`, `tier: 8`, placed 10 px above `min(96, max(8, round(r * z)))`, with a `✓` tag and `SITE_PLATE_ALPHA = 0.8` when discovered).
- `public/js/main.js`: the live Info card appends `Sites discovered: N` (`siteCount` reads a finite non-negative numeric `disc`, else a `disc` array length, else a `ds` array length, else hides the line); an open Info card refreshes when the count changes (`setOnce('disc', ...)`). The `disc` fx narrates only for the local player's own discovery (`say(msg)` with default `Discovered a site!`, plus `audio.play('lvl')`); the same site and message repeated within `DISC_SAY_MS = 1000` ms is dropped. Other players' discoveries stay silent. No HUD badge, minimap icon or world-map marker is added.

## Developer reference

- `shared/sites.js`: `SITE_COUNT_PER_REGION`, `DISCOVER_RADIUS`, `SITE_TYPES`, `hash32`, `buildSites`.
- `shared/world/core.js`: constructor site build, `stepSites`, `siteSpot`, `siteHeld`, `siteEdge`, `siteReward`, `siteHazard`; hook in `tick`.
- `shared/world/progression.js`: `reset` keeps `p.disc`; `pack`, `load` and `swapTo` leave it untouched.
- `shared/world/snapshot.js`: root `sites`, per-player `disc`/`ds`, `mine(p)` `disc`/`sites`.
- `public/js/render.js`: `SITE_*` constants, `SITE_STYLE`, `drawSiteMarker`, `drawSiteLabels`, `siteDiscovered`, `siteIsDiscovered`, `siteRadius`, `siteSeed`.
- `public/js/main.js`: `siteCount`, Info card line, `disc` fx handler with `DISC_SAY_MS`.

## Tests

`test/explore.test.mjs` (5 tests) covers the four `SITE_TYPES` fields, 50 deterministic sites per seed with ids 0..49, all four types, bounds and non-blocked tiles, the pure-source guard, world construction from the seed, non-solid sites and snapshot listing, per-type reward and hazard on discovery with snapshot `disc`/`ds` and `mine(p).disc`/`sites`, once-only payout, human-only discovery, protection delaying discovery until the shield drops, and discoveries surviving `reset` with the 8 RNG draws unchanged. Run `node --test test/explore.test.mjs`.

## Follow-ups

- Hidden cave interior maps (discovery is an overland proximity reward and hazard, with no separate interior scene).
- Real underwater traversal (diving and swimming); underwater sites may sit on WATER tiles, which non-swimmers cannot enter, and the current is a discovery-time stride push (up to 210 px) plus `wet`.
- Reward balance pass (orb counts, rare-candy and held-item caches, underwater EXP multiplier).
- Minimap icons and world-map markers.
- Profile-wide collection persistence (`p.disc` lives on the world player object; a fresh player or rejoin starts empty, so a reconnect can farm sites again).
- Site reward orbs are ownerless and never recycled (bounded at a few orbs per site per discoverer); a discovered site's hazard can still be re-triggered only by another discoverer's ambush wilds, and `encodeSnapshot` now forwards `sites` to LAN clients.
- Surface `SITE_TYPES` descriptions (`d`) and hazard/reward labels in the client; `SITE_TYPES.ruin.sleep` and `SITE_TYPES.underwater.wet` are declared but the sim uses `AILMENT_TIME.sleep` and the literal 4; the linear 50-site scan runs per human per tick; blocked-fallback placement (rings and lattice) has no probed seed hitting it yet.
