# Camp depth design (BR-BASES-S2)

Binding requirement: `user_requirement.md` item 24 - "Player bases or camps that can be decorated and used to interact with the party."

Status: depth slice landed in iteration 40 (`BR-BASES-S2`). Pure data: `shared/bases.js` (`CAMP`, `BASE_CRAFTS`, `BASE_S2_RULE`, `BASE_S2_FEED`, `baseCraft`, `campHasCraft`, `defenseFoeCount`, `defenseFoeLevel`, `travelCooldown`). World: `shared/world/bases.js` (`WorldBases`). Wiring: `shared/world/{movement,core,combat,snapshot}.js`, `server/room.mjs`, `public/js/{offline,render,main}.js`. Tests: `test/bases-s2.test.mjs`.

## Why this slice

`BR-BASES` landed pitching, moving, four shelf decorations, huddles and LAN actions. This slice covers the item's depth list: craft recipes from held items, camp storage and PC access, party play, shared camps and visiting on the LAN, seeded camp defense waves, fast travel to camp, and extra decoration slots with camp art. The first slice contract stays intact: `BASE`, `BASE_DECOR` (six shelf crafts, cap four), `p.camp` shape, the original `camp` row/mine objects and the original test suite all keep their exact shape. Everything new lives in separate additive state.

## Additive state

