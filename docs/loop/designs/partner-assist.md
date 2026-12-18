# Partner assist (BR-ASSIST) — design specification

Status: build-tick specification (iteration 12), branch `loop/iter-12-br-assist`, feature commit `4b2795a`; follow-ups in the same branch: `8b909bc` (partner shots keep their own move type; owner Ate ability neither retypes nor boosts them) and `58976b8` (reference-doc wording).
Scope: binding `user_requirement.md` item 11 — helper/partner Pokémon can assist in attacks randomly when they can supplement the player. Plan row `BR-10` and card `BR-ASSIST` (`plan.md:584`, `:597`); requirements audit Item 10 / `RA-09` (`docs/REQUIREMENTS_AUDIT.md:205-222`, `:343`).
Evidence: `file:line` references are against the working tree at read time (2026-12-19 01:37 IST); baseline references in §2 are against pre-change HEAD `e514d35`. Concurrent `BR-HOT` edits in the same working tree insert code ahead of `ASSIST` and inside `step()`, so `rules.js`, `movement.js` (after `followers`), `progression.js` and `snapshot.js` line numbers are as read at 01:37 IST while the BR-ASSIST code itself is unchanged since `8b909bc`. Pending or not-landed items are listed in §7 and §8 and are never assumed.

## 1. Decision

Benched party partners add a seeded random, conditional, own-type attack. Every `ASSIST.tick` (0.5 s) each living bench partner, in party-slot order, whose slot cooldown is 0 picks the nearest eligible entity within `ASSIST.range` (380 px) of its trail point and the best own-type damaging move against that target (power × effectiveness / cooldown^0.35, immune moves excluded). The partner fires only when it can supplement the active Pokémon: the chosen move is super-effective (effectiveness ≥ `ASSIST.supplement`, 1.25), or the owner has no damaging move of that type, or the owner's first matching-type damaging slot has more than 0.2 s of cooldown left. One `this.rand()` roll then fires with probability `ASSIST.chance` (0.25); firing sets that bench slot's cooldown to `ASSIST.cooldown` (3.0 s) and launches one projectile owned by the player, capped at `ASSIST.cap` (0.12) of the target's max HP, with power `max(10, move power × ASSIST.power × clamp(partner level / owner level, 0.5, 1.5))` and STAB from the partner form's types. At most one assist fires per tick, and `followers()` still returns at its top while the owner is in a catch duel. The old fixed 2.5 s deterministic max-power volley that used the owner's stats is replaced.

## 2. Problem and baseline measurements (before)

Baseline `followers()` at HEAD `e514d35` (`shared/world/movement.js:27-55`; the audit records the same code with slightly older line numbers at `docs/REQUIREMENTS_AUDIT.md:205-222`):

- Cadence: `if ((p.supT = (p.supT ?? 2) - dt) > 0) return; p.supT = 2.5;` (`movement.js:34-35`). A fixed 2.5 s timer with no RNG; every non-fainted bench partner fired on the same tick. `p.supT` fell back to 2 on first use; there was no per-partner cooldown.
- Target: nearest entity in `this.players` other than the owner, skipping `q.dead`, `q.prot > 0` and `q.duel`, within 320 px of `followerPos(p, i)` (`e514d35` `movement.js:39-48`, radius at `:40`). No wild, boss or enemy filter and no team filter; in team mode followers aimed at allies and `hit()` rejected the shot with `Team!` (`combat.js:475` at `e514d35`). The audit's pre-iteration-11 baseline also skipped `q.catching`; catch-duel changes had already removed that field by `e514d35`.
- Move pick: the single highest raw-power move with `p > 0` in the partner's moveset, sorted by power (`movement.js:49`). Own type, effectiveness, immunity, cooldown and target state were ignored; a partner with no damaging move did nothing.
- Delivery and identity: `this.shoot(p, mv, moves[mv].t, ang, 0.6, 0.12, fx, fy)` followed by `b.sup = 0.5` (`movement.js:51-53`). The projectile owner was the player, so `stepProj` computed `pw = (m.p || 50) * 0.5` with cap 0.12 (`combat.js:294` at `e514d35`), and `hit()` used the player's stats, types, STAB and abilities (`combat.js:494-501` at `e514d35`; STAB from `a.types` / owner Protean / Adaptability at `:501`). The partner contributed only a move name and its type.
- Guard and call site: `if (p.duel) return;` (`movement.js:33`); called from `step()` when `p.party.length` (`movement.js:242`); fainted partners were skipped (`:37`).
- Audit measurements: Item 10 is "partial" because timing is deterministic, there is no "can supplement" condition, the move choice is static max power, the bench mon's level, stats, types and ability are ignored beyond move name and type, and there is no assist test (`docs/REQUIREMENTS_AUDIT.md:205-222`). Party size baseline `PARTY_MAX = 2` (`shared/world/util.js:20` then); no test covered `followers`; next-plan item `RA-09` (`docs/REQUIREMENTS_AUDIT.md:343`).

