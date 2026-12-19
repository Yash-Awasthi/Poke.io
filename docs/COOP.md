# Co-op dungeon expeditions

Player teams can start seeded three-wave dungeon expeditions at hidden exploration sites. Anyone nearby joins the crew automatically, waves spawn around the site and every contributor shares the clear reward. Design record: `docs/loop/designs/co-op.md`.

## Starting

Stand at a hidden exploration site (within 140 px) and press `E`. A race-free, living human not in Battle Royale or a finished round, not duelling, and with no expedition already active starts the expedition. Otherwise the attempt is refused with a short line (`Stand at a hidden exploration site to start an expedition.` or `An expedition is already underway!`).

The site type picks one of four original themes:

| Site type    | Theme        | Defender types       |
| ------------ | ------------ | -------------------- |
| `cave`       | Cavern Delve | rock, ground, steel  |
| `ruin`       | Ruin Descent | ghost, psychic, dark |
| `underwater` | Grotto Sweep | water, ice, flying   |
| `island`     | Isle Ambush  | grass, bug, electric |

## Waves and co-op crew

The expedition runs for 150 seconds of simulation time and has three waves:

- Wave `w` spawns `w` foes, plus one when the living crew has at least two members (capped at 5). Foe level is the starting reference level (at least 5) plus 2, plus 2 for each wave after the first, clamped to level 5-100.
- Foes are ordinary wild Pokémon added through `addPlayer` around the site (40-80 px ring), drawn deterministically from starters matching the theme's defender types (falling back to any starter), via a hash of the world seed, site id, wave and index. Spawning a foe draws the normal 8 `addPlayer` RNG values; nothing else in the expedition draws RNG.
- Every living human within 300 px of the site joins the crew on the next tick and posts `<name> joined the expedition!`. Bots, wilds, NPCs and the dead never join.
- When all foes of a wave are knocked out, the next wave spawns on the next tick. When the third wave is cleared, the expedition completes.

## Rewards and end states

- **Clear:** every contributor (crew member credited with at least one expedition KO, living at the clear) gains `8 x level-chunk` EXP through the normal `gain` path. When two or more contributors are paid, each also receives one Rare Candy orb near them. A crew member who never landed a KO is not paid. If somehow nobody has a KO credit yet, every living member is paid instead. One positioned feed line announces the clear (`Expedition cleared! <names> conquered the <Theme>.`) and each paid member gets a personal line.
- **Timeout:** at 150 seconds the expedition ends with `The <Theme> expedition ran out of time.`; any live expedition foes are removed and nobody is paid.
- **Empty crew / Battle Royale / finished round:** if no living member remains (or the world enters Battle Royale or finishes), the expedition ends with `The <Theme> expedition ended with no one left.`; live foes are removed and nobody is paid.
- A member dying while another member lives leaves the expedition running for the survivor.

## Where to see it

- Status badge: `EXPEDITION w/3 N foes Ms` while you are in the active crew, plus the expedition ring (radius 300 px) with one pip per wave drawn on the ground under entities using existing UI tokens.
- World map panel: an expedition status line (`Expedition: wave w/3 - N foes left - Ms`, or the hint `Expedition: stand at a hidden exploration site and press E`).
- Snapshot root gains `ex: { x, y, r, site, region, theme, wave, waves, foes, members, t, lim }` only while an expedition is active; `mine(p)` gains `ex` with the wave, foe count, theme, site, member count, elapsed time and limit only for crew members. Idle worlds, rows and non-member `mine()` are unchanged. Note: `mine().exp` remains the player's Pokémon EXP; the expedition field is `ex`.

## LAN

The room schema accepts `{ t: 'coop', op: 'start' }` and calls `world.startExpedition(player)`; other ops are rejected and counted, and spectators never reach actions. Offline play calls the same method through `src.coop()`.

## Developer reference

- `shared/coop.js`: `COOP { radius: 300, siteRange: 140, waves: 3, time: 150, clearExp: 8, lvlPad: 2, waveStep: 2, crewCandy: 1, maxFoes: 5, joinFeed: true }`, `COOP_THEMES`, `COOP_RULE`, `COOP_FEED`, `hash32`, `expeditionTheme(site, seed)`, `expeditionFoeCount(wave, crew)`, `expeditionFoeLevel(refLvl, wave)`. Pure module.
- `shared/world/coop.js`: `WorldCoop` mixin (`expeditionSiteAt`, `expeditionMembers`, `expeditionSnapshot`, `expeditionMine`, `startExpedition`, `spawnExpeditionWave`, `expeditionFoeDefeated`, `stepExpedition`, `clearExpedition`, `endExpedition`), chained inside `WorldBases` in `shared/sim.js`.
- Wiring: `shared/world/core.js` (`this.exp = null`, `this.expSeq = 0`, `if (this.exp) this.stepExpedition(dt)` in `tick` after trainers), `shared/world/combat.js` (`ko` reports expedition foes to `expeditionFoeDefeated`), `shared/world/snapshot.js` (root `ex`, member `mine().ex`), `server/room.mjs` (`coop` schema/action + meta `ex`), `public/js/offline.js` and `public/js/net.js` (`coop()`), `public/js/main.js` (`KeyE`, status badge, map line), `public/js/render.js` (`drawExpeditionMarker`).
- Tests: `node --test test/coop.test.mjs` (12 tests covering the pure module/themes/feed/helpers, start guards and seeded wave 1, three-wave progression and levels, crew auto-join and crew foe bonus, solo/crew clear rewards with bystander exclusion, timeout and empty-crew cleanup, member death + BR/over cancel, snapshot/mine/room encoding, room action/schema/spectator, determinism and RNG draw accounting, and client/room wiring).
- Follow-ups (`BR-COOP-S2`): dedicated legendary raid charters beyond world events, dungeon rooms/instances with multiple encounters, boss-wave expedition leaders, per-member damage contribution tracking, expedition medals/achievements, matchmaking or invite UI, and replay recording of coop actions.

