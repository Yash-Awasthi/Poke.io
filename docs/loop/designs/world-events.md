# World events (BR-WORLDEVENTS)

Binding requirement: `user_requirement.md` item 19 (line 30) - "Rare world events: meteor showers, legendary sightings, unusual weather and similar seeded set-pieces."

Implementation: `shared/worldevents.js` (new, pure module) and `shared/world/events.js` (new, `WorldEvents` mixin) plus hooks in `shared/sim.js`, `shared/world/core.js`, `shared/world/ai.js`, `shared/world/combat.js`, `shared/world/movement.js`, `shared/world/snapshot.js`, `server/room.mjs`, `tools/playtest.mjs` and `test/worldevents.test.mjs`. No client file is edited.

## Constants and table

`shared/worldevents.js` is a pure ESM module: it imports only `REGIONS` from `./regions.js` and `BIOMES` from `./biomes.js`, and uses no RNG, clock, DOM or Node builtins. It exports `EVENT`, `EVENT_TABLE`, `EVENT_RULE`, `SKY_START`, `EVENT_FEED`, `hash32`, `eventFor`, `eventDuration` and `unusualSky`; the sky-kind list `SKIES` is a module-local array `['rain', 'sun', 'sand', 'snow', 'fog']`.

`EVENT` is frozen: `{ cycle: 120, chance: 0.35, first: 130, telegraph: 8, maxActive: 1, orbCap: 24, hashSalt: 0x51ed270b }` (`hashSalt` = 1374496523).

`EVENT_TABLE` is frozen with six rows keyed by id, inserted in the order meteor, legend, weather, aurora, duststorm, geyser:

| `k`         | `w` | `ready` | `dur` | row fields                                                                                | state          |
| ----------- | --- | ------- | ----- | ----------------------------------------------------------------------------------------- | -------------- |
| `meteor`    | 30  | true    | 40    | `every: 3, warn: 0.8, rareEvery: 4, rareChance: 15, mul: 3, capLvl: 50, r0: 240, r1: 520` | implemented    |
| `legend`    | 25  | true    | 120   | `lvl: 60, r0: 520, r1: 900`                                                               | implemented    |
| `weather`   | 35  | true    | 90    | none                                                                                      | implemented    |
| `aurora`    | 12  | false   | 60    | `sky: 'fog'`                                                                              | table row only |
| `duststorm` | 12  | false   | 60    | `sky: 'sand'`                                                                             | table row only |
| `geyser`    | 14  | false   | 40    | `every: 5, warn: 1, r: 90, r1: 400, wet: 4`                                               | table row only |

- Ready weights total 90 (meteor 30 / legend 25 / weather 35). Rows with `ready: false` stay in the table so the picker and schedule code is final; `eventFor` filters them out, and they cannot resolve until their row is flipped and the mixin gains branches for them.
- `rareChance: 15` is declared in the meteor row but is not read by the landed mixin; the rare-shard branch uses a fixed every-fourth-index rule instead (see Meteor).
- `maxActive: 1` is declared but is not read at runtime; the single `this.ev` slot and the `stepEvents` early path enforce one active event.
- `eventDuration(k, salt)` returns `EVENT_TABLE[k]?.dur || 0`; `salt` is accepted and ignored (`void salt`), reserved for per-event tuning.
- `EVENT_RULE` is the plain string `World events follow the seed: at most one at a time, announced 8 s ahead, and each ends cleanly with no lasting world change.`
- `SKY_START` maps sky kinds to start phrases: `rain` `Out-of-season rain starts falling`, `sun` `A harsh glare breaks out overhead`, `sand` `A sudden sandstorm sweeps through`, `snow` `Snow begins to fall out of season`, `fog` `A thick unseasonal fog rolls in`.
- `EVENT_FEED` provides plain-string feed helpers:
  - `telegraph('meteor', rn)` -> `<rn>: meteors are about to streak down!`; `telegraph('legend', rn)` -> `<rn>: a legendary is on the move!`; any other kind -> `<rn>: unusual weather is brewing!` (there is no separate branch for aurora, duststorm or geyser).
  - `skyStart(sky, rn)` -> `<rn>: <SKY_START[sky] || 'the weather shifts'>!`
  - `passed(rn)` -> `<rn>: the unusual weather has passed.`
  - `legendSpawn(name, town, rn)` -> `Legendary <name> has appeared near <town> in <rn>!`
  - `legendGone(name)` -> `The legendary <name> vanished into the wilds.`
- All strings are plain ASCII. The template-literal feed map inside `core.js` `stepSky` is not modified.

## Schedule and hashing