## 3. Goals and non-goals

Goals: a seeded random assist proc; a supplement gate that only lets a partner add something the active Pokémon cannot do at that moment; own-type damaging move selection with effectiveness and cooldown; partner identity for power (level ratio) and STAB (partner types); per-bench-slot cooldown with snapshot state; an fx event, narration, HUD badge and particle burst; preserved duel suppression; deterministic results for a given seed.

Non-goals: partner as a field entity with HP, targeting or position (`BR-AOE` / `BR-HOT` own that model); partner status moves, off-type moves, healing or buffs; changes to catch duels (`BR-CATCH`); new art or audio assets; new sound cues (`public/js/sound.js` untouched); team-mode assist coordination; balance reruns or tuning beyond the landed constants.

## 4. Rules (landed)

### 4.1 Constants

`shared/rules.js:148-149`: `ASSIST` is frozen (`Object.freeze`) and `ASSIST_RULE` is the player-facing rule string.

| Key          | Value | Unit / meaning                                                               |
| ------------ | ----- | ---------------------------------------------------------------------------- |
| `tick`       | 0.5   | Seconds between assist passes; `p.supT` is reset to this value after a pass  |
| `chance`     | 0.25  | Probability of firing per eligible partner attempt (`this.rand() < chance`)  |
| `cooldown`   | 3.0   | Seconds of per-bench-slot cooldown written to `p.supCds[i]` on fire          |
| `range`      | 380   | Maximum distance from the partner trail point to the target centre           |
| `power`      | 0.5   | Multiplier applied to the selected move's power before the level-ratio scale |
| `cap`        | 0.12  | Per-hit damage cap as a fraction of target max HP (`Math.ceil(q.mh * 0.12)`) |
| `supplement` | 1.25  | Minimum type effectiveness for the super-effective supplement branch         |

### 4.2 Cadence, cooldowns and the random roll

- Invocation: `step()` calls `this.followers(p, dt)` when `p.party.length` is non-zero, after thinking, movement, move use and foraging (`shared/world/movement.js:312`). Dead entities return earlier in `step()`; `followers()` also guards `p.dead`.
- Early returns before any timing or RNG: `p.duel` (`movement.js:33`), `p.dead` (`:34`), empty `p.party` (`:35`). During a duel or death `p.supT` and `p.supCds` freeze.
- Cooldowns: `p.supCds ||= []` (`:36`); every step, before the tick gate, each slot becomes `Math.max(0, (p.supCds[i] ?? 0) - dt)` (`:37`), so cooldowns tick whenever `followers()` is reached, with or without a target.
- Tick timer: `if ((p.supT = (p.supT ?? ASSIST.tick) - dt) > 0) return; p.supT = ASSIST.tick;` (`:38-39`). `p.supT` is the time remaining to the next pass. `reset()` sets it to 0 (`shared/world/progression.js:103`), so the first step with a party passes immediately, then a pass occurs every 0.5 s; negative overshoot is discarded (one pass per step at most, no catch-up passes).
- Pass body: iterate bench slots `i` from 0 to `p.party.length - 1` ascending (`:40`). Skip a slot when the mon is missing, `m.fainted`, or `(m.hp ?? m.mh) <= 0` (`:42`); when `(p.supCds[i] ?? 0) > 0` (`:43`); when `m.moves` is not an array (`:44`); or when the partner form `m.form || this.formFor(m.sp, m.rf)` has no `d.pokemon[form]` entry or no `pk.t` array (`:45-47`).
- Target, move choice and supplement gate run first (`:48-86`). Only a partner that passes all of them reaches the single RNG draw: `if (this.rand() >= ASSIST.chance) continue;` (`:87`). A failed roll leaves the slot cooldown at 0 and continues to the next bench slot, which may draw again in the same pass. A partner that fails any earlier gate draws nothing, and a pass with no eligible candidate draws nothing.
- On success: `p.supCds[i] = ASSIST.cooldown` (`:88`), fire (`:89-93`), push the fx for a non-bot owner (`:94-95`), then `break` (`:96`): at most one assist per tick pass across the whole party.
- Expected rate for one continuously eligible partner: one attempt per 0.5 s pass, mean 4 attempts (2.0 s) to a success at p = 0.25, then 3.0 s cooldown plus up to one tick of alignment before the next eligible pass, so mean spacing is about 5.0–5.5 s (hard floor 3.0 s per slot, hard ceiling one per 0.5 s pass), versus one shot per partner every 2.5 s before.

