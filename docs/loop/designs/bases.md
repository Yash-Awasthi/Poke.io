# Player bases and camps design (BR-BASES)

Binding requirement: `user_requirement.md` item 24 - "Player bases or camps that can be decorated and used to interact with the party."

Status: first slice landed in iteration 27. Core: `shared/bases.js` (pure constants, six original decorations, feeds and helpers) and `shared/world/bases.js` (`WorldBases` mixin). Wiring: `shared/sim.js`, `shared/world/{movement,progression,snapshot}.js`, `server/room.mjs`, `public/js/{offline,net,render,main}.js`, `test/bases.test.mjs`.

## Why camps on the shared world

Item 24 asks for player bases or camps that can be decorated and used to interact with the party. A world-owned camp needs no new map layer or art pipeline: it lives at a chosen open-world point, gives the party a healing/bonding interaction with real boons from original crafts, and works offline and on the LAN through a small room action. It also stays deterministic: every camp action is pure arithmetic on player state and draws zero main-RNG values, so replays, playtest and balance baselines are untouched. The player property is named `p.camp` (not `p.base`, which is already the stat-block array used by upgrades).

## Module (`shared/bases.js`)

- `BASE = Object.freeze({ radius: 150, maxDecor: 4, moveCd: 15, huddleCd: 8, huddleMin: 6, activeHeal: 0.12, benchHeal: 0.08, cotBonus: 0.15, potBonus: 0.1, bondGain: 3, bannerBond: 2, lanternPct: 0.01, signpostRadius: 50, windchimeCut: 2 })`.
- `BASE_DECOR`: six frozen original `{ id, n, desc }` entries - `lantern` (Camp Lantern), `cot` (Folding Cot), `berry-pot` (Berry Pot), `banner` (Team Banner), `signpost` (Wayfinder Sign) and `windchime` (Wind Chime).
- `BASE_RULE` is the player-facing rule line; `BASE_FEED` holds `pitch`, `moved`, `near`, `cool`, `noSpot`, `noBase`, `far`, `placed`, `duplicate`, `full`, `huddle` and `huddleCool` strings.
- `baseRadius(decor)` returns 150 px plus 50 px when `signpost` is present; `baseDecor(k)` resolves a decoration by id string or numeric index, returning `null` otherwise. The module has no DOM, clocks, seeds or RNG.

## State and lifecycle

`p.camp` is `null` until pitched, then `{ x, y, region, decor: [], cd: 0, moveCd: 0 }`. `baseRow(p)` exposes `{ x, y, r, d }` and `baseMine(p)` exposes `{ x, y, region, r, decor, cd, moveCd }`, both null when there is no camp.

- `baseSpotWalkable(p, x, y)`: finite coordinates, tile not water and not lava, and not solid. `pitchBase(p)` refuses dead/wild/NPC/bot/dead-round/duel/Battle-Royale players and non-walkable spots (`noSpot`). With no camp it creates one and posts `Camp pitched! Press B at camp to huddle with your party.`. With an existing camp it refuses inside the camp radius (`near`), refuses while `moveCd > 0` (`cool`), otherwise moves the camp to the player, updates `region`, keeps the decorations and sets `moveCd = 15` (`Camp moved here.`).
- `decorateBase(p, k)`: same player guards plus camp existence (`noBase`) and camp radius (`far`); resolves `baseDecor(k)` (unknown values return false), refuses duplicates (`duplicate`), enforces `maxDecor` 4 (`full`), appends the id and posts `Placed <name> at camp!`.
- `huddleBase(p)`: same guards plus camp/radius and `cd > 0` (`huddleCool`). Heals active `12% + cot 15%` max HP, heals each healthy benched partner `8% + berry-pot 10%` max HP (fainted partners untouched), adds `3 + banner 2` bond through `clampBond` (capped at 255), sets `cd = max(6, 8 - windchime 2)`, and posts `Camp huddle: party restored!`.
- `stepBase(p, dt)` runs at the top of `movement.step` before the dead early-return: it ticks `cd` and `moveCd` down by `dt`, then, for a living non-wild non-NPC player inside camp with a `lantern`, heals the active partner and healthy bench partners by 1% max HP per second.

`progression.reset` captures `camp` alongside `disc` and `relics` and restores it after the standard reset object, so camps survive respawn and the normal 8 draws are unchanged.

