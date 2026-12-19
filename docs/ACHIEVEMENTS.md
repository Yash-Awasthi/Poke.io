# Achievements, titles, region badges and collection milestones

The profile tracks 23 original achievements (12 base milestones plus 11 activity and region milestones), 14 selectable titles, 25 per-region completion badges and 11 cosmetic flair items. Progress is evaluated once per second (and right after badge, league or race events) from the browser profile plus the local player's `mine()` snapshot, narrated when unlocked and shown in the Journey panel. Design record: `docs/loop/designs/achievements.md`.

## Achievements

| Id                 | Name             | Trigger                                 | Title            | Flair         |
| ------------------ | ---------------- | --------------------------------------- | ---------------- | ------------- |
| `collector`        | Collector        | Catch 10 Pokemon                        | —                | —             |
| `shiny-spotter`    | Shiny Spotter    | Unlock a shiny Pokemon                  | —                | —             |
| `first-badge`      | First Badge      | Earn a gym badge in any region          | —                | —             |
| `monster-slayer`   | Monster Slayer   | Knock out 50 Pokemon                    | Monster Slayer   | Ember Pin     |
| `league-champion`  | League Champion  | Conquer a regional league               | League Champion  | League Crown  |
| `trailblazer`      | Trailblazer      | Finish a regional Trail Chapter         | Trailblazer      | Trail Compass |
| `relic-scout`      | Relic Scout      | Uncover 5 regional relics               | —                | —             |
| `keeper-of-lore`   | Keeper of Lore   | Uncover all 25 regional relics          | Keeper of Lore   | Lore Lantern  |
| `site-seer`        | Site Seer        | Discover 5 hidden exploration sites     | Pathfinder       | —             |
| `camp-host`        | Camp Host        | Place all four decorations at your camp | Camp Host        | Camp Flag     |
| `wanderers-rival`  | Wanderer's Rival | Defeat a travelling trainer             | Wanderer's Rival | —             |
| `high-flier`       | High Flier       | Reach level 50                          | High Flier       | —             |
| `circuit-runner`   | Circuit Runner   | Finish a Town Circuit race              | —                | —             |
| `circuit-ace`      | Circuit Ace      | Finish 10 Town Circuit races            | Circuit Ace      | Circuit Medal |
| `event-goer`       | Event Goer       | Be in a region during a world event     | —                | —             |
| `event-chaser`     | Event Chaser     | Witness 10 world events                 | Event Chaser     | Storm Glass   |
| `first-cast`       | First Cast       | Land a fishing catch                    | —                | —             |
| `master-angler`    | Master Angler    | Land 20 fishing catches                 | Master Angler    | Angler Crest  |
| `stage-debut`      | Stage Debut      | Enter a Contest                         | —                | —             |
| `ribbon-collector` | Ribbon Collector | Enter 5 Contests                        | Ribbon Collector | Ribbon Sash   |
| `regional-ace`     | Regional Ace     | Complete a region                       | —                | —             |
| `grand-tour`       | Grand Tour       | Complete 5 regions                      | Grand Tour       | Grand Banner  |
| `world-tour`       | World Tour       | Complete all 25 regions                 | World Tour       | World Wreath  |

Stats come from existing records only: badge arrays, champion counts, claimed Trail Chapters, total catches, shiny unlocks, best level, KOs, wins, raids and games from the profile; relic ids, discovered site ids, camp decorations and wanderer wins from `mine()`; and the profile's side-activity counters `races`, `events`, `fish` and `contests`. No new world or snapshot fields are added for progress, and no gameplay RNG is drawn.

### Side-activity counters

- `races` is bumped by the client when a tagged `Town Circuit complete` fx arrives; `finishRace` marks its completion `txt` fx with `race: 1`. Timeouts and cancels never count.
- `events` is bumped once per active world event when the living local player is in the event region (`snapshot.ev` with `ph: 1`). The seeded event schedule is unchanged; the client only observes snapshots.
- `fish` and `contests` are profile counters read by `achievementStats`. The achievements and counters are wired now; the fishing and Contest activity slices are expected to call `profile.bump('fish')` on a landed catch and `profile.bump('contests')` on a Contest entry. Until those activities land, those four milestones stay at 0.

## Per-region completion badges

Every one of the 25 regions has a completion badge. A region completes when all of its gym badges are earned, its league is conquered at least once, its Trail Chapter is claimed, its regional relic is uncovered and both regional exploration sites are discovered. Rows come from `regionProgress(profile, me)` and are read-only. The first time a region is complete, `achievementRegions` stamps it in `profile.p.achievements.regionAt` and the client narrates `Region completion badge earned: <Region>!`. Re-evaluating never replaces the original stamp.

## Unlock timestamps and Showcase

`achievementEarn(ledger, stats, now)` and `achievementRegions(ledger, regions, now)` stamp newly earned entries with the caller's epoch milliseconds in `at` and `regionAt`. The pure module never reads a clock; `main.js` passes `Date.now()`. Re-earning never overwrites an existing timestamp. Achievements earned before timestamps existed have no `at` entry and display as `unlocked earlier` instead of inventing a date.

The Journey panel's top `Showcase` section shows the equipped title and flair, a newest-first unlock timeline (`YYYY-MM-DD HH:MM UTC - Name`), earned region badges with their stamps, and unlocked cosmetics. The same Journey panel lists every achievement's progress and every region's completion-badge checklist with its stamp when complete.

## Titles and LAN visibility

Titles are granted by the 14 title achievements. The first title you unlock is equipped automatically; later titles can be switched from the Journey panel (`Equip <Title>` / `Equipped: <Title>`). The equipped title appears as `Title: <name>` on your Info card and on your character's name tag.