## BR-COOP-S2 depth

Second slice landed on top of the first; the standard `E` expedition contract above is unchanged (same waves, foes, timer, rewards and feeds).

- **Legendary raid charters:** `COOP_CHARTERS` (Cinder Throne, Abyss Gate, Storm Spire, Thorn Crypt) are original three-room raids keyed to site types (`cave`, `underwater`, `island`, `ruin`); `raidCharter(site, seed)` matches the site type or hash-picks deterministically. Press `Q` (or send `{ t: 'raid', op: 'start' }`) at a site to `startRaidCharter`. Raids use `COOP_S2.raidTime` (240 s), pay `raidExp` (12x level-chunk) per credited contributor, drop two Rare Candies per contributor when two or more are credited, and spawn a `boss` boss leader (level + `bossLvlPad`, 3x HP via the normal boss path) on the final wave. The boss pool is the legendary species of the charter types when the data set has any, else the theme pool.
- **Multi-room dungeon layout:** `COOP_ROOMS` (Outer Chamber, Inner Hall, Inner Sanctum) are the three rooms; wave `w` is fought in room `w`. Room 1 is centred on the site; later rooms drift `roomDrift` / `2*roomDrift-40` px along a seeded bearing (`hash32(seed, 'exp-room', site, wave)`), so every wave has its own encounter centre. Wave 1 spawns within 100 px of the site as before.
- **Damage-based contribution:** `combat.js` reports every damaging hit on an expedition foe to `noteExpeditionDamage(foe, attacker, dmg)`, crediting the human attacker's `dmgDealt` total. Clear pays crew members with KO credit (`dmg`) or any tracked damage (`dmgDealt`), still skipping bystanders; `mine().ex.dmg` and `kos` expose the totals.
- **Expedition medals:** `COOP_MEDALS` (Expeditioner, Crew of Two, Charter Runner, Boss Breaker, Clean Sweep, Dungeon Delver), `coopMedalDefaults`, `coopMedalProgress`, `coopMedalRecord` live in `shared/coop.js`; the ledger is `profile.p.coopMedals` (`{ earned, stats }`, sanitized own-keys only). A clear pushes `{ k: 'coop', ev: 'clear', raid, boss, crew, flawless, theme, charter }`; `main.js` records it, narrates newly earned medals and saves. Raid clears also bump `profile.p.raids`.
- **Invite UI:** pressing `Z` (or `{ t: 'invite', op: 'expedition' }`) calls `inviteExpedition(p)`, starting a standard expedition first when standing at a site idle, then pinging every living human within `COOP_S2.inviteRange` (640 px) with an invite line and recording them in `exp.invites`. Hints appear in the map panel, badges in the HUD (`RAID <Charter> room/rooms [BOSS]`) and a Journey "Expedition medals" block lists medal progress and the four raid charters.
- **Replay recording:** every coop action (start/charter, join, wave/boss, invite, clear, timeout/left) is appended to `world.expLog` by `recordExpedition` (capped at `COOP_S2.logCap`, zero RNG) and `expeditionReplay()` returns `coopReplay(seed, mode, log)` `{ v, seed, mode, log }`.
- **Snapshot:** root `ex` adds `room, rooms, rx, ry, raid, charter, boss, bosses`; member `mine().ex` adds `room, rooms, raid, charter, boss, dmg, kos, invites`. `server/room.mjs` adds the `raid` and `invite` schemas/actions; `offline.js`/`net.js` add `raid()` and `invite()`.
- **Site visuals:** `drawExpeditionMarker` now draws one pip per room, the current room's centre ring at `rx/ry`, a gold dashed ring for raid charters and a danger diamond while the boss leader is alive (FX_TOKENS only).
- **Determinism:** spawning still draws 8 RNG per foe through `addPlayer` (boss included); damage credit, invites, replay log, medals and cleanup draw none. Tests: `node --test test/coop.test.mjs` (12 tests; the snapshot key list in the snapshot test was extended for the new `ex` fields).