- `hash32(...parts)` is a local FNV-1a 32-bit hash (offset basis `2166136261`, prime `16777619`, `Math.imul`, `>>> 0`) over `parts.map(String).join('|')`. It is an own copy and does not import `shared/sites.js`. Probe: `hash32('a', 1) = 1481426899`.
- `eventFor(seed, cycle)` is pure and draws nothing from the main RNG:
  - `h = hash32(seed, cycle, EVENT.hashSalt)`; return `null` when `h % 1000 >= Math.round(EVENT.chance * 1000)` (= 350).
  - Pick the kind by weight over `ready` rows only (total 90): `x = hash32(seed, cycle, EVENT.hashSalt, 'k') % 90`, then subtract each ready row's `w` in table order; the initial fallback is the last ready row (`weather`).
  - Region slot: `hash32(seed, cycle, EVENT.hashSalt, 'r') % REGIONS.length` (25).
  - Return `{ k, region, cycle, salt: h }`. Probe: `eventFor(7, 0) = {"k":"weather","region":0,"cycle":0,"salt":2742744316}`.
  - The landed function assumes a non-empty ready list and the fixed 25-region table; it has no empty-list, negative-cycle or non-finite-cycle guard.
- Cycle clock: cycle length is `cycle = 120` s. The first slot is evaluated once world time reaches `first = 130` s; cycle index is `c = Math.floor((time - 130) / 120)`. Before 130 s neither the schedule nor any effect runs.
- Rate: 30 cycles per hour x 0.35 chance = 10.5 events per hour on the hash; mean gap `3600 / 10.5 = 342.9` s. The weight-exact mean active duration is `(30 * 40 + 25 * 120 + 35 * 90) / 90 = 81.7` s; adding the 8 s telegraph gives about 90 s per event, so an event occupies about 26% of world time and the world is idle about 74% (the build card rounded this to ~26.5% active with ~83 s / ~73% idle).
- Probe measurements (`.loop/swarm/22/events-docs/probe-out.txt`, pure module):
  - 50 seeds x 100 cycles = 5000 slots: 1787 hits = 35.74%; kind shares: weather 719 (40.2%), meteor 599 (33.5%), legend 469 (26.2%).
  - Over those slots the 25 region slots were hit 54 to 92 times each; none was empty.
  - Test-band sample (40 seeds x 50 cycles = 2000 slots): 726 hits = 0.363.
  - Seed examples (pure hash slots; the live region is resolved at start): seed 20261219 cycles 0..4 = null, null, null, legend@7, legend@14 (cycle 3 evaluates at t = 490 s); seed 20261126 cycle 0 = legend@12; seed 20261124 cycles 0..2 null, cycle 3 = weather@6; seed 5 cycles 0..4 = null, weather@17, null, null, null; seed 7 cycle 0 = weather@0 (t = 130 s).
  - `unusualSky` over the 25 regions produced all five kinds: fog, rain, sand, snow, sun.

## State machine

- Core state is initialized in the `WorldCore` constructor right after the regional sky array: `this.eventsOn = events !== false; this.ev = null; this.evC = -1;` (zero draws). The `WorldEvents` mixin is chained inside `WorldSnapshot` in `shared/sim.js`: `WorldSnapshot(WorldEvents(WorldProgression(WorldAi(WorldCombat(WorldMovement(WorldCore()))))))`.
- `WorldCore.tick(dt)` calls `this.stepEvents(dt)` immediately after `this.stepSky(dt)` (line 284), before ambient orb fill, `recycle` and `upkeepWild`. `anchors()` is therefore current (players stepped earlier in the tick) and the sky guard has already run for the tick.
- `stepEvents(dt)`:
  - Return immediately when `!this.eventsOn || this.mode === 'br' || this.over > 0`.
  - If `this.ev` exists: subtract `dt` from `ev.t`; when `ev.ph === 0 && ev.t <= 0`, set `ev.ph = 1`, `ev.t = ev.dur` and call `activateEvent(ev)`.
  - Then, only if `this.ev === ev && ev.ph === 1` (the activation hook may have ended a skipped legend): run the active phase - `stepMeteor(ev, dt)` for meteor; for legend look up `this.players.get(ev.pid)` and call `endEvent('defeated')` when the player is missing or `dead`.
  - Then, only if `this.ev === ev && ev.t <= 0`, call `endEvent('done')`. Always return; no schedule slot is evaluated while an event exists.
  - When idle: return while `this.time < EVENT.first`; compute `c = Math.floor((this.time - EVENT.first) / EVENT.cycle)`; return if `c <= this.evC`; set `this.evC = c`; call `eventFor(this.seed, c)`; if a slot is returned, call `startEvent(slot)`.
  - A cycle boundary that passes while an event is active is evaluated late, once, as the current cycle when the world is idle again; there is no backlog. `evC` is advanced before `startEvent`, so a refused or skipped slot still consumes its cycle.
- `startEvent(s)` returns the new event record or `null`:
  - Look up `EVENT_TABLE[s.k]`; return `null` unless the row exists and is `ready`.
  - Resolve the region (see Region resolution); keep `k = s.k` unless `k === 'meteor' && !this.isNight()`, in which case `k = 'weather'` (deterministic daytime fallback; `isNight()` is `daylight() < 0.3`, `DAY = 360` s).
  - If `k === 'legend'` and `hasBoss() || !Array.isArray(this.legends) || !this.legends.length`, return `null` with no feed and no draws.
  - Re-validate `EVENT_TABLE[k]` exists and is ready.
  - Build and assign `this.ev = { k, r, cyc: s.cycle, salt: s.salt, sky: k === 'weather' ? unusualSky(r, s.salt) : null, ph: 0, t: EVENT.telegraph, dur: eventDuration(k, s.salt), seq: 0, pts: 0, ids: [], pend: [], saved: null, pid: 0, n: 0, shT: 0 }`.
  - Push one telegraph feed built from the resolved `k` and `REGIONS[r].n`; `boss: 1` only when `k === 'legend'`. A day-fallback meteor therefore emits the unusual-weather telegraph line.
  - `startEvent` has no `this.ev` guard of its own and is not called by `stepEvents` while an event exists; direct callers in tests use it while idle. `maxActive` is structural, not read.
