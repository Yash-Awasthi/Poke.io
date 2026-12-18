# Catch duel (BR-CATCH) — design specification

Status: build-tick specification (iteration 11), branch `loop/iter-11-br-catch`.
Scope: binding `user_requirement.md` item 10 — replace the ball-throw catch with an isolated 1v1 duel triggered by the catch control plus an attack; defeating the target in the duel catches it. Plan items `BR-CATCH` and `BR-PARTY`; requirements audit Item 9 / `RA-03`.
Evidence: landed lines are cited as they exist on the working tree during this tick; anything not yet landed (combat, client, server, tests) is marked pending and must be reconciled by the lead.

## 1. Decision

Catching is a server-authoritative 1v1 duel. "C + attack" means the catch control is held while an attack slot is issued in the same input intent; the server picks the nearest eligible wild inside a forward aim cone and starts a duel whose state lives on both participants (`duel = { id, t }`). While the duel runs, only the two duelists can damage each other: every third-party damage, status, stat, knockback, area, projectile, follower and trainer source is blocked in both directions. Defeating the target (its HP reaches 0 inside the duel) converts it directly into a caught Pokémon through `makeMon` and `giveMon` (party, then PC with `PC_MAX = 30`), with one `catch` fx and no EXP, streak or KO credit. Ball throwing, `catchChance`, `resolveCatch`, the 5% HP refusal, the trainer copy-catch and the ball UI are removed. Duel constants live in `shared/rules.js:142-143`: `DUEL = { range: 260, leash: 360, time: 60, aimCone: 0.9 }` (frozen) and `DUEL_RULE = 'Catch: hold C + attack a wild Pokémon to start a 1v1 duel; win = catch.'`.

## 2. Problem and baseline measurements

Baseline (pre-tick HEAD) implements a fiddly ranged catch with RNG odds and no isolation:

- Trigger: `public/js/input.js:268-269` returned `KeyC` (or the HUD button / pad LB) as `throw`; `shared/world/core.js:259` stored `p.wantThrow = !!i.throw`; `shared/world/movement.js:204` called `throwBall` whenever `wantThrow && throwCd <= 0 && balls > 0`. Holding C with an attack just threw the ball on its 1 s cooldown; there was no chord.
- Ball: `shared/world/combat.js:157-168` spent a ball, set `throwCd = 1`, aim-assisted at wilds (`assist(p, 'ball', true)`), and fired a projectile at speed 520, ttl 1, radius 9. Humans started with 3 balls (`shared/world/progression.js:97` baseline), cap 10 (`shared/world/util.js:22` baseline), +2 per `poke-ball` orb (`progression.js:327-329` baseline), +4 per quest reward (`progression.js:262` baseline).
- Catch roll: `combat.js:169-172` baseline `catchChance(a, q) = clamp((1 - 0.85 * q.hp / q.mh) * status * min(1, (a.lvl + 3) / q.lvl) * (q.boss ? 0.15 : 1) * (q.wild ? 1 : 0.6), 0.03, 0.95)`, status 1.6 for sleep/freeze else 1.3. Audit probe: equal-level wild at 100% HP 15.0%, 50% 57.5%, 10% 91.5%, 10% asleep 95.0%; leader +10 levels 57.5%, -10 levels 30.7%; boss at 5% 14.4%; non-wild at 50% 34.5%.
- Resolution: `combat.js:224-238` baseline rejected targets below 5% HP ("Too weak to catch!"), froze the wild for 0.5 s (`q.catching`, `q.catchBy`, `q.catchP`, `q.stun`), and queued non-wilds in `this.pending` for 0.3 s (`combat.js:236` baseline, drained in `core.js:266-271` baseline). `movement.js:89-93` baseline froze the target while `catching > 0`; `combat.js:173-212` baseline resolved on one `rand()` draw, deleted the wild on success (`:183`), pushed the mon only when `a.party.length < PARTY_MAX` (`:207-208`) and printed "Party full, sent to the PC." (`:210`) although no PC existed, so the copy was lost; non-wilds got a copy-catch feed line (`:211`).
- Isolation: only the target was frozen. The thrower stayed mobile, every other wild and bot kept ticking (`core.js:261-278` baseline), third parties could damage the thrower (failing the catch) or the target once `catching` reached 0, and followers fired every 2.5 s (`movement.js:26-53` baseline, timer at `:32-33`).
- Tests: only `test/limits.test.mjs:23` touched throwing (500 calls to hammer the projectile budget); nothing asserted catch success, failure or party overflow.

## 3. Goals and non-goals

