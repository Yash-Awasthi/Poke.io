# Region questlines depth (BR-QUESTLINE-S2)

Binding requirement: `user_requirement.md` item 22 - "Region-specific questlines alongside gyms and leagues."

Status: second slice (depth) landed on top of BR-QUESTLINE. First slice: `docs/loop/designs/regional-questlines.md` (three-step core trail, ledger, auto-claim). This slice adds epilogue journal pages, relic and trainer steps in trails, the share stamp, hosted region goals with persistence, map progress badges and long-form chapter stories.

## What the first slice left open

The core trail only used towns, exploration sites and badges. The ledger had no record of relics, travelling trainers or hosted events, the epilogue was a single line shown in the row, share pictures did not mention trails, the map row only printed `Trail n/3`, and there was nothing to read after finishing a region.

## Additions (all client-side, pure model)

Every new API is additive; the first-slice calls keep their exact behaviour so legacy tests and saved profiles stay valid.

- `QUESTLINE_S2 = { steps: 5, relics: 1, trainers: 1, hosted: 1, story: 3, reward: 'candy' }` (frozen).
- `QUESTLINE_BADGES` maps the four progress marks (`trail`, `chapter`, `journal`, `hosted`) to a glyph and label used by the world map badges line.
- Long-form chapter stories: `QUESTLINE_STORY_OPEN`, `QUESTLINE_STORY_TURN` and `QUESTLINE_STORY_CLOSE` hold four original builders each. `questlineChapter(region)` picks one paragraph from each table with `hash32(salt, region)` (salts `chapter-open`, `chapter-turn`, `chapter-close`), never world RNG, and returns the five frozen steps (town 2, site 1, badge 1, relic 1, trainer 1), the title, the epilogue and the three-paragraph `story`.
- Ledger depth flags: `relic`, `trainer` and `hosted` are optional per-region `1` bits. `questlineDefaults` and `ensureEntry` keep them only when set to `1`/`true` via own properties, so legacy entries keep their old `{ towns, sites, claimed }` shape and prototype payloads are dropped.
- Recording: `questlineRecord(state, region, kind, value)` adds `relic` (value must equal the region index, cap 1), `trainer` (non-empty string up to 64 characters or `true`, cap 1) and `hosted` (`true`, `1` or a non-empty string up to 64 characters, cap 1). All return the existing `{ added, region, kind, have, need }` shape.
- Progress: `questlineProgress(state, region, ctx)` accepts `deep: true` to append the `relic` and `trainer` steps (five steps total, `complete` requires all five), reports `coreDone`, `hosted`, and `marks` (`trail` when the three core steps are done, `chapter` when the deep chapter is complete, `journal` when claimed, `hosted` when the hosted goal is recorded). Default calls stay three steps. `ctx` may be null/undefined without throwing.
- Claiming: `questlineClaim(state, region, ctx)` forwards `ctx`, so the client claim requires the full five-step chapter while legacy core callers keep working.
- Journal: `questlineJournal(state)` returns one frozen page per claimed region in region order (`page`, `region`, `title`, `epilogue`, `story`, `relic`, `trainer`, `hosted`). Malformed ledgers collapse through `questlineDefaults`.
- Share stamp: `questlineStamp(state)` returns `''` when no region is claimed (fresh share pictures unchanged), otherwise `Trails n/25`, plus ` · n hosted` when hosted goals exist.
- Hosted clear helper: `QUESTLINE_HOSTED_CLEAR` is the `HOSTED_FEED.surveyClear` prefix and `questlineHostedClear(line)` matches it, so the client detects a cleared Shared Survey without parsing names.

## Client wiring

- `public/js/main.js`
  - `questlineLedger()` normalizes `profile.p.questlines` before use.
  - `tryQuestline(me)` records `me.relics` (relic id equals region index) as the `relic` step and a fresh increase of `me.wanderWins` (baseline per player id, reset when the counter drops) as the `trainer` step for the current region; it evaluates progress with `deep: true`; on claim it pays `src.reward('candy')` and `src.reward('egg')`, narrates the done line and feeds `QUESTLINE_FEED.journal`.
  - The frame loop remembers `snap.sv.region` as `lastSurveyRegion`. In the feed handler, when `questlineHostedClear(e.s)` matches for a living local player outside Battle Royale, `questlineRecord(..., 'hosted', true)` marks the region goal, marks the profile dirty, saves it and feeds `QUESTLINE_FEED.hosted`.
  - `openJourney` uses `deep: true`, shows the five-step line, epilogue and hosted goal line per region, and adds a Trail journal section listing every page with its epilogue and three story paragraphs.
  - `renderMapPanel` passes `{ done, total, claimed, hosted, marks }` through the `regionRows` questlines callback and renders the glyph marks after `Trail n/5` plus a `Trail badges:` line spelling out each mark.
  - `saveShot` passes `trail: questlineStamp(profile.p.questlines)` into `stampRows`.
- `public/js/share.js`: `stampRows` accepts an optional `trail` string appended to the run row as ` · <stamp>`; empty or blank values leave the default rows byte-identical.
- `public/js/worldmap.js` and `public/js/profile.js` need no changes: `regionRows` passes the richer callback object through untouched and `Profile` already normalizes `p.questlines` through `questlineDefaults`.

## Determinism and isolation

- No world, snapshot, mine, room, server or replay changes; no RNG draws; no DOM or clocks in `shared/questline.js`; all hash picks are pure functions of region index and salt.
- The ledger stays browser-local and editable, the same trust model as badges and rotating quests; trails still never gate badges, leagues or challenges.
- Hosted goals are persisted in the same sanitized profile ledger, so they survive reloads and reload-safe journal/stamp output.

## Tests

Existing `test/questline.test.mjs` 12 tests stay unchanged and green. S2 helpers were checked during the build with focused inline runs covering chapters/stories for all regions, sanitizer flags, record rules, deep progress/claim/marks, journal pages, stamp and `stampRows`, hosted clear helper, Profile reload persistence, purity and source wiring.

## Limits and follow-ups

- Hosted goals currently credit Shared Survey clears; hosted tournaments do not yet carry a region.
- Trainer wins are credited to the region the player is standing in when the win tick is observed (the win fx arrives immediately, the per-second tick follows).
- Journal pages are text-only in Journey; no paginated reader, illustration or export beyond the share stamp.