### 4.3 Follower position, range and target filters

- `followerPos(p, i)` returns `p.trail[t.length - 1 - min(t.length - 1, (i + 1) * 3)]`, or `[p.x, p.y]` when `k < 0` (`movement.js:22-26`). The trail keeps at most 30 points, pushed when the last point is more than 14 px from the owner (`:28-32`).
- The assist call passes `i + 1` (`:48`): bench slot 0 fires from trail offset 6 and slot 1 from trail offset 9. This is one trail slot further back than the baseline (`i`, offsets 3 and 6) and than the drawn tails, which place bench slot `i` at offset `(i + 1) * 3` (`public/js/art/mons.js` `depthItems`; `public/js/render.js:968`). See §8.
- Candidate loop (`movement.js:51-58`): over `this.players.values()`, skip `q === p`, `q.dead`, `q.prot > 0`, `q.duel`, `q.id === p.duel?.id` (unreachable because `p.duel` returned at `:33`), and `this.teamsOn && sameTeam(p, q)` (`:53`). Distance is `Math.hypot(q.x - fx, q.y - fy)` from the trail point to the target centre; skip when `d > ASSIST.range` or `d >= fd` (`:55`). The nearest target wins and ties keep the first entity in `this.players` order.
- No aim cone, no facing requirement and no line-of-sight check: a target behind the owner is eligible (pinned by `test/assist.test.mjs:193`). There is no wild, boss or NPC filter; only duelists, dead, protected and same-team entities are excluded.
- The selected target is only the aim point. The projectile can still be blocked by a solid tile (`shared/world/combat.js:299`) or collide with any other entity along its path (`:302-311`), including a teammate (which `hit()` rejects with `Team!`, `:497`) or a protected entity (no damage).

### 4.4 Move selection

For the partner's moves `m.moves` (`movement.js:60-77`): skip unknown move ids, status moves (`x.c === 'status'`), moves whose type is not in the partner form's own types (`!pk.t.includes(x.t)`; `pk.t` is `data.pokemon[form].t`), and moves with zero effectiveness against the target (`e === 0`, `e = typeMul(this.d.types, x.t, foe.types)`). Score each remaining candidate as

`s = (x.p || 50) * e * (1 / (0.35 + 9 / (x.pp || 10) + (x.p || 0) / 110) ** 0.35)`

(power × effectiveness / base-cooldown^0.35, where the base cooldown term matches `cooldown(pp, power)` in `shared/rules.js:66`). Strict `s > best` keeps the earlier move on ties (move-slot order). There is no STAB term in the score, no range or kind filter, and no fallback to off-type moves: if no candidate remains, `mv` stays null and the slot is skipped with no RNG draw (`:77`).
The chosen move is always delivered as one `shoot()` projectile aimed at `atan2(foe.y - fy, foe.x - fx)` (`:91`, `:93`); `m.k` is not used to choose beam, zone, multi or AOE geometry (it still feeds the aimed miss check and owner ability power modifiers inside `hit()`). Because the hit options carry no `contact`, contact procs and contact multipliers do not fire, while the move's `pw`-based damage, secondary `effects()`, drain and recoil still run through `hit()`.

