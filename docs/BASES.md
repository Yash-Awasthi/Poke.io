# Player bases and camps

Every human player can pitch a decorated camp on open dry land and use it to rest and huddle with the party. Camps are world-owned, deterministic and draw no main-RNG values. Design record: `docs/loop/designs/bases.md`.

## Pitching and moving camp

- Press `B` on open walkable land to pitch a camp. The spot must not be water, lava or solid. The camp stores its rounded position, region, decoration list, huddle cooldown and move cooldown on the player (`p.camp`).
- Press `B` while standing inside your camp radius to huddle with the party.
- Press `B` while away from your camp to move it to your current spot. Moving keeps all decorations, updates the region, and sets a 15-second move cooldown. Pressing `B` inside the radius does not move the camp.
- Camps cannot be pitched by the dead, duelling players, bots, wilds or NPCs, in Battle Royale or after the round is over.
- Respawn keeps the camp and its decorations; the usual 8 reset draws are unchanged.

## Decorations

Up to four unique crafts can be placed at camp. Open the world map (`O`); the camp line shows the current count and nearby state, and the shelf lists one button per unplaced craft (disabled when you are not inside camp or the shelf is full). Clicking a button sends the decoration action; the server validates it.

| Decoration     | Boon                                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Camp Lantern   | Heals the active partner and each benched partner 1% max HP per second while you stay inside the camp radius. Fainted partners are not healed. |
| Folding Cot    | Camp huddles heal the active partner an extra 15% max HP.                                                                                      |
| Berry Pot      | Camp huddles also restore 10% max HP to every benched partner.                                                                                 |
| Team Banner    | Camp huddles build 2 extra bond.                                                                                                               |
| Wayfinder Sign | Widens the camp radius by 50 px (150 → 200 px).                                                                                                |
| Wind Chime     | Camp huddles recharge 2 seconds faster (8 → 6 s, never below 6 s).                                                                             |

## Huddling with the party

Huddling (`B` inside camp, or the `huddle` action) heals the active partner 12% max HP, heals each healthy benched partner 8% max HP, builds 3 bond (up to the bond cap), and sets an 8-second huddle cooldown (6 s with a Wind Chime). The cot, berry pot and banner add their bonuses at the same time. Huddling refuses when you have no camp, are outside the camp radius, are cooling down, are dead, duelling, in Battle Royale, or the round is over. A failed huddle posts the reason as a personal text line.

## Numbers (`shared/bases.js`)

| Constant                         | Value           |
| -------------------------------- | --------------- |
| `BASE.radius` / `signpostRadius` | 150 px / 50 px  |
| `BASE.maxDecor`                  | 4               |
| `BASE.moveCd`                    | 15 s            |
| `BASE.huddleCd` / `huddleMin`    | 8 s / 6 s       |
| `BASE.activeHeal` / `cotBonus`   | 0.12 / 0.15     |
| `BASE.benchHeal` / `potBonus`    | 0.08 / 0.10     |
| `BASE.bondGain` / `bannerBond`   | 3 / 2           |
| `BASE.lanternPct`                | 0.01 per second |
| `BASE.windchimeCut`              | 2 s             |

## Where to see it

- World markers: every camp in view is drawn under entities with a dashed radius ring, a tent glyph and up to four decoration dots, using existing UI tokens only.
- Snapshot rows carry `camp: { x, y, r, d }` only for players who have pitched a camp; `mine(p)` carries `camp: { x, y, region, r, decor, cd, moveCd }` only while a camp exists. Players without a camp produce byte-identical rows and mine objects to before.
- The world map panel shows the camp status line and the decoration shelf; the `+ Craft` buttons and `B` use the same room action (`{ t: 'base', op: 'pitch' | 'huddle' | 'decor', k }`).

## Camp depth (BR-BASES-S2)

The second slice adds crafted arts from held items, a camp chest and PC access, party play, shared/visiting camps, fast travel and seeded defense waves. All of it lives in `shared/bases.js` (`CAMP`, `BASE_CRAFTS`, `BASE_S2_RULE`, `BASE_S2_FEED`, `baseCraft`, `campHasCraft`, `defenseFoeCount`, `defenseFoeLevel`, `travelCooldown`) and the `WorldBases` mixin; the original `BASE`/`BASE_DECOR` shelf constants and `p.camp` shape are unchanged.

### Crafted arts from held items

Four original crafted decorations occupy their own four slots, so a camp can hold eight decorations (four shelf crafts plus four crafted arts). Each recipe consumes one held item from the active partner first, then the first bench partner holding it (`p.item`, then `p.party[i].item`).

