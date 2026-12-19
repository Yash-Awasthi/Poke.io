# Eggs and the incubator

Eggs are server-authoritative world state (binding requirement item 16: more creative and varied systems - eggs, Pokémon GO-like features and other mechanics). They are acquired in four ways, hatch into a level 5 Pokémon drawn from the environment where the egg was found, and never exist in Battle Royale. Design record: `docs/loop/designs/eggs.md`.

## Rules

- Every non-bot human trainer can carry one active **incubator** egg plus up to **3 waiting eggs** (`p.eggs`). The first egg goes straight into the incubator; later eggs wait and start automatically when the active egg hatches.
- Each egg stores `{ pool, need, walked, src }`: `pool` is the base-species list chosen from the environment at acquisition, `need` is `1200` px of walking, `walked` is server-accumulated distance for the active egg, and `src` records `daycare`, `tree`, `quest` or `raid`.
- Walking is measured from the authoritative server position between ticks. Displacement above `800` px in one tick is treated as a teleport and ignored (the tracker resets to the new position). Using Fly resets the tracker so flight never advances an egg or counts as walking. Dead players do not advance their incubator.
- At `walked >= need` the active egg hatches: one base species is picked from its stored `pool`, built with `makeMon(base, 5)` and stored with `giveMon` into the party, or into PC storage when the party already has two members. The next waiting egg starts immediately with `walked = 0`, and exactly one `hatch` fx is emitted.
- Battle Royale has no eggs: `giveEgg`, `stepEggs`, `hatchEgg` and Day-Care acquisition are all disabled while `mode === 'br'`.
- Bots, NPC leaders, wilds and dead players never receive or hatch eggs.

## Sources

| Source               | Condition                                                                                                | Cooldown              |
| -------------------- | -------------------------------------------------------------------------------------------------------- | --------------------- |
| Poké Center Day-Care | Stand in a town for 20 s while alive, pouch not full and cooldown ready                                  | 60 s after each egg   |
| Tree bump            | Shake a tree (bump a tree tile); 3% on the bump roll after the treat/ambush rolls                        | none                  |
| Quest reward         | Claiming a completed region trail auto-claims once and requests `reward('egg')` alongside the Rare Candy | once per region trail |
| Raid reward          | Surviving human crew (at least 5% damage) on a raid boss defeat                                          | per cleared raid      |

Leaving town or filling the pouch resets the Day-Care timer. For quest rewards the existing room `reward` action now accepts `kind: 'egg'` (`REWARDS` includes `egg`), so offline and LAN play share the same path: `src.reward('egg')`.

## Egg pool

`eggPoolFor(p)` builds candidates from every base starter species (base-form types) and picks the first non-empty tier of the environment ladder in `shared/eggs.js`:

1. species native to the player's region generation (or with a regional form there) and matching both the local biome types and the local climate types
2. species matching local biome types
3. species matching local climate types
4. species native to the region generation (or with a regional form there)
5. any starter

The pool is stored on the egg when it is received, so hatching later in a different biome or climate still produces a Pokémon suited to where the egg was found. Pool selection is pure and draws no RNG.

## Hatching and fx

- `makeMon` builds a legal level 5 mon (own-type moveset, IVs/nature rolled deterministically from the world RNG; no extra RNG before hatching).
- `giveMon` puts it in the party when there is room (two active slots are for party members), otherwise in the PC, which keeps the newest 30 entries.
- `hatched` increments once per hatch.
- The hatch fx is `{ k: 'hatch', id, sp, to, x, y, s }`; the client narrates it (feed/say) for the owner and near players and plays the caught jingle for the owner.
- Acquisition emits a personal `txt` fx for the owner.

## Snapshot and client UI

- `mine(p)` includes `eggs` (waiting count), `incubator` (`{ pool, need, walked, src }` or `null`), `hatched` count and the existing `pc` count.
- HUD: the status badge row shows `EGG 42%` (plus `+N` waiting eggs) while incubating, or `EGGS N/3` when eggs are waiting; the badge title shows walked/need pixels or the pouch hint.
- Info card: an `Egg:` line with source and walk progress, or an `Eggs: N/3 waiting - M hatched` line.
- World map panel: an `Eggs:` line with incubation progress or the Day-Care hint, and hatched count.

## Constants

`shared/eggs.js` exports frozen `EGG { max 3, daycareTime 20, daycareCooldown 60, bumpChance 0.03, need 1200, hatchLvl 5, jumpMax 800 }`, `EGG_RULE`, `EGG_SRC` (`daycare`, `tree`, `quest`, `raid`), `EGG_FEED`, pure `eggPool(candidates, env)` and pure `eggProgress(inc)`.

## Developer reference

- `shared/eggs.js`: pure constants, feeds, `eggPool`, `eggProgress`.
- `shared/world/eggs.js`: `WorldEggs` mixin - `eggPoolFor`, `giveEgg`, `hatchEgg`, `stepEggs`, `eggMine`, `eggFull`, `resetEggTrack`.
- `shared/world/core.js`: `stepEggs` call in `tick` for human players.
- `shared/world/movement.js`: `fly` resets the walk tracker.
- `shared/world/progression.js`: `reward(p, 'egg')`, reset preserves eggs/incubator/hatched and resets the walk tracker; `makeMon`/`giveMon` used for hatching.
- `shared/world/ai.js`: tree-bump 3% egg roll in `forage`.
- `shared/world/combat.js`: raid reward grants crew eggs.
- `shared/world/snapshot.js`: `mine(p)` egg fields via `eggMine`.
- `server/room.mjs`: `REWARDS` includes `egg`.
- `public/js/main.js`: hatch fx narration, HUD badge, Info line, map panel line, questline `src.reward('egg')`.
- Tests: `node --test test/eggs.test.mjs` (12 tests covering module purity and pool tiers, Day-Care timing/cooldown/cap, capacity and human/BR guards, walking/jump/fly, hatch/party/PC/next-egg/fx, real tick wiring, environment pool, tree bumps, quest/raid rewards, BR disable, determinism/zero-RNG, room schema/mine, client and docs wiring).

