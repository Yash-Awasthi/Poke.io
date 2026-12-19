# Region trails (questlines)

Each of the 25 regions has a five-step Trail Chapter that runs alongside its gyms and league. Progress lives in the browser profile, is shown in the Journey panel and the world map, writes an epilogue journal page and pays one Rare Candy plus one egg when finished. Design records: `docs/loop/designs/regional-questlines.md` (core trail) and `docs/loop/designs/questline-s2.md` (depth slice).

## The chapter

| Step      | Requirement                                        |
| --------- | -------------------------------------------------- |
| `town`    | Visit 2 different towns in the region              |
| `site`    | Discover 1 regional exploration site in the region |
| `badge`   | Earn 1 gym badge or the region's league title      |
| `relic`   | Uncover the region's own hidden relic              |
| `trainer` | Defeat a wandering NPC trainer while in the region |

Titles are `<Region> Trail` (for example `Kanto Trail`). Every region also has:

- a short epilogue line picked deterministically from four original variants by hashing the region index (`QUESTLINE_EPILOGUES`);
- a long-form chapter story of three original paragraphs picked by hashing `chapter-open`, `chapter-turn` and `chapter-close` with the region index (`QUESTLINE_STORY_OPEN`, `QUESTLINE_STORY_TURN`, `QUESTLINE_STORY_CLOSE`, returned by `questlineChapter(region)`).

## Ledger

The profile keeps `profile.p.questlines`, an object keyed by integer region index with `{ towns: string[], sites: 0|1, claimed: 0|1 }` plus optional depth flags `relic`, `trainer` and `hosted` (each `1` when set):

- Towns are trimmed, unique, non-empty names up to 64 characters, capped at two.
- Sites are site ids capped at one; only ids belonging to the region (`floor(id / 2) === region`) are accepted.
- `relic` accepts only the region's own relic id (relic ids equal their region index) and caps at one.
- `trainer` accepts a non-empty name/payload up to 64 characters (or `true`) for a fresh wanderer win in the region and caps at one.
- `hosted` accepts `true`, `1` or a non-empty string up to 64 characters and caps at one; it records the hosted region goal (clearing a Shared Survey Rally in the region).
- `claimed` flips to 1 on the first completion claim and never resets.
- Loading a profile sanitizes the saved value: only own integer keys `0..24` survive, malformed entries collapse to an empty entry, depth flags are read only from own properties and only when `1`/`true`, and junk values are dropped without throwing. Legacy profiles without a ledger simply get `{}`; legacy entries without depth flags keep their old shape.

The ledger is browser-local and editable, the same trust model as badges and the rotating quests; it never gates badges, leagues or challenges. Because the ledger lives in the profile, journal pages, hosted goals and the share stamp survive reloads.

## Recording and claiming

`tryQuestline(me)` runs once per second and after a badge or champion fx event:

1. Skips when there is no player, the player is dead, the run is Battle Royale, or the region is invalid.
2. Records `me.town` as a town visit for the current region.
3. Records each id in `me.disc` that belongs to the current region as a site.
4. Records the `relic` step when `me.relics` contains the current region index.
5. Records the `trainer` step when `me.wanderWins` has increased since the last tick for this player (the first tick for a player only sets the baseline, so joining with an existing win count does not retroactively credit a region).
6. Reads progress with the region's badge list, champion count and `deep: true` (all five steps), and marks the profile dirty when anything was added.
7. When the chapter is complete and unclaimed and the player is alive, claims it, calls `src.reward('candy')` and `src.reward('egg')` (the normal reward orbs), narrates the epilogue line through the dialog and feed, feeds `Journal page added: <Region> Trail.`, and marks the profile dirty.

If the player is dead at the moment a trail becomes complete the claim waits for the next tick, so the orbs are never dropped on a dead player. Each region pays at most once, for a lifetime maximum of 25 Rare Candy and 25 eggs. Nothing in the world simulation changes and no snapshot, room or replay fields are added.

## Hosted region goals

In a hosted (LAN) room, the Shared Survey Rally is a hosted world event at a hidden site. The frame loop remembers `snap.sv.region` while a survey is active. When the feed receives the survey clear line (`Shared survey cleared near ...`, matched by `questlineHostedClear`), a living local player outside Battle Royale records the `hosted` goal for that region in the profile ledger, saves the profile and feeds `Hosted region goal complete: Shared Survey cleared in <Region>!`. Timeouts, empty-crew cancellations, tournaments and other players' unrelated feeds do not credit the goal. The hosted goal is stored in the same sanitized profile ledger, so it persists across reloads.

## Where to see it

- Journey panel (`J`): each region row gains `Trail n/5: town h/2 | site h/1 | badge h/1 | relic h/1 | trainer h/1`, the epilogue line once complete, a hosted goal line once recorded, and the header shows `Trails claimed/25`. A `Trail journal` section lists one page per claimed region (`Page n: <Region> Trail`) with its epilogue and three long-form story paragraphs.
- World map (`O`): rows built with the questlines callback carry `{ done, total, claimed, hosted, marks }` and show `| Trail n/5` followed by the region's progress badge glyphs (`★` core trail, `✦` full chapter, `▣` journal page, `◆` hosted goal), plus a `Trail badges:` line spelling each mark out.
- Share photo (`P`): when at least one trail is claimed, the run row of the stamp gains ` · Trails n/25` (and ` · n hosted` when hosted goals exist); fresh profiles keep the original three rows unchanged.
- Claiming narrates `Trail complete in <Region>! <epilogue>` in the dialog and feed, followed by `Journal page added: <Region> Trail.` in the feed.

## Developer reference

- `shared/questline.js`: `QUESTLINE { steps: 3, towns: 2, sites: 1, badges: 1, reward: 'candy' }`, `QUESTLINE_S2 { steps: 5, relics: 1, trainers: 1, hosted: 1, story: 3, reward: 'candy' }`, `QUESTLINE_RULE`, `QUESTLINE_EPILOGUES` (4 core builders), `QUESTLINE_STORY_OPEN`/`QUESTLINE_STORY_TURN`/`QUESTLINE_STORY_CLOSE` (4 story builders each), `QUESTLINE_BADGES`, `QUESTLINE_HOSTED_CLEAR`, `QUESTLINE_FEED` (`step`, `done`, `journal`, `hosted`), `hash32`, `questlineFor(region)`, `questlineChapter(region)`, `questlineDefaults(saved)`, `questlineRecord(state, region, kind, value)`, `questlineProgress(state, region, ctx)` (`deep: true` adds relic/trainer, returns `coreDone`, `hosted`, `marks`), `questlineClaim(state, region, ctx)`, `questlineJournal(state)`, `questlineStamp(state)`, `questlineHostedClear(line)`. Pure module: no DOM, clocks, seeds or world RNG.
- `public/js/profile.js`: normalizes `p.questlines` on construction (including depth flags).
- `public/js/worldmap.js`: `regionRows(..., { questlines })` adds `q` exactly as returned by the callback; default rows are unchanged.
- `public/js/share.js`: `stampRows({ ..., trail })` appends ` · <trail>` to the run row when non-blank.
- `public/js/main.js`: `questlineLedger`, `tryQuestline` (deep recording, claim, journal feed), frame-loop survey region tracking, feed-handler hosted goal, Trail journal in `openJourney`, Trail marks and badges in `renderMapPanel`, trail stamp in `saveShot`.
- Tests: `node --test test/questline.test.mjs` (12 tests covering the core contract; the S2 additions keep existing callers and saved profiles unchanged).
