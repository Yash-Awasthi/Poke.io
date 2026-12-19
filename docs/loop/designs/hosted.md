# Player-hosted tournaments and shared exploration events design (BR-HOSTED)

Binding requirement: `user_requirement.md` item 28 - "Player-hosted tournaments and shared exploration events."

Status: first slice landed in iteration 31. Core: `shared/hosted.js` (pure constants, feeds, bracket/seed helpers) and `shared/world/hosted.js` (`WorldHosted` mixin). Wiring: `shared/sim.js`, `shared/world/{core,snapshot}.js`, `server/room.mjs`, `public/js/{offline,net,main}.js`, `test/hosted.test.mjs`.

## Why these two events

Item 28 asks for player-hosted tournaments and shared exploration events. The world already has deterministic team-power scoring (`sparScore`/`sparWinner` from the social slice), hidden exploration sites and relics with tick-driven discovery, and a validated room action pipeline. The first slice lets any living trainer host two events on the shared world:

- **Hosted arena tournament** resolves instantly a four-entrant single-elimination bracket among nearby trainers and bots, paying the champion EXP and bond and the runner-up bond.
- **Shared Survey Rally** starts at a hidden exploration site as a 60-second co-op event: nearby humans join automatically and the first two new site or relic discoveries by members clear it for finder EXP and bond.

Both are deterministic, zero main-RNG draws, LAN-capable through one room message type (`hosted`), and add only a conditional root `sv` snapshot field (plus room meta `sv`) for the survey; the tournament has no persistent world state. No HTML, CSS or toolbar changes are needed.

## Module (`shared/hosted.js`)

`HOSTED = Object.freeze({ hostRange: 320, surveyRange: 300, siteRange: 140, tourneySize: 4, tourneyCooldown: 90, surveyTime: 60, surveyNeed: 2, surveyCooldown: 90, tourneyExp: 6, tourneyBond: 3, runnerBond: 1, surveyExp: 6, surveyBond: 2 })`.

`HOSTED_RULE` and `HOSTED_FEED` hold the player-facing text (`tourneyStart`, `tourneyWin`, `tourneyFinal`, `tourneySemi`, `tourneyChamp`, `needFour`, `cool`, `busy`, `surveyNoSite`, `surveyStart`, `surveyJoin`, `surveyFound`, `surveyClear`, `surveyTimeout`, `surveyLeft`, `surveyReward`). `hash32` is the shared FNV-1a helper. `bracketSeeds(4)` returns the two semifinal pairs `[[0, 1], [2, 3]]` (2 entrants -> `[[0, 1]]`, otherwise empty) as frozen pairs. `hostedSeed(seed, seq)` mixes the world seed with the tournament sequence number through the 32-bit golden-ratio constant so each hosted bracket gets its own deterministic salt. The module has no DOM, clocks, seeds read from globals, or RNG.

## World mixin (`shared/world/hosted.js`)

`hostedReady(p)` requires a living human, not wild/NPC/bot, in a non-Battle-Royale unfinished world, not duelling or racing. `hostedAction(p, op)` dispatches `tournament` to `hostTournament` and `survey` to `startSurvey`. `hostedSiteAt(p)` finds the nearest exploration site within `siteRange` (140 px). `hostedBond(p, amt)` uses `gainBond` when available (so bond-tier recalculations/announcements run) and falls back to `clampBond`.

### Hosted arena tournament (`hostTournament(p)`)

Refuses unless `hostedReady(p)`, no survey is active (`busy`), `hostCd <= 0` (`cool Ns`), and at least four eligible entrants are within `hostRange` (320 px) of the host (`needFour`). Entrants are the host first, then nearby living humans by distance and id, then nearby bots by distance and id; dead/wild/NPC trainers are skipped, and non-bot entrants in a duel or race are skipped. For four seats `[e0, e1, e2, e3]`, seeded `sparScore` values and `sparWinner` decide semifinal 1 (e0 vs e1 with salt), semifinal 2 (e2 vs e3 with `salt ^ 0x5bd1e995`) and the final (winners with `salt ^ 0xa5a5a5a5`). The champion gains `lvlChunk * 6` EXP through `gain` and 3 bond; the runner-up gains 1 bond; every entrant gets a personal result line (`tourneyChamp`/`tourneyFinal`/`tourneySemi`); the feed posts the start line at the host and the win line with both finalists at the champion. Hosting sets `hostCd = 90`; `++hostSeq` makes each new bracket deterministic but distinct. No state is stored on players and no RNG is drawn.

### Shared Survey Rally (`startSurvey(p)` / `stepHosted(dt)` / `noteSurveyDiscovery(p)` / `clearSurvey` / `endSurvey`)

