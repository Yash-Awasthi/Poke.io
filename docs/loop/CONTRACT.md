> **SUPERSEDED 2026-12-19.** The live rules are in `.loop/RULES.md`. This contract describes the retired 10-lead swarm loop; do not follow it.

# Autonomous loop contract — pokeio

One invocation is **one iteration** and produces **at most one commit**:

`INVESTIGATE -> DO -> COMMIT` then stop. The next invocation continues the loop.

## Wake-ups: self-chaining ticks plus a watchdog

There is no fixed periodic tick, because a fixed interval leaves idle time whenever an iteration finishes between slots. Instead the loop runs on **one-shot wake-ups chained by the director itself**:

- Whenever a tick **acquires the lock** (whether it then commits, fails, reverts, or pauses), it creates the next wake-up before releasing the lock:

  `tools.automation.create({ name: "pokeio-loop-next", trigger: { type: "at", at: "in 1 minute" }, action: { type: "prompt", prompt: "<LOOP TICK prompt>", to: { session: "<this session id>" } } })`

  So the next iteration starts about one minute after the previous one ends: investigate -> do -> commit -> 1 minute -> investigate. Nothing waits for a clock slot.

- A tick that **does not acquire the lock** (lock held by a live iteration, or `.loop/pause` present) exits immediately and does **not** create another wake-up. The active iteration, or the watchdog, owns the chain.
- A **watchdog** automation fires every 45 minutes with the same `LOOP TICK` prompt to the same session. If the chain is healthy the tick hits the lock or is between branches and does nothing; if the chain died (session crashed, stale lock, no pending wake-up) the watchdog takes the stale lock, runs an iteration and recreates the primary chain. This is the only self-recovery path.
- Ticks never run in the interactive session that armed the loop and never wait on a human. All state lives on disk (`.loop/`), so a fresh tick needs no chat history.

## Runtime files

All loop state lives in `.loop/` at the repo root. It is git-ignored; it is not part of the game.

| Path                               | Purpose                                                                                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `.loop/state.md`                   | Current iteration, task, queue pointer, blockers and append-only journal. Rewritten before and after every iteration. |
| `.loop/lock`                       | Held while a tick is working. Contains the ISO time and iteration number.                                             |
| `.loop/pause`                      | Sentinel. If present, a tick exits without changing anything.                                                         |
| `.loop/swarm/<iteration>/<slice>/` | Per-lead notes for a swarmed iteration: `SKILLS.md` and `REPORT.md`.                                                  |

## Operator mode: swarm-first feature cycles (active)

The tick prompt in `.loop/tick-prompt.txt` carries the live operator override and supersedes the plain defaults below. Summary:

- Task selection skips docs-only/verification rows and goes straight to the frontier tracks: T1 Visual, T2 Game feel/audio, T3 Mechanics/content, T7 Reference-repo absorption (R1-R8), then any open `plan.md` row that needs real code. Existing doc rows are ticked only as bookkeeping inside a real code commit.
- Every feature cycle is two swarm ticks. **Design tick**: when the feature has no spec under `docs/loop/designs/`, all ten leads run a `/swarm-it` investigation fan-out and the director commits `docs/loop/designs/<feature>.md` (file-level plan, acceptance checks, visual/perf targets) via PR. **Build tick**: all ten leads implement the spec by file ownership with leaves for tests, headless/browser QA, accessibility, performance and docs evidence, then the director runs full gates and lands the PR.
- The old "small fixes direct" rule is suspended for frontier work: fan out with all ten leads, do not leave a key idle when it can add quality, and never trade correctness or verification for token savings.

## 1. Investigate