Goals: one deterministic trigger (catch control + attack in the same intent); server-side target choice; a two-sided duel state and timer visible in snapshots; total isolation of both duelists from every third party and of bystanders from the duel; win equals catch with real party-or-PC storage; clean release on loss, timeout, leash, Fly and disconnect; ball input, HUD, rewards and code paths removed; a player-visible ring, label and cue.

Non-goals: player-versus-player or friendly duels (`BR-SOCIAL`), trading, boss catching (bosses are excluded), catch EXP/streak, a PC management UI beyond storage and the `pc` count summary, partner-assist redesign (`BR-ASSIST`), party AOE/HoT (`BR-AOE`), new art or audio assets, and bot tournament/dominance balance (bots never issue the catch flag).

## 4. Rules

### 4.1 Trigger and eligibility

- The chord is: catch control held and an attack slot issued in the same intent (same tick). C alone does nothing: no ball, no fx, no cooldown, no aggro.
- Landed input and trigger: `setInput` sets `p.wantCatch = !!(i.throw || i.catch)` (`shared/world/core.js:260`), so the legacy `throw` intent field and a `catch` alias both drive the control. The trigger sits where attacks are issued (`shared/world/movement.js:231-240`): when the player is not busy (stun, sleep, freeze) and `p.use >= 0`, a target is looked up only when `p.wantCatch && !p.duel && this.mode !== 'br'`; if found, `startDuel(p, q)` runs and `useMove` is skipped, otherwise the ordinary attack runs. Bots never issue the catch flag and never duel; a dead or busy player cannot trigger because those paths skip the attack block.
- Landed eligibility (`duelTarget`, `shared/world/movement.js:85-98`): a target must be a living wild (`q.wild`), not a boss (`q.boss`), not an NPC (`q.npc`), not dead, and not already in a duel (`q.duel`). Bosses, trainers, bots, other humans and NPC leaders are therefore never valid; Battle Royale is rejected by the `mode !== 'br'` gate. A wild that is itself in a duel is not re-targeted.
- When no eligible target is in range, the chord degrades to the ordinary attack (`useMove`) and nothing else happens.

### 4.2 Aim cone and range

Landed selection (`shared/world/movement.js:85-98`): the nearest eligible wild with centre distance `d = hypot(q.x - p.x, q.y - p.y) <= DUEL.range` (260) and bearing `angDiff(atan2(dy, dx), p.aim) <= DUEL.aimCone` (0.9 rad, about 51.6° half-angle, measured centre-to-centre with no radius compensation). Nearest wins by `d`; the comparison `d > bd` is strict, so equal distances keep the first-inserted (lowest id) wild. Selection draws no RNG, and a chosen target consumes the chord: `useMove` is not called, so the triggering attack spends no cooldown and deals no damage.

### 4.3 Duel state and timer

Both participants carry `duel = { id, t }`: `id` is the partner's player id and `t` is elapsed duel seconds. The trainer's clock is authoritative: `stepDuel` adds `dt` to the trainer's `d.t`, mirrors it onto the wild (`shared/world/movement.js:100-115`), and the wild only mirrors the trainer's value or ends an orphaned duel. It ends with reason `'gone'` when the partner is missing or no longer points back (`:105`, `:110`), when either side is dead or `flying` (`:112`), with `'timeout'` when `d.t > DUEL.time` (`:113`, so the duel runs just past 60 s), and with `'leash'` when the distance exceeds `DUEL.leash` (`:114`). `stepDuel` is called from `step` while `p.duel` is set (`:141`). Snapshot exposes `dl: { id, t }` (t rounded to 0.1 s) or `null` on each entity and `pc` (PC count) (`shared/world/snapshot.js:41-42`), plus `mine().duel`, `mine().pc` and the legacy `balls` field pinned to 0 (`snapshot.js:101-103`). Initial `t`, aggro and fx on `startDuel` live in `combat.js` — pending.

### 4.4 Isolation matrix

During a duel, "duelists" are the two participants and "third party" is every other entity or source. Guards return before any RNG draw or fx.