### 4.5 Supplement condition

`movement.js:78-86` first finds `slot`, the first index `j` of the owner's current moves `p.moves` whose move exists, is not a status move (`am.c !== 'status'`) and has `am.t === mv.t` (raw type equality with the partner's chosen move type); `slot` stays `-1` when none exists. The partner is eligible only when at least one branch holds; otherwise the slot is skipped with no RNG draw.

| Branch                 | Landed test                 | Meaning                                                                                          |
| ---------------------- | --------------------------- | ------------------------------------------------------------------------------------------------ |
| (a) super-effective    | `eff >= ASSIST.supplement`  | The chosen partner move has effectiveness at least 1.25 against the target (2 or 4 on the chart) |
| (b) coverage           | `slot < 0`                  | The active Pokémon has no damaging move of the partner's chosen type in `p.moves`                |
| (c) owner slot cooling | `(p.cd?.[slot] ?? 0) > 0.2` | The owner's first matching-type damaging slot has more than 0.2 s cooldown left (literal 0.2 s)  |

`eff` is the effectiveness already computed for the selected move. Branches (b) and (c) compare types directly against the owner's move list and slot cooldown; the code does not test whether the owner's moves are resisted by or immune to the target. A "target resists or is immune to the owner" condition from earlier notes is not landed.

### 4.6 Partner power, projectile and damage identity

- On a successful roll: `lr = clamp((m.lvl || p.lvl) / Math.max(1, p.lvl), 0.5, 1.5)`; `pw = Math.max(10, (mv.p || 50) * ASSIST.power * lr)`; `stabTypes = pk.t.slice()` (`movement.js:89-92`).
- Shot: `this.shoot(p, name, mv.t, ang, 0.6, ASSIST.cap, fx, fy, { pw, stabTypes })` (`:93`) — the player is the projectile owner (`o: p.id`), scale 0.6, cap 0.12, move name and move type, origin at the trail point plus 10 px along the aim (`combat.js:272`).
- `shoot()` keeps its normal projectile geometry from the move's base power (`pw = Math.min(m.p || 40, 150)` drives speed and radius, `combat.js:268-284`) and adds partner fields (`:286-290`): `b.pw = Math.max(1, pw)`, `b.stabTypes` copy, `b.sup = true` (opts.sup is undefined and `b.pw`/`b.stabTypes` are truthy), `b.supBy = null` (the caller passes no `supBy`). Owner `Big Shot` still scales projectile radius and lifetime (`:271`, `:279`, `:284`).
- `stepProj()` (`combat.js:294-311`): skips dead targets and the owner; `if (b.sup && a?.duel) continue` makes an in-flight assist shot inert while the owner duels (`:305`); `!duelOkay(a, q)` skips (`:306`). On collision it calls `hit(a, q, m, { cap: b.cap, pw: b.pw ?? ..., stabTypes: b.stabTypes ?? null })` (`:309`), pushes a `pop` fx and removes the projectile (`:310-311`). If the owner is dead at impact the hit is skipped but the projectile is still popped.
- `hit()` (`combat.js:493-585`): the type is `o.stabTypes ? m.t : this.moveType(a, m)` (`:508`), so owner Ate does not retype partner shots and its 1.2 power bonus is skipped when `o.stabTypes` is present (`:448`). STAB is `stabTypes.includes(type) ? 1.5 : 1` with owner Protean and Adaptability disabled when `o.stabTypes` is present (`:525`). All other damage factors stay the owner's: attack and defence stats/stages (`:517-518`), effectiveness with owner Scrappy (`:520-521`), crit roll and Sniper with owner Super Luck and crit items (`:523`, `:530`), random 0.85-1.15 roll, owner Gmax bonus, `powMul` (owner abilities, items, weather, biome, sky, pinch) with `o.pw` as power, `takeMul`, and the owner's combo chain (`:527-535`).
- Damage: `Math.min(calcDamage(a.lvl, o.pw || m.p || 50, atk, def, mul), Math.ceil(q.mh * (o.cap || 0.35)))` (`:537`); the level term in `calcDamage` and the attacker stats are the owner's, the power is the partner-scaled `pw`, and the cap is 0.12 of the target's max HP. Sturdy and Focus Sash apply as for any hit.
- Attribution stays with the owner: the target's wild aggro and `lastHit` are set to the owner (`:501-505`); boss raid damage is recorded under the owner (`:562`); damage is applied through `this.damage(q, dmg, a.id)` (`:569`), so knockouts add kills, streak, feed text and EXP under the owner (`:706-708`); drain, recoil, held-item procs and `effects(a, q, m)` secondary statuses/stat drops run with the owner as attacker (`:571-583`).

