# World events

Every world seed schedules rare, temporary events: meteor showers, legendary sightings and unusual weather. Events are pure seed hashes, announced in the feed 8 seconds before they begin, and end cleanly with no lasting change to the world. Design record: `docs/loop/designs/world-events.md`.

## Schedule

- At most one event is active at a time. The first slot is evaluated at 130 seconds of world time; after that a slot is checked every 120 seconds (2 minutes).
- Each slot has a 35% chance to host an event (about 10.5 events per hour). The event type is picked by weight among the ready types: unusual weather 35, meteor shower 30, legendary sighting 25.
- The type, region slot, sky and all spawn positions are FNV-1a hashes of the world seed and cycle (`shared/worldevents.js`). Nothing draws from the main simulation RNG except the legendary spawn (8 values through the normal `addPlayer`/`reset` path).
- The region slot is resolved to the region of a living trainer anchor when the event starts (or a fixed region when no anchor exists).
- Battle Royale (`mode: 'br'`) has no world events, and tests or harnesses can disable them with `new World(data, { events: false })`. The playtest harness runs with events off.
- At most one event per slot: if a slot is skipped (for example a legendary sighting while a roaming boss is already alive), the next check waits for the next 120-second cycle.

## Event types

| Event              | Telegraph feed                                | Active effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------ | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Meteor shower      | `<region>: meteors are about to streak down!` | 40 s. Only starts at night; a daytime slot resolves as unusual weather instead. Showers scatter existing orb kinds in the event region during the event: `x` EXP orbs worth 1.5x the level chunk (reference level capped at 50), every 4th shard after the first has a 15% chance to be a Rare Candy or a held item; shards land near a living anchor nominally 240-520 px away (walkable ring snap can move them a few tiles), capped at 24 shards. A volley of 2-3 shards starts every 4 s. Each shard is telegraphed by a `boom` burst 0.8 s before the orb appears. Rock and Dragon moves deal 1.15x damage from attackers inside the region. Uncollected shard orbs are removed when the event ends. |
| Legendary sighting | `<region>: a legendary is on the move!`       | 120 s. Skipped if a boss wild is already alive or the data has no legendaries. Spawns one level 60 legendary boss wild 520-900 px from an anchor on a walkable tile in the region, with a spawn feed naming the nearest town. If it is still alive when the timer ends, it vanishes with a feed and pays no reward; if players defeat it, the normal raid reward path pays out and the event ends without a vanish feed. The periodic roaming boss is paused during the 8 s telegraph and can resume afterwards.                                                                                                                                                                                          |
| Unusual weather    | `<region>: unusual weather is brewing!`       | 90 s. Pins an out-of-season sky in the event region (chosen from the skies outside the region's own-climate bonus list; fog is never in that list and can appear anywhere). The region's normal sky cannot overwrite it while active; the saved sky is restored exactly when the event ends with a passed feed. During sand, non-Rock/Ground/Steel types move at 0.9x speed; during snow, non-Ice types move at 0.95x speed. The forced sky also feeds normal weather damage boosts.                                                                                                                                                                                                                      |

Follow-up rows in `EVENT_TABLE` (`aurora`, `duststorm`, `geyser`, all `ready: false`) keep their weights and tunables ready for a later slice; they are not picked yet.

## Numbers

| Constant (`shared/worldevents.js`) | Value                                                                                                                      |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `EVENT.cycle`                      | `120` s between slot checks                                                                                                |
| `EVENT.chance`                     | `0.35` chance per slot                                                                                                     |
| `EVENT.first`                      | `130` s before the first slot                                                                                              |
| `EVENT.telegraph`                  | `8` s between the feed warning and the active phase                                                                        |
| `EVENT.maxActive`                  | `1`                                                                                                                        |
| `EVENT.orbCap`                     | `24` meteor shards per event                                                                                               |
| `EVENT.hashSalt`                   | `0x51ed270b`                                                                                                               |
| `meteor`                           | weight 30, `dur` 40, `every` 4 s, `warn` 0.8 s, `rareEvery` 4, `rareChance` 15%, `mul` 1.5, `capLvl` 50, radius 240-520 px |
| `legend`                           | weight 25, `dur` 120, `lvl` 60, radius 520-900 px                                                                          |
| `weather`                          | weight 35, `dur` 90                                                                                                        |

## Where to see it

- The feed announces the telegraph, the weather start, the legendary spawn, the weather end and legend vanish/withdraw lines (meteor showers and a defeated legend end silently). Legendary telegraph and spawn lines carry the boss flag so the client shows the raid cue.
- The client sky renderer shows the forced weather through the normal regional sky path; meteor shards show the existing `boom` burst before the orb appears.
- Snapshots carry `ev: null` when idle and `{ k, r, ph, t }` while an event exists (phase 0 telegraph, phase 1 active, `t` seconds left). LAN snapshot meta forwards `ev`.
- No new fx kind or orb kind is introduced: events reuse `feed`, `boom` and the existing orb pickups.

## Developer reference

- `shared/worldevents.js`: `EVENT`, `EVENT_TABLE`, `EVENT_RULE`, `SKY_START`, `EVENT_FEED`, `hash32`, `eventFor(seed, cycle)`, `eventDuration(k, salt)`, `unusualSky(region, salt)`. Pure module: no RNG, clocks or DOM.
- `shared/world/events.js`: `WorldEvents` mixin (`hasBoss`, `eventSpot`, `stepEvents`, `startEvent`, `activateEvent`, `spawnEventLegend`, `spawnMeteorShard`, `stepMeteor`, `endEvent`, `eventBoost`, `eventSkyAt`), chained above `WorldCore` in `shared/sim.js`.
- Wiring: `shared/world/core.js` (`events` option, `eventsOn`, `ev`, `evC`, `tick` calls `stepEvents`, `stepSky` skips event-pinned regions), `ai.js` (`upkeepWild` boss telegraph guard), `combat.js` (`powMul` calls `eventBoost`), `movement.js` (`speedMul` applies weather slow), `snapshot.js` (`ev`), `server/room.mjs` (meta `ev`).
- Tests: `node --test test/worldevents.test.mjs` (10 tests covering schedule, telegraph, weather sky/speed/restore, meteor orbs, day fallback, legend spawn/expiry/defeat, snapshot/room, determinism and opt-out).
- Follow-ups: enable `aurora`, `duststorm` and `geyser`; client HUD/banner and shard streak visuals; minimap markers; deeper per-event interactions. Tournament and dominance runs end before 130 s, so they are unaffected by default events.
