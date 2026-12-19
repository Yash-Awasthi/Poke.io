# Activities

Activities beyond battles add optional side challenges to the open world. The first one is the **Town Circuit**, a seeded time-trial race. Design record: `docs/loop/designs/activities.md`.

## Town Circuit race

Stand still in any town for a couple of seconds, then press `T` (or use `START RACE (T)` in the world map) to start a race. Three gates are generated around the town from the world seed; reaching them in order completes the circuit.

| Rule                      | Value                                   |
| ------------------------- | --------------------------------------- |
| Gates                     | 3, in order                             |
| Time limit                | 60 s                                    |
| Gate radius               | 80 px                                   |
| Gate distance from town   | 240-560 px                              |
| Minimum gap between gates | 140 px                                  |
| Calm required in town     | 2 s                                     |
| Cooldown after any race   | 60 s                                    |
| Finish reward             | 4 x level-chunk EXP and 1 upgrade point |

### Starting

A race starts only when the player is alive, human, not duelling, not in Battle Royale, not in a finished round, not already racing, off cooldown, standing within a town's centre area, and calm for at least 2 seconds. Otherwise the attempt is refused with a short message (`Finish the current race first.`, `Race cooldown: Ns left.`, `Start a race inside a town.`, `Wait a moment before starting a race.`).

### Course

`raceCourse(seed, region, town)` derives the course from the world seed, the town's region and the town id using a pure FNV-1a hash. One shared base bearing is jittered by up to 20 degrees per gate, the three gates are spread around the full circle, and each radius falls between 240 and 560 px. The world then snaps every nominal gate to a walkable tile in the town's own region (`!solid`, not water/lava) that keeps at least 140 px from gates already accepted, searching outward in tile steps if the nominal spot is blocked (`No clear gate route here.` if none exists).

### Running

- The race timer advances by simulation `dt` only; no wall clock is read.
- Each tick checks the next gate: within 80 px advances the checkpoint once and posts `Gate n/3!`. Out-of-order gates or standing on the wrong gate do nothing.
- Crossing the third gate finishes the race and pays `lvlChunk(player) * 4` EXP through the normal `gain` path plus 1 upgrade point once, then clears the race, starts the 60 s cooldown, and announces `Town Circuit complete in <town>!` in the personal label and feed.
- Reaching `t >= 60` ends the race as `Town Circuit timed out in <town>.` with no reward and the same 60 s cooldown. Dying, ending the round or a Battle Royale switch cancels a race (`Town Circuit cancelled.`) with no reward and the cooldown.
- Flying and starting a catch duel are refused while racing (`Can't fly during a race!`), and a refused fly spends no points.
- Respawn (`reset`) clears the active race and cooldown while keeping the usual 8 reset draws.
- All race flow (course, start, checkpoints, finish, timeout, cancel) draws zero main-RNG values.

### Where to see it

- A badge in the status bar shows `RACE cp/3 Ns` while racing and `RACE CD Ns` during cooldown.
- The world map panel adds a race status line above the regions (`Race: gate cp/3 - Ns left - press T`, cooldown, or the idle hint) and hosts the `START RACE (T)` button.
- Gate rings are drawn in the world under entities: the active gate pulses, upcoming gates are pale, passed gates fade. Colours come only from existing UI tokens.
- `mine(player)` adds `race` (`{ town, cp, gates: [{ x, y }], t, lim }`) only while a race is active and `raceCd` only while cooling; idle-player snapshots are unchanged and other players' rows carry no race data.

### LAN

The race runs on the authoritative world for every client: the room accepts `{ t: 'race', op: 'start' }` from seated players (rejecting other ops and ignoring spectators) and calls `world.startRace(player)`. Offline play calls the same method directly. Replays do not record room race actions in this slice.

## Developer reference

- `shared/activities.js`: `RACE`, `RACE_RULE`, `RACE_FEED`, `hash32`, `raceCourse`.
- `shared/world/activities.js`: `WorldActivities` mixin (`raceGateSpot`, `startRace`, `stepRace`, `finishRace`, `endRace`), chained inside `WorldMovement` in `shared/sim.js`.
- Wiring: `shared/world/movement.js` (race timer/cooldown at the top of `step`, dead cancel, fly refusal), `shared/world/combat.js` (`startDuel` refuses while racing), `shared/world/progression.js` (`reset` clears `race`/`raceCd`), `shared/world/snapshot.js` (`mine` conditional keys), `server/room.mjs` (`race` schema + action), `public/js/offline.js` and `public/js/net.js` (`race()`), `public/js/render.js` (`drawRaceGate`), `public/js/main.js` (`KeyT`, `#raceBtn`, status badge, map line), `public/index.html` (`#raceBtn` inside `#worldMap`).
- Tests: `node --test test/activities.test.mjs` (11 tests covering the pure module, seeded courses, walkable gates across seeds and towns, start guards, checkpoint ordering, finish rewards, timeout/cancel/death, fly/duel refusal and reset, zero RNG draws, mine/room schema and determinism).
- Follow-ups (`BR-ACTIVITIES-S2`): fishing competitions, move-appeal contests, battle bracket tournaments, medals/leaderboards, replay recording of race actions, longer cross-town circuits.
