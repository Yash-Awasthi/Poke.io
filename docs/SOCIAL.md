# Social: trading, friendly duels and team challenges

Three player-to-player actions work offline and on the LAN: trade a benched partner, spar in a friendly duel, and run a Team Challenge in team mode. All are world-authoritative, deterministic and draw zero main-RNG values. Design record: `docs/loop/designs/social.md`.

## Trading

Stand within 220 px of another trainer and press `V` (or send `{ t: 'social', op: 'trade', id }`). Both trainers must be living humans, not duelling or racing, not in Battle Royale or a finished round, off the 15-second trade cooldown, and each must have at least one benched partner. The trade swaps each trainer's **first benched partner** (`party[0]`), clears both partner-assist cooldowns so the new bench index starts fresh, sets a 15-second cooldown on both, and announces `Ash traded Pikachu to Misty for Bulbasaur!` in the feed with personal `Traded X for Y!` lines. No items, currency or RNG are involved.

## Friendly duels

Stand within 240 px of another trainer and press `U`. Both must be ready and off the 15-second friendly-duel cooldown. Each trainer's team power is scored deterministically from the active level, bench size, bond, current HP ratio and KO count:

`sparScore = round((lvl * 6 + bench * 8 + bond / 32 + hpRatio * 12 + kos) * 100) / 100`

The higher score wins; equal scores are broken by a pure hash of the world seed and the two player ids (stable for the pair). Both trainers heal 15% of max HP, the winner gains 2 bond and the loser gains 1 bond through the normal bond path, win/loss counters update (`friendlyWins` / `friendlyLosses`), both get a 15-second cooldown, each receives a personal result line and the feed announces `Friendly duel: <winner> (<score>) edged out <loser> (<score>)!`.

## Team challenges

In team mode (`teams: true`), press `Y` (or send `{ t: 'social', op: 'team' }`) to start a Team Challenge when your side has a living opposing-team trainer present. The challenge lasts up to 90 seconds; the first team to score 10 KOs wins. Every KO by a trainer on a team (humans and offline bots; wilds and NPCs never score) adds one to that team's count.

- First to 10: the winning team's living members (non-wild, non-NPC) each gain `4 x level-chunk` EXP through the normal gain path and 3 bond; non-bot members receive a personal reward line and the feed announces `<Team> won the Team Challenge!` at the winner's position.
- 90-second timeout: no reward, `The Team Challenge timed out with no winner.`.
- Finishing the round, entering Battle Royale or leaving team mode cancels the challenge with no reward.
- Every end sets a 120-second cooldown that ticks down with simulation `dt`.

A Team Challenge is visible in the world snapshot root as `tc: { t, lim, need, red, blue }` only while active, appears in the room meta, and drives a `TEAM red/need - blue/need Ns` status badge plus a world-map status line.

## Where to see it

- Status badge: `TEAM r/10 - b/10 Ns` while a Team Challenge is active.
- World map panel: Team Challenge score line while active, otherwise the social hint `Social: V trade, U friendly duel with nearest trainer, Y team challenge (team mode)`.
- Feed and personal text lines for every successful trade, duel and team result.

## Developer reference

- `shared/social.js`: `SOCIAL { tradeRange: 220, duelRange: 240, teamRange: 260, tradeCd: 15, friendlyCd: 15, teamCd: 120, teamTime: 90, teamNeed: 10, friendlyHeal: 0.15, winnerBond: 2, loserBond: 1, teamExp: 4, teamBond: 3 }`, `SOCIAL_RULE`, `SOCIAL_FEED`, `teamName`, `hash32`, `sparScore`, `sparWinner`. Pure module.
- `shared/world/social.js`: `WorldSocial` mixin (`socialTarget`, `socialReady`, `stepSocialTimers`, `socialAction`, `tradeWith`, `friendlyDuelWith`, `startTeamChallenge`, `tcSnapshot`, `scoreTeamChallenge`, `finishTeamChallenge`, `stepTeamChallenge`), chained inside `WorldCoop` in `shared/sim.js`.
- Wiring: `shared/world/core.js` (`this.tc = null`, `this.tcCd = 0`, `stepTeamChallenge(dt)` every tick), `shared/world/movement.js` (`stepSocialTimers(p, dt)` at the top of `step`), `shared/world/combat.js` (`ko` calls `scoreTeamChallenge(killer)` while a challenge runs), `shared/world/snapshot.js` (root `tc` only while active), `server/room.mjs` (`social` schema + action, meta `tc`), `public/js/offline.js` and `public/js/net.js` (`social(op, id)`), `public/js/main.js` (`KeyV`/`KeyU`/`KeyY`, `nearestHuman`/`socialWith`, HUD badge, map line). No HTML/CSS/button changes.
- Tests: `node --test test/social.test.mjs` (11 tests covering the pure module/helpers, trade guards and swap/cooldown/reset, trade cooldown ticking, friendly duel guards/outcome/heal/bond/counters, equal-score seed determinism, team challenge guards, KO scoring through `combat.ko`, winner rewards, timeout/cooldown/cancel, snapshot/meta/room encode and room actions/spectator, zero RNG with same-seed determinism, and client/room wiring).
- Follow-ups (`BR-SOCIAL-S2`): multi-partner or item trading with confirm UI, real-time PvP friendly duel battles, team challenge modes beyond the KO race (orbs/sites/relics/camps), invite prompts and touch/gamepad social buttons, trade history, and replay recording of social actions.