- `activateEvent(ev)`:
  - `weather`: save `ev.saved = { k: s.k, t: s.t }` from `this.sky[ev.r]`, set `s.k = ev.sky`, `s.t = Infinity`, `s.ev = ev.cyc`, and push the `skyStart` feed. The saved timer is positive because `stepSky` ran earlier in the same tick and re-rolls expired timers to 70..150 s.
  - `legend`: re-check `hasBoss()` and the `legends` array; if blocked call `endEvent('skip')` silently and return, otherwise call `spawnEventLegend(ev)`.
  - `meteor`: set `ev.shT = 0` so the first volley fires on the activation tick.
- `endEvent(reason)` returns immediately when `this.ev` is null; otherwise sets `this.ev = null` first, then:
  - `weather`: restore the saved `{ k, t }` on `this.sky[ev.r]`, `delete s.ev`, push the `passed` feed. The restore is guarded by `s && ev.saved`; the passed feed is pushed regardless of `reason` (weather only ends via `'done'` in practice).
  - `meteor`: delete every id in `ev.ids` directly from `this.orbs` (`this.orbs.delete(id)`), then empty `ev.ids` and `ev.pend`. It does not call `removeOrb` (known gap under Follow-ups).
  - `legend`: when `reason !== 'defeated' && reason !== 'skip'`, look up `this.players.get(ev.pid)`; if present and not dead, `this.players.delete(p.id)` and push `legendGone`. `'defeated'` is silent (existing `raidReward` already paid and fed at knockout); `'skip'` is silent. A legend timer expiry passes `'done'`.
- `hasBoss()` returns true when any player in `this.players` is `wild && boss && !dead` (periodic roaming boss or event legend).
- `upkeepWild` (`shared/world/ai.js`) ORs `boss ||= this.ev?.k === 'legend' && this.ev.ph === 0;` after the living-wild scan, so the periodic roaming boss cannot spawn during the 8 s legend telegraph. In the active phase the spawned legendary is counted by the normal scan; after timeout despawn or defeat the boss timer resumes.

## Event kinds

### Meteor

- Active 40 s. `ev.shT` starts at 0 on activation. Each `stepMeteor(ev, dt)` subtracts `dt` from `ev.shT`; while `ev.shT <= 0 && ev.pts + ev.pend.length < EVENT.orbCap`, it adds `row.every` (3 s) and queues a volley of `n = 2 + hash32(seed, ev.cyc, 'mn', ev.n++) % 2` shards (2-3). The `while` loop can fire more than one volley for a large catch-up tick; the cap still holds.
- `spawnMeteorShard(ev)` returns `false` when `ev.pts + ev.pend.length >= 24`. Otherwise `i = ev.seq++`; anchor pool = living anchors in region `r`; base = `pool[hash32(seed, ev.cyc, 'ma', i) % pool.length]`, or `world.regionCenter(r)` when the pool is empty; angle = `(hash32(seed, ev.cyc, 'mx', i) % 360)` degrees; distance = `240 + hash32(seed, ev.cyc, 'md', i) % 281` = 240..520 px. The candidate is passed through `eventSpot(r, x, y)`, which snaps it to walkable land inside region `r`.
- Kind: when `i > 0 && i % 4 === 0` (indices 4, 8, 12, 16, 20, i.e. shards 5, 9, 13, 17, 21 for a full 24-shard cap; at most 5 rare shards per event), the shard is rare: `hash32(seed, ev.cyc, 'mk', i) % 2` truthy -> `'rare-candy'`; otherwise `HELD_NAMES[hash32(seed, ev.cyc, 'mi', i) % HELD_NAMES.length] || 'rare-candy'`; value is 1. All other shards are `'x'` with `v = 3 * lvlChunk({ lvl: refLvl })`, where `refLvl = Math.min(50, pool.length ? pool[0].lvl || 5 : 5)` (the first living anchor in the region, default 5, capped at 50). `lvlChunk` reads `this.d.growth.medium` and returns `(growth.medium[lvl + 1] - growth.medium[lvl]) / 8`, 0 at level 100 or above.
- Queue `{ k: kind, v: val, x, y, t: 0.8 }` onto `ev.pend` and push a warning fx `{ k: 'boom', x: Math.round(x), y: Math.round(y) }` (existing fx kind) at queue time.
- Pending landing in `stepMeteor` iterates `ev.pend` backwards and subtracts `dt`; when `q.t <= 0` it splices the entry, captures `id = this.oid`, calls `this.spawnOrb(q.k, q.x, q.y, q.v)` (`spawnOrb` returns undefined and increments `oid` once), pushes `id` to `ev.ids` and increments `ev.pts`. A truthy kind means non-ambient (`o.a` unset, `ambient` not incremented); `spawnOrb` rounds and clamps coordinates and inserts into `this.orbs` and the `this.og` grid.
- Zero main draws: every hash above uses only seed, cycle, tag and index. The meteor hash tags `'ma'`, `'mx'`, `'md'`, `'mn'`, `'mk'`, `'mi'` do not include `hashSalt`.
- `eventBoost(a, type)` returns 1 unless `this.ev` exists, `ph === 1`, `k === 'meteor'` and `type` is `'rock'` or `'dragon'`; in that case it returns `a && regionOf(a.x, a.y) === ev.r ? 1.15 : 1`. It is called in `combat.js` `powMul` directly after the `SKY_BOOST[this.skyAt(a.x, a.y)]?.[type] || 1` line and the night ghost/dark multiplier, so the 1.15 multiplies alongside biome, night and weather multipliers; idle returns exactly 1.
- Cleanup: `endEvent` deletes `ev.ids` from `this.orbs` directly; no `removeOrb`, so no `removed` delta is pushed and the `og` grid is not pruned (see Follow-ups).