### 4.7 Suppression and negative conditions

| Condition                                                                | Where                                                 | Result                                                                                      |
| ------------------------------------------------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Owner in a catch duel (`p.duel`)                                         | `movement.js:33`                                      | Return before cooldown/timer/RNG; timers freeze                                             |
| Owner dead (`p.dead`)                                                    | `movement.js:34`                                      | Return; timers freeze                                                                       |
| Owner party empty                                                        | `movement.js:35`                                      | Return                                                                                      |
| Partner missing, fainted, or `(m.hp ?? m.mh) <= 0`                       | `movement.js:42`                                      | Skip slot, no RNG                                                                           |
| Bench slot cooldown > 0                                                  | `movement.js:43`                                      | Skip slot, no RNG                                                                           |
| Partner moves not an array, unknown form, or non-array types             | `movement.js:44-47`                                   | Skip slot, no RNG                                                                           |
| No eligible target in 380 px (or only dead/protected/duelists/teammates) | `movement.js:49-59`                                   | Skip slot, no RNG                                                                           |
| No own-type, damaging, non-immune move                                   | `movement.js:60-77`                                   | Skip slot, no RNG                                                                           |
| Supplement gate false                                                    | `movement.js:86`                                      | Skip slot, no RNG                                                                           |
| Seeded roll fails (`rand() >= 0.25`)                                     | `movement.js:87`                                      | No fire, no cooldown set; next slot may still roll this pass                                |
| Quiet/explore mode                                                       | Not checked in `followers()`; `combat.js:496`, `:668` | Shot fires; non-wild, non-NPC targets get `Explored!` fx and no damage; wilds are still hit |
| Owner stunned, asleep or frozen ("busy")                                 | Not checked in `followers()`                          | Partners still assist; the card's "owner busy" suppression is not landed                    |

### 4.8 State lifecycle

- `reset()` sets `supT: 0, supCds: []` (`shared/world/progression.js:103-104`).
- `load(p, m)` sets `p.supCds = []; p.supT = 0;` (`progression.js:375-376`), so swapping in a mon, a KO bench step-in (`combat.js:733`) and any other `load()` clear both.
- `swapTo(p, i)` keeps its refusal guard (`progression.js:385`: dead, `swapCd > 0`, missing or fainted target mon, `catching > 0`, or `p.duel`) and on success calls `load()` then `p.supCds = []` (`:389`) and sets `swapCd = 1.5`. Refusal leaves the timers untouched.
- Neither `supT` nor `supCds` is in `MON_KEYS` (`shared/world/util.js:35`), `pack()` (`progression.js:349-367`) or `makeMon()`. Cooldown is per bench slot on the player, so swapping a partner out and back clears its cooldown. This diverges from the `BR-ASSIST` card wording ("per-partner `asAt` cooldown in `MON_KEYS`; snapshot `mine.party[i].asCd`").

## 5. Snapshot and client

