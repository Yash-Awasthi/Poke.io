# Region questlines design (BR-QUESTLINE)

Binding requirement: `user_requirement.md` item 22 - "Region-specific questlines alongside gyms and leagues."

Status: first slice landed in iteration 25. Core: `shared/questline.js` (pure three-step trail model, sanitizer and progress/claim helpers) with client wiring in `public/js/profile.js`, `public/js/worldmap.js` and `public/js/main.js`; tests `test/questline.test.mjs`.

## Scope and why client-side

Item 22 asks for region-specific questlines that sit alongside gyms and leagues. Gyms, badges, champions, exploration sites and the town list already exist, so the first slice gives each of the 25 regions one Trail Chapter built from those systems instead of inventing parallel progression: visit two towns, discover one regional site, earn one badge or the league title. It is deliberately thin on the server: the ledger lives in the browser profile next to badges and champs, Journey and the world map already read the profile, and the only reward call is the existing `src.reward('candy')` path. That means zero new snapshot, mine, room, server, replay, CSS, key or button surface, so existing determinism, LAN and accessibility pins stay intact.

## Module (`shared/questline.js`)

- `QUESTLINE = Object.freeze({ steps: 3, towns: 2, sites: 1, badges: 1, reward: 'candy' })`.
- `QUESTLINE_RULE` is the player-facing one-line rule.
- `QUESTLINE_EPILOGUES` holds four frozen original builders `(region, town) => string`; `questlineFor(region)` picks one with `hash32('questline', region) % 4`, so epilogues are fixed per region and never touch world RNG. Titles are `${REGIONS[region].n} Trail`.
- `QUESTLINE_FEED.step(regionName, label, have, need)` and `QUESTLINE_FEED.done(regionName, epilogue)` are the only feed/dialog strings.
- `hash32(...parts)` is the same FNV-1a helper used by sites, world events and trainers, used only for the epilogue theme.
- `questlineFor(region)` returns `{ region, title, epilogue, steps: [{ k: 'town', need: 2, text }, { k: 'site', need: 1, text }, { k: 'badge', need: 1, text }] }` for integer regions `0..24`, else `null`.
- `questlineDefaults(saved)` returns a fresh ledger containing only own integer keys `0..24` (canonical decimal keys only, so `01`, `-1`, `2.5`, `25` and `__proto__` are dropped). Each entry is sanitized to `{ towns: [...<=2 unique trimmed 1..64 chars], sites: 0|1 (numeric truthy or an own-region id array), claimed: 0|1 (1 or true) }`; non-objects become `{}`, and it never throws.
- `questlineRecord(state, region, kind, value)` mutates a sanitized entry: town names are trimmed, unique, length 1..64, capped at 2; site ids must be non-negative integers whose `Math.floor(id / 2)` equals the region, capped at 1. Returns `{ added, region, kind, have, need }`; invalid inputs return `added: false`.
- `questlineProgress(state, region, { badges = [], champs = 0 } = {})` is read-only and returns `{ region, title, steps: [{ k, have, need, done }], done, total: 3, complete, claimed, epilogue }`. The badge step is done when the region's badge list is non-empty or its champion count is positive; states from other regions never count.
- `questlineClaim(state, region, ctx)` recomputes progress, returns `false` for invalid/incomplete/already-claimed trails, otherwise flips `claimed` to 1 and returns `true`. It does not pay; the caller pays. Claiming never writes badges or champions.

## Wiring

- `public/js/profile.js`: imports `questlineDefaults` via a relative path (Node-import safe) and sets `this.p.questlines = questlineDefaults(this.p.questlines)` in the constructor after spreading saved data, so old or malformed profiles normalize on load.
- `public/js/worldmap.js`: `regionRows(data, { ..., questlines = null })`; when `questlines` is a function each row gets `q = questlines(i)` spread only when truthy, placed after `champs` and before `natives`. Without a callback the output is byte-identical and has no `q` key.
- `public/js/main.js`:
  - Imports `QUESTLINE`, `QUESTLINE_FEED`, `questlineClaim`, `questlineProgress`, `questlineRecord` from `/shared/questline.js`.
  - `tryQuestline(me, { pay = true } = {})` skips missing/dead players, `runMode === 'br'` and invalid regions; records `me.town` as a town and each own-region id in `me.disc` as a site; builds `ctx = { badges: profile.badges(r), champs: profile.champs(r) }`; marks the profile dirty on any add; if progress is complete, unclaimed, `pay` is true and `src` exists, calls `questlineClaim`, and on success marks dirty, calls `src.reward('candy')`, and sends the done line (with epilogue) to `say` and `feed(..., true)`.
  - Called from the per-second block right after the rotating-quest tick and before `profile.save()`, and from the badge/champion fx branch after `profile.save()` so a badge that completes the trail claims immediately.
  - `openJourney` adds a dim `Trail n/3: town h/2 | site h/1 | badge h/1` line per region, an epilogue line when complete, and appends ` | Trails claimed/25` to the header using `profile.p.questlines[i]?.claimed`.
  - `renderMapPanel` passes a `questlines: i => ({ done, total }) | null` callback to `regionRows` and appends ` | Trail n/3` to `mapStat` when `r.q` exists.
- No changes to `shared/world/*`, `shared/sim.js`, `server/*`, `public/js/offline.js`, `public/js/net.js`, `public/index.html`, CSS or key bindings.

## Rewards, anti-farm and gating

- Reward: exactly one `src.reward('candy')` per region on first completion (lifetime max 25). The world `reward('candy')` branch drops a Rare Candy orb at the player and draws zero world RNG. Dead players do not claim, so the orb is not lost; the next tick retries.
- Anti-farm: town and site caps are enforced at record time and by the sanitizer on load; `claimed` is a sticky bit. The ledger is client-local and editable, the same trust model as badges, rotating quests and champs, and is never used for authority over the world.
- Gating: none. Challenges still send `profile.badges(region).length`, gym and league progression are unchanged, and `shared/world/ai.js` never reads questlines. Quiet mode is allowed; Battle Royale and dead/spectating states skip.
- Isolation from rotating quests: `public/js/quests.js` (global, rolled with `Math.random`) is untouched; trail UI lines live in Journey and the map row with distinct text.

## Snapshot, replay and determinism

The module and wiring add no snapshot fields, no `mine()` keys, no room meta, no replay keys and no world RNG draws. A default world's `snapshot()` and `mine(player)` are unchanged and replay hashes are unaffected. The per-second cost is a few sanitizer/record calls on small objects.

## Tests

`test/questline.test.mjs` (12 tests): frozen constants and pure source; branches for every region and invalid inputs; town recording caps/dedupe/junk; site recording region guard/cap; progress with own/other region badges and champion counts, read-only; once-only claims and incomplete refusal; sanitizer over legacy/malformed/prototype-pollution shapes and the `Profile` constructor in Node; no world RNG or snapshot changes and zero draws from `reward('candy')`; world map default versus callback rows; JSON round-trip persistence; badge/champion immutability with a single caller payout; and non-gating source checks on `main.js` and `shared/world/ai.js`. Local: 12/12 plus `test/worldmap.test.mjs` 3/3.

## Risks and follow-ups

- The ledger is browser-local: clearing storage or switching browsers loses trail progress; a hosted profile would need server persistence later (`BR-HOSTED`).
- `tryQuestline` reads `me.disc` from `mine()`; legacy snapshots without `disc` or `town` simply record nothing and still display progress from the ledger.
- `BR-QUESTLINE-S2`: epilogue journal pages, relic/trainer steps, share stamp, hosted region goals, map badges, and optional long-form chapter stories.