### Legend

- Active 120 s. `spawnEventLegend(ev)` chooses species `this.legends[hash32(seed, ev.cyc, 'lg', EVENT.hashSalt) % this.legends.length]`; base = `pool[hash32(seed, ev.cyc, 'la', EVENT.hashSalt) % pool.length]` over living anchors in `r`, or `world.regionCenter(r)` when the pool is empty; angle = `(hash32(seed, ev.cyc, 'lx', EVENT.hashSalt) % 360)` degrees; distance = `520 + hash32(seed, ev.cyc, 'ld', EVENT.hashSalt) % 381` = 520..900 px; position through `eventSpot(r, ...)`; then `addPlayer('', sp, { wild: true, boss: true, lvl: 60, at: [x, y] })`.
- `ev.pid = p.id`. Nearest town is the minimum `Math.hypot(t.x - x, t.y - y)` over `this.towns`, with fallback `the wilds` when none exists. The spawn feed is `EVENT_FEED.legendSpawn(this.spName(p), town, REGIONS[ev.r].n)` with `boss: 1`.
- Exactly 8 main draws at activation via `addPlayer -> reset`: 1 shiny roll (`progression.js` line 53), 6 IV rolls (line 95), 1 nature roll (line 96). The telegraph phase draws 0.
- Reuses the roaming-boss class unchanged: x3 max HP (`recalc`, `progression.js` line 323), cooldown x1.5 (`combat.js` line 280), `BOSS_AGGRO_RANGE` 380 (`ai.js` line 7), and `raidReward` at knockout (crew members dealing at least 5% of boss max HP get 0.4x boss EXP split, one `rare-candy` orb and one `pick(HELD_NAMES)` orb, a `raid` fx, and a `boss: 1` feed). Those combat and reward draws run normally.
- Expiry: when `ev.t <= 0` with the boss still alive, `endEvent('done')` deletes it from `this.players` (`this.players.delete(p.id)`) and pushes `legendGone` (no `boss` flag, no reward).
- Defeat: when `players.get(ev.pid)` is missing or `dead` in the active phase, `endEvent('defeated')` adds no feed or reward beyond what knockout and `raidReward` already did.
- Skip: no legend when `hasBoss()` is true at start or activation, or when `this.legends` is not an array or is empty (the test fixture has 0 legends; product data has 94). `startEvent` refusal emits no feed and draws 0; activation refusal calls `endEvent('skip')` silently. `spawnEventLegend` itself assumes a non-empty `legends` array; `recycle` already skips bosses because it checks `!p.boss`.

### Weather

- Active 90 s. The forced sky is chosen at start via `unusualSky(r, salt)` and pinned in `activateEvent`: `this.sky[ev.r].k = ev.sky`, `s.t = Infinity`, `s.ev = ev.cyc`; the saved `{ k, t }` stays on `ev.saved`. `stepSky` begins its per-region callback with `if (Object.hasOwn(s, 'ev')) return;` (line 312), so the pinned entry is neither re-rolled nor counted in the natural feed path, and the natural sky code consumes no draw for it.
- `unusualSky(region, salt)` builds the region's natural own-sky list from `REGIONS[region].mix` biome names (`BIOMES[b].n`: Snowfield -> snow, Desert -> sand, any Islands or Beach -> rain, Volcano -> sun), then `pool = SKIES.filter(k => !own.includes(k))` and returns `pool[(salt >>> 0) % pool.length]`. `fog` is never in `own`, so the pool is always non-empty.
- Forced sky is read by existing systems through `skyAt(x, y) = this.sky[this.regionOf(x, y)].k`: `SKY_BOOST` in `powMul` (rain, sun, sand, snow, fog), weather abilities in `movement.js` (`rainDish`, `iceBody`, `drySkin`), and the snapshot `sky` array that client `drawSky` renders for `me.region`. No new sky kind or art is added; all five kinds are existing `drawSky` branches.
- End: restore `s.k` and `s.t` from `ev.saved`, `delete s.ev`, push `passed`; zero draws (the restored timer is not re-rolled).
- Event-only speed effect: `eventSkyAt(x, y)` returns null unless `ev && ph === 1 && k === 'weather'` (null fast-path before `regionOf` when idle), then returns `ev.sky` only when `regionOf(x, y) === ev.r`. `speedMul` in `movement.js` multiplies by 0.9 when the event sky is `sand` and the player's `types` include none of `rock`, `ground`, `steel`, or by 0.95 when it is `snow` and the player lacks `ice`; `rain`, `sun` and `fog` cause no speed change, and outside the region or idle nothing changes. A natural (non-event) `sand` or `snow` sky does not trigger this multiplier (existing tile slows and `SKY_BOOST` are untouched), which keeps tournament and dominance digests unchanged.

