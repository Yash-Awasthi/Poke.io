# Research stops

Research stops are the optional GO-like map feature of requirement item 16 (BR-RESSTOPS). Every town in the world hosts one deterministic stop; walk within 60 px to receive a Rare Candy orb, then that stop recharges for 120 s. Design record: `docs/loop/designs/research-stops.md`.

## Placement

`shared/researchStops.js` computes one stop per town from the world seed and town id:

- `researchStopAtTown(seed, town)` hashes seed + town id into a deterministic offset inside the paved town square (`dx` in -4..4 tiles, `dy` in +2..4 tiles). Towns are stamped with an 11x13 paved square and buildings occupy dy -3..-1, so every stop sits on walkable pavement and never on a building.
- `researchStops(seed, towns)` returns one frozen `{ id, town, n, region, x, y }` row per valid town in town order, dropping invalid rows and duplicate town ids.
- Pure: no DOM, no clocks, no RNG; the same seed and town list always give the same positions.

## Visit and claim

- Visit radius: `RESEARCH_STOP.radius = 60` world pixels.
- Cooldown: `RESEARCH_STOP.cooldown = 120` seconds per stop (independent per town).
- Reward: `RESEARCH_STOP.reward = 'candy'` sent through the existing `src.reward('candy')` path, which spawns a Rare Candy orb at the player (offline and LAN).
- Disabled in Battle Royale (`runMode !== 'br' && me.mode !== 'br'`).
- The client checks the local region's stops once per second while alive; the first stop within 60 px is offered to `claimResearchStop(profile.p.stops, stop.id, nowSec)`. On `ok`, the profile ledger timestamps the claim, `profile.dirty` is set, the reward request is sent, and a dialog/feed line announces it.

## Claim ledger

`profile.p.stops` stores `{ last: { [townId]: seconds } }` (normalized by `researchStopDefaults` on load; legacy bare maps are accepted; only integer town ids and finite non-negative timestamps survive; timestamps capped at 1e12). Functions:

- `researchStopDefaults(saved)`: fresh sanitized `{ last: {} }`.
- `stopReady(ledger, id, nowSec, cooldown = 120)`: true only when unclaimed or `nowSec - last >= cooldown`; invalid ids/times/cooldown fail closed.
- `stopCooldownLeft(ledger, id, nowSec, cooldown = 120)`: remaining seconds (0 when ready).
- `claimResearchStop(ledger, id, nowSec, cooldown = 120)`: mutates `ledger.last[id] = nowSec` and returns `{ ok: true, reward: 'candy' }`, or `{ ok: false, reason: 'cooldown', left }` / `{ ok: false, reason: 'invalid' }` without mutation on failure.

Timestamps use the client's monotonic `performance.now() / 1000`; cooldowns survive page reloads through the profile ledger. Same-day daily research (`profile.p.research`) is separate: stops are repeatable every 120 s, research tasks pay once per day.

## Map and UI

- World map canvas (`renderer.drawWorld`): a small level-token dot with an outline marks each stop (cached via `this.stops`, cleared in `setMap`).
- World map panel: shows `Research stops: N in this region - walk within 60 px for a Rare Candy orb (120 s cooldown)`.
- Claim dialog/feed uses `RESEARCH_STOP_FEED.claimed(town name)`.

## Constants and developer reference

- `shared/researchStops.js`: `RESEARCH_STOP { radius 60, cooldown 120, reward 'candy', dx 4 }`, `RESEARCH_STOP_RULE`, `RESEARCH_STOP_FEED`, `researchStopAtTown`, `researchStops`, `researchStopDefaults`, `stopReady`, `stopCooldownLeft`, `claimResearchStop`.
- `public/js/profile.js`: `p.stops` normalization via `researchStopDefaults`.
- `public/js/main.js`: `ensureStops`, town visit check in the 1 Hz loop, reward and narration, map panel line.
- `public/js/render.js`: world map stop markers (tokens, no raw colours).
- Tests: `node --test test/research-stops.test.mjs` (8 tests covering constants/purity, deterministic placement bounds, list dedupe/malformed input, ledger sanitization, cooldown boundary/fail-closed behavior, claim cycles/mutation rules, profile persistence, and client/renderer/docs wiring).

## Follow-ups

Stop visit APIs on the LAN server (currently the client profile drives claims like quests), rotating daily stop bonuses, larger stop markers with cooldown rings on the minimap, and stop-linked research tasks are queued for `BR-EGGS-S2`.
