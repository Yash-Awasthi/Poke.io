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

## Grand Circuit, competitions, brackets, medals and replays (BR-ACTIVITIES-S2)

- **Grand Circuit** (`Shift+T`): a calm trainer in a town runs a 3-town, 2-gates-per-town seeded course (`CIRCUIT`: 120 s, 90 px gate radius, 8x level-chunk EXP, 2 points, Grand Circuit medal). `circuitTowns` picks the start town plus the two nearest same-region towns; crossing a town's second gate shuttles the runner to the next town centre and posts a route hint (`routeHint`: next gate town, distance, compass direction). The world map race line also shows the hint for every active race.
- **Fishing competitions** (`L`): stand calm within 180 px of water and press `L` to start a 30 s, 5-cast competition against a seeded rival score (12-18). Each bite opens a 2 s window; pressing `L` or a move reels a seeded catch worth 2-4 points. Beating the rival pays 3x level-chunk EXP, 1 point and a Fishing Cup medal; misses, losses, timeouts and leaving the water pay nothing. A bobber ring is drawn at the water tile.
- **Move-appeal contests** (`K`): stand calm in a town and press `K`; perform 3 appeals in 30 s with moves 1-4. `moveAppeal(move)` scores 1-10 from kind, power, PP, ailment, flinch, stat changes and drain; repeating the last move in a row scores only 1, and presses inside the 0.25 s gap are ignored. Beating the seeded rival total (9-15) pays 3x level-chunk EXP, 1 point and an Appeal Ribbon medal.
- **Battle bracket tournaments** (`Z`): stand calm in a town and press `Z` for an 8-trainer seeded single-elimination bracket (player + 7 named rivals around the player's level). One round resolves every 4 s from `hash32`-salted `sparWinner` scores; the champion pays 8x level-chunk EXP, 1 point and a Bracket Crown medal, while eliminated entrants keep 2x per round won. Fishing, contests and brackets share a 60/60/90 s activity cooldown (`actCd`), and all of them are refused in Battle Royale, while duelling, dead or already in an activity.
- **Medals and leaderboards**: `MEDALS` lists the five medal types (`MEDAL_PTS` 1-4 activity points each). The world awards medals on finishes/wins, keeps `p.act = { pts, medals }` (survives respawn), exposes `mine(p).act` and a top-8 `snapshot().lb` only when someone has points, and forwards `lb` through room meta. The profile stores lifetime medal counts in `profile.p.medals` (sanitized by `medalDefaults`), updated from `medal` txt fx; Info and Journey show medals, points and the live leaderboard.
- **Replay recording of room actions**: the room records every applied `race` (start/circuit), `fish` (start/reel), `contest` and `bracket` message as `{ t: tickNo, n: playerName, m: { t, op } }` in `room.actions`. `makeReplay({ actions })` stores the optional list, `decodeReplay` validates it, and `playReplay` / `replayview.js` apply each action before the tick of its frame index (or after the last frame) through `applyReplayAction`; replay player entries may also carry an optional `at: [x, y]` starting spot (applied after spawn so seed draws are unchanged).
- All S2 activity flows use dt timers and pure hashes only, draw zero main-RNG values, and add no root snapshot keys while idle.

## Developer reference

- `shared/activities.js`: `RACE`, `RACE_RULE`, `RACE_FEED`, `hash32`, `raceCourse`, plus S2 `CIRCUIT`, `FISHING`, `CONTEST`, `BRACKET`, their `*_RULE`/`*_FEED` objects, `MEDALS`, `MEDAL_PTS`, `MEDAL_FEED`, `circuitTowns`, `circuitCourse`, `routeHint`, `fishingCatch`, `fishingRival`, `moveAppeal`, `contestRival`, `bracketField`, `medalOf`, `medalDefaults`, `medalCount`, `medalTotal`, `medalPoints`, `medalAdd`.
- `shared/world/activities.js`: `WorldActivities` mixin (`raceGateSpot`, `startRace`, `startCircuit`, `stepRace`, `finishRace`, `endRace`, `waterNear`, `startFishing`, `fishAction`, `reelFish`, `stepFishing`, `finishFishing`, `endFishing`, `startContest`, `appealContest`, `stepContest`, `finishContest`, `endContest`, `bracketPower`, `startBracket`, `resolveBracketRound`, `stepBracket`, `finishBracket`, `endBracket`, `awardMedal`, `activityBoard`, `stepActivities`), chained inside `WorldMovement` in `shared/sim.js`.
- Wiring: `shared/world/movement.js` (race timer/cooldown, `stepActivities`, dead cancel, fly refusal), `shared/world/combat.js` (`startDuel` refuses while in any activity), `shared/world/progression.js` (`reset` clears `race`/`fish`/`contest`/`bracket`/`raceCd`/`actCd`, keeps medals), `shared/world/core.js` (`fishSeq`/`contestSeq`/`bracketSeq`), `shared/world/snapshot.js` (`mine` conditional race/fish/contest/bracket/act/actCd, root `lb`), `server/room.mjs` (`race`/`fish`/`contest`/`bracket` schemas + actions, `actions` log, meta `lb`), `shared/replay-player.js`, `shared/replay.js`, `public/js/replayview.js` (replay actions), `public/js/offline.js` and `public/js/net.js` (`race(op)`, `fish()`, `contest()`, `bracket()`), `public/js/profile.js` (`medals` ledger), `public/js/render.js` (`drawRaceGate` circuit ring, `drawFishBobber`), `public/js/main.js` (`KeyT`+Shift, `KeyL`, `KeyK`, `KeyZ`, badges, map lines, Info/Journey medals, medal fx), `public/index.html` (`#raceBtn` inside `#worldMap`).
- Tests: `node --test test/activities.test.mjs` (11 S1 tests covering the pure module, seeded courses, walkable gates across seeds and towns, start guards, checkpoint ordering, finish rewards, timeout/cancel/death, fly/duel refusal and reset, zero RNG draws, mine/room schema and determinism). S2 keeps the same zero-RNG, conditional-snapshot and room-action patterns; verify S2 manually with `node --check` and the focused activity scripts.
- Follow-ups: optional town-specific fishing spots or rods, live bracket entrants from nearby trainers, per-activity local leaderboards, replay room file export.
