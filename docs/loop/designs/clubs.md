# Clubs with collective goals design (BR-CLUBS)

Binding requirement: `user_requirement.md` item 29 - "Clubs or teams with collective goals."

Status: first slice landed in iteration 32. Core: `shared/clubs.js` (pure club definitions, ledger sanitizer, profile totals, progress and claim helpers) wired into `public/js/profile.js` and `public/js/main.js`; tests `test/clubs.test.mjs`.

## Why profile clubs

Item 29 asks for clubs or teams with collective goals. The game already has a persistent browser profile holding badges, league titles, Trail Chapters, catches, shiny unlocks, KOs, wins and raids, plus a Journey panel that lists personal progress and earned titles. Turning that ledger into four original clubs with three collective goals each gives players a club identity and long-horizon goals without new world state, snapshot/room fields, HTML, CSS or key bindings. Club identity and progress live in the browser profile next to badges and achievements and are client-local (the same trust model); goals pay only the existing Rare Candy reward path, once per goal per profile. Team-mode cooperative play is already served by Team Challenges and Shared Survey Rallies; this slice adds the club layer that persists across sessions.

## Module (`shared/clubs.js`)

- `CLUBS`: four frozen original clubs, each `{ id, n, motto, goals: [3 frozen { k, label, need }] }`:
  - `trailblazers` - Trailblazers, "Every road is a promise.": badges 2, trails 2, champs 1.
  - `collectors` - Collectors' Circle, "Nothing lost, everything kept.": catches 25, shinies 1, wins 10.
  - `iron-league` - Iron League, "Stronger every round.": kos 100, wins 15, raids 3.
  - `horizon` - Horizon Club, "One more ridge.": catches 40, badges 5, champs 2.
- `CLUB_RULE` is the player-facing rule text; `CLUB_FEED.joined(name, motto)`, `.left()` and `.claim(name, label)` produce the narration lines.
- `clubFor(id)` resolves a club by exact string id, returning null for anything else.
- `clubDefaults(saved)` sanitizes a saved ledger `{ club, claimed }`: `club` must be one of the four ids else `''`; `claimed` keeps own keys for known clubs whose values are arrays, rewritten to a 3-element mask where `1` or `true` becomes `1` and everything else `0`. Non-objects yield `{ club: '', claimed: {} }`; inherited/`__proto__` payloads are ignored.
- `clubStats(profile)` totals `{ badges, champs, trails, catches, shinies, kos, wins, raids }` from the profile object: badge arrays are summed, champion counts summed, Trail Chapters counted when `claimed` is `1` or `true` (legacy), catches summed from `caught`, shinies counted as the union of truthy (`1`/`true`) `shiny` roots and `lines` roots with at least 10 catches (matching the 10-catch shiny unlock), and KOs/wins/raids read as non-negative integers. Non-objects and junk values become 0; inputs are never mutated.
- `clubProgress(ledger, profile)` returns null when no valid club is active; otherwise `{ id, name, motto, goals: [{ k, label, need, have, done, claimed }], done, total: 3, complete }` with `have` clamped to `[0, need]` and `claimed` read from the 3-bit mask. It is read-only.
- `clubJoin(ledger, id)` sets the active club for a known id and initialises its mask when absent, returning true; invalid ids/non-plain ledgers return false. `clubLeave(ledger)` clears the active club, keeps masks, returns true for a plain ledger. `clubClaim(ledger, index, profile)` returns true only the first time a completed goal of the active club is claimed, setting the bit; invalid indices/clubs/incomplete/already-claimed goals return false.

## Wiring

- `public/js/profile.js`: imports `clubDefaults` via a relative path and sets `this.p.clubs = clubDefaults(this.p.clubs)` after the achievement ledger in the constructor, so legacy/malformed profiles normalize on load.
- `public/js/main.js`:
  - Imports the club helpers. `tryClubs(me)` normalizes the ledger, computes progress, returns early without claiming when the player is missing/dead or in Battle Royale (`runMode === 'br' || me.mode === 'br'`), then for each completed unclaimed goal calls `clubClaim`; on success it calls `src.reward('candy')`, narrates `CLUB_FEED.claim(...)` via `say` and `feed(..., true)`, and saves the profile after any claim. It returns the refreshed progress.
  - Called from the per-second tick after `tryAchievements(me)` and before `renderQuests()`, and from the badge/champion event branch after `tryAchievements(me)` and before `profile.save()`.
  - `openJourney` nests a Club `jRow` after the Milestones rows and before the region list: the club name/motto/goal count (or `No club joined - pick one below`), a bar of `Join <club>` buttons (active labelled `Current: <club>` and disabled), a `Leave club` button when active, and one dim progress line per goal (`[x]`/`[ ] label have/need` with `(reward claimed)` when claimed). Joining/leaving marks the profile dirty, saves, narrates via `CLUB_FEED`, and rebuilds Journey.
  - `card()` appends `Club: <name>` to the Info card only when a valid club is active.
- No changes to `shared/world/*`, `shared/sim.js`, `server/*`, `public/js/offline.js`, `public/js/net.js`, `public/index.html`, CSS or key bindings.

## Rewards, balance and anti-farm

Each of the 12 goals (4 clubs x 3) pays exactly one Rare Candy through `src.reward('candy')` on first claim while alive, for a lifetime maximum of 12 across all clubs. Thresholds are reachable in normal play (2 badges, 25 catches, 10 wins, 100 KOs, 1 league, etc.), and totals are monotone profile counters: progress can only advance within a profile, and claim bits are sticky even if data changes. Dead players defer claims to the next tick so the orb is never dropped on a corpse; Battle Royale skips claims. Switching clubs is free and retains claimed masks, so joining a club never locks the player out of another. No EXP or other rewards are granted, and the module draws zero world RNG and touches no world state.

## Tests and follow-ups

`test/clubs.test.mjs` (12 tests): frozen module/club goals/feeds/clubFor and source purity; ledger sanitizer including inherited and `__proto__` payloads; `clubStats` totals, 10-catch shiny union, legacy shapes and non-mutation; join/leave/progress validation and read-only behavior; partial and complete progress per club with clamping; once-only claims and invalid indices; all 12 claims across JSON round-trips and sticky masks with dropped stats; club switching preserving independent masks; `Profile` load normalization with stubbed `localStorage`; client-side isolation (no club keys in world snapshot/mine, zero RNG/seed usage); `main.js` wiring (import, `tryClubs` order in tick/badge before save, `src.reward('candy')`, dead/BR guard, Journey Join/Leave row, Info club line, unchanged HTML); and growing profile totals reaching thresholds in order. Local: 12/12; companion batch 190/190; `tsc` exit 0.

Limits: clubs are profile-local identity only - no shared LAN club totals/member lists, no chat/invites, no emblem art or showcase page, no timestamps, and goals draw from profile totals rather than live world state. Follow-ups (`BR-CLUBS-S2`): club emblems/showcase, LAN club totals and member lists, weekly club objectives, club-only cosmetics, invites/chat, and club achievements.