| Source while a duel is active                      | Effect on a duelist                               | Effect on a third party                  |
| -------------------------------------------------- | ------------------------------------------------- | ---------------------------------------- |
| Third-party direct damage (melee, projectile)      | blocked                                           | blocked when the attacker is a duelist   |
| Third-party status (ailment, flinch)               | blocked                                           | blocked when the source is a duelist     |
| Third-party stat stages (drops, intimidate, web)   | blocked                                           | blocked when the source is a duelist     |
| Knockback from any third-party hit                 | blocked                                           | not applied by duelist attacks           |
| AOE / quake from a third party                     | blocked                                           | —                                        |
| AOE / quake from a duelist                         | allowed against the partner only                  | blocked                                  |
| Hazard zones (existing or newly placed)            | third-party zones blocked; partner's zone allowed | duelist zones do not tick on bystanders  |
| Delayed strikes                                    | third-party strikes blocked                       | duelist strikes hit the partner only     |
| DoT (burn, poison, leech seed), lava, status ticks | partner-sourced only; neutral/third-party blocked | —                                        |
| Projectiles and multi-volleys in flight            | third-party projectiles blocked                   | duelist projectiles hit the partner only |
| Beams                                              | third-party beams blocked                         | duelist beams hit the partner only       |
| Melee and contact abilities (helmet, spiky, etc.)  | partner only                                      | none                                     |
| Followers / bench partners                         | do not fire during a duel; never target a duelist | none                                     |
| Trainer-versus-wild interference (bots, leaders)   | blocked from targeting or hitting a duelist       | duelist cannot hit them                  |

Landed so far: followers stop firing while `p.duel` is set and skip `q.duel` targets (`movement.js:33`, `:42`); bots do not think during a duel (`ai.js:144`), bot target scans skip `q.duel` (`ai.js:161`) and `thinkWild` duels only its own partner (`ai.js:188-192`); bosses ignore duellists (`ai.js:200`); `challenge` and `thinkLeader` refuse during a duel (`ai.js:304`, `:352`); `ambush` is skipped during a duel (`ai.js:90`); the wild recycle keeps duelling wilds (`core.js:286`). The `hit`, `damage`, projectile, area, effect and stat guards in `combat.js`, plus the intimidate skip, are pending.

### 4.5 Damage ownership

Rule: while either side carries `duel`, `hit(a, q, ...)` admits only the pair whose `duel.id` points at each other; every other pair returns immediately with no damage, fx, status, stage, knockback, aggro or RNG draw. `damage(p, amt, byId)` admits damage to a duelist only when `byId` resolves to the partner, so environment, lava and neutral sources are blocked during a duel. Neither duelist can damage a third party, and bystanders take no duel damage. Implementation in `combat.js` — pending.

### 4.6 Win: defeating the target catches it

Rule: when the target's HP reaches 0 inside the duel, the win path runs instead of the normal knockout: the wild is removed from `players`, `makeMon` builds the caught record from the wild's species, form, regional form, level, IVs, nature, upgrades, shiny and current moves, and `giveMon` stores it. Landed helpers (`shared/world/progression.js`): `makeMon(sp, lvl, extra)` (`:137-172`) draws no RNG when given the wild's six IVs, nature (integer 0-24), upgrades and moves, never rolls shiny, clamps level to 1-100 and returns the `MON_KEYS` snapshot; `giveMon(p, mon)` (`:182-193`) pushes to `party` when `party.length < PARTY_MAX` (2), else pushes to `p.pc` and shifts the oldest entry while longer than `PC_MAX` (30), returning `{ to: 'party' | 'pc', box }`. Pending in `combat.js`: `winDuel` wiring, exactly one `catch` fx, no `ko` fx or feed line, no kill/streak increment, no `dropExp`/EXP gain, and clearing both `duel` fields.

### 4.7 Loss, timeout, leash, Fly, disconnect

- Loss: if the player's active Pokémon faints during the duel — bench step-in or trainer death — the dead duelist's `step` ends the duel with `'gone'` (`shared/world/movement.js:117-120`); the wild is released with no catch.
- Timeout: when the trainer's `t` passes `DUEL.time` (60) the duel ends with `'timeout'` (`movement.js:113`).
- Leash: when the duelists separate beyond `DUEL.leash` (360) the duel ends with `'leash'` (`movement.js:114`).
- Orphan: a missing partner, a partner whose `duel.id` no longer points back, or a `flying` participant ends the duel with `'gone'` (`movement.js:105`, `:110`, `:112`).
- Fly: flying is allowed and breaks the duel — `fly` spends the point, then calls `endDuel(p, 'gone')` before teleporting (`movement.js:62`); `p.flying` is also an end condition in `stepDuel` (`:112`).
- Disconnect: `removePlayer` calls `endDuel(p, 'gone')` before deleting the player (`shared/world/core.js:242-245`).
- Respawn: `reset` clears `duel: null` (`shared/world/progression.js:101`); the wild-side `stepDuel` ends an orphaned duel (`movement.js:105`).
- Release (pending `combat.js`): `endDuel` clears `duel` on both sides, emits one `duelEnd` fx with a short message, and gives the wild `aggro = owner, aggroT = 12`.

