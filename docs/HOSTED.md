# Player-hosted tournaments and shared surveys

Any living trainer can host two events for the players around them: a four-entrant arena tournament and a Shared Survey Rally at a hidden exploration site. Both are world-authoritative, deterministic and draw zero main-RNG values. Design record: `docs/loop/designs/hosted.md`.

## Hosted arena tournament

Press `H` (or send `{ t: 'hosted', op: 'tournament' }`). The host must be a living human, off the 90-second hosting cooldown, not in Battle Royale, a finished round, a duel or a race, not currently in a survey, and there must be four eligible entrants within 320 px: the host, then nearby living humans by distance and id, then nearby bots by distance and id. Humans who are dead, duelling or racing are skipped.

The bracket is single-elimination for four entrants: semifinal 1 (seats 1 and 2), semifinal 2 (seats 3 and 4), then the final. Each match compares the shared `sparScore` from `shared/social.js` (active level, bench size, bond, HP ratio and KOs); equal scores use the pure hash tie-break salted by the world seed and tournament sequence number, so the same seed and entrants always produce the same bracket.

- Champion: gains `6 x level-chunk` EXP through `gain` and 3 bond through `gainBond`; personal line `Tournament: you are the champion!`.
- Runner-up: gains 1 bond; personal line `Tournament: reached the final.`.
- Semifinal losers: personal line `Tournament: eliminated in the semifinal.`.
- Feed: `<host> hosted a 4-trainer tournament!` and `<champion> won the hosted tournament, beating <runner> in the final!` (positioned at the champion).
- Hosting then goes on a 90-second cooldown that ticks down with simulation `dt`.

## Shared Survey Rally

Stand at a hidden exploration site (within 140 px) and press `N` (or send `{ t: 'hosted', op: 'survey' }`). The host must be a living human, off the 90-second hosting cooldown and not in another survey. The rally starts at the site with a 60-second timer, a target of 2 discoveries, the host as the first member and a feed line naming the host and site.

- Living humans within 300 px of the site join automatically on the next tick and post `<name> joined the survey!`. Bots, wilds, NPCs and the dead never join.
- Every new exploration site or relic discovered by a living member advances the rally by one and posts `Survey find n/2 by <name>!`. Non-member discoveries and repeat visits do not count.
- When the target is reached, the rally clears: each living member credited with at least one find gains `6 x level-chunk` EXP and 2 bond (if somehow nobody has credit, all living members are paid), the feed announces `Shared survey cleared near <site>! <names> found every spot.` at the site, and hosting goes on its 90-second cooldown.
- At 60 seconds the rally ends with `The Shared Survey near <site> ran out of time.` and no reward. If no living member remains, or the world enters Battle Royale or finishes, it ends with `... ended with no one exploring.` and no reward.

## Where to see it

- HUD status badge while a survey runs: `SURVEY have/need Ns`.
- World map panel: `Shared Survey: have/need found - Ns left` while active, otherwise the hint `Host: H tournament, N survey rally at a hidden site`.
- Snapshot root gains `sv: { x, y, r, site, region, have, need, members, t, lim }` only while a survey is active (room meta `sv`), so idle snapshots and hashes are unchanged. No player row or `mine()` fields are added. Tournaments resolve instantly and are announced through the feed and personal lines.

## LAN

The room schema accepts `{ t: 'hosted', op: 'tournament' }` or `{ op: 'survey' }` and calls `world.hostedAction(player, op)`; other ops are rejected and counted, and spectators never reach actions. Offline play calls the same method through `src.hosted(op)`.

## Developer reference

- `shared/hosted.js`: `HOSTED { hostRange: 320, surveyRange: 300, siteRange: 140, tourneySize: 4, tourneyCooldown: 90, surveyTime: 60, surveyNeed: 2, surveyCooldown: 90, tourneyExp: 6, tourneyBond: 3, runnerBond: 1, surveyExp: 6, surveyBond: 2 }`, `HOSTED_RULE`, `HOSTED_FEED`, `hash32`, `bracketSeeds(size)`, `hostedSeed(seed, seq)`. Pure module; the world mixin reuses `sparScore`/`sparWinner` from `shared/social.js`.
- `shared/world/hosted.js`: `WorldHosted` mixin (`hostedReady`, `hostedAction`, `hostedSiteAt`, `surveyMembers`, `surveySnapshot`, `hostTournament`, `startSurvey`, `noteSurveyDiscovery`, `clearSurvey`, `endSurvey`, `stepHosted`), chained inside `WorldSocial` in `shared/sim.js`.
- Wiring: `shared/world/core.js` (`this.survey = null`, `this.hostCd = 0`, `this.hostSeq = 0`; tick captures `disc`/`relics` lengths around `stepSites`/`stepRelics` and calls `noteSurveyDiscovery(p)` when a member discovers something; `stepHosted(dt)` runs every tick), `shared/world/snapshot.js` (root `sv` only while active), `server/room.mjs` (`hosted` schema/action + meta `sv`), `public/js/offline.js` and `public/js/net.js` (`hosted(op)`), `public/js/main.js` (`KeyH`/`KeyN`, HUD badge, map line). No HTML/CSS/button changes.
- Tests: `node --test test/hosted.test.mjs` (12 tests covering the pure module/feeds/bracket helpers, tournament guards, bracket resolution and champion/runner rewards, bot seat filling and same-seed determinism, equal-strength seeded repeatability, survey start guards and cooldown ticking, auto-join/ignore/cancel rules, discovery clears with finder-only payouts and fallback, real tick discovery wiring for sites and relics, snapshot/meta/room encoding and room actions/spectator isolation, zero RNG/determinism, and client/room wiring).
- Follow-ups (`BR-HOSTED-S2`): host-configurable rules and entry fees/prizes, human-only or open registration windows, real-time tournament battles, scheduled shared exploration events with world announcements, hosted event history/leaderboards, invite UI and touch/gamepad buttons, and replay recording.
