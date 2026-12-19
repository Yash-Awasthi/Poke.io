# Research stops design (BR-RESSTOPS)

Binding requirement: `user_requirement.md` item 16 - "More creativity and varied systems - eggs, Pokémon GO-like features, and many other mechanics."

Status: landed in iteration 38 (`BR-RESSTOPS`, optional GO-like layer after `BR-EGGS-b`). Pure module: `shared/researchStops.js`. Wiring: `public/js/profile.js`, `public/js/main.js`, `public/js/render.js`. Tests: `test/research-stops.test.mjs`.

## Why this slice

The daily research board (BR-EGGS-b) gives players three objectives per day; research stops add the physical map loop: deterministic points of interest in every town that pay a small orb reward on visit with a per-stop cooldown.

## Placement rules

- One stop per town from `researchStopAtTown(seed, town)`: deterministic hash of world seed and town id gives `dx = h % 9 - 4` and `dy = 2 + (h >>> 8) % 3` tiles from the town origin, placed at tile centre (`town.x + dx*TILE + TILE/2`, `town.y + dy*TILE + TILE/2`).
- Town stamping paves an 11x13 square around the origin and places buildings at dy -3..-1, so the stop always lands on paved walkable ground in the southern half of town.
- `researchStops(seed, towns)` builds the list in town order, skipping invalid rows and duplicate ids; rows are frozen `{ id, town, n, region, x, y }`. Pure and deterministic; no RNG, no clocks, no DOM.
- Real worlds have one stop per town (including procedural villages) — `researchStops(7, w.towns)` has one row per unique town id.

## Cooldown ledger

`profile.p.stops = { last: { [townId]: seconds } }` normalized by `researchStopDefaults`:

- Accepts `{last:{...}}` or legacy bare maps; keeps only own integer-id keys with finite non-negative timestamps capped at 1e12; drops proto/junk keys.
- `stopReady(ledger, id, now, cooldown=120)`: false for invalid id/time/negative cooldown; true when unclaimed or `now - last >= cooldown`; backwards clocks stay cooling.
- `stopCooldownLeft`: remaining seconds clamped at 0.
- `claimResearchStop(ledger, id, now, cooldown=120)`: returns `{ok:true, reward:'candy'}` and stamps `last[id] = now`, or `{ok:false, reason:'cooldown', left}` / `{ok:false, reason:'invalid'}` without mutating on failure. Malformed `last` is replaced with `{}` before a successful claim only.

## Client loop

- `ensureStops()` caches `researchStops(renderer.world.seed, renderer.towns)` and rebuilds when the seed or town count changes (new game/map).
- In the 1 Hz block while alive and outside Battle Royale, the client scans stops in the current region; the first within `RESEARCH_STOP.radius (60 px)` of the player is offered to `claimResearchStop(profile.p.stops, stop.id, performance.now()/1000)`.
- On success: mark profile dirty, `src.reward('candy')` (existing offline/LAN reward path spawns a Rare Candy orb), say + feed `RESEARCH_STOP_FEED.claimed(town name)`, audio lvl. A stop on cooldown simply does nothing.
- `renderer.drawWorld` draws a 2 px level-token dot outlined at each stop position (cached `this.stops`, cleared in `setMap`); map panel adds a line with the current region's stop count and visit/cooldown rules.

## Determinism, trust and limits

- Placement and ledger functions are pure; same seed/towns/now always give identical positions and claim results. No new world RNG draws.
- Claims are client-profile-driven like quests/achievements/candy (LAN trust model unchanged: only the existing `reward('candy')` message is sent).
- Stops pay immediately on entering 60 px once per 120 s; there is no per-stop discovery counter/visual cooldown ring yet.
- Follow-ups: server-authoritative stop validation, rotating daily stop bonuses, minimap cooldown rings, stop-linked research tasks (`BR-EGGS-S2`).

## Tests

`test/research-stops.test.mjs` (8 tests): constants/feeds/purity; deterministic placement bounds in the paved square and seed variation; `researchStops` ordering/dedupe/malformed input and real-world town coverage; ledger sanitization incl. prototype pollution and legacy bare map; `stopReady`/`stopCooldownLeft` exact 120 s boundary and fail-closed invalid inputs; `claimResearchStop` success/cooldown/invalid mutation rules and repeat cycles; Profile load/save/reload persistence; client/renderer/docs wiring (visit radius, claim/reward, BR guard, map markers, panel line, docs).
