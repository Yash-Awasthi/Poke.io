# Autonomous loop contract — pokeio

One invocation is **one iteration** and produces **at most one commit**:

`INVESTIGATE -> DO -> COMMIT` then stop. The next invocation continues the loop.

The scheduler delivers `LOOP TICK` every 30 minutes to a dedicated session. A tick that arrives while the lock is held is a no-op, so a slow iteration simply consumes its slot and the next tick picks up afterwards. Ticks never run in an interactive session and never wait on a human.

## Runtime files

All loop state lives in `.loop/` at the repo root. It is git-ignored; it is not part of the game.

| Path                               | Purpose                                                                                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `.loop/state.md`                   | Current iteration, task, queue pointer, blockers and append-only journal. Rewritten before and after every iteration. |
| `.loop/lock`                       | Held while a tick is working. Contains the ISO time and iteration number.                                             |
| `.loop/pause`                      | Sentinel. If present, a tick exits without changing anything.                                                         |
| `.loop/swarm/<iteration>/<slice>/` | Per-lead notes for a swarmed iteration: `SKILLS.md` and `REPORT.md`.                                                  |

## 1. Investigate

1. If `.loop/pause` exists: stop immediately, no edits, no commit.
2. If `.loop/lock` exists and was modified less than 60 minutes ago: stop immediately. If older, take it over and record the stale timestamp.
3. Write `.loop/lock`: ISO timestamp and iteration number.
4. Read `.loop/state.md`, `git log --oneline -8`, `git status --short`, open `[ ]` items in `plan.md`, and `docs/loop/BACKLOG.md`.
5. Run `npm test` to confirm the baseline. If the baseline is red, repairing it is the iteration's task.
6. Pick **exactly one** task in this order:
   - P0 in `docs/loop/BACKLOG.md`;
   - a red baseline;
   - the next unchecked `plan.md` item, in file order;
   - the next unchecked `docs/loop/BACKLOG.md` item.
7. Write a five-line work order into `.loop/state.md`: goal, files in scope, out of scope, acceptance command and expected result, task id. Count this as iteration N and keep the prior journal.

## 2. Do

- One small task (one or two files, or docs/tests only): do it directly.
- A task with two or three independent slices and disjoint file ownership: use the swarm protocol below.
- Hard rules:
  - No game assets committed: `data/`, `public/sprites/`, `public/items/`, `public/cries/` stay untracked. `LICENSE`, `NOTICE`, `CONTRIBUTING.md` rules apply.
  - The server stays authoritative; `shared/` stays deterministic (no `Math.random()` outside `shared/rng.js`, no wall clock in the simulation, seed + input log reproduces the same hash).
  - Node 20 floor, JSDoc types checked by `tsc --checkJs`, no runtime dependency beyond `ws` unless the task explicitly says otherwise.
  - Gameplay may be redesigned when it makes the game better: mechanics, balance, modes, controls and feel are all in scope. Keep `plan.md` section 0 invariants (authoritative server, deterministic tick, no committed assets, non-commercial, clear missing-data error) unless a backlog item explicitly changes one and says why.
  - Reference repos under `C:\_GH\_insp\pokemon` are sources of ideas and techniques, not code to copy. Licence boundary: `pokemon-showdown`, `pkmn-engine`, `PokemonGameEngine`, `pokemon-emerald-arena` code is MIT; `Tuxemon` is GPL-3.0; `pokerogue` is AGPL-3.0; `Arena-2D` has no licence and CC BY-NC sprites. Adapt mechanics, data shapes and techniques in pokeio's own code; never paste GPL/AGPL/unlicensed source or ripped art into this repo.
  - Do not rewrite `plan.md` history: done items become `- [x]` in place with one evidence line `verified-here: <command> -> <result>`.
- Gates before committing (all must pass):
  - `npm test`
  - `npm run typecheck`
  - `npm run lint:syntax`
  - `npm run format:check` (run `npx prettier --write <changed files>` first when needed)
  - the task's own acceptance command from the work order
- If the gates stay red after two focused repair attempts: revert all uncommitted edits (`git checkout -- .` and delete new untracked files), record the blocker and the exact failure output in `.loop/state.md` and on the task line, release the lock, stop. Never commit a red tree.
- After three failed attempts at the same task across ticks: mark it `blocked:` in place with the evidence, record it under Known blockers, and move to the next task on the following tick.
- Finish documentation in the same commit: tick the box and add evidence in `plan.md` or `BACKLOG.md`; add new follow-up items discovered during work to `BACKLOG.md`; update `CHANGELOG.md` only when the task changes player-visible behaviour.
- Remove temporary files and scratch scripts before committing.