`startSurvey(p)` refuses unless `hostedReady(p)`, no survey is active (`busy`), `hostCd <= 0` (`cool Ns`), and a site is within 140 px (`surveyNoSite`). It stores `this.survey = { t: 0, lim: 60, need: 2, have: 0, x, y, site, siteName, region, members: Set([p.id]), foundBy: [] }` and posts the start txt and a positioned feed.

`stepHosted(dt)` runs every tick from `WorldCore.tick`: it decrements `hostCd` by `dt` for all players with an epsilon snap to 0; with no survey it returns; otherwise it cancels on a finished round or Battle Royale (`endSurvey('left')`), advances `s.t += dt`, auto-joins every living human within 300 px of the site (`surveyJoin` txt), ends with `left` when no living member remains, and times out at `t >= lim - 1e-9` with `endSurvey('timeout')`. `endSurvey` clears the survey, sets `hostCd = 90` and posts the positioned timeout or left feed with no reward.

`WorldCore.tick` captures each player's `disc` and `relics` lengths before `stepSites`/`stepRelics`; if either grew while a survey is active it calls `noteSurveyDiscovery(p)` after those steps. `noteSurveyDiscovery` ignores non-members and non-living/bot/wild/NPC players; otherwise it increments `have`, records the finder, posts `Survey find h/2 by <name>!`, and calls `clearSurvey` at the target. `clearSurvey` clears the survey, sets `hostCd = 90`, computes the unique living human finders (falling back to all living human members when nobody has a find), grants each `lvlChunk * 6` EXP through `gain` and 2 bond through `hostedBond`, posts a positioned clear feed naming the finders and site, and a personal reward txt per paid member.

## Snapshot, room and client

- `snapshot()` root adds `sv: { x, y, r, site, region, have, need, members, t, lim }` only while a survey is active (conditional spread after `tc`); idle snapshots and hashes are unchanged. No player row or `mine()` fields are added; tournament results live only in fx. `server/room.mjs` appends `sv: snap.sv` to the encoded meta JSON (undefined omitted while idle).
- `server/room.mjs` adds schema `hosted: m => m.op === 'tournament' || m.op === 'survey'` and action `hosted: (m, p) => world.hostedAction(p, m.op)`. Malformed ops are rejected and counted; spectators never reach actions.
- `public/js/offline.js` adds `hosted(op)` calling `world.hostedAction(me, op)`; `public/js/net.js` sends `{ t: 'hosted', op }`.
- `public/js/main.js` adds `KeyH` (`src.hosted('tournament')`) and `KeyN` (`src.hosted('survey')`) in the existing guarded keydown chain. The `setOnce('st')` status key includes the active survey progress/timer and renders a `SURVEY h/2 Ns` badge; `renderMapPanel` adds a Shared Survey status line or the hint `Host: H tournament, N survey rally at a hidden site`. No HTML, CSS, `#tools`/`#touchBar` or button changes.
- The renderer is unchanged; event visibility comes from the HUD badge, map line and feed/text lines.

## Balance and anti-farm

Tournaments award only `6 x level-chunk` EXP (three quarters of a level) and 3 bond to the champion plus 1 bond to the runner-up, on a 90-second hosting cooldown, and require three nearby eligible entrants (offline bots can fill seats). Survey rallies require standing at a site, pay finders only when two new discoveries occur within 60 s, and share the same 90-second hosting cooldown (starting a survey is refused while cooling). Both use existing `gain`/`gainBond` paths and draw zero main-RNG values; nothing rewards idling or repeat clicks beyond the cooldown.

## Tests and follow-ups

`test/hosted.test.mjs` (12 tests): frozen pure module/feeds/bracket/seed helpers and source purity; tournament guards (need four, out-of-range, blocked hosts, survey busy, cooldown); four-entrant bracket resolution with champion EXP/bond and runner-up bond; bot seat filling + human preference + same-seed determinism; equal-strength bracket determinism and salted sequence variation; survey start guards, timeout and cooldown tick; survey auto-join/exclusion and cancel rules (empty crew, round over, Battle Royale); member discovery progress, finder-only payouts, bystander exclusion and no-finder fallback; real `tick()` wiring through site and relic discoveries; snapshot/meta/room encoding plus room hosted actions, malformed-op rejection and spectator isolation; zero main-RNG draws and same-seed determinism for the hosted flow; and client/room source wiring (`KeyH`/`KeyN`, badge, map line, wrappers, schema/action, core hooks, snapshot spread, unchanged HTML). Local: 12/12; companion batch 178/178; `tsc` exit 0.

Limits: tournaments are instant deterministic arena spars, not real-time battles over a registration window; entrants are auto-selected by proximity (no invite or host-rule configuration); surveys count only new site/relic discoveries by members; events are not recorded in replay logs; touch/gamepad controls are not added. Follow-ups (`BR-HOSTED-S2`): host-configurable rules/entry fees/prizes, open registration windows, real-time tournament battles, scheduled shared exploration events, event history/leaderboards, invite UI and touch buttons, and replay recording.