1. If `.loop/pause` exists: stop immediately, do **not** re-arm the chain, no edits, no commit, no lock write.
2. If `.loop/lock` exists and was modified less than 60 minutes ago: stop immediately and do **not** create another wake-up (the live iteration or the watchdog owns the chain). If older than 60 minutes: take it over, record the stale timestamp, and this tick is the chain owner again.
3. Write `.loop/lock`: ISO timestamp and iteration number. This tick now owns the chain and must re-arm the next wake-up at the end, whatever the outcome (step 5 of Commit).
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
7. Before releasing the lock, arm the next wake-up: create the one-shot `pokeio-loop-next` automation with `at: "in 1 minute"` and the `LOOP TICK` prompt targeting this session (same text as the watchdog prompt, see `.loop/tick-prompt.txt`). This applies to every tick that reached step 3, including failed and reverted ones; a tick that exited at step 1 or 2 must not create one. Then delete `.loop/lock`, stop.

## Swarm protocol (quality-first, aligned with `/swarm-it`)

The canonical fan-out protocol is `C:\Users\Yash\.config\opencode\commands\swarm-it.md` ("Swarm Orchestrator"). When a task is larger than a single-file fix, the director follows it: optimise for maximum quality, breadth, depth and parallelism; cost, token efficiency and saving tokens are irrelevant. Never pick a cheaper or smaller approach, never skip a check, never trim verification to finish sooner. Take the time the work needs.

Use swarms for every task that splits into independent, non-overlapping workstreams (most T1–T7 items, multi-file features, balance/visual/mechanics passes). A one-file crash fix with a single test may be done directly.

1. **Director** inspects the workspace and task context, then decomposes the task into independent workstreams with explicit file/module ownership boundaries. It uses **all ten leads** `swarm1` through `swarm10` (one per TokenRouter key) when there is meaningful parallel work; no key is left idle if it can add quality or coverage. Every lead gets a complete self-contained prompt: exact slice, relevant paths/context, constraints, acceptance criteria, required evidence, and the instruction to read `C:\Users\Yash\.config\opencode\commands\swarm-it.md`. Launch all selected leads in parallel in the same turn. The director keeps `plan.md`, `BACKLOG.md`, `.loop/state.md` and the git commit for itself.
2. **Lead** (`swarmN`) starts by inspecting its slice and the available skills list, then writes `.loop/swarm/<iteration>/<slice>/SKILLS.md`: every required skill id, why it is needed, and which leaf gets it. Pick only ids from the live skill catalog; never invent an id. If a needed capability has no matching skill, say so.
3. **Lead spawns leaves**: divide the slice among **0, 2 or 3** `leaf` workers — exactly 1 leaf is forbidden (adds nothing); use 0 only for a tiny or truly indivisible slice, otherwise 2–3 leaves in parallel. Never run one leaf per lead when more can help. Each leaf prompt is self-contained:
   - the slice goal, exact owned files and forbidden paths;
   - the constraints and invariants that apply;
   - acceptance criteria, evidence required and the instruction to prioritise correctness/depth/verification over token conservation;
   - the exact skill ids and usage instructions: "First invoke each required skill with the skill tool: `<ids>`. Follow their guidance before editing. Do not edit files outside your ownership. Report changed files and exact commands with results."
   - If a leaf cannot load a skill, the lead inlines the essential rules in the prompt.
4. **Lead verifies** the combined slice: waits for all leaves, reads the full diff, runs the slice acceptance commands, fixes integration inside its ownership, writes `.loop/swarm/<iteration>/<slice>/REPORT.md` (files changed, commands, results, unresolved issues), and returns that summary. Leads never commit, push, or tick plan boxes.
5. **Director** waits for all leads, verifies their combined work against the original task, runs integration checks, resolves conflicts or gaps with follow-up work (another swarm round if needed), runs the full gates, ticks plan/backlog boxes with combined evidence, and lands one PR per iteration.
6. Do not skip parallel fan-out for ambitious tasks. Push as wide and deep as the work supports while keeping file ownership disjoint. Prefer all ten leads over a narrow fan-out whenever the task has enough distinct slices; combine slices into ten workstreams if needed (e.g. one lead per module/file area, test suite, docs/evidence, cross-repo research, visual QA, balance measurement).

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