## Region resolution

- `startEvent` calls `anchors = this.anchors()`. `anchors()` returns living human players (`!p.bot && !p.dead`); when none exist it returns up to the first 3 living non-wild, non-npc bots (`p.bot && !p.wild && !p.npc && !p.dead`); the list is cached per `this.time`. If non-empty, `r = regionOf(anchors[s.region % anchors.length].x, anchors[s.region % anchors.length].y)`; otherwise `r = s.region % REGIONS.length` (25).
- Design decision: the pure `eventFor` region field is a slot 0..24, not a fixed map region. Resolving it over living anchors makes events occur where someone is, so a solo player sees events in their own region instead of roughly 1/25 of the map; it stays deterministic for a given seed and input log because anchor state is a function of the simulation.
- Consequence: when the living anchor count changes (players join, die or leave; bot state changes), the same cycle slot can resolve to a different region; a meteor slot can also resolve differently because `isNight()` is evaluated at start. Spawn positions resolve at spawn time the same way: `spawnMeteorShard` and `spawnEventLegend` filter `this.anchors()` to living anchors in `ev.r`, hash-index that pool, and fall back to `world.regionCenter(ev.r)` when the pool is empty.
- `eventSpot(r, x, y)` clamps the region's pixel box (`regionBox(r) * TILE`) to `[TILE * 3, WORLD - TILE * 3]` (`TILE = 32`, `RS = 1200`, `WORLD = 192000`) and clamps the input point into that box (a non-finite coordinate falls back to the box centre per axis). It checks the exact tile centre first, then square tile rings 1 through 8 (17 x 17 tiles at most) in `dy` then `dx` order; the first tile whose centre lies in the box and passes `!this.solid(null, px, py)` wins. With `p = null`, `solid` rejects SOLID tiles, WATER and LAVA, so an accepted point is walkable land inside the region. If every candidate fails, it returns the clamped input point `[cx, cy]` (not a tile centre). Zero RNG.
- `eventSkyAt` and `eventBoost` compare `regionOf(x, y) === ev.r`; teleporting (`fly`) out of the region leaves the weather effect because the check is coordinate-based, and the legendary is not moved.

## Determinism and RNG accounting

- Neither new module contains `Math.random`, `Date.now`, `new Date` or `performance.now` (test regex covers both; a direct search found no match).
- Zero main draws: schedule (`eventFor`), kind, region slot and resolution, `unusualSky`, `eventSpot`, meteor shard positions, kinds and held item, weather pin and restore, telegraph feeds and cleanup.
- Legend spawn = exactly 8 main draws (`reset`: 1 shiny, 6 IVs, 1 nature). The first legend activation therefore shifts every later main-RNG draw of that world by 8; the legend's combat, knockout drops and `raidReward` draws run normally. A legend refused at start or skipped at activation draws 0.
- Before 130 s: `stepEvents` returns before `eventFor`, `eventBoost` returns 1, `eventSkyAt` returns null, `upkeepWild`'s guard is false, `stepSky`'s guard is not triggered (`s.ev` unset), and the constructor adds no draws. Every existing world run under 130 s therefore has an identical RNG stream and physics.
- Snapshot JSON/hash changes against pre-change code because root `ev: null` is added; all snapshot and replay hashes are computed in-run (no stored snapshot digests), so tests do not depend on a saved value. The tournament digest hashes an ordered summary, not snapshots.

## Snapshot, LAN and client