### 4.8 Rewards and credit

A duel catch grants no EXP, no kill, no streak and no knockout feed line; progression credit stays with the existing `catch` fx (`profile.caught`, mastery, collection, catch quests). Landed reward conversions (`shared/world/progression.js`): `reward(p, 'balls')` now grants `this.lvlChunk(p) * 6` EXP (`:332`), and a `poke-ball` orb pickup grants `chunk * 0.5 * (o.v || 1) * boost` EXP (`:398`); `reset` zeroes `balls` as a compatibility placeholder (`:98`) and keeps legacy `throwCd`, `wantThrow`, `catching` fields at zero (`:106-108`). `swapTo` is refused while `p.duel` is set (`:378`). Quiet mode keeps trainers immune to damage, so a duel there ends by timeout, leash or the target's defeat; team mode blocks teammate damage through the isolation rule; Battle Royale never starts a duel and its zone damage is unaffected.

## 5. Inputs and UI

- Keyboard and mouse: hold `KeyC` and press an attack (1-4, left/right click, Space, E or an on-screen move button) in the same tick. C alone does nothing.
- Gamepad: hold LB (the catch control, formerly throw) with a face button or trigger attack in the same intent.
- Touch: the HUD ball button is gone; a holdable CATCH button binds the same catch flag as `KeyC` (release, touch-cancel, pointer-cancel and blur all disarm it), and a move button pressed while it is held issues the chord.
- HUD: `#ballBtn` is removed from `public/index.html` (`:131` baseline) and its CSS rules; the control help text changes from "C throw Poké Ball" (`:65` baseline) to the duel chord; the party slot hint changes from "Catch with C" (`main.js:946` baseline). Pad and touch wording no longer says THROW.
- Duel presentation: a ground ring around each duelist, a "DUEL" label with the remaining timer from `dl`, a start cue and the `duelEnd` feed line; the target's HP bar tracks the win condition.
- Rewards: the quest `balls` reward label and server reward whitelist move off Poké Balls to match the EXP conversion.
- Pending files: `public/js/gamepad.js` (LB wording), `touch.js`, `main.js` (`bindCatch` on the new button, HUD removal, fx), `quests.js`, `public/index.html` (replace `#ballBtn` with the CATCH button), `public/css/app.css`, `server/room.mjs`, `public/js/sound.js` (duel cue).

## 6. Code map

Landed this tick:

- `shared/rules.js:142-143`: `DUEL` (range 260, leash 360, time 60, aimCone 0.9) and `DUEL_RULE`.
- `shared/world/util.js:22`: `PC_MAX = 30` alongside `PARTY_MAX = 2` (`:21`); `BALLS_MAX` kept as a compat constant.
- `shared/world/movement.js:33`, `:42`: follower suppression; `:62`: Fly breaks the duel; `:85-98`: `duelTarget`; `:100-115`: `stepDuel` (mirror, orphan, dead/flying, timeout, leash); `:119`: dead duelist ends the duel; `:231-240`: catch-intent chord and `startDuel`/`useMove` branch; `stepDuel` call at `:141`, legacy catching/throw block removed.
- `shared/world/core.js:242-245`: `removePlayer` ends the duel; `:260`: `wantCatch = !!(i.throw || i.catch)`; pending catch queue removed; `:286`: recycle keeps duelling wilds.
- `shared/world/ai.js:90`, `:144`, `:161`, `:188-192`, `:200`, `:304`, `:352`: duel isolation for ambush, bots, wilds, bosses, challenges and leaders.
- `shared/world/snapshot.js:41-42`: `dl` and `pc` on entities; `:101-103`: `balls` compat, `mine().duel`, `mine().pc`. Projectile `ball` field (`:46` baseline) removal is pending with `combat.js`.
- `shared/world/progression.js`: `balls: 0`, `pc`, `duel: null` in `reset` (`:97-101`); `makeMon` (`:137-172`); `giveMon` (`:182-193`); `reward('balls')` (`:332`); `swapTo` duel guard (`:378`); `poke-ball` pickup (`:398`).
- `shared/world/combat.js`: pending — `startDuel`, `endDuel`, `winDuel`, isolation guards in `hit`, `damage`, `stepProj`, `stepAreas`, `effects`, `stage`, `applyStatus`, removal of `throwBall` (`:157-168` baseline), `catchChance` (`:169-172` baseline), `resolveCatch` (`:173-212` baseline) and the ball branch of `stepProj` (`:224-238` baseline).
- `server/room.mjs`: pending — intent catch flag and reward whitelist.
- `public/js/input.js`: landing — `bindCatch(b)` (`:144`, no-op when the button is missing), `bindThrow` alias (`:166-168`), blur disarm; the wire flag is still `KeyC || throwHeld || pad LB` (`:285-286`) and `gamepad.js:31` still names LB `throw`.
- `public/js/render.js`: landing — `drawDuels` (`:796`, called at `:477`) draws a dashed type-tinted ring around each pair with a `DUEL` / `DUEL Ns` label from `dl`, static under reduced motion.
- `public/js/touch.js`, `main.js`, `quests.js`, `sound.js`, `gamepad.js`, `public/index.html`, `public/css/app.css`: pending (see §5).
- `test/duel.test.mjs`: pending (see §7); `test/limits.test.mjs:23` still calls `throwBall` until its owner updates it.

