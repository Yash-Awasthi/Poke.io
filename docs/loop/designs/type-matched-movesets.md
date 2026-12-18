# Type-matched movesets — design specification

Status: build-tick specification (iteration 10), branch `loop/iter-10-br-typemoves`.
Baseline: `4f6ec15` (iteration 9 body-size normalization landed; `npm test` 438 pass / 0 fail).
Scope: binding `user_requirement.md` items 4 and 12 — every Pokémon's moveset uses only moves whose type is one of its current form's types (`BR-TYPEMOVES`).

## 1. Decision

Every move slot of every Pokémon — starting sets, level-up learns, evolution results and temporary Mega/Dynamax/Gmax forms — must match the current form's types. A move matches when it exists in `data/game.json` and `pk.t.includes(m.t)` (`isOwnType`). Dual types accept either type; status moves are matched strictly like damaging moves. To keep small or late-blooming learnsets playable, `shared/typedMoves.js` ships a frozen 18-type tutor ladder (`TYPE_TUTOR`) that merges into the per-level candidate pool. A deterministic fallback ladder guarantees a non-empty, damaging set even for broken or fixture data, and temporary forms snapshot their moves and cooldowns in `p.temp` and restore them on expiry.

## 2. Problem and baseline measurements

The old `moveScore` (`shared/world/progression.js`, baseline lines 92–112) only gave STAB a 1.5× score weight and never filtered. `bestSet` picked the top four moves, up to the current level, from the whole learnset pool, and `learn` swapped a move whenever the whole-set score improved. Off-type moves therefore won whenever their power or stat fit beat an own-type option; `tackle` was an unconditional Normal fallback.

