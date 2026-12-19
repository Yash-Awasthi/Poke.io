# Egg depth design (BR-EGGS-S2, first slice)

Binding requirement: `user_requirement.md` item 16 - "More creativity and varied systems - eggs, Pokémon GO-like features, and many other mechanics."

Status: first depth slice landed in iteration 39 (`BR-EGGS-S2`). Pure data: `shared/eggs.js`. World: `shared/world/eggs.js`. Client: `public/js/main.js`. Tests: `test/eggs-s2.test.mjs`.

## Why this slice

`BR-EGGS-a` added egg acquisition, the incubator and level-5 hatching; `BR-EGGS-b` added daily research/candy. This slice makes eggs distinct by source and gives the player a real egg inventory view:

- **Rarity tiers:** source determines a tier - Day-Care and tree eggs are Common, raid eggs Uncommon, quest eggs Rare. `EGG_TIERS` rows are frozen `{ id, n, hatchLvl, tier }` with hatch levels 5/8/10; `EGG_TIER_BY_SRC`, `EGG_TIER_BY_ID`, `eggTierFor(src)` (unknown/prototype sources -> common) and `eggTierInfo(src)` are pure and frozen. All tiers keep `need = EGG.need = 1200` px so shop/timing contracts stay unchanged.
- **Egg metadata:** `giveEgg` stamps `tier` on the egg (active or waiting). Hatching uses `eggTierInfo(inc.tier || inc.src)` for the hatch level via `makeMon(base, tier.hatchLvl)`; `hatch` fx now carries `tier`. Next waiting egg auto-start preserves its stored tier/source; malformed tiers fall back to source mapping. `EGG_FEED.got(src)` and the map panel show the tier name.
- **Waiting list in mine:** `eggMine` adds `waiting: [{ pool, need, walked, src, tier }]` (fresh copies) alongside `eggs` count, `incubator` (now includes `tier`) and `hatched`. Pools/tiers returned by `mine` are copies and never alias live eggs.
- **Dedicated egg/incubator inventory panel:** `openJourney` gains an `Eggs - N hatched` block showing the active incubator (tier, source, percent/px progress, species pool names) or an empty hint, followed by numbered waiting egg rows (tier, source, pool names) or `Waiting eggs: 0/3`.
- **Season/climate-aware hatch tables:** egg pools already derive from `World.climateAt(x, y)`, which now applies deterministic seasonal drift (`BR-CLIMATE-S2`) and biome plus region-generation/regional-form types; no extra table is needed for this slice.

## Determinism and compatibility

- Tier lookup and mine rows draw zero RNG; same seed + same source sequence gives identical `mine` output.
- Existing `BR-EGGS-a` contracts hold: `EGG.need`/`EGG.hatchLvl` unchanged, manual incubator eggs without `tier` hatch at level 5 as Common, one `hatch` fx per hatch, party/PC placement and next-egg auto-start unchanged.
- No HTML/CSS changes; Journey panel uses existing `.jRow`/`.dim` elements and existing HUD/map nodes.

## Deferred follow-ups (`BR-EGGS-S3` / `BR-EGGS-S2` remaining)

- Distinct procedural egg sprites/art per tier and Pokémon GO-style incubator visuals.
- Cross-session walking persistence and profile eggs (client/server sync with server authority).
- Egg-gift/trade via the social trade flow.
- Incubator boost items and per-tier pool rarity tables.
- Cooldown rings and server-side validation for research stops.

## Tests

`node --test test/eggs-s2.test.mjs` (6 tests): frozen tier table/source mapping/tier names/feed; giveEgg tier stamping + mine waiting list + copy isolation; hatch level by tier (5/8/10) with one fx and tier field; next egg tier/source preservation and malformed tier fallback; zero-RNG determinism of giveEgg/mine and source purity; Journey inventory panel/map tier label/docs wiring. Run alongside `test/eggs.test.mjs` for the full BR-EGGS-a regression suite.