## 3. Commit, push, merge

Every iteration lands on GitHub as its own green PR, then merges to `master`.

1. Confirm `git status --short` shows only intended files and no asset paths. Start from an up-to-date `master`: `git fetch origin`, then `git switch -c loop/iter-<N>-<slug> origin/master`.
2. Append to `.loop/state.md`: iteration, branch, task id, proof command and result.
3. Commit: subject `type(scope): summary` (imperative, <= 70 chars), body at most two short lines, no attribution, no mention of tooling or process. Example:

   ```
   fix(ui): stop hud() throwing on a missing cooldown child

   The dodge cooldown node can be absent on the first frame; guard it and
   add a headless frame-loop regression check.
   ```

4. `git push -u origin loop/iter-<N>-<slug>`, then `gh pr create --base master --head loop/iter-<N>-<slug> --title "<subject>" --body "<2-4 line summary + proof commands and results>"`.
5. Wait for CI on the PR (`gh pr checks <n> --watch --interval 15`, bounded to 15 minutes). If CI fails for a reason local gates missed, fix on the same branch (still one commit: amend), push, and re-watch. After two CI-only failures, close the PR, record the blocker, leave `master` untouched.
6. When checks are green: `gh pr merge <n> --squash --delete-branch`, then fast-forward local `master` (`git switch master`, `git pull --ff-only`) and record the merge commit hash in `.loop/state.md`.
7. Never force-push, never push directly to `master`, never tag or release from the loop, never touch secret settings or billing. Delete `.loop/lock`, stop.

## Swarm protocol

Use swarms only when the task splits into two or three independent slices with disjoint file ownership (for example: renderer/HUD, simulation/mechanics, tests/docs). If slices touch the same file, they belong to the same worker.

1. **Director** writes a slice brief per lead: goal, owned paths, forbidden paths, acceptance command, relevant invariants, and the list of skill ids the lead expects to need. The director keeps `plan.md`, `BACKLOG.md`, `.loop/state.md` and the git commit for itself.
2. **Lead** (`swarmN`) starts by inspecting its slice and writing `.loop/swarm/<iteration>/<slice>/SKILLS.md`: every required skill id, why it is needed, and which leaf gets it. Pick only ids from the available skill catalog. If a needed capability has no matching skill, say so instead of inventing an id.
3. **Lead spawns leaves** (two to three `leaf` workers, in parallel when independent). Each leaf prompt is self-contained:
   - the slice goal and exact owned files;
   - the constraints and invariants that apply;
   - the acceptance command and expected result;
   - an explicit instruction: "First invoke each required skill with the skill tool: `<ids>`. Follow their guidance before editing. Do not edit files outside your ownership. Report changed files and exact commands with results."
   - When a leaf cannot load a skill, the lead inlines the essential rules in the prompt.
4. **Lead verifies** the combined slice: reads the diff, runs the slice acceptance command, fixes integration only inside its ownership, writes `.loop/swarm/<iteration>/<slice>/REPORT.md` (changed files, commands, results, anything left open), and returns that summary. Leads never commit, push, or tick plan boxes; they report evidence to the director.
5. **Director** reviews all reports, runs the full gates, ticks the plan/backlog box with combined evidence, and makes the single commit through the PR flow above.
6. Limits: at most five leads and five leaves each per iteration for a large frontier track; three by three for ordinary work. Small fixes are done directly without a swarm. Split by file ownership and keep every slice's acceptance command independent so parallel leaves do not wait on each other.

### Skill routing hints (director and leads choose from the live catalog)

- Bug or crash: `systematic-debugging`, `diagnosing-bugs`, `verification-before-completion`.
- New feature or mechanics: `incremental-implementation`, `test-driven-development`, `planning-and-task-breakdown`, `verification-before-completion`.
- Visual / HUD / feel: `frontend-design`, `frontend-ui-engineering`, `impeccable`, `web-design-guidelines`, `frontend-design`, `accessibility-engineering`.
- Performance: `performance-optimization`.
- Browser verification: `webapp-testing`, `playwright-expert`.
- Tests: `test-master`, `property-based-testing`, `webapp-testing`.
- Netcode / input boundary: `security-review`, `secure-code-guardian`, `hunt-websocket`.
- Docs: `code-documenter`, `writing-guidelines`.
- Review/simplify before commit: `code-review`, `code-simplification`, `ponytail-review`.

## Pause, resume, stop

- Pause: create `.loop/pause`. Ticks become no-ops; state is kept.
- Resume: delete `.loop/pause`.
- Stop: pause or delete the scheduler automation; nothing in the repo changes when the scheduler is gone.