Measured on baseline `4f6ec15` with `data/game.json` (1351 forms, 1025 base forms, 453 starter-pool forms, 29 default UI starter names), using the same probe as the after table (a slot is own-type when its move exists and its type is in the form's `t`; status slots count):

| Population   | Lvl | Slots | Own-type slots | Own % | Zero own-type | Full-match |
| ------------ | --: | ----: | -------------: | ----: | ------------: | ---------: |
| all 1351     |   5 |  4299 |           1925 | 44.78 |           247 |        166 |
| all 1351     |  20 |  5344 |           2998 | 56.10 |            49 |        130 |
| all 1351     |  50 |  5354 |           3649 | 68.15 |            19 |        282 |
| all 1351     | 100 |  5354 |           3775 | 70.51 |            14 |        322 |
| base 1025    |   5 |  3235 |           1421 | 43.93 |           191 |        124 |
| base 1025    |  50 |  4052 |           2734 | 67.47 |            19 |        205 |
| starters 453 |   5 |  1228 |            499 | 40.64 |           120 |         67 |
| starters 453 |  50 |  1773 |           1160 | 65.43 |            10 |         85 |
| UI names 29  |   5 |    77 |             20 | 25.97 |            12 |          1 |

Reconciled gap figures on this baseline: 820 of 1025 base forms at L50 carry at least one off-type move (1025 − 205 full-match); 19 L50 forms have zero own-type moves; 368 of 453 starters carry an off-type move at L50; 20 forms have no own-type damaging move anywhere in their learnset (`metapod, abra, magikarp, ditto, unown, smeargle, tyrogue, wurmple, silcoon, cascoon, feebas, beldum, scatterbug, wimpod, pyukumuku, cosmog, cosmoem, applin, gimmighoul, gimmighoul-roaming`); 11 forms have no own-type move anywhere (`metapod, magikarp, unown, tyrogue, wurmple, silcoon, cascoon, feebas, beldum, wimpod, applin`); 24 have no own-type damaging move at L50. Status moves occupied 1432 of 4299 L5 slots (33.3%) and 3.3% of L50 slots.

After the landed change, probed on the working tree over all 1351 forms:

| Population   | Lvl | Slots | Own-type % | Zero own-type | Full-match | Forms with <4 moves | Status slots |
| ------------ | --: | ----: | ---------: | ------------: | ---------: | ------------------: | -----------: |
| all 1351     |   5 |  3532 |       100% |             0 |       1351 |                 959 |          390 |
| all 1351     |  20 |  5193 |       100% |             0 |       1351 |                 177 |          219 |
| all 1351     |  50 |  5404 |       100% |             0 |       1351 |                   0 |           77 |
| all 1351     | 100 |  5404 |       100% |             0 |       1351 |                   0 |           65 |
| base 1025    |   5 |  2603 |       100% |             0 |       1025 |                 750 |          296 |
| base 1025    |  50 |  4100 |       100% |             0 |       1025 |                   0 |           64 |
| starters 453 |   5 |  1014 |       100% |             0 |        453 |                 382 |          116 |
| starters 453 |  50 |  1812 |       100% |             0 |        453 |                   0 |           33 |

Off-type slots 0, invalid move ids 0, zero-own-type forms 0 at every level; level 1 is non-empty, valid and own-type for every form; sets generated twice are identical for all 1351 forms; exact-level learn sweep has 0 off-type adds and all 1351 forms hold 4 moves at L50. Fixture dataset (`test/fixtures/game.fixture.json`, 70 forms × levels 1/5/20/50/100 = 350 checks): 0 empty, 0 invalid, 0 off-type.

## 3. Rules and landed implementation

### 3.1 Type match

`shared/typedMoves.js:188`:

```js
export const isOwnType = (types, moveType) => Array.isArray(types) && types.includes(moveType);
```

A non-array `types` never matches; unknown or missing move ids never match. Types come from `pokemon[form].t` for the current form, so Mega/Dynamax/Gmax and regional forms use their own `t` (for example Charizard-Mega-X is Fire/Dragon; Alolan Rattata is Dark/Normal). `recalc` still copies `p.types = pk.t` (`progression.js:224`). `moveScore` now calls `isOwnType` for STAB and the weather bonus (`progression.js:132,142`); behaviour is identical for normal array types.

### 3.2 `TYPE_TUTOR` table

`shared/typedMoves.js:42-160`:

- `TYPE_NAMES`: the 18 canonical type names in `data/game.json` order, frozen.
- `TYPE_TUTOR`: frozen map of type → frozen ascending `[level, moveId]` rows. 75 entries, 75 distinct move ids; `normal` has 6 rows, every other type 4. Every id exists in `data/game.json` moves (census against `data/game.json` and the fixture: 0 missing).
- Every type has a damaging move at level 1 (for example `tackle`, `ember`, `water-gun`, `thunder-shock`, `vine-whip`, `powder-snow`, `karate-chop`, `poison-sting`, `mud-slap`, `gust`, `confusion`, `struggle-bug`, `rock-throw`, `lick`, `twister`, `bite`, `metal-claw`, `fairy-wind`), so every typed form has an own-type damaging move from L1. Each type has at least 4 own-type moves by L50; the last row lands between L32 and L40 (`draco-meteor` is the latest at L40). 20 entries are available at L5 and all 75 by L50.
- `growl` (normal, L8) is the only status entry; the other 74 are damaging.
- `tutorEntries(types, lvl)` (`:199-225`) returns deduplicated `[level, moveId]` pairs at or below `lvl`, sorted by level then type order then table order; duplicate types/ids collapse to the first occurrence; unknown type names and prototype keys are skipped (`Object.hasOwn`); non-finite or negative levels yield nothing; fresh tuples on every call. `tutorAtLevel(types, lvl)` (`:232-235`) keeps rows whose level equals `lvl`.
- `shared/world/util.js:13` re-exports `TYPE_TUTOR`, `isOwnType`, `tutorEntries`, `tutorAtLevel`; `sim.js` inherits that re-export chain.

### 3.3 Candidate pool (`typePool`)

`ownTypePool(moves, pk, lvl, all)` (`shared/world/progression.js:18-36`) merges:

1. learnset rows `[level, mv]` with `level <= lvl` (or every row when `all` is true), then
2. `tutorEntries(pk.t, lvl)` (or `tutorEntries(pk.t, 999)` when `all` is true).

Each candidate is kept only when `moves[mv]` exists and `isOwnType(pk.t, m.t)`. Per move id the lowest level wins; on a level tie the learnset wins (`LEARNSET_SRC = 0 < TUTOR_SRC = 1`), then lower source index. The result is sorted by level, source, original index and mapped to move ids, so pool order is fully deterministic. `typePool(pk, lvl)` (`:185-187`) exposes the current-level pool.

### 3.4 `startMoves` and fallback ladder

`shared/world/progression.js:188-218`. `startMoves(form, lvl)` returns `[]` when the form is unknown; otherwise it scores pools with the unchanged `bestSet` (greedy four picks; ties go to the earlier pool entry because comparisons are strict `>`) and returns the first tier with a non-empty set that contains a damaging move (`m.c !== 'status'`):

1. own-type current pool (`typePool(pk, lvl)`);
2. own-type any level (`ownTypePool(..., all = true)`);
3. any damaging move in the learnset (deduplicated, data-valid), off-type permitted only here;
4. single `tackle` when present;
5. first damaging move id in `this.d.moves`;
6. first move id in `this.d.moves`;
7. `[]`.

Tiers 3–7 are defensive: with valid types and complete move data, tier 1 or 2 always succeeds because every canonical type has a L1 damaging tutor move. Fixture or partial data that lacks a tutor id still lands on a valid non-empty set. `reset` keeps mastery unchanged: `p.moves = this.startMoves(p.form, lvl + mastery * 8)` (`progression.js:116`); `place` likewise calls `startMoves(form, L)`.

### 3.5 `learn`

`shared/world/progression.js:405-449`. Candidates are learnset rows at exactly `lvl` plus `tutorAtLevel(pk.t, lvl)`, filtered to existing own-type moves and deduplicated in encounter order. Already-known moves are skipped. With fewer than four slots a move is appended only when `setScore` strictly improves; at four slots the best single-slot replacement is taken only when `setScore` strictly improves, sets `p.cd[best] = 0` and emits the `learn` fx. No RNG is drawn; mastery enters only through `startMoves`' effective level.

### 3.6 `enforceTypes`

`shared/world/progression.js:452-501`. Used whenever types change outside level-up.

- Resolve `pk` for `p.form` with species-base fallback; if absent return the current moves unchanged.
- Walk old moves in order: drop unknown ids, off-type moves and duplicates; keep surviving moves in their original order with their finite cooldown (non-finite → 0).
- If fewer than four remain, fill from `bestSet(pk, typePool(pk, lvl))`, skipping used ids, appending each with cooldown 0.
- If the result is empty or has no damaging move, and `startMoves(p.form, lvl)` yields a damaging set (or the result is empty), replace the set with the first four fallback entries and reset cooldowns to `[0, 0, 0, 0]`.
- Pad cooldowns to four; emit one `learn` fx per added move, pairing it with the next removed existing move id (`learned(p, added, removedExisting[k] ?? null)`). Bots emit no fx, as elsewhere.
- No RNG and no pending prompt: the call is deterministic and immediate.

Call sites: `evolve` after `recalc` and before `learn` (`progression.js:397-400`); `pickup` on entering Mega/Dynamax/Gmax after `recalc` (`:350-351`); `pack` while unwinding a temp form (`:282-283`); temp expiry in `movement.js:154-162`.

### 3.7 Evolution and temporary forms

`evolve(p, to)` (`progression.js:393-403`) sets species/form, re-seats stats with `recalc`, runs `enforceTypes`, then `learn(p, p.lvl)` for the new form's exact-level moves, then recalcs again. Eevee's branches (Vaporeon/Jolteon/Flareon/Espeon/Umbreon/Leafeon/Glaceon/Sylveon) therefore drop Normal moves and fill from the evolved type's pool at the evolved level; dual-type and regional evolutions keep only moves matching the new `t`.

Temporary forms: `pickup` (`progression.js:343-356`) snapshots `p.temp = { k: 'mega' | 'gmax', t: 30 | 20, moves: p.moves.slice(), cd: p.cd.slice() }`, picks the form, recalcs and enforces types. On expiry `movement.js:154-162` restores `t.moves`/`t.cd` copies (with safe fallbacks), clears `p.temp`, restores the base form via `formFor`, recalcs and enforces types. `pack` (`progression.js:276-284`) unwinds the same snapshot before snapshotting `MON_KEYS`, so switching a Pokémon mid-temp stores its base-form moves; `load` clears `p.temp` as before.

## 4. File-level plan

| File                                                    | Change                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `shared/typedMoves.js` (new)                            | Pure table and lookups: `TYPE_NAMES` (18), `TYPE_TUTOR` (18 types, 75 `[level, moveId]` rows, frozen), `isOwnType`, `tutorEntries`, `tutorAtLevel`. No imports, DOM, Node builtins or side effects.                                                                                                                                          |
| `shared/world/progression.js`                           | `ownTypePool` + `typePool`; strict `startMoves` with fallback ladder; own-type exact-level `learn`; `enforceTypes`; call sites in `evolve`, `pickup` (Mega/Dynamax snapshot + enforce), `pack` (restore + enforce); `moveScore` uses `isOwnType`. `setScore`, `bestSet`, `moveScore` weights unchanged.                                      |
| `shared/world/movement.js`                              | Temp expiry restores `moves`/`cd` from the snapshot, recalcs and calls `enforceTypes` (`:154-162`).                                                                                                                                                                                                                                          |
| `shared/world/util.js`                                  | Re-exports `TYPE_TUTOR, isOwnType, tutorEntries, tutorAtLevel` (`:13`). `MON_KEYS` unchanged.                                                                                                                                                                                                                                                |
| `test/typed-moves-table.test.mjs` (new)                 | Table invariants: 18 canonical names, frozen rows, existing data move ids (full data and fixture), own-type per row, >=1 damaging at L1, >=4 own-type by L50, only `growl` status; `isOwnType`, `tutorEntries`, `tutorAtLevel` purity, ordering, dedup, prototype-key and invalid-level handling; fixture fallback when full data is absent. |
| `test/typed-moves.test.mjs` (new, landing in this tick) | World-level rules: 100% own-type slots at L5/L20/L50 for all full-data forms and starters, 0 zero-own-type forms and 0 zero-own-type-damaging forms, `typePool` merge/dedup, `startMoves` fallback tiers, exact-level own-type `learn`, fallback fixture sets non-empty/valid, determinism.                                                  |
| `test/typed-forms.test.mjs` (new, landing in this tick) | Form-change rules: evolution enforcement and kept order, Eevee branches, Mega/Dynamax/Gmax snapshot/enforce/restore, `pack` mid-temp, cooldown zeroing on replaced slots, `learn` fx.                                                                                                                                                        |
| Existing tests                                          | Updated only where they encoded the old off-type sets (for example `test/sim.test.mjs`, movelist/dex and balance-adjacent assertions); `test/moves.test.mjs` and table tests keep all move ids usable.                                                                                                                                       |
| `docs/TYPE_MATCHED_MOVESETS.md`, `README.md`            | Player/developer summary of the strict rule, tutor table, fallback and temp-form behaviour.                                                                                                                                                                                                                                                  |
| `docs/BALANCE.md`, `docs/DOMINANCE.md`                  | Regenerated by their tools after the change; headers, digests and verdicts must match the published run commands.                                                                                                                                                                                                                            |
| `plan.md`, `docs/loop/BACKLOG.md`, `CHANGELOG.md`       | Iteration 10 row and BR-4/BR-12/BR-TYPEMOVES status recorded by the documentation owners; `docs/REQUIREMENTS_AUDIT.md` matrix updated.                                                                                                                                                                                                       |

## 5. Acceptance checks

| Command                                                                                                                                                   | Expected result                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `node --test test/typed-moves-table.test.mjs test/typed-moves.test.mjs test/typed-forms.test.mjs`                                                         | All tests pass, 0 fail (table invariants, 100% own-type slots L5/L20/L50, 0 zero-own-type forms, Eevee, temp restore, fixture fallback, determinism).                                                                                     |
| `npm test`                                                                                                                                                | Full suite pass, 0 fail, 0 skipped with `data/game.json` present.                                                                                                                                                                         |
| `npm run typecheck`                                                                                                                                       | Exit 0, no diagnostics (`shared/**/*.js` under `tsc --checkJs`).                                                                                                                                                                          |
| `npm run lint:syntax`                                                                                                                                     | `syntax: N files parse`, exit 0.                                                                                                                                                                                                          |
| `npm run format:check`                                                                                                                                    | `All matched files use Prettier code style!`, exit 0.                                                                                                                                                                                     |
| `node tools/tournament.mjs --matches 4000 --seed 20260826 --level 20 --md docs/BALANCE.md` (or the 1000-match `--seed 20260815` run with matching header) | Exit 0; header, digest, position-A CI and dominance block match the published `docs/BALANCE.md`.                                                                                                                                          |
| `node tools/dominance.mjs`                                                                                                                                | Exit 0; position-A CI includes 0.5; verdict matches `docs/DOMINANCE.md`.                                                                                                                                                                  |
| Invariant probe over `data/game.json`                                                                                                                     | 100% own-type slots at L1/L5/L20/L50/L100 for all 1351 forms, 1025 base forms and 453 starters; 0 off-type, 0 invalid, 0 zero-own-type; learn sweep 0 off-type; two identical runs; fixture 70 forms × 5 levels 0 empty/invalid/off-type. |

The full-data checks are gated on `data/game.json` (git-ignored); on a fresh clone the fixture provides the 70-form fallback coverage and the full-data assertions skip, matching the existing test convention.

## 6. Non-goals

Move identity and per-species signature moves (`T3 M2`, requirement 5) and ability interactions are tracked separately. Partner assist (`BR-ASSIST`), duel catching and party (`BR-CATCH`, `BR-PARTY`), eggs/hatching (`BR-EGGS-a/b`), the play-feel/scoring redesign (`BR-FUN`), weather/terrain type interactions, HUD/dex annotation changes, new assets and any reference-repo code are out of scope. The existing `moveScore`/`setScore` weights, mastery levels (8 per catch), `MON_KEYS`, cast mechanics and damage formula are unchanged; only the pool, learn filter, enforcement and temp snapshot touch movesets. `tackle` keeps its id as the last-resort fallback.

## 7. Risks and mitigations

- **Balance shift.** 79.1% of L50 sets changed and off-type coverage disappeared. Status slots fall sharply at low levels (1432 → 390 at L5; 33.3% → 11.0%) and early sets are smaller (959/1351 forms have fewer than 4 moves at L5 versus 755 before; average 2.61 slots versus 3.18 old). Mitigation: both balance docs are regenerated in this tick; any later scoring change must rerun them. Neither tool enforces freshness, so the landing owner must check headers/digests.
- **Fixture data and fallback.** `test/fixtures/game.fixture.json` has 70 forms and 157 moves; tutor ids missing from partial data would drop candidates. The ladder (own-type any level, then learnset damage, `tackle`, first damaging, first move, `[]`) keeps fixture sets non-empty and valid; the after probe on the fixture asserts 0 empty/invalid/off-type. Because every canonical type has a L1 damaging tutor, tier 3+ only fires for invalid/unknown types or incomplete move tables.
- **Status strictness (owner option).** The landed rule matches status moves strictly too (only `growl` in the tutor is a status entry; own-type status moves in a learnset stay eligible). Relaxing status to allow off-type utility moves would be a one-predicate change in `ownTypePool`, `learn` and `enforceTypes` plus test and balance reruns; until the owner decides otherwise, strict matching is the contract.
- **Type-changing evolutions and temp forms.** Evolutions can strip coverage (Eevee's Normal moves) before the new type's pool fills slots; `enforceTypes` preserves kept order, zeroes replacement cooldowns and never prompts or rerolls. Temp Mega/Dynamax/Gmax snapshot and restore `moves`/`cd`; `pack` mid-temp unwinds first, `load` clears `temp`, and expiry enforces types again after the base form is restored. If a temp move set changed while transformed, the snapshot restores the pre-temp set.
- **Determinism and consumers.** No RNG is added: pool order, tie-breaks and fallback are fixed; `bestSet` remains deterministic. Downstream consumers of `p.moves` (bots, followers, dex movelist, replay/snapshot hashes, fight sims) see different sets and hashes than iteration 9; tests that pin old sets or hashes are updated. Partner/assist and duel work will build on these sets.
- **Data edges.** If a form's `t` contains a non-canonical type or an empty array, the tutor contributes nothing and the fallback ladder returns learnset damage/`tackle`; `isOwnType` rejects non-arrays. `tutorEntries` caps non-finite/negative levels at 0 and ignores prototype keys.

## 8. Provenance

Move ids and learnsets come from PokeAPI via `tools/fetch-data.mjs` (`moves` built from `GET move`, filtered by `TYPES` at line 182; level-up learnsets at line 193; unknown move ids are filtered at line 300). `TYPE_TUTOR` uses only existing ids from that dataset; the census verifies 0 missing ids and 0 missing fixture ids. No new assets, assets commits or data edits: `data/`, `public/sprites/`, `public/items/`, `public/cries/` are untouched, `MON_KEYS` and snapshot schema are unchanged. Reference repositories under `C:\_GH\_insp\pokemon` are not needed and no code or art is copied; all rules here are plain JavaScript in this repository.
