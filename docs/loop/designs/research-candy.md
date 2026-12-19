# Daily research and species candy design (BR-EGGS-b)

Binding requirement: `user_requirement.md` item 16 - "More creativity and varied systems - eggs, Pokémon GO-like features, and many other mechanics."

Status: landed in iteration 36 (`BR-EGGS-b`, second slice after `BR-EGGS-a`). Pure modules: `shared/research.js` and `shared/candy.js`. Client: `public/js/research.js`, `public/js/quests.js`, `public/js/profile.js`, `public/js/main.js`. World/room: `shared/world/progression.js` (starting-level bonus), `server/room.mjs` (`cleanOpts` start trust model). Tests: `test/research.test.mjs`, `test/candy.test.mjs`.

## Why this slice

The first slice (`BR-EGGS-a`, PR #47) added eggs, the incubator and walking/hatch sources. This slice adds the GO-like loops around it: a deterministic daily research board that pays egg rewards, species candy from catches/hatches/quests with a starting-level spend sink, and deterministic quest rolls (no `Math.random` anywhere in the client quest system).

## Daily research

- `shared/research.js` derives three tasks per UTC day from `dailySeed(date) ^ 0x9e3779b9` through the same LCG family as daily starters: `hatch` (need 1), `walk` (need folded into 300..900 px), `duel` (need 1..2 friendly duel wins). Every task pays `research: 'egg'` once per day.
- Ledger shape in `profile.p.research`: `{ day: 'YYYY-MM-DD', tasks: [{ id: day:kind, k, need, have, reward, claimed }] }`. `researchDefaults` sanitizes legacy/malformed values, clamps same-day progress to `need`, accepts `claimed` only when complete, and resets any other day to that day's fresh plan. `researchEnsure` keeps the same object on the same day and replaces it on rollover/malformed shape.
- `researchOn(state, ev, date)` accepts only:
  - `{ k: 'hatch' }` -> hatch task +1,
  - `{ k: 'walk', d }` -> walk task +d when `d` is finite and `0 < d <= RESEARCH.jumpMax (800)` (teleport guard),
  - `{ k: 'duel', n? }` -> duel task +n (default 1).
    Tasks clamp at `need`; newly completed tasks are marked `claimed` and returned once; claimed tasks never advance/pay again. No RNG is drawn.
- `public/js/research.js` `Research` wrapper keeps the ledger on today's UTC day, marks `profile.dirty` on progress/rollover, and exposes `rows()`/`label()`/`title()` for UI.
- Client hooks (`public/js/main.js`):
  - Walk: per-frame snapshot displacement feeds `research.on({k:'walk', d})`; the fly fx handler sets `lastPos = null` so flight doesn't count; deltas >800 px are ignored by `researchOn`.
  - Duel: `friendlyDuelWith` in `shared/world/social.js` now tags each duelist's txt fx with `{ duel: 1, win: 0|1 }`; the local winner's fx feeds `{k:'duel'}`.
  - Hatch: the owner-side `hatch` fx branch (from eggs-a) feeds `{k:'hatch'}`.
  - Completion: `researchDone(list)` asks `src.reward('egg')` once per completed task (offline world reward / LAN room reward; works fully once eggs-a's egg reward is present), narrates feed/say, saves the profile and re-renders.
  - UI: `#questList` shows `Daily research (done/3)` and one progress row per task (`RESEARCH_FEED.label`, progress bar, `have/need`) under the rotating quests.
- `public/js/quests.js` no longer uses `Math.random`: `questRand(profile)` seeds an LCG from `dailySeed()` plus the profile's `questsDone` and `games` counters, so the same saved profile state rolls the same quests.

## Species candy

- `shared/candy.js`: frozen `CANDY { catch: 2, hatch: 3, quest: 5, cost: 10, maxBonus: 5, startLevel: 5, cap: 999999 }`, `CANDY_RULE`, `CANDY_FEED`, sanitizers `candyDefaults`/`candyLevelDefaults`, read helpers `candyCount`/`candyBonus`/`candyStartLevel`, mutators `candyAdd` and `candyBuy`.
- `profile.p.candy` maps species-line root -> non-negative integer count; `profile.p.candyLv` maps root -> 0..5 purchased bonus. Keys are validated lowercase species ids with prototype names rejected; `Object.hasOwn` guards all reads; mutators are no-ops/refusals on invalid input.
- Gains: `Profile.caught` adds +2 for the line root; hatch fx adds +3 (via `profile.candyAdd(e.sp, CANDY.hatch)`); `questDone` adds +5 for the active species line per completed quest. Each marks the profile dirty.
- Spend: `profile.candyBuy(sp)` costs 10 for +1 starting-level bonus (max +5) and returns `{ ok, level, startLevel, left }` or `{ ok: false, reason: 'candy' | 'max' | 'invalid' }` without mutation on failure.
- Starting level: `CANDY.startLevel + bonus` = 5..10. `spawnChoice()` adds `start` to opts only when nonzero; `room.cleanOpts` floors/clamps `start` to 0..5 and omits it when 0 (legacy shape `{mastery, shiny}` unchanged); `WorldProgression.reset` re-clamps and applies the bonus to humans on spawn and respawn (moves/EXP/max HP derive from the effective level). Bots, NPCs and wilds ignore it.
- UI: the species card shows `Species candy: N - starting level LvX (+b/5)` and a `Spend 10 candy (+1 start)` button (disabled below 10 candy, hidden at max) that calls `profile.candyBuy`, narrates, saves and refreshes the Info panel.

## Optional research stops

Deterministic per-town/chunk research stops (60 px visit radius, 120 s cooldown, orb reward) are optional in the card and are deferred to `BR-EGGS-S2`/`BR-RESSTOPS`; the pure stop placement and cooldown ledger can reuse `hash32` and `profile` patterns established here.

## Determinism, trust and limits

- Research plan/progress and candy ledgers draw no world RNG and are pure functions of the date, profile state and events; same inputs give identical plans/results/JSON.
- The LAN trust model stays bounded: clients may request `start` 0..5 (clamped again in `reset`), `mastery` 0..5, `shiny` boolean; no arbitrary level, species or candy count crosses the wire. Client-side research/candy ledgers are local profile data like quests/achievements/clubs.
- Egg reward requests depend on eggs-a's egg reward path (`World.reward('egg')`, room `REWARDS`); on a branch without eggs-a the request is accepted/ignored without crashing and becomes functional when eggs-a merges.
- Limits: no research stops yet, no candy UI outside the species card/quest rows, no cross-device sync, and no per-species cosmetic candy sinks. Follow-ups in `BR-EGGS-S2` / `BR-RESSTOPS`.

## Tests

- `test/research.test.mjs` (10 tests): constants/feeds/purity; deterministic plan per day, kind order, bounds and variation; defaults sanitization/claimed-only-when-complete; `researchOn` events/clamping/once-only/jump guard; rollover and non-mutating rows; `Research` wrapper dirty/rollover/once; JSON round-trip; `quests.js` deterministic source; profile save/reload persistence; reward-once and client/doc wiring.
- `test/candy.test.mjs` (12 tests): constants/feeds/purity; sanitizers; `candyAdd` bounds; `candyBuy` success/stacks/max/low/invalid; Profile normalization; catch/hatch/quest root gains and dirty; save/reload round-trip; World starting-level/respawn/clamp/bot-wild guards; `cleanOpts` trust model; room join/respawn propagation; friendly duel fx markers; client and doc wiring.