## Decorations and balance

| Craft          | Effect                         | Why                                                          |
| -------------- | ------------------------------ | ------------------------------------------------------------ |
| Camp Lantern   | 1%/s heal inside camp          | Rewards staying at camp without beating town centres (4%/s). |
| Folding Cot    | +15% active huddle heal        | Best when the active partner is low between fights.          |
| Berry Pot      | +10% bench huddle heal         | Lets a huddle top up the whole party.                        |
| Team Banner    | +2 bond per huddle             | Ties camps into the friendship/bond system.                  |
| Wayfinder Sign | +50 px radius                  | Larger safe interaction zone at the same spot.               |
| Wind Chime     | -2 s huddle cooldown (min 6 s) | More frequent huddles while resting.                         |

Huddles are free and cooldown-gated; they do not revive fainted partners or grant EXP/items, so they complement rather than replace Pokémon Centres, orbs or training. `gain` is never called from camp actions and no world `rand()` draw occurs.

## Snapshot, room and client

- `snapshot()` player rows gain `camp: { x, y, r, d }` only when the player has a camp (inserted after `rs`); nothing is added to root/meta keys and camp-less players' rows are unchanged. `mine(p)` gains `camp: { x, y, region, r, decor, cd, moveCd }` only when a camp exists. There are no gate/decoration coordinates beyond the camp position, which every client already needs to draw the marker.
- `server/room.mjs` imports `BASE_DECOR` and adds schema `base: m => m.op === 'pitch' || m.op === 'huddle' || (m.op === 'decor' && Number.isInteger(m.k) && m.k >= 0 && m.k < BASE_DECOR.length)` and action `base: (m, p) => ...` dispatching to `world.pitchBase`, `world.huddleBase` or `world.decorateBase(p, m.k)`. Spectators live in the viewers map and never reach actions.
- `public/js/offline.js` adds `base(op, k)` calling the matching world method directly; `public/js/net.js` sends `{ t: 'base', op, k }`.
- `public/js/main.js` imports `BASE`, `BASE_DECOR`, `baseRadius`; `ownRow()` finds the local player's snapshot row; `baseAuto()` sends `pitch` when there is no camp, `huddle` inside the radius, or `pitch` (move) when away. `KeyB` calls it inside the existing guarded keydown chain (`!e.repeat`). `renderMapPanel` adds a camp status line and, when a camp exists, a shelf of `+ <Craft>` buttons (disabled outside camp, when full or dead; clicking stops propagation, sends `base('decor', i)` and refreshes the panel after 250 ms).
- `public/js/render.js` calls `drawBaseMarker(g, p.camp, now, z)` for visible camp rows under entities: a dashed radius ring scaled by `r`, a tent triangle and up to four decoration dots, using only `FX_TOKENS` (no new colour literals). `now` is accepted for future animation; the marker is static today.
- `public/index.html` is unchanged; the camp shelf lives inside the existing `#mapPanel`, so `#tools`, `#touchBar`, button-count pins and CSS are untouched.

## Tests and follow-ups

`test/bases.test.mjs` (11 tests): frozen pure module/decorations/feeds/helpers and source purity; first pitch on open land with exact state and fx; blocked states (dead, bot, wild, npc, duel, BR, finished) and walkability helper (water/lava/solid/NaN) plus water refusal; moving camp with 15 s cooldown, decoration retention and `stepBase` tick-down; decoration placement, duplicate/invalid/cap/far guards; huddle healing/bond/cooldown and refusals; decoration boons (cot, berry pot, banner, wind chime) and bond clamp; lantern aura (active + bench, fainted untouched, far stops aura while cooldown ticks) and signpost radius; snapshot/mine/room encoding shapes and idle/other-player cleanliness; room schema/action rejection and spectator isolation; zero RNG draws, `step` moveCd tick, same-seed determinism, reset preserving the camp with 8 draws. Local: 11/11; companion batch 119/119; `tsc` exit 0.

Limits: camps are open-world points, not instanced interiors; huddles are a flat cooldown, not a resource; decorations are free and unlocked from the shelf; replay input logs do not record room `base` actions. Follow-ups (`BR-BASES-S2`): craft recipes from held items, camp storage/PC access, party play animations, LAN camp visiting or shared camps, camp events/defense, fast travel to camp, more decoration slots and art.
