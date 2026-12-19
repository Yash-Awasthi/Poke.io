# Social systems design: trading, friendly duels and team challenges (BR-SOCIAL)

Binding requirement: `user_requirement.md` item 27 - "Trading, friendly duels and team challenges."

Status: first slice landed in iteration 30. Core: `shared/social.js` (pure constants, feeds and spar helpers) and `shared/world/social.js` (`WorldSocial` mixin). Wiring: `shared/sim.js`, `shared/world/{core,movement,combat,snapshot}.js`, `server/room.mjs`, `public/js/{offline,net,main}.js`, `test/social.test.mjs`.

## Why these three actions

Item 27 asks for trading, friendly duels and team challenges. The sim already stores bench partners per player, bond (`gainBond` / `clampBond`), teams (`teams` mode with `red`/`blue` sides and bot teammates), KO events in `combat.ko`, and a validated room action pipeline. The first slice uses all of those directly: trading swaps first benched partners between nearby humans; friendly duels compare a deterministic team-power score and heal/bond both trainers; team challenges are a 90-second KO race between the red and blue teams in team mode. Everything is server-authoritative on the shared world, needs one room message type (`social`), adds only a conditional root `tc` snapshot field (plus room meta `tc`) for the team race, and draws zero main-RNG values.

## Module (`shared/social.js`)

- `SOCIAL = Object.freeze({ tradeRange: 220, duelRange: 240, teamRange: 260, tradeCd: 15, friendlyCd: 15, teamCd: 120, teamTime: 90, teamNeed: 10, friendlyHeal: 0.15, winnerBond: 2, loserBond: 1, teamExp: 4, teamBond: 3 })`. (`teamRange` is reserved for follow-up team-invite targeting; the current team challenge is world-wide in team mode.)
- `SOCIAL_RULE`, `SOCIAL_FEED` (`traded`, `tradeDone`, `duel`, `duelWin`, `duelLose`, `noTarget`, `needBench`, `busy`, `cool`, `needTeam`, `teamStart`, `teamWin`, `teamTimeout`, `teamOdd`, `teamCool`, `teamActive`, `teamReward`), `teamName(team)` (`Team Red`/`Team Blue`), `hash32` (shared FNV-1a).
- `sparScore({ lvl, bench, bond, hpRatio, kos })`: `round((lvl*6 + bench*8 + bond/32 + hpRatio*12 + kos) * 100) / 100`, with non-finite inputs clamped/defaulted (level >= 1, bench >= 0, hpRatio in [0, 1]).
- `sparWinner(seed, idA, idB, scoreA, scoreB)`: returns 0 when A's score is higher, 1 when B's is higher, otherwise `hash32(seed, 'spar', minId, maxId) % 2` mapped back to argument order so the tie-break is deterministic for a player pair regardless of who initiated.

## World mixin (`shared/world/social.js`)

Shared helpers: `socialReady(p)` requires a living non-wild, non-NPC, non-bot player in a non-BR, unfinished world not in a catch duel or race; `socialTarget(p, id, range)` resolves another ready human within Euclidean range; `socialBond(p, amt)` uses `gainBond` when available (so bond-tier recalculations and tier announcements run) and falls back to `clampBond`; `stepSocialTimers(p, dt)` decrements `tradeCd` and `friendlyCd` on every movement step.

### Trading (`tradeWith(p, id)`)

Refuses unless `socialReady(p)`, `p.tradeCd <= 0`, a ready target within `tradeRange` (220 px), `q.tradeCd <= 0`, and both have at least one benched partner (`party[0]`). Swaps `p.party[0]` and `q.party[0]`, clears both partner-assist cooldowns (`supCds = []`, `supT = 0`) because bench indexes changed, sets `tradeCd = 15` on both, emits personal `Traded X for Y!` lines and a positioned feed `A traded X to B for Y!`. No items, money, levels or RNG change. Refusals post a personal line (`No trainer nearby.`, `Both trainers need a benched partner to trade.`, cooldown line).

### Friendly duels (`friendlyDuelWith(p, id)`)

Refuses unless `socialReady(p)`, `p.friendlyCd <= 0`, a ready target within `duelRange` (240 px) and `q.friendlyCd <= 0`. Computes `sparScore` for both from active level, bench count, bond, HP ratio and kills, decides the winner via `sparWinner`, heals both 15% max HP, grants the winner +2 bond and the loser +1 via `socialBond`, increments both players' `friendlyWins` / `friendlyLosses`, sets `friendlyCd = 15` on both, and emits personal win/lose lines plus a positioned feed with both scores. It is a deterministic spar, not a real-time PvP battle (a full PvP duel is a follow-up).

### Team challenges (`startTeamChallenge(p)` / `stepTeamChallenge(dt)` / `scoreTeamChallenge` / `finishTeamChallenge`)