- Snapshot: every player entry in `snapshot().p` carries `sup: { cd, t }` (`shared/world/snapshot.js:45`) and `mine(p)` carries the same `sup` object (`:117`): `cd` is `p.supCds` mapped to `Math.round(Math.max(0, v) * 10) / 10` (or `[]` when `supCds` is not an array); `t` is `Math.round(Math.max(0, p.supT ?? 0) * 10) / 10`. Both are plain JSON numbers at 0.1 s resolution. `mine().party` entries (`:116`) expose `sp, form, lvl, hp, mh, sh, fainted, item, ht` and no assist cooldown. Snapshot projectile entries `pr` (`:49`) do not forward `sup`, `pw`, `stabTypes` or `supBy`.
- Server fx: after firing, a non-bot owner pushes `{ k: 'assist', id: p.id, sup: i, mv: name, ty: mv.t, x: Math.round(foe.x), y: Math.round(foe.y), s: '<species name> assisted with <move name>!' }` (`movement.js:94-95`). Bots emit no assist fx.
- Narration: `onFx` in `public/js/main.js:682-689` handles `e.k === 'assist'` only for the local player (`me?.id != null && (mine || e.id === me.id || e.by === me.id || e.owner === me.id)`), calling `say(e.s.trim() || 'Partner assist!')` and `audio.play('hit')`.
- HUD badge: `assistStatus(me)` (`main.js:757-776`) reads `me.sup.cd` and `me.party`, ignores fainted or `hp <= 0` bench entries, treats a missing or non-finite cd as 0, returns `null` with no living bench mon, `ASSIST READY` (`badge amber`) when the minimum cd is 0, otherwise `ASSIST CD Ns` (ceil of the minimum cd, class `badge`) or `ASSIST CD`. In `hud()` (`:796-810`) the badge is computed only when the owner is not in a duel (`duel = me.duel || p.dl`); the `DUEL` badge keeps priority and the assist text is part of the `setOnce('st', ...)` key. The badge reflects cooldown only, not whether a target or supplement condition exists, and an empty `cd` array reads as ready.
- Renderer: `addFx` emits a 12-particle burst at the event position in the move's type colours with `FX_TOKENS.level`, life 0.5 (`public/js/render.js:363-370`); `drawAssistMark` (`render.js:1413-1433`) draws a dashed ink/level ring around projectiles with `b.sup && !b.ball` (`:562`), static under reduced motion. That marker is currently unreachable from live snapshots because `pr` omits `sup` (§8).
- Sound: `public/js/sound.js` is unchanged; `cueForEvent` (`:165-202`) has no `assist` case and returns `null`; the client plays the existing `hit` cue explicitly.

## 6. Determinism

- The only new RNG draw is `this.rand()` at `movement.js:87`, reached only after a partner passes every eligibility gate. Passes with no eligible candidate draw nothing, and `shoot()`, `stepProj()` and the STAB change add no RNG calls; impact uses the same `hit()` rolls as any projectile.
- `p.supT` is now a remaining-time timer reset to `ASSIST.tick` instead of the old fixed 2.5 s countdown. Within a tick, the owner's own `useMove` runs before `followers()` (`movement.js:307`, `:312`), so the owner's projectile is pushed before an assist projectile from the same tick; projectile step order and all non-party entities are unchanged.
- Same seed and inputs produce identical `sup` state, projectile fields and fx. Adding `sup` to every player snapshot entry and to `mine()` changes snapshot bytes and therefore any pinned snapshot hashes; same-seed equality still holds.
- Scripted runs with a bench partner that meets the supplement condition now consume extra RNG draws where the baseline consumed none, so later RNG-dependent outcomes in those runs can differ from pre-change seeds. Runs with no party (or no eligible candidate) are draw-identical to the baseline.

## 7. Test plan (`test/assist.test.mjs`, `test/duel.test.mjs`)

Working tree at read time, `test/assist.test.mjs` (445 lines, 17 tests; fixture-safe data loading, `SEED = 20261219`, `DT = 1/30`):

- Constants: `ASSIST` exports `cooldown ≈ 3.0`, `supplement ≈ 1.25`, and any present `tick/chance/range/power/scale/cap` are finite, with `chance` in (0, 1], `range > 0`, `cap` in (0, 1] (`:103-116`).
- Supplement positives: super-effective target fires despite a ready matching owner slot (`:118-140`); owner without a damaging move of the partner type fires on a neutral target (`:142-166`); owner's matching-type slot on cooldown fires into a resisted target (`:168-191`); target behind the owner is eligible (`:193-206`).
- Negatives: resisted target with the owner's matching slot ready draws nothing over 6000 ticks (`:208-227`); immune target draws nothing (`:229-252`); status-only partner (`:254-269`); off-type damaging partner (`:271-293`); fainted partner (`:295-315`); zero-HP partner without the `fainted` flag (`:317-335`); target beyond `ASSIST.range` (`:337-355`); owner in a duel (`:371-391`); teammate-only target in teams mode (`:393-420`); dead owner (`:422-437`).
- Static guards: `followers()` guards on `p.duel` before any `shoot(` text (`:357-369`); `movement.js` and `combat.js` contain no `Math.random`, `Date.now`, `performance.now` or `new Date` (`:439-445`).

