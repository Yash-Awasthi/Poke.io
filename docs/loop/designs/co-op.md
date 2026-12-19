# Co-op legendary raids and dungeon expeditions design (BR-COOP)

Binding requirement: `user_requirement.md` item 26 - "Co-op legendary raids and dungeon expeditions."

Status: first slice (site-based co-op dungeon expeditions) landed in iteration 29. Core: `shared/coop.js` (pure constants, themes, feeds and wave helpers) and `shared/world/coop.js` (`WorldCoop` mixin). Wiring: `shared/sim.js`, `shared/world/{core,combat,snapshot}.js`, `server/room.mjs`, `public/js/{offline,net,render,main}.js`, `test/coop.test.mjs`. Legendary raids already exist as seeded world events with crew damage-share rewards (`combat.raidReward`); a dedicated raid-charter slice stays a follow-up.

## Why site-based waves first

Exploration sites already give the open world 50 seeded hidden points of interest and the combat loop already handles wild foes, KO attribution, EXP and orbs. Turning any site into a shared three-wave encounter gives the game a repeatable co-op dungeon that works identically offline and on a LAN server, reuses the normal wild combat/XP path, and needs no new rooms, maps, art or HTML controls. The world owns the expedition state, timer and contribution ledger; clients only send one start action and read the root `ex` snapshot plus their own `mine().ex`. Spawning foes is the only RNG-touching step (8 draws per foe through `addPlayer`), so travel, joining, stepping, rewards, timeout and cleanup are deterministic and zero-draw.

## Module (`shared/coop.js`)

`COOP = Object.freeze({ radius: 300, siteRange: 140, waves: 3, time: 150, clearExp: 8, lvlPad: 2, waveStep: 2, crewCandy: 1, maxFoes: 5, joinFeed: true })`.

`COOP_THEMES` holds four frozen original themes matched to site types: `cavern` (`cave`, Cavern Delve, rock/ground/steel), `ruin` (`ruin`, Ruin Descent, ghost/psychic/dark), `grotto` (`underwater`, Grotto Sweep, water/ice/flying) and `isle` (`island`, Isle Ambush, grass/bug/electric). `expeditionTheme(site, seed)` returns the theme matching `site.type`, otherwise a deterministic hash pick; junk falls back to the first theme. `expeditionFoeCount(wave, crew)` returns `min(maxFoes, wave + (crew >= 2 ? 1 : 0))`. `expeditionFoeLevel(refLvl, wave)` clamps the reference to at least 5 and returns `clamp(ref + lvlPad + (wave - 1) * waveStep, 5, 100)`. `COOP_RULE` and `COOP_FEED` (`start`, `join`, `wave`, `clear`, `timeout`, `left`, `noSite`, `busy`) hold the player-facing text; `hash32` is the shared FNV-1a helper.

## State and lifecycle

`WorldCore` initializes `this.exp = null` and `this.expSeq = 0`. An active expedition is `{ seq, x, y, site, region, theme, themeName, siteName, wave, waves, t, lim, refLvl, members: Set<playerId>, dmg: { [playerId]: koCount }, foes: [playerId] }`.

- `expeditionSiteAt(p)` finds the nearest site within `siteRange` (140 px) or null.
- `startExpedition(p)` refuses null/dead/wild/NPC/bot players, Battle Royale, finished rounds, duels and racers, and refuses when an expedition is already active (`busy`) or no site is in range (`noSite`). It picks the theme, stores `refLvl = max(5, floor(p.lvl))`, seeds `members` with the starter, spawns wave 1 and emits a start txt plus a positioned start feed.
- `spawnExpeditionWave()` increments `wave`, counts living crew, computes the foe count and level, filters starters whose base Pokémon has a type in the theme list (falling back to all starters), and for each foe hashes `(seed, 'exp', site, wave, i)` for the species, bearing and 40-80 px radius around the site. Each foe is created with `addPlayer('', sp, { wild: true, lvl, at })`, tagged `expedition = seq` and `expeditionWave = wave`, and its id pushed to `foes`. A positioned wave feed announces `Expedition wave n/3: k foes!`.
- `combat.ko` calls `expeditionFoeDefeated(foe, killer)` after normal KO bookkeeping. It removes the foe id from `foes` and increments `dmg[killer.id]` when the killer is a non-wild, non-NPC, non-bot player. (Contribution is KO credit rather than damage totals so no hit-path changes are needed.)
- `stepExpedition(dt)` runs once per tick from `WorldCore.tick` when `this.exp` exists. Battle Royale or a finished round ends it (`left`). It adds `dt` to `t`, auto-joins every living human within `radius` with a join txt, ends with `left` if no living member remains, ends with `timeout` when `t >= lim`, then if `foes` is empty either spawns the next wave or calls `clearExpedition` once `wave >= waves`.
- `clearExpedition()` clears `this.exp`, collects living crew members with KO credit (`dmg`) as the paid crew (falling back to all living members when no one has credit), grants each `lvlChunk(p) * clearExp` EXP through `gain`, spawns `crewCandy` (1) Rare Candy orb at `(x + 24, y)` for each paid member when at least two are paid, emits a personal clear txt for each and one positioned feed naming the paid crew and theme.
- `endExpedition(why)` clears `this.exp`, removes every living expedition foe from `this.players`, and emits the timeout or left feed with position. No EXP or orbs are paid.