- `snapshot()` root adds `ev`: `null` idle, or `{ k, r, ph, t }` where `t = Math.ceil(Math.max(0, this.ev.t))` (`shared/world/snapshot.js` line 92). `mine(p)` has no `ev`.
- `server/room.mjs` `encodeSnapshot` meta appends `ev: snap.ev` (line 13); synthetic snapshots without `ev` drop the key through `JSON.stringify` exactly like `br` (`undefined` is never serialized).
- Wire cost: `,"ev":null` is 10 bytes per meta; active `,"ev":{"k":"weather","r":17,"ph":1,"t":84}` is 42 bytes. Meta is shared and serialized once per tick.
- Client presentation in this slice, with zero client edits:
  - `public/js/main.js` `onFx` feed branch (`e.k === 'feed'`, lines 819-824): `feed(e.s, e.boss || e.streak >= 5)`; when `e.boss` is set, plays the existing `boss` audio cue and calls `say(e.s)`. `feed()` (lines 887-895) prepends a div (class `boss` when hot), keeps at most 5 children, and fades it after `MOTION.feedMs ?? 6000` ms with fade `MOTION.feedFadeMs ?? 500`; `say()` queues one dialog line per 2200 ms. Legend telegraph and spawn feeds carry `boss: 1`; weather, meteor and `legendGone` feeds do not. `banner()` is called only from the `win` fx branch (line 817), never by an event.
  - `public/js/render.js` draws the shard warning `{ k: 'boom', x, y }` through the existing `quake`/`boom` branch (lines 370-372): within 700 px of the local player it applies shake 7 (when shake is allowed) and emits 22 particles (`spd 260`, `life 0.6`, `size 5`, `grav 300`); existing `onFx` sound handling plays the existing `boom` cue within 900 px.
  - `drawSky` reads `snap.sky?.[me?.region]` (line 1346) and already draws rain, snow and sand streaks and veils, the fog overlay and the sun glow; `clear` or a missing sky returns early, and reduced motion or zero ambient drops returns before weather particles (existing behavior). The forced weather sky is therefore drawn for players whose region matches `ev.r`; spectators (`mine = null`) and players outside the region do not see it.
  - The legendary appears as a normal wild boss snapshot row (`wild`, `boss`, level 60 at its real position), so existing in-world boss art, name label, HP bar, world-map star and minimap boss dot render it; its `boom` and feed fx follow normal rules.
- Not present in this slice: no HUD chip, badge or countdown reading `snap.ev` (no `public/js` file reads `snap.ev`), no event banner, no new audio cue, no meteor streak, falling-shard art or trail, no aurora/duststorm/geyser art, no meteor or weather minimap/world-map marker (only the existing boss markers for a legend), no off-screen indicator, no event playtest scenario.

## Opt-out and harness

- `new World(data, { events: false })` sets `eventsOn = false`: `stepEvents` returns immediately, so there is no schedule evaluation, fx, orb, boss or event draw. `mode: 'br'` and `over > 0` also skip. `quiet` (explore) mode keeps events enabled; quiet wilds and bosses do not initiate on trainers, so the legendary is passive while meteor and weather still occur.
- Default is on: `server.mjs` (line 63) and `public/js/offline.js` (line 8) construct `new World(...)` without an `events` key, so the default `events = true` applies with no edit. `cleanOpts` in `server/room.mjs` exposes only per-player opts, so LAN clients cannot turn events off or force them.
- `tools/playtest.mjs` passes `events: false` in `runSingle` (line 851) and in the `runStarterSample` probe world (line 925), keeping scripted scenarios hermetic. At `DT = 0.05`, `leader` (3600 ticks = 180 s) and `boss` (2700 ticks = 135 s) can cross `first = 130` s; `test/playtest.test.mjs` runs at most 600 ticks (30 s), below the first event.
- Balance tools construct `new World(data, { seed, wilds: 0 })` (tournament line 215; dominance line 260) or `new World(data, { seed: 5 })` (bench-tick line 20) without `events: false` and never reach 130 s: tournament `TICK = 1/30` (line 29), `MAX_TICKS = 3600` (line 30) = 120 s, 10 s before `first = 130`, and its digest hashes the ordered summary (lines 137-155), not snapshots; dominance `TICK = 1/30` (line 22), `MAX_TICKS = 1800` (line 24) = 60 s; bench-tick runs 120 warmup + 600 ticks x 50 ms = 36 s. `docs/BALANCE.md` (1000 matches, 134 draws hitting the 3600-tick cap) and `docs/DOMINANCE.md` (600 games) are therefore unaffected.
- Existing tests: no existing test needed an edit. `test/room.test.mjs` uses a synthetic snapshot without `ev`; `ev: snap.ev` is dropped like `br` (the no-`undefined` and `got.c.br` assertions hold, and no test asserts the meta key set). `test/explore.test.mjs` checks `sites`; `test/limits.test.mjs` keys `BUDGET`; `test/fx.test.mjs` checks `FX_KINDS_DRAWN` against `FX_LIFE` and no fx kind was added. `test/assist.test.mjs` runs 6000 ticks at 1/30 = 200 s with seed 20261219, whose cycle 0 slot is null in the probe, so it is unaffected today (re-check if constants change). `test/soak.test.mjs` default is 1800 ticks = 60 s (before any event); the full run `SOAK_TICKS=18000` = 600 s with seed 5 reaches only cycle 1 weather@17 (evaluated at t = 250 s, active 258-348 s), which changes the sky and feeds and adds no entities or orbs.

## Tests

`test/worldevents.test.mjs` contains 10 `test(...)` cases (the build card named 12; several card cases are combined here). It loads `data/game.json` when present and otherwise `test/fixtures/game.fixture.json`, which has 0 legends, so case 8 returns early on the fixture.