Pending in `test/assist.test.mjs` at the time of writing (present in feature commit `4b2795a`'s 20-test suite, omitted by the `8b909bc` rewrite and required by the `BR-ASSIST` card): rate band over 6000 ticks, same-seed/different-seed determinism with world hashes, at most one assist projectile per tick with two eligible partners, cooldown blocking a repeat from the same slot inside `ASSIST.cooldown`, partner identity (level-scaled `pw`, `t`, `stabTypes`, damage using partner STAB rather than the owner's), and snapshot/`mine` JSON `sup` state. Helpers for them (`eventKey`, `runAssist`) remain in the file. None of the tests were run in this docs slice; CI owns the run.

`test/duel.test.mjs:430-486` keeps the static follower guard: it slices `followers(p, dt) {` to `\n    fly(` and matches `/if\s*\(\s*p\.duel\s*\)\s*\{?\s*return\b/` (`:433-437`), asserts zero follower shots while `p.duel` is set, and after `endDuel` loops up to 1200 ticks until a follower shot appears (`:480-485`), widened from 90 ticks because firing is now probabilistic.

## 8. Risks and follow-ups

- Card divergence: `asAt` in `MON_KEYS` and `mine().party[i].asCd` are not landed. Landed state is player-level `supT`/`supCds` exposed as `sup: { cd, t }` on snapshot entries and `mine`; cooldowns are slot-scoped and cleared by `swapTo`/`load`. Decide whether per-partner persistent cooldown is still wanted or update the card.
- Shot origin: `followerPos(p, i + 1)` (`movement.js:48`) fires slot 0 from trail offset 6 and slot 1 from offset 9, while drawn tails sit at offsets 3 and 6 (`art/mons.js` `depthItems`, `render.js:968`) and the baseline used `followerPos(p, i)`. Tests place targets at 80 px so they do not observe the origin; change to `i` or move the drawing if shots must leave from the visible partner.
- Unreachable projectile marker: `render.js:562` checks `b.sup` on snapshot projectiles, but `snapshot.js:49` does not include `sup` (or `pw`/`stabTypes`) in `pr`, so `drawAssistMark` never runs live.
- Suppression gaps versus the card: no owner-busy check (stunned, asleep or frozen owners still get assists) and no quiet-mode check in `followers()`; quiet mode is neutralised later in `hit()`/`damage()` for non-wild, non-NPC targets, while wilds still take the damage.
- Target scope: bosses, NPC trainers, bots and other players (in FFA) are valid targets; only duelists, dead, protected and same-team entities are skipped. Boss raid damage and the kill/EXP/streak credit go to the owner (`combat.js:562`, `:569`, `:706-708`); Bot-owned entities with a bench that reach `followers()` can now assist too (only the fx is bot-suppressed, `movement.js:94`), so bot balance and dominance numbers may shift and were not rerun.
- Rate tuning: mean spacing for a continuously eligible partner is about 5.0–5.5 s (p = 0.25 per 0.5 s pass, 3.0 s cooldown) against 2.5 s fixed before; playtest (`BR-FUN`) and a balance rerun should confirm `chance`, `cooldown` and `tick`. The 0.2 s cooldown threshold in branch (c) is a literal, not an `ASSIST` field, and the supplement branches never test the owner's effectiveness against the target.
- In-flight shots: an assist projectile already in flight is skipped while the owner duels (`combat.js:305`); if the owner dies before impact no hit runs but the projectile is still popped and removed (`:309-311`).
- Tests: the six card-required cases listed as pending in §7 are not in the working tree; restore them before closing the item. `docs/PARTNER_ASSIST.md` and `README.md` are owned by the docs peers; companion items `BR-AOE` and `BR-HOT` still need their own party field model because bench partners remain plain `MON_KEYS` snapshots.
