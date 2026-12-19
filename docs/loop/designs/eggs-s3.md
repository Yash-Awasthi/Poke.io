# Egg depth design (BR-EGGS-S3)

Binding requirement: `user_requirement.md` item 16 - "More creativity and varied systems - eggs, Pokémon GO-like features, and many other mechanics."

Status: landed (`BR-EGGS-S3`). Pure data: `shared/eggs.js`. World: `shared/world/eggs.js`, `shared/world/core.js`, `shared/world/social.js`, `shared/world/snapshot.js`. Server: `server/room.mjs`. Client/art: `public/js/art/eggs.js`, `public/js/env-theme.js`, `public/js/render.js`, `public/js/main.js`, `public/js/profile.js`, `public/js/offline.js`, `public/js/net.js`.

## Scope

1. **Distinct procedural egg sprites per tier** - frozen `EGG_ART` palettes in `env-theme.js` (common spots, uncommon bands + gem, rare stars + sparkles) and pure `drawEgg(g, tier, x, y, r, opts)` in `art/eggs.js` (boost halo, crack lines at 50%/85% hatch progress, minimal-ctx fallback). The renderer draws the carried egg beside incubating trainers (`snapshot.p[].egt`, `egb`) and as a small glyph on the world map; the Journey eggs panel draws a sprite canvas per egg row.
2. **Cross-session walking persistence / profile eggs** - profile `p.eggs` (`{ incubator, waiting, hatched, boosts }`) is sanitized by `eggPouchDefaults`, sent once in join opts, sanitized again by room `cleanOpts` + `World.restoreEggs` (pools filtered to server starters), and mirrored back from `mine(p)` once per second and on hatch. The server remains the only authority for walking, hatching, boosts and gifts; Battle Royale never restores or syncs eggs.
3. **Egg gift via the social flow** - `giftEgg(p, id)` behind `socialAction(p, 'egg', id)`: first waiting egg (or incubator egg when none wait) to a nearby ready trainer with pouch space, within 220 px, 15 s `giftCd` on both, tier/source/pool/walked preserved, personal + feed fx. Room schema accepts `{ t: 'social', op: 'egg', id }`. Client keys: `G` (no gym prompt) or Journey `Gift first egg`.
4. **Incubator boost items** - `EGG_BOOSTS`: Warm Incubator (1.5x, 600 px) and Super Incubator (2x, 600 px). Every 2nd hatch grants Warm, every 5th grants Super (`eggBoostReward`); `hatch` fx carries `boost`. `useEggBoost` consumes stock into `p.eggBoost`; `stepEggs` multiplies walked pixels until the budget is spent. Room schema accepts `{ t: 'egg', op: 'boost', id }`; `mine(p)` exposes `boost`/`boosts`.
5. **Per-tier rarity tables** - `EGG_RARITY` ladders used by `eggPool(candidates, env, tier)` and `giveEgg`: common keeps the original 5-step ladder; uncommon and rare drop non-native biome/climate steps and rare drops the plain native step.

## Determinism and compatibility

- No new world RNG draws: pool selection, restore, boost use, boosting, gifting, pouch sanitizing and sprite drawing are pure/deterministic.
- `EGG.need`, `EGG.hatchLvl`, existing `mine` fields, trade/duel/team schemas and client keys are unchanged; new snapshot fields (`egt`, `egb`) appear only on incubating players; new room `t: 'egg'` message is additive.
- Existing queue: research stop cooldown rings / server validation remains open.

## Verification

Existing suites re-run locally: `eggs`, `eggs-s2`, `social`, `room`, `candy`, `research`, `research-stops`, `achievements`, `clubs`, `questline`, `hud-headless`, `env-art`, `a11y`, `theme-static`, `tokens`, `static`, `runtime`, `types`, `load`, `determinism`, `sim`; `node tools/check.mjs` syntax check and Prettier check clean.