## 7. Tests plan (`test/duel.test.mjs`)

Fixture-safe data loading like `test/sim.test.mjs`; the suite covers:

- Chords: keyboard, pad and touch produce the catch + attack intent; C alone starts nothing and emits no fx; an attack without the catch control behaves normally; no eligible target leaves the attack ordinary.
- Eligibility and selection: nearest eligible wild inside the 260 range and 0.9 rad cone wins; out-of-cone, out-of-range, dead, already-duelling wilds, bosses, trainers, bots, humans and Battle Royale mode are excluded; equal-distance ties keep the lower id; no RNG draw on selection.
- Interrupt matrix over 600 seeded ticks: a hostile bystander 100 px away plus AOE, quake, beam, projectiles, multi-volley, melee, strike, zone, status, stat drops, knockback, DoT, lava, followers and trainer fire — neither duelist loses HP to a third party and no bystander takes duel damage.
- AOE-only-hits-target and follower-suppression cases; eliminating an outsider does not break the duel.
- Win: target HP 0 inside the duel catches it; party route, PC route and PC overflow with shift-oldest at 30; exactly one `catch` fx; no `ko` fx or feed; EXP, kills and streak unchanged; target removed; both duels cleared; same-seed run produces an identical snapshot hash.
- Loss (bench step-in and trainer death), timeout past 60 s, leash past 360, Fly breaking the duel, disconnect via `removePlayer` and respawn all release the wild cleanly with `duel = null` and the target aggroed.
- Quiet, teams and Battle Royale modes; snapshot `dl`/`pc`/`mine.duel`/`mine().pc` JSON round-trip; room `intent` keeps the catch flag and attack slot; `makeMon` deterministic fields with wild IVs/nature; `giveMon` party-then-PC; `swapTo` refused during a duel.
- Static sweep: `throwBall`, `catchChance`, `resolveCatch`, `ball: 1`, `wantThrow` and `ballBtn` are gone from `shared/` and `public/js/`.

## 8. Risks and edge cases

- Determinism: isolation guards must run before any `rand()` so ordinary fights keep identical seeds and hashes; only fights that start a duel diverge. Old replays carrying `throw: true` plus an attack now read as a duel chord.
- Isolation completeness: every damage ingress (`hit`, `damage`, `stepProj`, `stepAreas`, `contact`, `reactHit`, `effects`, `stage`, `applyStatus`, DoT and lava ticks, `stepZone`, intimidate, followers, bot/leader/wild targeting) needs the partner guard; one missed site leaks damage, status or a stage.
- Soft-locks: timeout, leash, Fly, death, orphaned partner and disconnect all funnel through `endDuel`; a release that forgets aggro or leaves `duel` on the wild would freeze or mis-aggro it.
- Party/PC: `giveMon` fills the party first and shifts the oldest PC entry at 30; the `makeMon` record must match `MON_KEYS` so `pack`/`load`/`swapTo` keep working.
- Compat fields: `balls`, `throwCd`, `wantThrow` and `catching` remain zeroed in `reset` and snapshots while `movement.js` still guards `p.catching` in `swapTo`; decide whether they are dropped after `combat.js` lands.
- Balance: bots never issue the catch flag, so tournament and dominance results stay unchanged; players lose the 3-95% roll and boss catches by design.
- Training gap: removing trainer copy-catch and the `balls` reward leaves the EXP conversion as the only replacement; quest labels and the server reward whitelist must move together.

## 9. Provenance

All rules here are plain JavaScript in this repository. Reference repositories under `C:\_GH\_insp\pokemon` are idea-level inspiration only; no code or art is copied from them, and no new assets are added. `data/`, `public/sprites/`, `public/items/` and `public/cries/` are untouched.
