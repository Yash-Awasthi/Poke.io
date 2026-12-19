# Clubs and collective goals

Players can join one of four original clubs from the Journey panel. Each club has three collective goals tracked from profile totals; completing a goal pays one Rare Candy once while the player is alive. Design record: `docs/loop/designs/clubs.md`.

## Clubs

| Club               | Motto                          | Goals                                                                     |
| ------------------ | ------------------------------ | ------------------------------------------------------------------------- |
| Trailblazers       | Every road is a promise.       | Earn 2 gym badges · Finish 2 Trail Chapters · Conquer 1 league            |
| Collectors' Circle | Nothing lost, everything kept. | Catch 25 Pokémon · Unlock a shiny Pokémon · Win 10 duels or battles       |
| Iron League        | Stronger every round.          | Knock out 100 Pokémon · Win 15 duels or battles · Clear 3 legendary raids |
| Horizon Club       | One more ridge.                | Catch 40 Pokémon · Earn 5 gym badges · Conquer 2 leagues                  |

Goal totals come from existing profile records: summed gym badge arrays, summed league champion counts, claimed Trail Chapters, total catches (`caught` counts), shiny unlocks (either a truthy `shiny` entry or 10 catches of a line through `lines`), KOs, wins and raids. Nothing is read from the live world, so progress survives respawns, reloads and sessions.

## Joining, switching and claiming

- Open the Journey panel (`J`). The Club row lists the four `Join <club>` buttons (the active club is disabled and labelled `Current: <club>`), a `Leave club` button when a club is active, and one progress line per goal (`[x]` / `[ ]` label have/need; claimed goals add `(reward claimed)`).
- Joining or switching clubs sets the active club in `profile.p.clubs` and initialises its 3-bit claimed mask. Leaving clears the active club but keeps every claimed mask, so re-joining never loses credit.
- `tryClubs(me)` runs each per-second tick after the achievement check and in the badge/champion event branch, before `profile.save()`. When a club goal is complete and unclaimed and the player is alive in a non-Battle-Royale run, it marks that goal claimed, calls `src.reward('candy')` (the normal Rare Candy orb drop), narrates `<Club> club goal complete: <goal>!` in the dialog and feed, and saves the profile. Dead players defer to the next tick, and LAN Battle Royale or offline Battle Royale skip claims.
- Each of the 12 goals pays at most once for the profile's lifetime; the claim bit is sticky even if totals later change. Finishing all three goals of a club shows `3/3`; switching clubs lets you work on another club's goals with the same profile totals.

## Ledger and sanitizing

`profile.p.clubs` is `{ club: '<clubId>' | '', claimed: { [clubId]: [0|1, 0|1, 0|1] } }`, normalized on load by `clubDefaults`:

- Non-objects become `{ club: '', claimed: {} }`.
- `club` must be one of the four known club ids, else `''`.
- `claimed` keeps only own keys for known club ids; each value must be an array and is rewritten to exactly three bits where `1` or `true` becomes `1` and anything else `0`.
- Inherited keys and `__proto__`/`constructor` payloads are dropped. The ledger is client-local like badges, trails, achievements and titles and is never used for authority over the world.

## Where to see it

- Journey panel: Club row with join/leave buttons and goal progress lines.
- Info card (`I`): appends `Club: <name>` when a club is active.
- Unlocks: `Joined <Club>: <motto>` on join, `Left the club.` on leave, and `<Club> club goal complete: <goal>!` plus a Rare Candy orb on each first claim.

## Developer reference

- `shared/clubs.js`: `CLUBS` (4 frozen clubs with 3 frozen `{ k, label, need }` goals each), `CLUB_RULE`, `CLUB_FEED` (`joined`, `left`, `claim`), `clubFor(id)`, `clubDefaults(saved)`, `clubStats(profile)`, `clubProgress(ledger, profile)`, `clubJoin(ledger, id)`, `clubLeave(ledger)`, `clubClaim(ledger, index, profile)`. Pure module: no DOM, clocks, seeds or world RNG.
- `public/js/profile.js`: normalizes `p.clubs` on construction.
- `public/js/main.js`: `tryClubs(me)` + per-second and badge-branch calls before `profile.save()`; Journey club row, join/leave buttons and goal lines in `openJourney`; `Club: <name>` line in `card()`.
- No changes to `shared/world/*`, `shared/sim.js`, `server/*`, `offline.js`, `net.js`, `public/index.html`, CSS or keys.
- Tests: `node --test test/clubs.test.mjs` (12 tests covering the frozen module/feeds/source purity, ledger sanitizer including prototype payloads, profile stat totals including 10-catch shiny unlocks and legacy shapes, join/leave/progress validation and read-only behavior, per-club clamping/completion, once-only claims and invalid indices, all 12 goals across JSON round-trips, club switching and sticky masks, `Profile` load normalization with stubbed storage, client-side world/RNG isolation, `main.js` wiring/save order/reward path, and threshold progression).
- Follow-ups (`BR-CLUBS-S2`): club emblems/showcase, shared LAN club totals and member lists, weekly club objectives, club-only cosmetics, club invites/chat, and club achievements.