| Crafted art   | Recipe (held item) | Boon                                                                          |
| ------------- | ------------------ | ----------------------------------------------------------------------------- |
| Herb Garden   | Leftovers          | Huddles, visits and camp play restore an extra 5% max HP to active and bench. |
| Training Post | Choice Band        | Camp huddles (and camp play) build 2 extra bond.                              |
| Hearth Stone  | Lucky Egg          | Fast travel to camp recharges 30 s faster (60 s to 30 s).                     |
| Watch Bell    | Shell Bell         | Each defense wave arrives with one fewer foe (never below one).               |

`craftBase(p, k)` needs a living human inside their camp, refuses duplicates, crafted slots full, or a missing held item without consuming anything, appends the craft id to `p.campCraft`, and posts `Crafted <name> at camp!`. Crafted arts travel with the camp when it moves and survive respawn.

### Camp chest and PC access

- `storeBaseItem(p)` moves the held item (`p.item`) into the camp chest (`p.campStore`, up to `CAMP.storeMax` 8). `takeBaseItem(p)` takes the most recently stored item and swaps the currently held item back into the chest when there is one. Both need the camp and its radius.
- `depositBasePc(p, i)` sends a healthy bench partner (party index `i`) to PC storage (`p.pc`, up to 30). `withdrawBasePc(p, i)` withdraws a healthy PC Pokemon onto the bench; it refuses when the bench already holds `PARTY_MAX` (2) partners. Indices, fainted/zero-HP mons and full storage are refused without drawing RNG.

### Party play, shared camps and visiting

- `playBase(p)` is a short camp play session on a 20 s cooldown (`p.campPlayCd`): heals the active and healthy bench partners 3% max HP (+5% with Herb Garden) and adds 1 bond to the active partner and each bench partner (+2 Team Banner, +2 Training Post). It emits a `play` fx that the renderer draws as a token-coloured burst.
- Camps are shared: `stepBase` heals any living human (and their bench) inside another trainer's camp radius when that camp has a Camp Lantern, using the same 1%/s aura. `baseHostAt(p)` finds the nearest other living human camp containing `p`.
- `visitBase(p)` while inside another trainer's camp heals the visitor 8% active / 4% bench (+5% Herb Garden from the host), adds 1 bond to both host and visitor (+1 if the host has a Team Banner), sets a 15 s visit cooldown (`p.visitCd`), counts `campVisits`/`campGuests`, and posts lines for both players.

### Fast travel to camp

`travelBase(p)` teleports the player to their own camp (`p.camp.x, p.camp.y`), zeroes velocity, grants 2 s spawn protection, clears the trail and resets the egg walk tracker, then sets `p.campTravelCd` to 60 s (30 s with a Hearth Stone). It refuses without a camp, while cooling down, while duelling or racing, while arena-trapped, when calm is below `CAMP.travelCalm` (2 s), in Battle Royale or after the round. The cooldown ticks every step through `stepBase`. It emits the existing `fly` fx with the text `Travelled to camp!`.

### Camp defense waves

`startDefense(p)` starts one seeded three-wave defense for the owner standing inside their camp: no active defense elsewhere, `p.campDefCd` 0, alive human, not duelling, racing, in Battle Royale or after the round. `spawnDefenseWave()` spawns wave `1 + wave` foes (capped at 6, minus the Watch Bell) at level `owner lvl + 1 + wave - 1` around the camp; species and positions come from `hash32(seed, 'def', ownerId, wave, i)` and each foe is created through `addPlayer` as a wild, which draws exactly 8 main-RNG values per foe. This is the only camp action that draws main RNG.

Killing defense foes goes through the normal KO path (`ko` calls `defenseFoeDefeated`), and when a wave is empty `stepDefense` spawns the next wave or clears on wave 3. `clearDefense()` pays the owner `lvlChunk * CAMP.defenseExp (3) * CAMP.waves (3)` EXP through `gain`, adds `CAMP.defenseBond` (2) bond (plus any level-up bond), increments `campDefends` and sets `p.campDefCd = 90`. A 90 s timer running out (`defTimeout`), or the owner dying, leaving the game or fleeing beyond camp radius + 140 px (`defLeft`), ends the defense with no reward, removes living defense foes and still sets the 90 s cooldown. `stepBase` ticks all S2 cooldowns (`campTravelCd`, `campPlayCd`, `visitCd`, `campDefCd`) every step, even when the player has no camp.

## LAN