## Follow-ups (`BR-EGGS-b` / `BR-EGGS-S2`)

Daily deterministic research, species candy, research stops, egg rarity tiers and distinct egg sprites/art, walking-distance persistence across sessions, and incubator UI panel.

## Rarity tiers and inventory panel (BR-EGGS-S2)

Eggs now carry a source-based rarity tier: Day-Care and tree eggs are Common (hatch level 5), raid eggs are Uncommon (level 8) and quest eggs are Rare (level 10). `EGG_TIERS`, `EGG_TIER_BY_SRC`, `EGG_TIER_BY_ID`, `eggTierFor(src)` and `eggTierInfo(src)` are pure and frozen; unknown sources fall back to Common. All tiers keep `need = 1200` px. `giveEgg` stamps `tier` on active and waiting eggs, hatching uses the tier hatch level via `makeMon`, the hatch fx includes `tier`, and next-egg auto-start preserves tier/source.

`mine(p)` now exposes `waiting: [{ pool, need, walked, src, tier }]` (fresh copies) alongside `eggs`, `incubator` (with `tier`) and `hatched`. The Journey panel has a dedicated **Eggs** inventory block showing the active incubator (tier, source, percent/pixels, pool names) or an empty hint, numbered waiting eggs with tier/source/pool, and the hatched count; the world map egg line also names the tier. Egg pools already follow the seasonal/biome/climate environment through `World.climateAt`.

Design record: `docs/loop/designs/eggs-s2.md`; tests: `test/eggs-s2.test.mjs` (6).

## Tier art, persistence, gifting, boosts and rarity tables (BR-EGGS-S3)

- **Procedural tier sprites:** `public/js/art/eggs.js` (`drawEgg`, `eggArtFor`, `EGG_SPRITE`) draws a distinct deterministic egg per tier from frozen palettes in `env-theme.js` (`EGG_ART`: common spotted cream shell, uncommon banded blue shell with a gem, rare violet star shell with sparkles). `drawEgg` takes `{ boost, progress, alpha }` options (boost halo, hatch-progress cracks at 50%/85%) and reads no clock or RNG. The renderer draws the carried egg sprite beside every incubating trainer in the world (bobbing only outside reduced motion, halo when boosted) and as a small glyph on the world map; snapshot rows carry `egt` (tier id) and `egb` (boost active) only while incubating.
- **Cross-session persistence:** the browser profile stores `p.eggs` (`{ incubator, waiting, hatched, boosts }`, sanitized on load by `eggPouchDefaults`). Join/respawn opts carry the pouch once (`cleanOpts` sanitizes it, `World.restoreEggs` filters pools to server starters), then the server stays authoritative for walking, hatching, boosts and gifts. `mine(p)` is mirrored back into the profile once per second and on hatch (`syncEggProfile`), so walking progress, waiting eggs, hatch count and boost stock survive reloads. Battle Royale never restores or syncs eggs.
- **Egg gifting:** social op `egg` (`socialAction(p, 'egg', id)` -> `giftEgg`) sends your first waiting egg, or the active incubator egg if none wait, to a nearby ready trainer within 220 px; the recipient's pouch must have room. Tier, source, pool and walking progress are preserved, both trainers share a 15 s `giftCd`, and personal + feed fx announce the gift. LAN rooms validate `{ t: 'social', op: 'egg', id }`. Client: `G` (when no gym prompt is active) or the Journey **Gift first egg** button.
- **Incubator boosts:** `EGG_BOOSTS` - Warm Incubator (1.5x for 600 px) and Super Incubator (2x for 600 px). Every 2nd hatch rewards a Warm Incubator and every 5th a Super Incubator (`eggBoostReward`, included as `hatch.boost`). `useEggBoost(p, id)` consumes stock into `p.eggBoost`; `stepEggs` multiplies walked distance until the px budget is spent, then clears the boost. LAN rooms validate `{ t: 'egg', op: 'boost', id }`; `mine(p)` exposes `boost` and `boosts`. Client: Journey boost buttons call `src.eggBoost(id)`.
- **Per-tier rarity tables:** `EGG_RARITY` gives each tier its environment ladder for `eggPool(candidates, env, tier)`: common `both -> biome -> climate -> native -> any`, uncommon `both -> nativeBiome -> nativeClimate -> native -> any`, rare `both -> nativeBiome -> nativeClimate -> any`. `giveEgg` / `eggPoolFor` use the tier ladder, so rarer eggs prefer species native to the region that match the local biome and climate.
- **Determinism:** `eggPouchDefaults`, `restoreEggs`, `useEggBoost`, `giftEgg`, boosted walking and `drawEgg` draw zero world RNG; same seed + same actions yields identical `mine` state and sprite ops.

Remaining follow-up: research stop cooldown rings and server-side stop validation.

Design record: `docs/loop/designs/eggs-s3.md`.