- `p.campCraft`: array of crafted art ids (four crafted slots) - separate from `p.camp.decor`, so a finished camp holds eight decorations.
- `p.campStore`: camp chest array of held item ids (up to `CAMP.storeMax` 8).
- `p.campTravelCd`, `p.campPlayCd`, `p.visitCd`, `p.campDefCd`: S2 cooldowns ticked by `stepBase` every step (even without a camp, so visitors' cooldowns run).
- `p.campVisits`, `p.campGuests`, `p.campDefends`: small counters.
- `this.defense` / `this.defenseSeq`: one active seeded camp defense world-wide (like `this.exp` for co-op).
- Snapshot row gains `campC: [craft ids]` only when a camp has crafted arts; `mine(p)` gains `camp2: { craft, store, pcs, travelCd, playCd, visitCd, defCd, visits, guests, def }` only while a camp exists; root snapshot and LAN meta gain `def` only while a defense is running. Camp-less players and idle snapshots stay byte-identical.

## Craft recipes from held items

`BASE_CRAFTS` holds four original crafts; each recipe names one held item id from `HELD`:

| Craft         | Need        | Boon                                                   |
| ------------- | ----------- | ------------------------------------------------------ |
| Herb Garden   | leftovers   | +5% max HP to active and bench on huddle/visit/play    |
| Training Post | choice-band | +2 bond on huddle and camp play                        |
| Hearth Stone  | lucky-egg   | camp travel cooldown 60 s to 30 s                      |
| Watch Bell    | shell-bell  | one fewer foe per defense wave (minimum 1)             |

`craftBase(p, k)` mirrors `decorateBase` guards (alive human inside camp, no duel/BR/over), resolves `baseCraft(k)` by string or index, refuses duplicates (`hasCraft`) and a full crafted list (`craftFull`), then calls `baseConsumeHeld(p, row.need)` which consumes the active partner's `p.item` first and otherwise the first bench `m.item`. Failed checks never mutate the camp or consume an item. Zero RNG.

## Camp chest and PC access

- `storeBaseItem(p)` requires camp + radius + a held item + chest space, moves `p.item` to `p.campStore` and clears `p.item`.
- `takeBaseItem(p)` pops the most recent stored item; if `p.item` exists it is pushed back into the freed slot (swap), otherwise the chest shrinks by one. Empty chest posts `chestEmpty`.
- `depositBasePc(p, i)` checks the bench index, refuses fainted or zero-HP partners, refuses a full 30-slot PC, splices the mon out of `p.party` and pushes it to `p.pc`.
- `withdrawBasePc(p, i)` checks the PC index, refuses a full bench (`p.party.length >= PARTY_MAX`, mirroring `giveMon`), refuses fainted mons, splices from `p.pc` and pushes onto the bench. `mine.camp2.pcs` exposes compact `[sp, lvl, fainted]` rows for the map panel. Zero RNG.

## Party play and shared camps

- `playBase(p)`: 20 s cooldown, heals active and healthy bench 3% (+5% Herb Garden) and adds 1 bond to the active partner and every bench partner (+2 Team Banner, +2 Training Post), emits `{ k: 'play' }` for the renderer burst. Fainted partners are never healed.
- `baseHostAt(p)`: nearest other living human camp whose radius (signpost included) contains `p`; ties go to the lowest player id. Dead, bot, wild and NPC hosts are ignored.
- `stepBase(p, dt)` ticks S2 cooldowns, then camp cooldowns, then applies the 1%/s lantern aura of the player's own camp (when inside) or the nearest host camp (shared camp rest).
- `visitBase(p)`: needs a host camp and `p.visitCd` 0; heals visitor active 8% + host Herb Garden 5%, bench 4% + 5%, adds 1 bond to visitor and host (+1 with host Team Banner), sets 15 s `visitCd`, bumps `campVisits`/`campGuests` and posts lines for both players.

## Fast travel to camp

`travelBase(p)` checks camp, cooldown, duel/race, calm >= 2 and arena trap (and never for bots/wilds/NPCs/dead/BR/over). It teleports to the camp, zeroes velocity, sets `p.prot = 2`, clears the trail and egg walk tracker, sets `p.campTravelCd` to `travelCooldown(hearth)` (60 s or 30 s), and emits the existing `fly` fx with `Travelled to camp!`. Zero RNG.

## Camp defense waves

`startDefense(p)` requires an alive human inside their own camp with `p.campDefCd` 0, not duelling/racing/BR/over, and no active `this.defense`. It stores `{ seq, owner, ownerName, x, y, region, wave, waves: 3, t, lim: 90, refLvl, foes, kills }` and spawns wave 1.

`spawnDefenseWave()` increments the wave, computes `defenseFoeCount(wave, bell)` (1 + wave capped at 6, minus the Watch Bell, min 1) and `defenseFoeLevel(refLvl, wave)` (ref + 1 + wave - 1, clamped), picks species and positions with `hash32(seed, 'def', ownerId, wave, i)`, and calls `addPlayer('', sp, { wild: true, lvl, at })` - the only main-RNG draws in the slice, 8 per foe. Foes are stamped with `defense = def.seq` and `defenseWave`.

The normal KO path (`ko` in `combat.js`) calls `defenseFoeDefeated(foe, killer)` which removes the foe from the wave and counts non-wild, non-bot killers. `stepDefense(dt)` runs from `core.tick`: it fails with `left` when BR/over, owner dead/gone, or owner farther than camp radius + 140 px; fails with `timeout` at 90 s; when the current wave is empty it spawns the next wave or clears on wave 3. `clearDefense()` pays `lvlChunk(owner) * 3 * 3` EXP through `gain`, adds 2 bond (plus any level-up bond), sets `campDefCd` 90 and increments `campDefends`. `endDefense(why)` removes living defense foes from the world, sets the owner cooldown and posts the timeout/left line.

## Client and renderer

- `render.js`: `drawBaseGlyph` draws one token-coloured glyph per shelf decoration and crafted art; `drawBaseMarker` takes the row's `campC` list and draws shelf glyphs on the inner ring and up to four crafted glyphs on the outer ring. `drawDefenseMarker` draws a dashed danger ring and wave pips. `addFx` handles `k: 'play'` with a token-coloured star burst. No raw colours or new HTML/CSS.
- `main.js` imports `BASE_CRAFTS`, `CAMP`, `baseCraft`, `PARTY_MAX`, `PC_MAX`. `baseAct(op, k)` sends the room action and refreshes the world map panel after 250 ms. The panel shows camp depth counts, a crafted-art shelf (disabled unless near camp, a slot is free and the recipe item is held), Play/Travel/Defend/Visit buttons, the camp chest store/take buttons and the camp PC deposit/withdraw buttons when near camp, plus a defense/travel/cooldown status line. Keys: `K` travel, `Z` camp play, `L` defend (inside the existing guarded keydown chain, `!e.repeat`).
- `offline.js` dispatches every new `op`; `net.js` already forwards `{ t: 'base', op, k }`; `room.mjs` schema validates the new ops and indices (`craft` 0..3, `deposit` 0..1, `withdraw` 0..29).

## Determinism and compatibility

- Non-spawn S2 actions draw zero main-RNG values; `stepBase` and `step` only tick timers.
- Defense spawn/clear with the same seed and actions produces identical snapshot and mine output; different seeds shift wave spawns.
- `reset` keeps camp, `campCraft`, `campStore`, `campTravelCd` and the other S2 fields (not in the reset `Object.assign` list) with the usual 8 draws.
- First-slice tests in `test/bases.test.mjs` pass unchanged (11/11).

## Limits and deferred follow-ups

- Replays still do not record room `base` actions.
- One world-wide defense slot (like co-op expeditions); defense foes are normal wilds spawned near camp and can wander.
- No camp interiors, chest categories with stacks, guestbook/visit log, defense medals/achievements, seasonal camp art or cross-session camp profiles yet.

## Tests

`node --test test/bases-s2.test.mjs` (14 tests): frozen module/recipes/feeds/helpers/source purity; held-item crafting order, slot cap, base shelf cap, moved-camp retention; crafted boons; chest store/take/swap/capacity; PC deposit/withdraw limits; camp play; shared camps and visiting; fast travel; seeded defense waves, payout, cooldown and determinism; timeout/death/flee/real KO hook/cleanup; snapshot/mine/wire compatibility; room schema/actions/spectators; determinism, zero RNG and reset; client/renderer/offline/docs wiring. Run with `test/bases.test.mjs` for the full camp regression suite.