The room schema accepts `op: 'pitch' | 'huddle'`, `op: 'decor'` with a valid decoration index `0..5`, `op: 'craft'` with a valid recipe index `0..3`, `op: 'deposit'` with a bench index `0..1`, `op: 'withdraw'` with a PC index `0..29`, and the index-free `op: 'store' | 'take' | 'play' | 'visit' | 'travel' | 'defend'`; anything else is rejected and counted. Actions dispatch to the matching `WorldBases` methods for the seated player; spectators never reach actions. Offline play calls the same methods directly through `src.base(op, k)`. Snapshot meta carries the active defense as `def` (`x, y, r, region, owner, wave, waves, foes, t, lim`) only while one is running.

## Developer reference

- `shared/bases.js`: `BASE`, `BASE_DECOR` (6 frozen shelf crafts), `BASE_RULE`, `BASE_FEED`, `baseRadius(decor)`, `baseDecor(k)`; BR-BASES-S2: `CAMP` (craftSlots 4, storeMax 8, playCd 20, playBond 1, playHeal 0.03, visitCd 15, visitHeal 0.08, visitBenchHeal 0.04, visitBond 1, travelCd 60, travelCalm 2, hearthCut 30, defenseCd 90, defenseTime 90, defenseRadius 190, waves 3, defenseFoeMax 6, defenseLvlPad 1, defenseWaveStep 1, defenseExp 3, defenseBond 2, gardenBonus 0.05, postBond 2, bellFoes 1), `BASE_CRAFTS` (4 frozen recipes), `BASE_S2_RULE`, `BASE_S2_FEED`, `baseCraft(k)`, `campHasCraft(crafts, id)`, `defenseFoeCount(wave, bell)`, `defenseFoeLevel(refLvl, wave)`, `travelCooldown(hasHearth)`.
- `shared/world/bases.js`: `WorldBases` mixin (`baseSpotWalkable`, `baseRadiusFor`, `inBase`, `pitchBase`, `decorateBase`, `huddleBase`, `baseConsumeHeld`, `craftBase`, `storeBaseItem`, `takeBaseItem`, `depositBasePc`, `withdrawBasePc`, `playBase`, `baseHostAt`, `visitBase`, `travelBase`, `startDefense`, `spawnDefenseWave`, `defenseFoeDefeated`, `stepDefense`, `clearDefense`, `endDefense`, `stepBase`, `baseMine`, `baseRow`, `campS2Mine`, `defenseSnapshot`, `defenseMine`), chained inside `WorldMovement` in `shared/sim.js`.
- Wiring: `shared/world/movement.js` (calls `stepBase(p, dt)` every step at the top of `step`), `shared/world/core.js` (`defense`/`defenseSeq` state and `if (this.defense) this.stepDefense(dt)`), `shared/world/combat.js` (`defenseFoeDefeated` hook in `ko`), `shared/world/progression.js` (`reset` preserves `p.camp` and S2 camp fields untouched while keeping 8 draws), `shared/world/snapshot.js` (conditional row `camp` + `campC`, root `def`, `mine.camp` + `mine.camp2`), `server/room.mjs` (`base` schema/actions and `def` meta), `public/js/offline.js` and `public/js/net.js` (`base(op, k)`), `public/js/render.js` (`drawBaseGlyph`, `drawBaseMarker`, `drawDefenseMarker`, `play` fx), `public/js/main.js` (`KeyB` via `baseAuto`, `KeyK` travel, `KeyZ` play, `KeyL` defend, `baseAct`, map panel camp depth shelf/actions/chest/PC).
- Tests: `node --test test/bases.test.mjs` (11 tests, first slice) and `node --test test/bases-s2.test.mjs` (14 tests: frozen S2 module/recipes/helpers/purity, held-item crafting and eight decorated slots, crafted boons, chest store/take/swap/capacity, PC deposit/withdraw limits, camp play, shared camps and visiting, fast travel and Hearth Stone, seeded defense waves/payout/cooldown, defense timeout/death/flee/KO hook cleanup, snapshot/mine/wire compatibility, room schema/actions/spectators, determinism/zero RNG/reset retention, client/renderer/offline/docs wiring).
- Follow-ups: replay input logs do not record room `base` actions yet; camp defense foes are ordinary wilds around the camp and share the world's single defense slot; there are no camp interiors, chest tabs or persistent cross-session camp profiles. Remaining depth ideas (camp guestbook/leaderboards, shared camp objectives, defense medals/achievements, more craft recipes and seasonal camp art) stay queued for later slices.