`startTeamChallenge(p)` requires `socialReady(p)`, `teamsOn`, no active `this.tc`, `tcCd <= 0`, `p.team` in `red`/`blue`, and at least one other living non-wild, non-NPC trainer on the opposing team. It creates `this.tc = { t: 0, lim: 90, need: 10, score: { red: 0, blue: 0 }, startedBy: p.id }` and emits the positioned start feed. `WorldCore.tick` calls `stepTeamChallenge(dt)` every tick: it decrements `tcCd` by `dt`; with no active challenge it returns; a finished round or lost team mode cancels `tc` and sets `tcCd = 120`; otherwise it advances `tc.t`, awards the win when either team reaches `need` (red checked before blue, deterministic since only one KO is scored per call), times out at `lim` with no reward and a timeout feed, and sets `tcCd = 120` on every ending. `combat.ko` calls `scoreTeamChallenge(killer)` while `this.tc` exists: kills by non-wild, non-NPC trainers with a valid team count (offline bot teammates count too, so team mode works with bots). `finishTeamChallenge(team)` clears `tc`, sets `tcCd = 120`, and for each living non-wild, non-NPC member of the winning team grants `lvlChunk(p) * 4` EXP via `gain` and +3 bond via `socialBond`, posts a personal reward line for non-bots, and a positioned winning feed.

## Snapshot, room and client

- `snapshot()` root adds `tc: { t, lim, need, red, blue }` only while a Team Challenge is active (conditional spread after `ex`); idle snapshots and hashes are unchanged. No row or `mine()` fields are added; social state is otherwise on the player/world (`tradeCd`, `friendlyCd`, `friendlyWins`, `friendlyLosses`). `server/room.mjs` appends `tc: snap.tc` to the encoded meta JSON (undefined omitted while idle).
- `server/room.mjs` adds schema `social: m => m.op === 'team' || ((m.op === 'trade' || m.op === 'duel') && Number.isInteger(m.id) && m.id > 0)` and action `social: (m, p) => world.socialAction(p, m.op, m.id)`. Malformed ops/ids are rejected and counted; spectators never reach actions.
- `public/js/offline.js` adds `social(op, id)` calling `world.socialAction(me, op, id)`; `public/js/net.js` sends `{ t: 'social', op, id }`.
- `public/js/main.js` imports `SOCIAL`; `nearestHuman(range)` picks the nearest living human row (excluding wild, NPC, bot, dead) from the current snapshot within range; `socialWith(op, range)` sends the trade/duel action for that target. `KeyV` triggers trade (220 px), `KeyU` friendly duel (240 px) and `KeyY` team challenge inside the existing guarded keydown chain. The `setOnce('st')` status key includes the active `tc` score/timer and renders a `TEAM r/10 - b/10 Ns` badge; `renderMapPanel` adds a Team Challenge score line or the social key hint. No HTML, CSS, `#tools`/`#touchBar` or button changes.
- The renderer is unchanged; Team Challenges are world-wide score races shown in the HUD badge, map panel and feed.

## Determinism, balance and anti-farm

All three actions draw zero main-RNG values and run purely on player/world state and `dt`. Trades are a pure swap (no value created beyond bench repositioning), friendly duels only heal up to 15% max HP (far below camp huddle/cot and town healing) and add 2/1 bond on a 15-second cooldown, and Team Challenges pay `4 x level-chunk` EXP and +3 bond to the winning team once per 120-second cooldown with a 10-KO target; `gainBond` recalculates stats on tier changes. None of the actions reward idle play, and a Team Challenge requires a second team present. No new persistent profile ledger keys are introduced in S1.

## Tests and follow-ups

`test/social.test.mjs` (12 tests): frozen pure module/feeds/spar helpers/source purity; trade guards, swap, assist reset, cooldowns, fx and zero RNG; trade cooldown ticking via `stepSocialTimers`/`step`; friendly duel guards, stronger-side win, 15% heals, bond +2/+1, counters, cooldowns, fx; equal-score seed determinism and refusal states; team challenge guards (no team mode, one-team odd, dead/bot/duel/race/over/BR, busy, cooldown); KO scoring via `combat.ko` including bot teammates and wild kills not scoring; winning-team reward (EXP/bond/feed/txt), loser unpaid, second finish no-op; timeout, cooldown tick, cancel on round over or lost team mode; snapshot root/meta conditional `tc`, mine unchanged, room encode, room social actions/schema/spectator; zero RNG draw accounting and same-seed determinism; and client/room source wiring (imports, `nearestHuman`/`socialWith`, `KeyV`/`KeyU`/`KeyY`, HUD badge, map line, wrappers, schema, hooks, no HTML changes). Local: 12/12; companion batch 166/166; `tsc` exit 0.

Limits: friendly duels are deterministic score spars rather than real-time PvP fights; trades swap only the first benched partner with no confirmation UI or item trading; Team Challenges are a KO race in team mode only; social actions are not recorded in replay logs; touch/gamepad controls are not added yet. Follow-ups (`BR-SOCIAL-S2`): item/multi-partner trades with confirmation, real PvP friendly duels, more team challenge modes (orbs/sites/relics/camps), invite UI and touch/gamepad buttons, trade history, replay recording, and social achievements.
