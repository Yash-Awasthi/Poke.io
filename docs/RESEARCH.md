# Daily research

Daily research is the Pokémon GO-like objective layer of requirement item 16 (BR-EGGS-b). Each UTC day brings three deterministic tasks - hatch an egg, walk, and win a friendly duel - and each completed task asks the world for a Pokémon Egg reward once. The ledger lives in the browser profile (`profile.p.research`) and resets at UTC midnight. Design record: `docs/loop/designs/research-candy.md`.

## Rules

- Day key and seed: `dayKey`/`dailySeed` from `shared/daily.js`; research uses `dailySeed(date) ^ 0x9e3779b9` through an LCG.
- Three tasks per day in fixed order:
  - `hatch` - Hatch an egg (need 1)
  - `walk` - Walk N px, where N is folded from the day seed into 300..900
  - `duel` - Win N friendly duel(s), where N is folded from the day seed into 1..2
- Each task's reward is `egg`; completing a task marks it claimed so the reward pays once per day. Progress resets at UTC rollover and the new day's tasks start fresh.
- Events: `{ k: 'hatch' }` from the hatch fx, `{ k: 'walk', d }` from per-frame snapshot movement (deltas above `RESEARCH.jumpMax = 800` px are ignored as teleports; Fly resets the previous snapshot so flight does not count), and `{ k: 'duel' }` from friendly duel win fx.
- Completing a task calls `src.reward('egg')` (the existing reward path: offline world and LAN room, once eggs-a is merged the server grants the egg) and narrates feed/say.

The old rotating quests in `public/js/quests.js` are also deterministic now: their rolls use `dailySeed()` plus profile quest/game counters with the same LCG, so there is no `Math.random` left in the client quest system.

## Module (`shared/research.js`)

Pure, no DOM, no clocks beyond the passed date, no `Math.random`:

- `RESEARCH` frozen constants: `count 3`, `kinds ['hatch','walk','duel']`, `reward 'egg'`, `hatchNeed 1`, `walkMin 300`, `walkMax 900`, `duelMin 1`, `duelMax 2`, `jumpMax 800`.
- `RESEARCH_RULE`, `RESEARCH_FEED.done/label`, `researchTitle(task)`.
- `researchSeed(date)`, `researchPlan(date)` -> frozen-shape task definitions with `id = '<day>:<kind>'`, `day`, `k`, `need`, `reward`.
- `researchDefaults(saved, date)` -> sanitized ledger `{ day, tasks: [{ id, k, need, have, reward, claimed }] }`; same-day progress clamped, claimed only when complete, old/malformed ledgers reset to the day plan.
- `researchEnsure(state, date)` -> keeps the same object on the same day, resets on rollover/malformed shape.
- `researchOn(state, ev, date)` -> advances matching unclaimed tasks (clamped at need; walk deltas must be finite in `(0, jumpMax]`), marks newly completed tasks claimed, returns those completed tasks once.
- `researchRows(state, date)` -> fresh sanitized copies for UI; `researchDoneCount(state, date)`.

## Client (`public/js/research.js`, `public/js/main.js`)

- `Research` wrapper (`ensure`, `rows`, `on`, `label`, `title`) keeps `profile.p.research` on the current UTC day, marks `profile.dirty` on any progress/rollover, and sanitizes on load.
- The Quests panel (`#questList`) renders `Daily research (done/3)` plus a progress row per task (title, progress bar, `have/need`), below the rotating quests.
- Completion handler `researchDone(list)` requests `src.reward('egg')` per completed task, narrates, saves the profile and re-renders.
- Walk events are fed from the render loop using snapshot position deltas (guard `RESEARCH.jumpMax`); the Fly fx handler clears `lastPos` so flight never counts as walking. Hatch fx (`e.k === 'hatch'`, owner) feeds the hatch task and also grants +3 candy for the hatched species. Friendly duel win fx carry `{ duel: 1, win: 1 }`, which feeds the duel task for the local winner.

## Tests and follow-ups

`node --test test/research.test.mjs` (10 tests): module constants/feeds/purity; deterministic plan/day variation and bounds; defaults sanitization and claimed-only-when-complete; `researchOn` events/clamping/once-only/walk jump guard; day rollover and non-mutating rows; `Research` wrapper dirty/rollover/once; JSON round-trip; `quests.js` deterministic source check; profile persistence across reload; reward-once and client/doc wiring.

Research stops (deterministic per-town/chunk visit points with 60 px radius, 120 s cooldown and orb rewards) are optional and deferred to `BR-EGGS-S2`/`BR-RESSTOPS`.
