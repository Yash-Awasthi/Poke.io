# Non-battle activities design (BR-ACTIVITIES, first slice)

Binding requirement: `user_requirement.md` item 23 - "Activities beyond battles: Pokémon contests, races, fishing competitions and battle tournaments."

Status: first slice (Town Circuit time-trial race) landed in iteration 26. Core: `shared/activities.js` (pure constants, feeds and seeded course) and `shared/world/activities.js` (`WorldActivities` mixin). Wiring: `shared/sim.js`, `shared/world/{movement,combat,progression,snapshot}.js`, `server/room.mjs`, `public/js/{offline,net,render,main}.js`, `public/index.html`, `test/activities.test.mjs`.

## Why a town race first

Item 23 asks for contests, races, fishing competitions and battle tournaments. A seeded time-trial around existing towns uses the world's towns, movement, regions and walkability with no new art, items or NPC schedules, and it works offline and on the LAN because the world owns the timer and gates. Fishing, contests and bracket tournaments stay as follow-ups (`BR-ACTIVITIES-S2`) so this slice keeps its surface reviewable and deterministic. The card evaluated a purely client-side race first; the landed version is world-authoritative so LAN clients share one clock and rule set, at the cost of one room action and conditional `mine()` fields.

## Constants and course

`RACE = Object.freeze({ gates: 3, time: 60, gateR: 80, cd: 60, calm: 2, r0: 240, r1: 560, minGap: 140, maxGapDeg: 20, expMul: 4, rewardPts: 1 })`, `RACE_RULE` is the player-facing rule line, and `RACE_FEED` holds `start`, `gate`, `done`, `timeout`, `left`, `cool`, `busy`, `noCalm`, `noTown`, `noRoute`, `noFly` and `noDuel` strings.

`raceCourse(seed, region, town)` is pure and returns three frozen `{ i, x, y }` gates (or `[]` for invalid inputs). A shared base bearing is `hash32(seed, 'race', region, townId, 'a') % 360`; gate `i` gets angle `base + i * 360/gates + jitter`, where jitter is `hash32(..., i, 'j') % (2 * maxGapDeg + 1) - maxGapDeg`, and radius `r0 + hash32(..., i, 'r') % (r1 - r0 + 1)`. Coordinates are rounded pixels around the town centre. Same seed, region, town and gate index always give the same gate; a different seed, town or region gives a different course. `hash32` is the same FNV-1a helper used elsewhere.

## Start, run, finish

`raceGateSpot(region, x, y, taken)` accepts a nominal point only when it is inside the world, in `region`, walkable (`!solid(null, x, y)`, not lava or water) and at least `minGap` from every taken gate. Otherwise it scans 16 directions around the nominal point in tile rings up to 16 tiles outward and returns the first fit, or `null`.

`startRace(p)` refuses `null`, dead, wild, NPC, bot, Battle Royale, finished, duelling, already-racing (`busy`), cooling (`cool Ns`), outside a town (`nearTown` 170 px, `noTown`), or with `calm < 2` (`noCalm`). It computes the course for the town's region, snaps each gate with `raceGateSpot` against the gates already accepted, refuses with `noRoute` if any gate cannot be placed, and stores `p.race = { region, town, tn, cp: 0, t: 0, lim: 60, gates }`. A `start` txt fx announces the town name. `stepRace(p, dt)` advances `t` by `dt`, checks the next gate within `gateR` (advances `cp` once, posts `Gate n/3!`, and calls `finishRace` on the last gate), then times out at `t >= lim`. `finishRace` clears the race, sets `raceCd = 60`, grants `lvlChunk(p) * 4` EXP through `gain`, adds one upgrade point, and emits a positioned `txt` plus a `feed` line. `endRace(p, why)` clears the race without reward, sets `raceCd = 60`, and posts the timeout or cancelled line; it returns false when no race is active.