For LAN play the title travels as a canonical display name: join and respawn options include the equipped title id, `cleanOpts` validates it against `achievementPublicTitle`, and `{ t: 'title', id }` updates it live when you equip a title in the Journey panel. Snapshots include `ti` on player rows only when a title is set, so titleless rows and all existing snapshot hashes stay unchanged; other clients prefix it to that player's name tag. Titles are cosmetic, client-claimed and never grant stats, rewards or authority; invalid title values are dropped.

## Cosmetic rewards

Eleven achievements unlock vanity flair (`COSMETICS`): pins, crowns, compasses, lanterns, flags, medals, glass, crests, sashes, banners and wreaths. Earning the achievement unlocks the flair, and the Journey panel lets you wear one at a time (`Wear <Flair>` / `Worn: <Flair>`). The worn flair appears as `Flair: <name>` on your Info card and in the Showcase. Flair never affects gameplay and is not sent to LAN peers.

## Ledger and sanitizing

`profile.p.achievements` is `{ earned: { [id]: 1 }, at: { [id]: epochMs }, title: '<achievement id>', cosmetic: '<cosmetic id>', regionAt: { [region]: epochMs } }`, normalized on profile load by `achievementDefaults`:

- Non-objects become `{ earned: {}, at: {}, title: '', cosmetic: '', regionAt: {} }`.
- Only own keys matching known achievement ids with value `1` or `true` are kept; inherited keys, `__proto__`/`constructor` payloads, unknown ids and junk values are dropped.
- `at` keeps finite non-negative integer timestamps only for earned achievements.
- `title` must be an earned, title-granting id; `cosmetic` must be owned by an earned achievement that grants it; anything else becomes `''`.
- `regionAt` keeps own integer region keys `0..24` (canonical decimal, no leading zeros) with finite non-negative integer stamps.
- The ledger is client-local like badges, trails and rotating quests and is never used for authority over the world.

## Where to see it

- **Journey panel (`J`)**: top `Milestones` summary (`n/23 achievements unlocked - m/25 region badges - Title: <name> - Flair: <name>`), title and flair buttons, the `Showcase` section (timeline, region badges, unlocked cosmetics), then one progress line per achievement (`[x] Name have/need - description`) and a completion-badge line per region.
- **Info card (`I`)**: shows `Title: <name>` and `Flair: <name>` when equipped/worn.
- **Name tags**: your LAN peers see your equipped title prefixed to your name tag.
- **Unlocks**: the first evaluation that meets a threshold posts `Achievement unlocked: <name>!` or `Region completion badge earned: <region>!` in the dialog and feed, marks the ledger with a stamp and saves the profile.

## Developer reference

- `shared/achievements.js`: `ACHIEVEMENTS` (23 frozen defs), `METRICS` (19 keys), `TITLES` (14 frozen `{ id, n, achievement }`), `COSMETICS` (11 frozen `{ id, n, achievement, desc }`), `ACHIEVEMENT_RULE`, `ACHIEVEMENT_FEED` (`unlocked`, `equipped`, `flair`, `region`), `cosmeticFor`, `achievementDefaults`, `regionProgress(profile, me)`, `achievementStats(profile, me)`, `achievementProgress(stats)`, `achievementEarn(ledger, stats, now)`, `achievementRegions(ledger, regions, now)`, `achievementEquip(ledger, id)`, `achievementTitle(ledger)`, `achievementPublicTitle(value)`, `achievementEquipCosmetic(ledger, id)`, `achievementCosmetic(ledger)`, `achievementShowcase(ledger)`. Pure module: no DOM, clocks, seeds or world RNG.
- `public/js/profile.js`: normalizes `p.achievements` on construction.
- `public/js/main.js`: `tryAchievements(me)` called from the per-second tick (after `tryQuestline`, before `profile.save()`), the badge/champion fx branch (before `profile.save()`) and the race completion fx; `trackWorldEvent(snap?.ev)` observes active world events once; `spawnChoice` sends the equipped title in join/respawn opts; Journey milestones, title/flair selectors, Showcase and region completion rows in `openJourney`; title and flair lines in `showInfo`; equip buttons call `src.title`.
- `shared/world/activities.js`: `finishRace` tags its completion `txt` fx with `race: 1`.
- `shared/world/progression.js`: `reset` reads the title from opts via `achievementPublicTitle`; `setAchievementTitle(p, value)` validates/updates or clears a human player's title without RNG.
- `shared/world/snapshot.js`: player rows carry optional `ti` only when a title is set.
- `server/room.mjs`: `cleanOpts` validates join/respawn titles; `{ t: 'title', id }` schema + action calls `world.setAchievementTitle`.
- `public/js/net.js` and `public/js/offline.js`: `title(id)` sends the room message / updates the local world.
- `public/js/render.js`: `label(p)` prefixes a human player's `ti` to the name tag for LAN peers.
- Tests: `node --test test/achievements.test.mjs` (11 tests; base suite plus one compact S2 sanity test for region badges, stamps, cosmetics and LAN titles).
- No changes to `shared/sim.js`, `shared/world/core.js`, `offline` world rules, HTML, CSS or key bindings.

## Limits and follow-ups

- Fishing and Contest milestones read `fish` and `contests` profile counters; no fishing or Contest activity exists in this slice yet, so those four achievements are forward-compatible until the activities slice bumps the counters.
- Titles are client-claimed; a LAN peer can display any known title name it sends. They are cosmetic and never affect simulation state or rewards.
- Flair is local-only; LAN peers see titles, not flair.
- Existing earned achievements from before this slice have no true unlock timestamp and show `unlocked earlier`.