1. `worldevents module: constants/table/eventFor are pure and source is RNG/clock free` - frozen `EVENT`, `EVENT_TABLE`, `EVENT_FEED`; `EVENT` values; `EVENT_RULE` is a string; table keys and ready flags; durations and `eventDuration`; `eventFor` deterministic and seed-sensitive; `hash32` deterministic and part-sensitive; source regex excludes RNG, clocks and DOM in both new files.
2. `schedule: rate sits in the chance band, only ready kinds, cycle/seed change the pick` - 40 seeds x 50 cycles; hit rate stays within 0.29 < rate < 0.41; region slot 0..24; cycle preserved; finite salt; kinds exactly legend, meteor, weather; `eventFor(7, 0).k === 'weather'` and `eventFor(20261126, 0).k === 'legend'`.
3. `state machine: no event before first, telegraph lasts 8 s, one event at a time` - no event at 129 s; event at 130 s (seed 7) with `ph === 0`, `t == 8` and one telegraph feed; no sky effect during telegraph; a later cycle boundary at telegraph + 0.1 s flips `ph` to 1 while keeping the same event object.
4. `weather: unusual sky outside region mix, forced only in region, stepSky cannot overwrite, restores on end` - `eventSkyAt` null during telegraph and outside the region, equal to `ev.sky` inside after activation; `stepSky(1000)` keeps `k` and `t = Infinity`; end restores the saved `{ k, t }`, deletes `ev` and emits the passed feed; `unusualSky` returns one of the five kinds across 25 regions.
5. `weather speed: sand slows non-rock/ground/steel and snow slows non-ice inside the event region only` - baseline idle speed; x0.9 under sand unless the player has rock, ground or steel; x0.95 under snow unless the player has ice; unchanged for rain and after the event ends (region scoping is covered by `eventSkyAt` in case 4).
6. `meteor: orb kinds only, around the anchor, cap 24, x value 3*lvlChunk capped, boom lead, cleanup, zero RNG` - forced night, meteor at cycle 42, 80 `stepMeteor` steps of 0.25 s; 1..24 spawned orbs of existing kinds, 60..1100 px from the anchor, `'x'` value equal to `3 * lvlChunk(min(50, lvl))`; a `boom` fx is emitted; 0 main draws; `endEvent` leaves `orbs.size === 0`.
7. `day fallback and legend skip; eventBoost returns 1.15 for rock/dragon in an active meteor region only` - a daytime meteor resolves as `weather`; legend `startEvent` returns null with no feed while `hasBoss()` is true or `legends` is empty; `eventBoost` is 1 idle, during telegraph, for other types and outside the region, and 1.15 for rock and dragon inside during an active meteor.
8. `legend: one spawned wild boss lvl 60 with feed, expiry despawns with vanish feed, defeat pays silently` - returns early on a fixture without legends; otherwise the telegraph feed matches, activation spawns one wild boss of level 60 with a `boss: 1` spawn feed and exactly 8 draws; timer expiry removes the player and pushes the vanish feed; a second legend whose player is deleted from `players` ends on the next `stepEvents` without a vanish feed. (Despite the name, the test does not itself exercise the `raidReward` payout.)
9. `snapshot and room: ev is null idle, {k,r,ph,t} during events, and forwarded by encodeSnapshot` - root `ev` is null then an object; `encodeSnapshot(...).for(...)` JSON `c.ev` equals `snap.ev`; the encoded text contains no `"undefined"`; `ph` flips to 1 after telegraph.
10. `determinism and opt-out: same seed follows the same event sequence; events:false and br emit none` - runs 4 cycles at `130 + i * 120 + 0.01` in quiet `wilds: 0` worlds with one anchor; the same seed gives the same sequence and another seed differs; `events: false` yields no event, no `boom` fx and snapshot `ev` null over 50 ticks; `mode: 'br'` stays event-free. The final draw assertion compares `draws()` with itself, so it does not actually measure a draw count.

Run command: `node --test test/worldevents.test.mjs`. Tests were not run during this documentation slice; no pass or fail is claimed here.

## Build-card deviations

Where the landed code differs from `.loop/swarm/20/refs/leaf-b-worldevents-card.md`, the code is authoritative:

