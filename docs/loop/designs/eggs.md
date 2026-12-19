# Egg and incubator design (BR-EGGS-a, first slice)

Binding requirement: `user_requirement.md` item 16 - "More creativity and varied systems - eggs, Pokémon GO-like features, and many other mechanics."

Status: landed in iteration 35 (`BR-EGGS-a`). Pure module: `shared/eggs.js`. World mixin: `shared/world/eggs.js` (`WorldEggs`). Integrations: `shared/world/core.js` (tick hook), `shared/world/movement.js` (fly tracker reset), `shared/world/progression.js` (`reward('egg')`, reset preservation, `makeMon`/`giveMon`), `shared/world/ai.js` (tree-bump source), `shared/world/combat.js` (raid reward source), `shared/world/snapshot.js` (`mine` fields), `server/room.mjs` (reward schema `egg`), `public/js/main.js` (hatch fx, HUD, Info, map panel, questline reward). Tests: `test/eggs.test.mjs`.

## Data model

- `p.eggs`: array of waiting egg objects, capped at `EGG.max = 3`.
- `p.incubator`: active egg `{ pool, need, walked, src }` or `null`. The first egg received enters the incubator directly; later eggs wait in `p.eggs`. Hatching shifts the next waiting egg into the incubator with `walked = 0`.
- `p.hatched`: integer count of hatched eggs.
- `p.eggT`: Day-Care standing timer (seconds, reset when leaving town, full, cooling down or dead).
- `p.eggCd`: Day-Care cooldown seconds remaining (ticks down every tick for human players).
- `p.eggTrack`: `{x, y}` position baseline for walking distance.
- `p.eggs`, `p.incubator`, `p.hatched` are preserved by `reset()` (respawn) and are intentionally absent in Battle Royale play.

`shared/eggs.js` is pure and frozen:

- `EGG { max: 3, daycareTime: 20, daycareCooldown: 60, bumpChance: 0.03, need: 1200, hatchLvl: 5, jumpMax: 800 }`.
- `EGG_SRC` source labels, `EGG_FEED.got/hatch/full/daycare`, `EGG_RULE` player summary.
- `eggPool(candidates, { biomeTypes, climateTypes, native })`: first non-empty tier of native+biome+climate -> biome -> climate -> native -> any, returning a fresh ordered species list.
- `eggProgress(inc)`: clamped walked/need fraction in `[0, 1]`.

## Sources

1. **Poké Center Day-Care** (`stepEggs`): when alive in BR-free play, in a town (`p.town` and not in a BR zone), cooldown 0, pouch not full, `p.eggT += dt`; at 20 s `giveEgg(p, 'daycare')`, timer resets, cooldown becomes 60 s. Leaving town or filling the pouch resets the timer.
2. **Tree bump** (`forage` in `shared/world/ai.js`): after the existing treat (12%) and ambush (5%) rolls on a tree bump, a third roll under `EGG.bumpChance` (3%) calls `giveEgg(p, 'tree')`.
3. **Quest reward**: `tryQuestline` in `public/js/main.js` calls `src.reward('egg')` after its one-time claim; `world.reward(p, 'egg')` calls `giveEgg(p, 'quest')` and returns early (no reward text) if no egg was given. `server/room.mjs` adds `egg` to `REWARDS`, so offline and LAN both work without a new message type.
4. **Raid reward**: `raidReward` gives each surviving eligible crew member `giveEgg(q, 'raid')` alongside the existing candy/held orb rolls. Bots/wilds/NPCs are refused by `giveEgg`.

## Walking authority

`core.tick` calls `stepEggs(p, dt)` for human players after `step(p, dt)`. `stepEggs`:

- Ticks `p.eggCd` down first.
- If dead or BR: resets `p.eggT = 0`, rebaselines `p.eggTrack`, returns (no progress).
- Computes `d = hypot(p.x - tr.x, p.y - tr.y)` from authoritative server positions:
  - if `d <= EGG.jumpMax (800)`: adds `d` to `p.incubator.walked` clamped to `need`; hatches at `need`;
  - always rebaselines `p.eggTrack` to the current position;
  - if no baseline yet, sets one without counting distance.
- `fly()` calls `resetEggTrack(p)` after teleporting, so flight adds zero distance; walking resumes from the destination. Respawn (`reset`) also rebaselines (and preserves eggs).
- Only displacement between ticks counts; dead players and bots do not accumulate.

## Hatching

`hatchEgg(p)`:

1. Refuses bots/wilds/NPCs/BR/dead? (at least non-human/BR; dead guard handled by step not walking) and absent/empty pool.
2. Picks `base = this.pick(inc.pool)` (one RNG draw) and builds `mon = this.makeMon(base, EGG.hatchLvl)` (the standard deterministic IV/nature draws; no extra RNG beforehand).
3. Stores via `this.giveMon(p, mon)` -> `{to: 'party', box: null}` when party has < 2 members, else `{to: 'pc', box}` with PC capped at 30 (oldest dropped).
4. Increments `p.hatched`, clears `p.incubator`, auto-starts the next waiting egg if any.
5. Pushes exactly one fx `{k:'hatch', id, sp, to, x, y, s}`.

Client `onFx` narrates `hatch` for the owner (say + audio caught) and feed for nearby players; HUD shows `EGG NN%` (+ waiting count) from `mine.incubator` via `eggProgress`, or `EGGS N/3` when only waiting eggs exist; Info and map panel show incubator source/walked/need/hatched.

## Mine payload

`mine(p)` adds via `eggMine(p)`:

- `eggs`: waiting count (`p.eggs.length` or 0).
- `incubator`: `{ pool: [...], need, walked (rounded 0.1), src }` or `null`.
- `hatched`: integer count.

The existing `pc` count remains. All are JSON-safe, deterministic, and omitted nowhere (always present with zero/null defaults for fresh players). No room meta change is needed; `mine` is already serialized per client.

## Determinism, purity and limits

- `giveEgg`, `eggPoolFor`, `eggStep` below the hatch threshold and pool selection draw zero RNG; only hatching draws from the world RNG via `pick`/`makeMon`. Same seed + same inputs -> byte-identical hatch result and `mine`.
- All egg work is server-authoritative, including walked distance and Day-Care timers.
- BR mode disables acquisition, walking progress and hatching. Bots/NPCs/wilds/dead players never receive eggs.
- Limits: no egg art/sprites or dedicated inventory panel yet, no per-egg rarity tiers, no cross-session walking persistence (world state resets with the room), and quest rewards trust the existing client-claimed profile ledger like other client-side rewards. These are `BR-EGGS-b` / `BR-EGGS-S2`.

## Tests

`test/eggs.test.mjs` (12 tests): module constants/feeds/pool tiers; Day-Care 20 s timing, 60 s cooldown, 3-egg cap and town/leaving/dead cases; giveEgg capacity and human/BR guards; walking, jump >800 ignore, fly tracker reset, dead no-progress and respawn preservation; hatch threshold, party then PC placement, next egg auto-start, one hatch fx, one-shot; real `World.tick` wiring; environment pool climate/biome/region tiers; tree-bump 3% roll; quest and raid reward sources with bot refusal; BR disables all egg mechanics; determinism and zero-RNG before hatch; `mine` fields and room schema `reward` kind `egg`, snapshot propagation and server-driven walk progress; client/docs source wiring (hatch fx, HUD badge, Info/map lines, quest reward, `WorldEggs` chain, room `REWARDS`, docs present).
