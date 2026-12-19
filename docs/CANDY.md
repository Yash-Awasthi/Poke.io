# Species candy

Species candy is the per-line progression currency of requirement item 16 (BR-EGGS-b). Catching, hatching and completing quests earn candy for that species' evolution line; spending 10 candy raises the line's starting level by +1, up to +5. The ledger lives in the browser profile (`profile.p.candy` counts, `profile.p.candyLv` purchased bonuses). Design record: `docs/loop/designs/research-candy.md`.

## Gains and spending

| Source                                       | Candy                               |
| -------------------------------------------- | ----------------------------------- |
| Catch a species line (`Profile.caught`)      | +2 for the line's base species root |
| Hatch an egg (`onFx` hatch, hatched species) | +3 for the line root                |
| Complete a rotating quest (`questDone`)      | +5 for the active species line root |

Spending: `Profile.candyBuy(sp)` costs `CANDY.cost = 10` candy for the line root and raises its starting-level bonus by 1, up to `CANDY.maxBonus = 5`. Starting level is `CANDY.startLevel + bonus` (Lv5 base, Lv6..Lv10 with bonuses). Counts and bonuses are per evolution line (root species), so Charmander and Charmeleon share one pool.

## Where it applies

- `spawnChoice()` adds `start: profile.candyBonus(sp)` to the client join options when nonzero (offline and LAN).
- `server/room.mjs` `cleanOpts` accepts `start` as a finite number, floors it and clamps it to `0..5`, including it only when nonzero (legacy `{mastery, shiny}` shape unchanged).
- `WorldProgression.reset` applies the clamped start bonus to human spawns and respawns (5 + bonus, max level 10 for the bonus path), so moves/EXP/max HP all derive from the higher level. Bots, NPCs and wilds ignore it.
- The species card (`card()` in `main.js`) shows `Species candy: N - starting level LvX (+b/5)` and a disabled/enabled `Spend 10 candy (+1 start)` button that calls `profile.candyBuy`, narrates, saves and refreshes the card.

## Module (`shared/candy.js`)

Pure and frozen; no DOM, clocks, RNG or imports:

- `CANDY { catch 2, hatch 3, quest 5, cost 10, maxBonus 5, startLevel 5, cap 999999 }`.
- `CANDY_RULE`, `CANDY_FEED.gain/spend/low/max`.
- `candyDefaults(saved)` / `candyLevelDefaults(saved)`: own-key sanitizers (lowercase species-id keys only, integers, non-negative; counts capped, bonuses 0..5; prototype-polluted and junk keys dropped).
- `candyCount(candy, root)`, `candyBonus(levels, root)`, `candyStartLevel(levels, root)`.
- `candyAdd(candy, root, n)`: integer positive gains only, returns the amount actually added, capped.
- `candyBuy(candy, levels, root)`: validates root and both maps; rejects with `reason: 'max' | 'candy' | 'invalid'` without mutating on failure; on success subtracts cost, deletes a zero entry, increments bonus, returns `{ ok: true, level, startLevel, left }`.

## Profile (`public/js/profile.js`)

- Constructor normalizes `p.candy`, `p.candyLv` and `p.research` from saved localStorage.
- Methods: `candy(sp)`, `candyBonus(sp)`, `candyStart(sp)` (all root-based), `candyAdd(sp, n)` (marks dirty on gain), `candyBuy(sp)` (normalizes then spends, marks dirty on success).
- `caught(sp, shiny)` also adds `CANDY.catch` to the line root (dirty already set).

## Developer reference

- `shared/candy.js`: constants, feeds, sanitizers, count/bonus/start helpers, `candyAdd`, `candyBuy`.
- `public/js/profile.js`: sanitization + candy methods + catch candy integration.
- `shared/world/progression.js`: `reset` applies the clamped `opts.start` bonus for humans.
- `server/room.mjs`: `cleanOpts` trust model for `start` on join/respawn.
- `public/js/main.js`: spawn options, catch/hatch/quest candy gains, species-card candy line and spend button.
- Tests: `node --test test/candy.test.mjs` (12 tests covering constants/purity, sanitizers, `candyAdd`, `candyBuy` success/failure/stacking/max, Profile normalization, catch/hatch/quest gains and line roots, save/reload round-trip, starting-level application/respawn/bot/wild guards, cleanOpts bounds, room join/respawn propagation, duel fx markers, and client/docs wiring).

## Follow-ups

Candy for trading/gifts, per-species (not just line-level) cosmetics, candy-boosted eggs or hatch bonuses, and a dedicated candy shop UI are queued for `BR-EGGS-S2`.