The race timer runs at the top of `movement.step(p, dt)` before the dead early-return: the cooldown ticks down by `dt` for every player, and an active race either cancels on death (`endRace(p, 'dead')`) or advances through `stepRace`. Finishing or timing out on the same tick processes the checkpoint first, so a gate reached on the deadline tick counts. `fly` refuses while racing before any other cost or teleport (`Can't fly during a race!`), and `combat.startDuel` returns false while the trainer is racing. `progression.reset` sets `race: null` and `raceCd: 0` in the standard reset object while keeping the normal 8 RNG draws.

## Rewards, isolation and determinism

The only reward is `lvlChunk(p) * 4` EXP via `gain` and one upgrade point, paid once per race with a 60 s cooldown after finish, timeout, cancel or death. `gain` may level up and grant level-up points as usual; the race reward itself is fixed. Every race operation and refusal draws zero main-RNG values; course generation hashes the world seed directly and never touches `rand`. Idle players gain no snapshot fields: `mine(p)` adds `race` only while `p.race` exists and `raceCd` only while `p.raceCd > 0`, so default snapshot hashes and playback of race-free sessions are unchanged. There is no new root/meta snapshot key; other players' `mine()` never carries race data because `mine(p)` is per-player.

## Client, LAN and accessibility

- `server/room.mjs`: schema `race: m => m.op === 'start'` and action `race: (m, p) => world.startRace(p)`. Malformed ops are counted as rejected messages; spectators live in `viewers` and never reach actions.
- `public/js/offline.js` adds `race()` calling `world.startRace(me)`; `public/js/net.js` sends `{ t: 'race', op: 'start' }`. `src.race()` is called from the guarded `KeyT` handler and from `#raceBtn`.
- `public/index.html` adds one `START RACE (T)` button inside `#worldMap` after `#mapPanel`; `#tools` and `#touchBar` are untouched so existing button-count and a11y pins hold. Its click handler stops propagation so the map dialog does not close on click.
- `public/js/main.js`: the status badge (`setOnce('st')`) gains `RACE cp/3 Ns` while racing and `RACE CD Ns` during cooldown (keyed by the race state so it updates each tick only while active); `renderMapPanel` adds a race status line above the region rows. `KeyT` is handled in the existing keydown chain only when no input/dialog is focused.
- `public/js/render.js`: `drawRaceGate` draws ground rings under entities for `me.race.gates` only, with active/upcoming/passed states, using only `FX_TOKENS` (no new colour literals) and culling off-screen gates.
- Replays do not record room race actions in this slice; the race state itself stays out of snapshot rows, so spectator/other-client views show no gates.

## Tests

`test/activities.test.mjs` (11 tests): pure frozen module and feeds/source purity; deterministic course per seed/region/town with annulus bounds; three walkable own-region gates at least `minGap` apart across five seeds and five regions plus `raceGateSpot` null/snap behaviour; all start guards (town, calm, dead, bot, wild, npc, duel, cooldown, Battle Royale, finished, active); in-order gate advancement once inside `gateR` and out-of-order rejection; finish reward (`lvlChunk * 4` EXP, one point, cooldown, fx with positions, second race after cooldown); timeout/cancel/death no reward plus cooldown; fly and duel refusal and reset clearing race/cooldown with 8 draws; zero main-RNG draws across the whole flow including refusals; `mine()`/room encoding shape, idle/other-player cleanliness, room schema rejection, race action and spectator isolation; same-seed determinism across a full scripted race. Local: 11/11, companion batch 88/88, `tsc` exit 0.

## Risks and follow-ups

- `lvlChunk(p) * 4` at level 100 is zero, so max-level racers only get the upgrade point (upgrade points are also unusable at max upgrade).
- Cooldown and race state live on the player object; disconnect/respawn clears them through the normal reset path, so leaving mid-race forfeits nothing and cannot duplicate payouts.
- Gate snapping searches at most 16 tiles outward; a town boxed in by blocked terrain at that range returns `noRoute` rather than a bad gate.
- The HUD status key changes every tick during an active race (timer text), which is one small DOM rebuild per frame only while racing.
- `BR-ACTIVITIES-S2`: fishing competitions, move-appeal contests, battle bracket tournaments, medals/leaderboards, replay recording of race actions, cross-town circuits and route hints.
