# Travelling NPC trainers

Worlds created with `new World(data, { trainers: true })` add up to four original travelling trainers ("wanderers"). They follow seeded town routes through the world, battle wild Pokémon they meet, and challenge passing players. Offline play and the LAN server opt in by default; tests, replays without the flag, replay playback, Battle Royale, quiet mode and the playtest/balance/dominance tools stay trainer-free unless explicitly enabled. Design record: `docs/loop/designs/npc-trainers.md`.

## Roster

| Trainer            | Type     | Tier   |     | Trainer             | Type   | Tier   |
| ------------------ | -------- | ------ | --- | ------------------- | ------ | ------ |
| Wayfarer Neru      | normal   | normal |     | Sky Courier Lio     | flying | easy   |
| Ember Scout Kaeli  | fire     | easy   |     | Stone Pilgrim Orin  | rock   | hard   |
| Tidewalker Boru    | water    | normal |     | Night Rover Mirelle | ghost  | hard   |
| Mossbound Sena     | grass    | easy   |     | Steel Tinker Vahn   | steel  | normal |
| Volt Nomad Tarek   | electric | hard   |     | Fae Wanderer Elowen | fairy  | normal |
| Frost Drifter Yuki | ice      | normal |     | Dune Ranger Sahir   | ground | normal |

Each region with a living human anchor gets one wanderer (maximum four active). Its roster slot, town route and dwell timings are hashes of the world seed, region and slot, so the same seed always sends the same trainer along the same route. If a needed region is missing while four wanderers exist, an idle travelling wanderer from an unoccupied region is retired deterministically.

## Behaviour

- **Travel:** a wanderer walks a seeded permutation of its region's towns using real movement, advances its waypoint within 72 px, dwells for 3-9 seconds, sidesteps blocked steps and warps back to its current town if stuck for 8 seconds. Travelling wanderers are shielded, cannot be challenged, skip dormant checks for orb pickup (they never pick up orbs) and draw no main-RNG values.
- **Wild battles:** a non-boss, non-duelling wild within 360 px pulls the wanderer into a wild fight for up to 18 seconds or until either side moves 520 px apart. The fight runs through the normal combat path (moves, cooldowns, type chart, statuses, drops); aggro is cleared when it ends. Wanderers earn nothing from wild battles and draw nothing to enter or leave.
- **Telegraph:** a travelling wanderer with no cooldown or dwell spots the nearest eligible living human within 220 px (no other wanderer already calling that player), posts `<trainer> has spotted <player>!`, stops and faces them for 2 seconds. If the player dies, enters a duel, flies or moves beyond 275 px, the telegraph cancels with `<player> stepped out of <trainer>'s way.` and an 8-second cooldown before another attempt.
- **Challenge:** after the telegraph (or manually with `G`), the wanderer builds a two-Pokémon party of own-type, region-native, non-legendary species at `clamp(player level + tier pad, 5, 100)` (easy +0, normal +1, hard +2; second mon +1 level), starts the battle with a 90-second timer and 900 px leash, and posts the challenge and feed lines. They swap to a healthy bench partner below 25% HP. If the player dies or leaves the leash, or the timer expires, the wanderer withdraws with a feed, pays nothing and cools down for 15 seconds.
- **Rewards:** defeating a wanderer for the first time grants `14 × level chunk` EXP through the normal gain path, drops one Rare Candy orb and one hashed held-item orb near the winner, heals 25% of max HP, and increments the player's `wanderWins` and `wanderStreak`. The wanderer sets a 90-second cooldown and remembers the first win; rematches pay `6 × level chunk` EXP and no orbs. Respawning resets the streak but keeps the total wins. No duplicate KO feed is emitted: the existing KO fx is followed by one `win` fx carrying its position.

Wanderers never telegraph or challenge dead, duelling, wild, NPC, bot or cooling players, and never spawn or challenge in quiet mode, Battle Royale or a finished round.

## Numbers

| Constant (`shared/trainers.js`)                     | Value                    |
| --------------------------------------------------- | ------------------------ |
| `WANDER.perRegion` / `maxActive`                    | 1 / 4                    |
| `WANDER.think` / `arrive`                           | 0.4 s / 72 px            |
| `WANDER.dwellMin` / `dwellSpan`                     | 3 s / 6 s                |
| `WANDER.wildRange` / `wildLeash` / `wildTime`       | 360 px / 520 px / 18 s   |
| `WANDER.notice` / `graceMul` / `telegraph`          | 220 px / 1.25 / 2 s      |
| `WANDER.declineGrace` / `cooldown` / `withdrawCool` | 8 s / 90 s / 15 s        |
| `WANDER.chT` / `leash`                              | 90 s / 900 px            |
| `WANDER.partySize` / `spawnMin` / `spawnMax`        | 2 / 140 px / 210 px      |
| `WANDER.stuckTime` / `heal`                         | 8 s / 0.25               |
| `WANDER.firstExp` / `rematchExp`                    | 14 / 6                   |
| `TIER_PAD`                                          | easy 0, normal 1, hard 2 |

## Where to see it

- Wanderers appear with the existing NPC name plate (`AI <name> Lv<n>`), the `!` bubble while available, and a minimap dot. The G prompt shows `G: challenge <name>` when near an available wanderer.
- The feed shows spotted, declined, challenge, accepted, withdraw and win lines. Challenge and win fx carry positions so LAN clients only receive nearby banners.
- Snapshots carry the wanderer `np` tuple `[3, region, slot, dormant, busy, won]`; `mine()` exposes `wanderWins` and `wanderStreak`.

## Developer reference

- `shared/trainers.js`: pure roster/constants/feeds and hash helpers (`WANDERERS`, `WANDER`, `TIER_PAD`, `WANDER_RULE`, `WANDER_FEED`, `hash32`, `wandererSlot`, `wandererRoute`, `wandererDwell`).
- `shared/world/trainers.js`: `WorldTrainers` mixin (`spawnWanderer`, `upkeepWanderers`, `warpWanderer`, `wandererCanChallenge`, `wandererSeek`, `wandererNearWild`, `wandererEnterWild`, `wandererEndWild`, `stepWanderer`, `thinkWanderer`, `wandererPick`, `wandererChallenge`, `wandererWithdraw`, `wandererDefeated`, helper spot/pick helpers), chained in `shared/sim.js` inside `WorldSnapshot`.
- Wiring: `shared/world/core.js` (`trainers` option, `trainersOn`, `upkeepWanderers` in `tick`), `ai.js` (`think` dispatch and `challenge` dispatch), `movement.js` (`step` dispatch and NPC orb skip), `combat.js` (`ko` dispatches `wandererDefeated`), `snapshot.js` (`np` tuple and `mine` fields), `progression.js` (`reset` clears `wanderStreak`), `public/js/main.js` (G prompt), `public/js/offline.js` and `server.mjs` (live opt-in, `TRAINERS=0` disables on the server), `shared/replay-player.js` and `public/js/replayview.js` (optional `trainers` and `events: false` replay flags).
- Tests: `node --test test/trainers.test.mjs` (12 tests covering default-off zero draws, pure hashes, spawn/travel, wild enter/exit, telegraph/challenge, grace cancel, ineligible states, scaled party, first-win/rematch/withdraw rewards, snapshot/replay).
- Follow-ups: distinct plate/tint and minimap legend for wanderers, Info line for `wanderWins`, per-region roster spread, friendly trainer duels, persisted trainer memory, trainer balance pass.
