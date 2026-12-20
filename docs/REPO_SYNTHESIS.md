# Reference-repo synthesis (T7 R8)

Filled at the final P2/P3 gate (2026-12-20). Inputs: `docs/reference-repos/CONSOLIDATED.md`,
`docs/reference-repos/plan-review/CONSOLIDATED.md`, `plan.md` section "Reference-repo adoption graph
(final, 2026-12-20)".

## Status

Adopted: rows #1-#62 actionable (62/62, with #39 folded into #10/#31 and all lettered subitems delivered);
#63a-g runners-up explicitly deferred to backlog per plan P3-D; optional `rewind-duel` from #60c deferred
per its card. No reference-repo source code, data rows, strings, schemas, fixtures, sprites, cries or audio
were copied; every module is original pokeio code under MIT, with behaviour concepts rewritten from the
per-repo notes. Gates, counts and digest deltas: `.loop/notes/final-gate.md`.

## Measured impact

Baseline before the adoption program (`.loop/notes/baseline.md`): 84 shared / 102 client feature modules,
92 test files, 859 passing tests, smoke 84 modules, `shared/sim.js` chain carrying the original megafiles
(`combat.js` 1080 lines, `ai.js` 885, `progression.js` 747, `core.js` 573, `snapshot.js` 285,
`render.js` 2774, `main.js` 2927).

After the program: 150 shared / 161 client feature modules, 290 test files (289 at the last feature merge
plus the egg-gacha client card test), smoke 150 shared modules / 161 client modules with
0 declared-off, 0 runtime-off, 0 duplicates, max fragment 228 B, total smoke fragments 1563 B
(round-trip snapshot 62 fragments / 3747 B, budget <= 16 KB), `shared/sim.js` composes 33 world
mixin chunks, and the client renders through the Z3 seam
(`featureOnEvent`, `featureDrawUnderWorld`, `featureEntityTint`, state fields). Final full-suite, check
and typecheck counts are recorded in `.loop/notes/final-gate.md`: final `npm test` 2516 tests,
2516 pass, 0 fail, 0 skipped (290 test files).

## Per-repo adopted ideas

- **Arena-2D**: arena soft-wire (#1), aim template + fire-on-release shared half (#2), counter-swap AI and
  drill range/status primer/client keycaps (#62a-d), matchup sheet and bout summary (#16/#17), plus the
  arena-soft/move-fx/hit-explain pairwise layer. Original code only; no French strings or tables.
- **Tuxemon**: kill-share ledger (#7), trainer rapport (#47), trainer stables (#51), foe doctrines (#46),
  arena radio/world scripts/trail recipes (#59a-c), training vigour (#58c), plus the trainer/foe AI
  profile file (`shared/aiProfiles.js`). GPL-3.0: behaviour ideas only, no creature data or names.
- **pokerogue**: reward draft (#8), arena vows (#9), egg gacha (#36), daily contract (#42), respawn card
  (#53), plus boss momentum/segments. AGPL-3.0: no code/tables/names; all structures original.
- **pokemon-showdown**: move traits (#3), rulesets (#22), data schema/overlay (#24/#25), ability/item
  hooks (#20), conditions (#21), learnset provenance and loadout code (#60a/b), battle rules profile
  data. MIT: clean-room schema ideas only, no data rows or learnsets.
- **pkmn-engine**: hit-explain trace (#4), odds card (#5), action oracle + input errors (#6/#26),
  observe sinks and duration odds (#61a/b), data contract (#30), checkpoint state (#60c). MIT: no Zig
  source, manifests or protocol names.
- **PokemonGameEngine**: arena props/ground surfaces/zone widgets/stride ailments (#11/#34/#35/#50),
  active field traits (#12), ace-tier AI and aim model (#13/#31), field permits (#44), evolution rites
  and ranch hand-off (#45/#57), scene scripts/dialogue/idle cadence (#58a/d/f), audio hand-off (#58e),
  coat markings (#43), world checkpoint codec (#60c). MIT: no C# code, third-party libs or art.
- **pokemon-emerald-arena**: move profiles/recast/momentum/delayed attacks (#10/#14/#49/#55),
  wind-up commitment and input buffer (#56), world scripts/emerald-controls parts, move tempo. MIT: no
  ROM/decomp or PMD/CC assets.

## Clean-room and licensing evidence

- Clean-room boundary table in `plan.md` and `.loop/RULES.md` section 12; every card carries a
  clean-room note; no PokeAPI data rows or reference-repo assets added; git-ignored `data/game.json`
  unchanged.
- `LICENSE` remains MIT; `NOTICE` keeps the fan-project and trademark statement; reference repos are
  not redistributed.