- Test count: 10 landed tests, not the 12 named on the card (telegraph is folded into the state-machine case, `eventBoost` into the day-fallback/legend-skip case, and determinism with opt-out; the legend case early-returns on the fixture; case 10's draw assertion is self-comparing).
- `startEvent` returns the event record or `null` (not a boolean) and has no `this.ev`, input-shape or `REGIONS.length` guard; the single-event invariant comes from `stepEvents`. `eventFor` likewise has no empty-regions or negative-cycle guard.
- Meteor rare shards: landed rule is `i > 0 && i % rareEvery === 0` with `'mk' % 2` choosing `'rare-candy'` or `HELD_NAMES[hash32(seed, cyc, 'mi', i) % HELD_NAMES.length]`; the card's `i % rareEvery === rareEvery - 1`, `'mr' % 100 < rareChance` roll and `'mi' % 4 === 0` split are not in the code, and `rareChance` is unread.
- Meteor `'x'` reference level: landed `Math.min(capLvl, pool.length ? pool[0].lvl || 5 : 5)` (first living anchor in the region, no lower clamp), versus the card's `clamp(anchor.lvl || 5, 1, capLvl)` over a hash-chosen anchor.
- Meteor cleanup: `this.orbs.delete(id)` directly instead of `removeOrb` (no `removed` delta, no `og` prune, no ambient change because shards are non-ambient).
- Legend expiry: `this.players.delete(p.id)` directly rather than `removePlayer`.
- `stepSky` guard is `if (Object.hasOwn(s, 'ev')) return;` rather than `s.ev !== undefined`.
- Hash input order: legend tags are `(seed, cyc, 'lg' | 'la' | 'lx' | 'ld', EVENT.hashSalt)`; meteor tags are `(seed, cyc, 'ma' | 'mx' | 'md' | 'mn' | 'mk' | 'mi', index)` with no salt. `eventSpot` is the only placement mechanism (no `ringSpot` retry loop); it returns the clamped input point when all 17 x 17 tiles fail.
- `unusualSky` list is module-local `SKIES`; there is no exported `SKY_KINDS`. `EVENT_FEED.telegraph` has only meteor, legend and weather wording, and `skyStart` has a `'the weather shifts'` fallback.
- Weather passed feed is pushed on any weather end reason (only `'done'` occurs in practice); the restore is guarded by `s && ev.saved`.

## Follow-ups and known gaps

- Planned follow-up rows (not implemented; table rows are `ready: false`): `aurora` - night only, fog sky, `eventBoost` extends the ghost/dark bonus to psychic/fairy; `duststorm` - Desert/Hills/Route regions, sand sky, rock/ground/steel x1.2 and non rock/ground/steel/flying x0.85; `geyser` - SWAMP/SEA/BEACH regions, 5 s pulse with 1 s warning, `r` 90 px and `wet` 4 s applied to non-flying within 90 px, `r1` 400 px from anchors. Flipping a row also needs its own telegraph wording in `EVENT_FEED.telegraph` and branches in `eventBoost`/`eventSkyAt`/`stepEvents`.
- Meteor cleanup gap: `endEvent` deletes shard ids from `this.orbs` directly instead of calling `removeOrb`. No `removed` delta is pushed, so a LAN client that received the shards through `oa` keeps ghost orbs in its orb mirror; the coarse `this.og` grid is not pruned, so `orbsNear` still yields stale shard objects to pickup (`movement.js` pickup loop) and bot foraging (`ai.js`), which can let a stale shard pay out after the event ends; `this.ambient` is unaffected because shard kinds are truthy (non-ambient). Fix direction: route cleanup through `removeOrb` (guarding against ids already picked up from `this.orbs`).
- Meteor tail behaviour: there is no `ev.t <= warn` guard before queueing a volley, so a volley queued within 0.8 s of the timer end is dropped when `endEvent` clears `ev.pend`; the `while` volley loop can also fire multiple volleys on one large catch-up `dt`. The 24-orb cap still holds.
- Client HUD chip and countdown reading `snap.ev`; event banner/cue (only `win` uses `banner()` today); meteor streak and falling-shard art/trail; shard pickup or landing cue; aurora/geyser/duststorm art; minimap or world-map region markers and an off-screen indicator (may need rounded `x, y` added to `ev` with the consumer).
- `rareChance` is declared in the meteor row and unread: either implement a real chance roll or remove the field. `eventDuration(k, salt)` ignores `salt`; keep it only if per-event duration tuning is planned.
- `maxActive: 1` is declarative; `startEvent` has no guard against an active `this.ev`, so a direct caller could overwrite an active event (the schedule path cannot).
- `EVENT_FEED.telegraph` falls through to the weather line for any kind other than meteor or legend; follow-up kinds need explicit strings so flipping `ready: true` cannot print the weather line.
- `eventFor` has no guard for an empty ready set, an empty `REGIONS` array or a negative/non-finite cycle; currently safe with 3 ready rows and 25 regions, but brittle if the table or cycle input changes.
- Test coverage weak spots: case 8 early-returns on the fixture (no legend coverage there) and does not test `raidReward` payout; case 10's zero-draw assertion is self-comparing; case 6's distance check is 60..1100 px rather than the 240..520 px annulus; case 5 does not itself probe an outside-region speed value (that is covered through `eventSkyAt` in case 4).
- An event playtest scenario or `--events` flag (kind counts, telegraph timing, meteor shards and cleanup, legend outcomes and boss resume, weather sky restore, RNG draw deltas) is deferred; `tools/playtest.mjs` currently disables events in both world constructions.
- BR-COOP raid tie-in (event legend as a shared raid target beyond the existing crew `raidReward`) and BR-CLIMATE climate-weighted event pools are follow-ups.

## Reject list and non-goals

- No `Math.random`, `Date.now`, `new Date` or `performance.now` in the new modules; no unseeded scheduling.
- No new orb kinds, fx kinds, sky kinds, audio cues or runtime dependencies; existing `feed`, `boom`, orb kinds and `drawSky` kinds only.
- No effect without the 8 s telegraph; no permanent world state after an event; no second simultaneous event.
- No client edits in this slice (no HUD, banner, animation or map marker); no edits to `data/`, sprites/items/cries or `shared/sites.js`.
- Semantics only; names, strings and feed wording are original (no copied tables, strings or art). No schedule tuning inside tests (the band assertion only, no constant adjusted to make the sample pass).
- No change to `shared/rules.js` constants (`EVENT` and `EVENT_TABLE` live in `shared/worldevents.js`); natural weather speed and balance digests stay untouched.
