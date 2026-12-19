# Plan review consolidated dispositions

Eight independent reviews (providers tr1-tr8, deepseek) wrote their own notes under `plan-review/`:
`dependencies.md`, `files-inventory.md`, `shared-splits.md`, `client-seam.md`, `ideas-coverage.md`,
`gates-tooling.md`, `execution-order.md`, `bugs-additions.md`.

All Critical/High findings and medium/low fixes were merged into the final `plan.md` section
"Reference-repo adoption graph (final, 2026-12-20)":

- Dependency/collision matrix: P0-t now lands first; P0-s parent shells switch in-lane; feature-part ownership
  assigned per part dir; world splits corrected to complete mixin chunks (snapshot stays one method; render split
  corrected: art 1914-2774, terrain helper methods 951-1124, drawZone2 stays); rules.js split added (P0-w6);
  P1-F2 -> P1-F1 -> P1-F6 serial chain; P1-F5/P2-F server queue; P2-E split into E1/E2; P3-B/P3-C/P3-G owned
  files/deps; #18/#57/#5/#54 duplicates removed; #61 split into 61a-d.
- Inventory/contracts: measured counts 84 shared / 102 client modules, corrected line counts; `.loop/api.md`
  slimming and P0.5 contract freeze (events, RNG handles, client hooks/seams); `parts/` skip + atomic gen;
  client smoke/boot budget; worktree/card naming lane-scoped; test names unique per card; global/pinned suite
  table + digest delta policy; baseline capture/compare tools; CI gen+smoke steps.
- Coverage/content: header count corrected (63 rows; #39 fold-only); restored `world-scripts` (#59c) and
  `shared/profileMigrate.js`; #24 module-only; #22 canonical modules; #21 conditions mixin; #30 client
  data-contract; #60 learnset-source/team-code/world-state/rewind-duel; #37 per-run coin-only note; #9 four
  clauses first; #33 juice-pack hitstop precedence; #45/#57 shared evolution seam; #58/#59/#60/#61/#62 split into
  lettered subitems with per-item efforts/deps; per-repo clean-room table; deferred/not-in-graph dispositions.
- Gates/tooling: per-card/per-lane/per-phase/final checklists with exact commands, environment split (CI fixture
  vs local full data+Chrome), smoke declared-off/runtime-off semantics, numeric total fragment budget, loc-rate
  merge-window/refactor exemption, source-asserting test refresh steps in Z1/Z2/Z3, docs/REPO_SYNTHESIS skeleton,
  RULES/plan reconciliation ops card, check-plan/verify-split tooling additions.

Review files remain untouched as evidence; no source code changed by this review pass.