## Balance and anti-farm

Waves scale from the starter's level (+2, +4, +6) and add one extra foe for a crew of two or more; the total solo foes are 1+2+3 = 6 and a two-person crew faces 2+3+4 = 9. The clear pays `8 x level-chunk` per paid member (one level's worth of chunk EXP at the member's current level, flowing through normal level-up/evolution). Only crew with at least one KO are paid; bystanders who join but never fight get nothing. The crew Rare Candy is the only co-op-exclusive reward and requires at least two paid contributors. There is no cooldown on starting a new expedition once the previous one ends, but foes must be cleared within 150 s and respawn at full strength; the timer and clean-up prevent leaving live event foes behind. Death of the only member ends the expedition without reward.

## Snapshot, room and client

- `snapshot()` root adds `ex: { x, y, r, site, region, theme, wave, waves, foes, members, t, lim }` only while an expedition is active (conditional spread after `ev`), so idle snapshots and hashes are unchanged. `mine(p)` adds `ex: { wave, waves, foes, theme, site, members, t, lim }` only for crew members; the existing `mine().exp` remains the player's Pokémon EXP.
- `server/room.mjs` adds `ex: snap.ex` to the encoded meta JSON (undefined is omitted for idle worlds by `JSON.stringify`), schema `coop: m => m.op === 'start'` and action `coop: (m, p) => world.startExpedition(p)`. Malformed ops are rejected and spectators are never dispatched.
- `public/js/offline.js` adds `coop()` calling `world.startExpedition(me)`; `public/js/net.js` sends `{ t: 'coop', op: 'start' }`.
- `public/js/main.js` adds `KeyE` to the guarded keydown chain (`src.coop()`), a `setOnce('st')` status badge `EXPEDITION w/3 N foes Ms` while `mine().ex` exists (keyed by wave/foes/seconds so it updates ~once per second), and a world-map panel line showing active wave/foes/time or the hint. No HTML, CSS, `#tools`/`#touchBar` or key binding changes other than `KeyE`.
- `public/js/render.js` draws `drawExpeditionMarker` under entities when `snap.ex` is set: a dashed magic-token ring at radius `r` (300 px) and one pip per wave with cleared/current waves filled in the level token. Colours come only from `FX_TOKENS`.

## Tests and follow-ups

`test/coop.test.mjs` (12 tests): frozen pure module/themes/feeds/helpers/source purity and theme/wave/level math; start guards and no-site; seeded wave 1 creation (site/theme/level/foe count/fx) and busy refusal; three-wave progression with levels and KO credit; nearby-human auto-join, join feed, far/bot/wild exclusion and crew foe bonus; solo vs crew clear rewards with bystander exclusion and Rare Candy count; timeout and empty-crew cleanup; member death keeping the expedition alive for the crew plus Battle Royale/over cancel; snapshot root `ex`, member `mine().ex`, other-player row/mine isolation and room encoding; room action/schema/spectator; determinism with exact RNG draw accounting (8 per foe at wave 1, 0 for joining a live wave, 24 for a three-foe crew wave, 0 for clear/timeout); and client/room source wiring including the renderer marker using tokens only. Local: 12/12; companion batch 141/141; `tsc` exit 0.

Limits: expeditions are open-world wave fights at sites, not instanced dungeon maps; contribution is counted per KO rather than damage; there is no dedicated UI button (KeyE + map hint), invite flow or replay recording of coop actions; legendary raids remain the seeded world-event bosses with `raidReward`. Follow-ups (`BR-COOP-S2`): legendary raid charters, multi-room dungeon layouts, boss leaders on the final wave, damage-based contribution, expedition medals/achievements, invite/matchmaking UI, replay recording, and site-state visuals.
