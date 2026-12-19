# Achievements, titles and collection milestones design (BR-ACHIEVEMENTS)

Binding requirement: `user_requirement.md` item 25 - "Achievements, titles and collection milestones."

Status: first slice landed in iteration 28. Core: `shared/achievements.js` (pure definitions, stat totals, progress, earning and title helpers) wired into `public/js/profile.js` and `public/js/main.js`; tests `test/achievements.test.mjs`.

## Scope and why client-side

Gyms, badges, league titles, Trail Chapters, relics, exploration sites, camps, catches, shinies, KOs and travelling-trainer wins already exist across the profile ledger and `mine()` snapshot. The first slice turns those into twelve original achievements, eight selectable titles and visible collection milestones without adding any world state, snapshot/room fields, HTML, CSS, keys or buttons to the global toolbars. Like the trail questline, the ledger lives in the browser profile next to badges and is client-local and editable; titles are cosmetic and never gate gameplay. Evaluation is pure arithmetic and consumes zero world RNG, so determinism, replays and balance baselines are unchanged.

## Module (`shared/achievements.js`)

- `ACHIEVEMENTS`: twelve frozen definitions `{ id, n, desc, metric, need, title, titleName }`. Order is stable and used everywhere: `collector`, `shiny-spotter`, `first-badge`, `monster-slayer`, `league-champion`, `trailblazer`, `relic-scout`, `keeper-of-lore`, `site-seer`, `camp-host`, `wanderers-rival`, `high-flier`. Non-title entries carry `title: false, titleName: ''` so the object shape is uniform for type checking.
- `METRICS`: the fourteen metric keys read from the profile/snapshot (`badges`, `champs`, `trails`, `relics`, `sites`, `catches`, `shinies`, `best`, `kos`, `wins`, `raids`, `games`, `wanderWins`, `campDecor`).
- `TITLES`: eight frozen `{ id, n, achievement }` rows derived from the title achievements (`monster-slayer` → Monster Slayer, `league-champion` → League Champion, `trailblazer` → Trailblazer, `keeper-of-lore` → Keeper of Lore, `site-seer` → Pathfinder, `camp-host` → Camp Host, `wanderers-rival` → Wanderer's Rival, `high-flier` → High Flier).
- `ACHIEVEMENT_RULE` is the player-facing rule text; `ACHIEVEMENT_FEED.unlocked(name)` and `.equipped(name)` produce the narration lines.
- `achievementDefaults(saved)` sanitizes the saved ledger: plain objects only, own keys only, known ids only, earned values only `1`/`true`; `title` must be earned and title-granting else `''`.
- `achievementStats(profile, me)` totals the metrics from the profile object and a `mine()`-like object, tolerating missing/legacy fields (`rs`/`ds` lists and numeric fallbacks for relics/sites, non-finite numbers read as 0) and never mutating inputs.
- `achievementProgress(stats)` is read-only, returns one row per achievement in list order with `have` clamped to `[0, need]`, `done`, and title flags.
- `achievementEarn(ledger, stats)` marks newly completed achievements in `ledger.earned` and returns the newly earned definitions in list order; it never duplicates. If the ledger has no valid equipped title it auto-equips the first newly earned title achievement; a valid existing title is kept.
- `achievementEquip(ledger, id)` equips an earned title-granting id, or clears the title with `''`/`null`, and returns true when accepted. `achievementTitle(ledger)` returns `{ id, n }` for a valid earned equipped title or null.

## Wiring

- `public/js/profile.js`: imports `achievementDefaults` via a relative path and sets `this.p.achievements = achievementDefaults(this.p.achievements)` right after the questline ledger in the constructor, so old or malformed profiles normalize on load.
- `public/js/main.js`:
  - Imports the module's helpers. `tryAchievements(me)` normalizes the ledger in place, builds `achievementStats(profile.p, me || {})`, computes progress rows and calls `achievementEarn`; when anything is newly earned it marks the profile dirty, sends `Achievement unlocked: <name>!` to `say` and `feed(..., true)` for each, and saves the profile.
  - Called from the per-second block after `tryQuestline(me)` and before `profile.save()`, and from the badge/champion fx branch after `tryQuestline(me)` and before `profile.save()`.
  - `openJourney` prepends a `Milestones` row with the unlocked count and equipped title, one `Equip`/`Equipped` button per earned title (clicking equips, saves, narrates via `ACHIEVEMENT_FEED.equipped` and rebuilds Journey), then one dim progress line per achievement (`[x]`/`[ ] Name have/need - description`). The header appends `| Achievements n/12`.
  - `showInfo` appends `Title: <name>` only when a valid title is equipped; legacy snapshots/profiles append nothing.
  - Also folded in from the questline audit: `tryQuestline` now returns early when `me.mode === 'br'` (LAN Battle Royale), and the badge branch calls `tryQuestline`/`tryAchievements` before `profile.save()` so badge-completed trail claims persist immediately.
- No changes to `shared/world/*`, `shared/sim.js`, `server/*`, `public/js/offline.js`, `public/js/net.js`, `public/index.html`, CSS or key bindings.

## Thresholds and progression

Thresholds are deliberately reachable in normal play: 10 catches, 1 shiny unlock, 1 badge, 50 KOs, 1 league, 1 claimed trail, 5 relics, 25 relics, 5 sites, 4 camp decorations, 1 wanderer win and level 50. The lifetime test walks each threshold in order and checks the exact newly-earned set at every step. Rewards are recognition only (title and Journey milestones); no EXP, items or points are paid, so the slice cannot distort balance or invite farming. Because profiles already record most counters, returning players may unlock several achievements at once on their first evaluation and in that case equip the first title in list order.

## Tests and follow-ups

`test/achievements.test.mjs` (10 tests): frozen module/titles/feeds and source purity; ledger sanitizer over legacy, malformed, inherited and `__proto__` payloads with JSON round-trip; `achievementStats` totals and legacy aliases without mutating inputs; read-only clamped `achievementProgress`; once-only `achievementEarn` ordering and title auto-equip; `achievementEquip`/`achievementTitle` validation and clearing; full lifetime 12-achievement/8-title progression; `Profile` load normalization with stubbed `localStorage`; client-only isolation (no achievement keys in world snapshot/mine, zero RNG draws, no seed/rand usage); and `main.js` source wiring (import, per-second and badge-branch call ordering before `profile.save()`, Journey milestones/title buttons, Info title line, and the folded questline LAN-BR guard/save-order fix). Local: 10/10; companion batch 129/129; `tsc` exit 0.

Limits: no timestamps or showcase page; titles are cosmetic text only; achievements are not synced across browsers or visible to other LAN players; no rewards beyond titles. Follow-ups (`BR-ACHIEVEMENTS-S2`): race/event/fishing/contest milestones, per-region completion badges, showcase/timestamps, LAN-visible titles and vanity rewards.
