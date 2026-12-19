# Region trails (questlines)

Each of the 25 regions has a three-step Trail Chapter that runs alongside its gyms and league. Progress lives in the browser profile, is shown in the Journey panel and the world map, and pays one Rare Candy when finished. Design record: `docs/loop/designs/regional-questlines.md`.

## The trail

| Step    | Requirement                                        |
| ------- | -------------------------------------------------- |
| `town`  | Visit 2 different towns in the region              |
| `site`  | Discover 1 regional exploration site in the region |
| `badge` | Earn 1 gym badge or the region's league title      |

Titles are `<Region> Trail` (for example `Kanto Trail`). Every region also has a short epilogue line picked deterministically from four original variants by hashing the region index.

## Ledger

The profile keeps `profile.p.questlines`, an object keyed by integer region index with `{ towns: string[], sites: 0|1, claimed: 0|1 }`:

- Towns are trimmed, unique, non-empty names up to 64 characters, capped at two.
- Sites are site ids capped at one; only ids belonging to the region (`floor(id / 2) === region`) are accepted.
- `claimed` flips to 1 on the first completion claim and never resets.
- Loading a profile sanitizes the saved value: only own integer keys `0..24` survive, malformed entries collapse to an empty entry, and junk values are dropped without throwing. Legacy profiles without a ledger simply get `{}`.

The ledger is browser-local and editable, the same trust model as badges and the rotating quests; it never gates badges, leagues or challenges.

## Recording and claiming

`tryQuestline(me)` runs once per second and after a badge or champion fx event:

1. Skips when there is no player, the player is dead, the run is Battle Royale, or the region is invalid.
2. Records `me.town` as a town visit for the current region.
3. Records each id in `me.disc` that belongs to the current region.
4. Reads progress with the region's badge list and champion count from the profile.
5. When the trail is complete and unclaimed and the player is alive, claims it, calls `src.reward('candy')` (the normal Rare Candy orb drop), narrates the epilogue line through the dialog and feed, and marks the profile dirty.

If the player is dead at the moment a trail becomes complete the claim waits for the next tick, so the orb is never dropped on a dead player. Each region pays at most once, for a lifetime maximum of 25 Rare Candies. Nothing in the world simulation changes and no snapshot, room or replay fields are added.

## Where to see it

- Journey panel (`J`): each region row gains `Trail n/3: town h/2 | site h/1 | badge h/1`, the epilogue line once complete, and the header shows `Trails claimed/25`.
- World map (`O`): rows built with the questlines callback carry the region's `{ done, total }` and show `| Trail n/3`.
- Claiming narrates `Trail complete in <Region>! <epilogue>` in the dialog and feed.

## Developer reference

- `shared/questline.js`: `QUESTLINE { steps: 3, towns: 2, sites: 1, badges: 1, reward: 'candy' }`, `QUESTLINE_RULE`, `QUESTLINE_EPILOGUES` (4 original builders), `QUESTLINE_FEED` (`step`, `done`), `hash32`, `questlineFor(region)`, `questlineDefaults(saved)`, `questlineRecord(state, region, kind, value)`, `questlineProgress(state, region, { badges, champs })`, `questlineClaim(state, region, ctx)`. Pure module: no DOM, clocks, seeds or world RNG.
- `public/js/profile.js`: normalizes `p.questlines` on construction.
- `public/js/worldmap.js`: `regionRows(..., { questlines })` adds `q: { done, total }` only when a callback is passed; default rows are unchanged.
- `public/js/main.js`: `tryQuestline`, calls from the per-second block and the badge/champion branch, Trail lines in `openJourney`, Trail stat in `renderMapPanel`.
- Tests: `node --test test/questline.test.mjs` (12 tests covering constants/purity, all-region chapters, town/site recording rules, progress from badges/champions, once-only claims, ledger sanitizing, no RNG/world changes, world map rows, JSON round-trip, badge immutability and non-gating).
- Follow-ups (`BR-QUESTLINE-S2`): epilogue pages/journal viewer, relic and NPC-trainer steps, optional share stamp, hosted region goals, and questline progress badges on the world map.
