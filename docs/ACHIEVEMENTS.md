# Achievements, titles and collection milestones

The profile tracks twelve original achievements, eight of which unlock selectable titles. Progress is evaluated once per second (and right after badge or league events) from the browser profile plus the local player's `mine()` snapshot, narrated when unlocked and shown in the Journey panel. Design record: `docs/loop/designs/achievements.md`.

## Achievements

| Id                | Name             | Trigger                                 | Title            |
| ----------------- | ---------------- | --------------------------------------- | ---------------- |
| `collector`       | Collector        | Catch 10 Pokémon                        | —                |
| `shiny-spotter`   | Shiny Spotter    | Unlock a shiny Pokémon                  | —                |
| `first-badge`     | First Badge      | Earn a gym badge in any region          | —                |
| `monster-slayer`  | Monster Slayer   | Knock out 50 Pokémon                    | Monster Slayer   |
| `league-champion` | League Champion  | Conquer a regional league               | League Champion  |
| `trailblazer`     | Trailblazer      | Finish a regional Trail Chapter         | Trailblazer      |
| `relic-scout`     | Relic Scout      | Uncover 5 regional relics               | —                |
| `keeper-of-lore`  | Keeper of Lore   | Uncover all 25 regional relics          | Keeper of Lore   |
| `site-seer`       | Site Seer        | Discover 5 hidden exploration sites     | Pathfinder       |
| `camp-host`       | Camp Host        | Place all four decorations at your camp | Camp Host        |
| `wanderers-rival` | Wanderer's Rival | Defeat a travelling trainer             | Wanderer's Rival |
| `high-flier`      | High Flier       | Reach level 50                          | High Flier       |

Stats come from existing records only: badge arrays and champion counts from the profile, claimed Trail Chapters, total catches, shiny unlocks, best level, KOs, wins, raids and games from the profile, and relic ids, discovered site ids, camp decorations and wanderer wins from `mine()`. No new world or snapshot fields are added.

## Titles

Titles are granted by the eight title achievements. The first title you unlock is equipped automatically; later titles can be switched from the Journey panel (`Equip <Title>` / `Equipped: <Title>` buttons next to the milestones summary). The equipped title appears as `Title: <name>` on your Info card. Titles never affect stats, rewards or gameplay.

## Ledger and sanitizing

`profile.p.achievements` is `{ earned: { [id]: 1 }, title: '<achievement id>' }`, normalized on profile load by `achievementDefaults`:

- Non-objects become `{ earned: {}, title: '' }`.
- Only own keys matching known achievement ids with value `1` or `true` are kept; inherited keys, `__proto__`/`constructor` payloads, unknown ids and junk values are dropped.
- `title` must be an earned, title-granting id; anything else becomes `''`.
- The ledger is client-local like badges, trails and rotating quests and is never used for authority over the world.

## Where to see it

- **Journey panel (`J`)**: top `Milestones` summary (`n/12 achievements unlocked - Title: <name>` when equipped), a row of `Equip` buttons for earned titles, and one progress line per achievement (`[x] Name have/need - description`). The header appends `| Achievements n/12`.
- **Info card (`I`)**: shows `Title: <name>` when a title is equipped.
- **Unlocks**: the first evaluation that meets a threshold posts `Achievement unlocked: <name>!` in the dialog and feed, marks the ledger and saves the profile.

## Developer reference

- `shared/achievements.js`: `ACHIEVEMENTS` (12 frozen defs), `METRICS`, `TITLES` (8 frozen `{ id, n, achievement }`), `ACHIEVEMENT_RULE`, `ACHIEVEMENT_FEED` (`unlocked`, `equipped`), `achievementDefaults`, `achievementStats(profile, me)`, `achievementProgress(stats)`, `achievementEarn(ledger, stats)`, `achievementEquip(ledger, id)`, `achievementTitle(ledger)`. Pure module: no DOM, clocks, seeds or world RNG.
- `public/js/profile.js`: normalizes `p.achievements` on construction.
- `public/js/main.js`: `tryAchievements(me)` called from the per-second tick (after `tryQuestline`, before `profile.save()`) and the badge/champion fx branch (before `profile.save()`); Journey milestones and title selector in `openJourney`; title line in `showInfo`.
- Also folded in from the questline audit: `tryQuestline` now skips LAN Battle Royale (`me.mode === 'br'`) and the badge branch runs `tryQuestline`/`tryAchievements` before `profile.save()`, closing the save-order window.
- No changes to `shared/world/*`, `shared/sim.js`, `server/*`, `offline.js`, `net.js`, `index.html`, CSS or keys.
- Tests: `node --test test/achievements.test.mjs` (10 tests covering the frozen module/feeds/source purity, ledger sanitizer including prototype payloads, stat totals and legacy shapes, read-only clamped progress, once-only earning and title auto-equip, equip/title validation, full lifetime 12-achievement/8-title progression with JSON round-trip, `Profile` load normalization with stubbed storage, client-only world/RNG isolation, and `main.js` wiring/save ordering).
- Follow-ups (`BR-ACHIEVEMENTS-S2`): more milestones (races, events, fishing, contests), per-region completion badges, retroactive timestamps or showcase pages, LAN-visible titles, and reward vanity items.
