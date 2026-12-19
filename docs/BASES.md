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

## LAN

The room schema accepts `op: 'pitch' | 'huddle'`, or `op: 'decor'` with a valid decoration index `0..5`; anything else is rejected and counted. The action dispatches to `world.pitchBase`, `world.huddleBase` or `world.decorateBase` for the seated player; spectators never reach actions. Offline play calls the same methods directly through `src.base(op, k)`.

## Developer reference

- `shared/bases.js`: `BASE`, `BASE_DECOR` (6 frozen crafts), `BASE_RULE`, `BASE_FEED`, `baseRadius(decor)`, `baseDecor(k)`.
- `shared/world/bases.js`: `WorldBases` mixin (`baseSpotWalkable`, `baseRadiusFor`, `inBase`, `pitchBase`, `decorateBase`, `huddleBase`, `stepBase`, `baseMine`, `baseRow`), chained inside `WorldMovement` in `shared/sim.js`.
- Wiring: `shared/world/movement.js` (`if (p.camp) this.stepBase(p, dt)` at the top of `step`), `shared/world/progression.js` (`reset` preserves `p.camp`), `shared/world/snapshot.js` (conditional row `camp` and `mine.camp`), `server/room.mjs` (`base` schema + action), `public/js/offline.js` and `public/js/net.js` (`base(op, k)`), `public/js/render.js` (`drawBaseMarker`), `public/js/main.js` (`KeyB` via `baseAuto`, map panel camp line and decoration shelf).
- Tests: `node --test test/bases.test.mjs` (11 tests covering the pure module, pitching, blocked states, moving/cooldown, decoration rules and cap, huddle healing/bond/cooldown, decoration boons, lantern aura and signpost radius, snapshot/mine/room encoding, room schema/actions/spectators, determinism, zero RNG and reset retention).
- Follow-ups (`BR-BASES-S2`): craft recipes from held items, camp storage/PC access, party play animations, LAN camp visiting/shared camps, camp events or defense waves, fast-travel to camp, more decoration slots and visuals.
