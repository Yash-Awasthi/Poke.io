# Catch duel (BR-CATCH) — design specification

Status: build-tick specification (iteration 11), branch `loop/iter-11-br-catch`, landed in `14db9e3`.
Scope: binding `user_requirement.md` item 10 — replace the ball-throw catch with an isolated 1v1 duel triggered by the catch control plus an attack; defeating the target in the duel catches it. Plan items `BR-CATCH` and `BR-PARTY`; requirements audit Item 9 / `RA-03`.
Evidence: code-map and rule references are against landed `14db9e3`; baseline references in §2 are against pre-change HEAD `9dfa8ef`. Known implementation gaps are listed in §6.

## 1. Decision

Catching is a server-authoritative 1v1 duel. "C + attack" means the catch control is held while an attack slot is issued in the same input intent; the server picks the nearest eligible wild inside a forward aim cone and starts a duel whose state lives on both participants (`duel = { id, t }`). While the duel runs, only the two duelists can damage each other: every third-party damage, status, stat, knockback, area, projectile, follower and trainer source is blocked in both directions. Defeating the target (its HP reaches 0 inside the duel) converts it directly into a caught Pokémon through `makeMon` and `giveMon` (party, then PC with `PC_MAX = 30`), with one `catch` fx and no EXP, streak or KO credit. Ball throwing, `catchChance`, `resolveCatch`, the 5% HP refusal, the trainer copy-catch and the ball UI are removed. Duel constants live in `shared/rules.js:142-143`: `DUEL = { range: 260, leash: 360, time: 60, aimCone: 0.9 }` (frozen) and `DUEL_RULE = 'Catch: hold C + attack a wild Pokémon to start a 1v1 duel; win = catch.'`.

## 2. Problem and baseline measurements

Baseline (pre-tick HEAD `9dfa8ef`) implements a fiddly ranged catch with RNG odds and no isolation:

- Trigger: `public/js/input.js:268-269` returned `KeyC` (or the HUD button / pad LB) as `throw`; `shared/world/core.js:259` stored `p.wantThrow = !!i.throw`; `shared/world/movement.js:204` called `throwBall` whenever `wantThrow && throwCd <= 0 && balls > 0`. Holding C with an attack just threw the ball on its 1 s cooldown; there was no chord.
- Ball: `shared/world/combat.js:157-168` spent a ball, set `throwCd = 1`, aim-assisted at wilds (`assist(p, 'ball', true)`), and fired a projectile at speed 520, ttl 1, radius 9. Humans started with 3 balls (`shared/world/progression.js:97` baseline), cap 10 (`shared/world/util.js:22` baseline), +2 per `poke-ball` orb (`progression.js:327-329` baseline), +4 per quest reward (`progression.js:262` baseline).
- Catch roll: `combat.js:169-172` baseline `catchChance(a, q) = clamp((1 - 0.85 * q.hp / q.mh) * status * min(1, (a.lvl + 3) / q.lvl) * (q.boss ? 0.15 : 1) * (q.wild ? 1 : 0.6), 0.03, 0.95)`, status 1.6 for sleep/freeze else 1.3. Audit probe: equal-level wild at 100% HP 15.0%, 50% 57.5%, 10% 91.5%, 10% asleep 95.0%; leader +10 levels 57.5%, -10 levels 30.7%; boss at 5% 14.4%; non-wild at 50% 34.5%.
- Resolution: `combat.js:224-238` baseline rejected targets below 5% HP ("Too weak to catch!"), froze the wild for 0.5 s (`q.catching`, `q.catchBy`, `q.catchP`, `q.stun`), and queued non-wilds in `this.pending` for 0.3 s (`combat.js:236` baseline, drained in `core.js:266-271` baseline). `movement.js:89-93` baseline froze the target while `catching > 0`; `combat.js:173-212` baseline resolved on one `rand()` draw, deleted the wild on success (`:183`), pushed the mon only when `a.party.length < PARTY_MAX` (`:207-208`) and printed "Party full, sent to the PC." (`:210`) although no PC existed, so the copy was lost; non-wilds got a copy-catch feed line (`:211`).
- Isolation: only the target was frozen. The thrower stayed mobile, every other wild and bot kept ticking (`core.js:261-278` baseline), third parties could damage the thrower (failing the catch) or the target once `catching` reached 0, and followers fired every 2.5 s (`movement.js:26-53` baseline, timer at `:32-33`).
- Tests: baseline `test/limits.test.mjs:23` called `throwBall` 500 times to hammer the projectile budget; nothing asserted catch success, failure or party overflow. The landed test uses `rock-blast` volleys instead (`test/limits.test.mjs:17-33`).

## 3. Goals and non-goals

Goals: one deterministic trigger (catch control + attack in the same intent); server-side target choice; a two-sided duel state and timer visible in snapshots; total isolation of both duelists from every third party and of bystanders from the duel; win equals catch with real party-or-PC storage; clean release on loss, timeout, leash, Fly and disconnect; ball input, HUD, rewards and code paths removed; a player-visible ring, label and cue.

Non-goals: player-versus-player or friendly duels (`BR-SOCIAL`), trading, boss catching (bosses are excluded), catch EXP/streak, a PC management UI beyond storage and the `pc` count summary, partner-assist redesign (`BR-ASSIST`), party AOE/HoT (`BR-AOE`), new art or audio assets, and bot tournament/dominance balance (bots never issue the catch flag).

## 4. Rules

### 4.1 Trigger and eligibility

- The chord is: catch control held and an attack slot issued in the same intent (same tick). C alone does nothing: no ball, no fx, no cooldown, no aggro.
- Landed input and trigger: `setInput` sets `p.wantCatch = !!(i.throw || i.catch)` (`shared/world/core.js:260`), so the legacy `throw` intent field and a `catch` alias both drive the control; the client wire field remains `throw` (`public/js/input.js:285-286`, `server/room.mjs:80`). The trigger sits where attacks are issued (`shared/world/movement.js:231-240`): when the player is not busy (stun, sleep, freeze) and `p.use >= 0`, a target is looked up only when `p.wantCatch && !p.duel && !p.wild && !p.npc && this.mode !== 'br'` (`:232`); if found, `startDuel(p, q)` runs (`:234`) and `useMove` is skipped, otherwise the ordinary attack runs (`:237`). `startDuel` sets `a.use = -1`, consuming the triggering attack press (`combat.js:62`). Bots never issue the catch flag and never duel; a dead or busy player cannot trigger because those paths skip the attack block.
- Landed eligibility (`duelTarget`, `shared/world/movement.js:85-98`): a target must be a living wild (`q.wild`), not a boss (`q.boss`), not an NPC (`q.npc`), not dead, and not already in a duel (`q.duel`). `startDuel` re-checks these plus `a`/`q` presence in `players`, non-wild/non-NPC attacker and `mode !== 'br'` (`combat.js:55-59`). Bosses, trainers, bots, other humans and NPC leaders are therefore never valid; Battle Royale is rejected by the `mode !== 'br'` gate. A wild that is itself in a duel is not re-targeted.
- When no eligible target is in range, the chord degrades to the ordinary attack (`useMove`) and nothing else happens.

### 4.2 Aim cone and range

Landed selection (`shared/world/movement.js:85-98`): the nearest eligible wild with centre distance `d = hypot(q.x - p.x, q.y - p.y) <= DUEL.range` (260) and bearing `angDiff(atan2(dy, dx), p.aim) <= DUEL.aimCone` (0.9 rad, about 51.6° half-angle, measured centre-to-centre with no radius compensation). Nearest wins by `d`; because the reject test is strict `d > bd`, a later equal-distance entry replaces the earlier one, so ties go to the last qualifying wild in `players` order (normally the higher id). Selection draws no RNG, and a chosen target consumes the chord: `useMove` is not called, so the triggering attack spends no cooldown and deals no damage.

### 4.3 Duel state and timer

Both participants carry `duel = { id, t }`: `id` is the partner's player id and `t` is elapsed duel seconds. `startDuel` sets both to `t = 0` (`combat.js:60-61`), aggroes the wild for at least 12 s (`:63-64`) and pushes one `duel` fx with `${an} challenges ${bn} (Lv${q.lvl})!` (`:65-67`). The trainer's clock is authoritative: `stepDuel` adds `dt` to the trainer's `d.t`, mirrors it onto the wild (`shared/world/movement.js:100-115`), and the wild only mirrors the trainer's value or ends an orphaned duel. It ends with reason `'gone'` when the partner is missing or no longer points back (`:105`, `:110`), when either side is dead or has `flying` set (`:112`), with `'timeout'` when `d.t > DUEL.time` (`:113`, so the duel runs just past 60 s), and with `'leash'` when the distance exceeds `DUEL.leash` (`:114`). `stepDuel` is called from `step` while `p.duel` is set (`:141`), and a dead duelist ends its duel at the top of `step` (`:117-120`). Snapshot exposes `dl: { id, t }` (t rounded to 0.1 s) or `null` on each entity and `pc` (PC count) (`shared/world/snapshot.js:41-42`), plus `mine().duel`, `mine().pc` and the legacy `balls` field pinned to 0 (`snapshot.js:101-103`).

### 4.4 Isolation matrix

During a duel, "duelists" are the two participants and "third party" is every other entity or source. The central predicate is `duelOkay(a, b)` (`combat.js:45-52`): true for self, for two non-duelists, or for mutual partners present in `players`; otherwise fail-closed false.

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

Landed guards: `hit` rejects non-`duelOkay` pairs before any RNG or fx (`combat.js:471-472`); area, beam, melee, projectile, strike and zone hit loops filter through `duelOkay` (`:191-193`, `:228`, `:290-291`, `:307`, `:319-324`); `stage`, `applyStatus`, `effects` and `damage` enforce the same partner rule (`:590-609`, `:610-619`, `:620-638`, `:639-653`); `ko` releases any duel before knockout effects (`:676-678`); `assist` and `pressured` ignore non-partners (`combat.js:159`, `movement.js:293`); Intimidate is skipped for a dueling source and skips dueling targets (`movement.js:157-166`); followers stop firing while `p.duel` is set and skip `q.duel` targets (`movement.js:33`, `:42`); bots return while dueling, skip dueling targets, duel only their own partner, and leaders/ambushers refuse (`ai.js:90`, `:144`, `:161`, `:188-200`, `:304`, `:352`); the wild recycle keeps dueling wilds (`core.js:286`); `swapTo` is refused during a duel (`progression.js:378`). The lava tick still draws one `rand()` for its burn roll before `applyStatus` rejects a duelist's burn (`movement.js:176-183`), so the RNG-stream claim is "no draw from damage/status/effects guards", not literally every line.

### 4.5 Damage ownership

Rule: while either side carries `duel`, `hit(a, q, ...)` admits only the pair whose `duel.id` points at each other; every other pair returns immediately with no damage, fx, status, stage, knockback, aggro or RNG draw. `damage(p, amt, byId)` admits damage to a duelist only when `byId` is `p.id` or resolves to the partner, so environment, lava and neutral sources are blocked during a duel. Neither duelist can damage a third party, and bystanders take no duel damage. Landed at `combat.js:472` and `combat.js:639-652`; see §6 F1 for the known lethal return-packet bug on the trainer-target side.

### 4.6 Win: defeating the target catches it

Rule: when the target's HP reaches 0 inside the duel, the win path runs instead of the normal knockout: the wild is removed from `players`, `makeMon` builds the caught record from the wild's species, form, regional form, level, current moves, IVs, nature, upgrades and shiny, and `giveMon` stores it. Landed helpers (`shared/world/progression.js`): `makeMon(sp, lvl, extra)` (`:137-174`) draws no RNG when given the wild's six IVs, nature (integer 0-24), upgrades and moves, never rolls shiny, clamps level to 1-100 and returns the `MON_KEYS` snapshot; `giveMon(p, mon)` (`:182-193`) pushes to `party` when `party.length < PARTY_MAX` (2), else pushes to `p.pc` and shifts the oldest entry while longer than `PC_MAX` (30), returning `{ to: 'party' | 'pc', box }`. Landed win path (`combat.js:100-152`): a final blow on the wild partner in `hit` (`:525-529`) or lethal partner damage in `damage` (`:649-650`) calls `winDuel(a, q)`, which builds HP from the wild's `mh`, calls `makeMon` (with an inline fallback if absent), calls `giveMon` (with inline party/PC fallback), clears both `duel` fields, sets the wild dead/deleted, emits exactly one `catch` fx `{ k: 'catch', id: a.id, sp, boss: 0, sh, x, y, s: 'Gotcha! … was caught!' }` (`:150`) and returns. No `ko` fx, `feed` line, `dropExp`/EXP gain, `kills++` or `streak++` runs for the caught target.

### 4.7 Loss, timeout, leash, Fly, disconnect, respawn

- Loss: if the player's active Pokémon faints from partner damage, `ko` ends the duel with `'lost'` (`combat.js:676-678`); a healthy bench mon steps in (`:699-715`) or the trainer dies (`:716-725`). `endDuel` releases the wild with a 12 s aggro window on the trainer and a `'Duel lost!'` fx (`combat.js:72-89`). If the wild is KO'd by a non-duel source instead, `ko` ends the duel with `'gone'` and there is no catch.
- Timeout: when the trainer's `t` passes `DUEL.time` (60) the duel ends with `'timeout'` (`movement.js:113`), fx `'The duel timed out!'`.
- Leash: when the duelists separate beyond `DUEL.leash` (360) the duel ends with `'leash'` (`movement.js:114`), fx `'The duel broke off!'`.
- Orphan: a missing partner, a partner whose `duel.id` no longer points back, or a dead participant ends the duel with `'gone'` (`movement.js:105`, `:110`, `:112`, `:119`), fx `'The duel ended.'`.
- Fly: flying is allowed when the normal conditions hold (`calm >= 4`, not recharging, enough points) and breaks the duel — `fly` spends the point, calls `endDuel(p, 'gone')` and then teleports (`movement.js:57-69`, end at `:62`). The `p.flying` check in `stepDuel` is currently dead code because nothing assigns `flying`; see §6.
- Disconnect: `removePlayer` calls `endDuel(p, 'gone')` before deleting the player (`shared/world/core.js:242-246`).
- Respawn: `reset` clears `duel: null` (`shared/world/progression.js:101`); the wild side's `stepDuel` releases an orphaned duel (`movement.js:105`). Battle Royale never starts a duel (`movement.js:232`, `combat.js:58`) and `newRound` clears any duel field (`combat.js:380`).
- Release: `endDuel` clears both sides, aggros the wild to the trainer when the trainer exists, and emits one `duelEnd` fx (`combat.js:72-89`).

### 4.8 Rewards and credit

A duel catch grants no EXP, no kill, no streak and no knockout feed line; progression credit stays with the existing `catch` fx (`profile.caught`, mastery, collection, catch quests, `life.cats`). Landed reward conversions (`shared/world/progression.js`): `reward(p, 'balls')` now grants `this.lvlChunk(p) * 6` EXP (`:329-338`, gain at `:332`), and a `poke-ball` orb pickup grants `chunk * 0.5 * (o.v || 1) * boost` EXP (`:398`); `reset` zeroes `balls` as a compatibility placeholder (`:98`) and keeps legacy `throwCd`, `wantThrow`, `catching` fields zeroed (`:106-108`). `public/js/quests.js` offers only `exp`, `candy` and `item` rewards (`:5`) and migrates a saved `balls` quest reward to `exp` (`:39-40`). `server/room.mjs` keeps `'balls'` in its legacy reward whitelist (`:84`), which now maps to EXP through `progression.reward` (`test/server.test.mjs:315-319`). `swapTo` is refused while `p.duel` is set (`progression.js:378`). Quiet mode keeps trainers immune to damage, so a duel there ends by timeout, leash or the target's defeat; team mode blocks teammate damage through the isolation rule; Battle Royale never starts a duel and its zone damage is unaffected.

## 5. Inputs and UI

- Keyboard and mouse: hold `KeyC` and press an attack (1-4, left/right click, Space, E or an on-screen move button) in the same tick. C alone does nothing. `input.read` returns `{ ..., use, throw: thr }` with `thr = KeyC || throwHeld || pad LB` (`public/js/input.js:285-286`).
- Gamepad: hold LB (`gamepad.js:31` maps LB to the `throw` flag, which now means catch armed) with a face button A/B/X/Y or trigger RT/LT attack in the same intent; right stick aims.
- Touch: the old HUD ball button is gone; a holdable CATCH button (`#catchBtn`, `public/index.html:133-138`, bound by `input.bindCatch` at `main.js:135`) sets the same catch flag as `KeyC`, released on lift, `touchcancel`, `pointercancel`, `mouseleave` and window blur (`input.js:60-66`, `:144-160`). Pressing a move button while CATCH is held issues the chord. `input.js:166-168` keeps a `bindThrow` alias for old callers.
- Controls help now reads "hold C (or LB / touch CATCH) + attack a wild Pokémon to start a 1v1 duel; win to catch it" (`public/index.html:65`); the CATCH button carries title/aria text "Catch: hold to arm, then attack a wild Pokémon to start a 1v1 duel" (`:133-137`).
- HUD: `#ballBtn` is replaced by `#catchBtn` and `#pcHud` (`public/index.html:133-138`, CSS `#catchBtn`/`#pcHud` at `public/css/app.css:922-927`); the bag shows `PC N` from snapshot `pc` (`main.js:823-828`); an empty party slot shows `C + attack` with a hover title explaining the duel (`main.js:998-1002`); own-player status shows a `DUEL` badge while `me.duel`/`p.dl` is set (`main.js:766-773`).
- Duel presentation: `drawDuels` (`public/js/render.js:478` call, `:789-853`) draws a dashed, type-tinted ring around each live pair, a `DUEL Ns` remaining-time label computed from `DUEL.time - dl.t` (`:839-842`), a `DUEL` fallback when `t` is absent, and static dashes under reduced motion (`dashOffset: M.spin ? -now * 18 : 0` at `:834`). Start and end fx are narrated through the dialog queue (`say`, `main.js:625-643`) with `lvl`/`ko` audio cues, not the `#feed` list. A successful catch plays `caught`, shows the catch line, updates the profile/cry/catch quest (`main.js:644-656`).

## 6. Code map and known gaps

Landed in `14db9e3`:

- `shared/rules.js:142-143`: `DUEL` (range 260, leash 360, time 60, aimCone 0.9) and `DUEL_RULE`.
- `shared/world/util.js:21-23`: `PARTY_MAX = 2`, `PC_MAX = 30`, `BALLS_MAX = 10` kept as a compat constant.
- `shared/world/combat.js`: `duelWith` `:34-43`; `duelOkay` `:45-52`; `startDuel` `:55-69`; `endDuel` `:72-89`; `loseDuel` `:91-97`; `winDuel` `:100-152`; `assist` `:153-169`; `hitIn` `:191-193`; beam guard `:228`; `stepProj` `:280-300`; `stepAreas` `:301-330`; BR reset `:380`; `hit` top/lethal win/damage branch `:471-472`, `:525-529`, `:538-544`; `contact`/`reactHit` `:568-589`; `stage` `:590-609`; `applyStatus` `:610-619`; `effects` `:620-638`; `damage` `:639-653`; `ko` `:676-726`. Ball-throw helpers (`throwBall`, `catchChance`, `resolveCatch`), the ball projectile branch, the 5% refusal, the pending catch queue and trainer copy-catch are gone.
- `shared/world/movement.js`: follower suppression `:33`, `:42`; Fly release `:57-69` (`:62`); `duelTarget` `:85-98`; `stepDuel` `:100-115`; dead cleanup `:117-120` (`:119`); `stepDuel` call `:141`; Intimidate guards `:157-166`; DoT/lava `:168-184`; chord `:231-240`; Pressure guard `:289-297`. The old `catching`/`wantThrow` block is removed.
- `shared/world/core.js`: `removePlayer` ends the duel (`:242-246`, end `:244`); `wantCatch = !!(i.throw || i.catch)` (`:260`); pending queue gone (`:261-275`); recycle keeps dueling wilds (`:286`).
- `shared/world/ai.js:90`, `:144`, `:161`, `:188-200`, `:304`, `:352`: duel isolation for ambush, bots, wilds, bosses, challenges and leaders.
- `shared/world/progression.js`: `reset` zeros balls and adds `pc`/`duel` (`:97-108`); `makeMon` `:137-174`; `giveMon` `:182-193`; `reward('balls')` `:329-338` (`:332`); `swapTo` guard `:376-385` (`:378`); `poke-ball` pickup `:398`.
- `shared/world/snapshot.js`: `dl`/`pc` on entities (`:41-42`); compat `balls: 0` and `mine().duel`/`mine().pc` (`:101-103`); stale projectile `ball` field remains at `:47`.
- `public/js/input.js`: blur disarm (`:60-66`); `bindCatch` (`:144-160`); `bindThrow` alias (`:166-168`); pad LB (`:228`); wire flag `throw` (`:285-286`).
- `public/js/main.js`: `bindCatch` (`:135`); `duelWho` (`:576-585`); duel/duelEnd dialog and audio (`:625-643`); catch handler (`:644-656`); `duelMate` (`:733`, `:750`); DUEL badge (`:766-773`); PC HUD (`:823-828`); empty-slot hint (`:998-1002`).
- `public/index.html:65`, `:133-138`; `public/css/app.css:922-927` (`#catchBtn`, `#pcHud`); `public/js/render.js:3`, `:478`, `:789-853`; `public/js/quests.js:5`, `:39-40`, `:54`.
- `server/room.mjs` is unchanged by design: `intent` forwards only the `throw` wire flag (`:80`), and `REWARDS` still whitelists `'balls'` (`:84`), which now grants EXP (`:138` → `progression.js:332`). `test/room.test.mjs:82` pins the intent shape.
- `test/duel.test.mjs` (1065 lines, 28 tests); `test/limits.test.mjs:17-33` no longer calls `throwBall`; `test/server.test.mjs:315-319` asserts a `balls` reward grants EXP and adds no balls.

Known gaps to reconcile outside this doc (tracked in `.loop/swarm/11/duel-docs/REPORT.md`):

- **F1 (blocker) — `shared/world/combat.js:538-544`:** the mutual-duel branch subtracts damage directly and calls `winDuel(a, q)` on `q.hp <= 0` without checking which side is wild. When the wild partner lands a lethal hit on the trainer through `hit()`, `winDuel(wild, trainer)` builds a mon from the trainer's Pokémon, deletes the trainer from `players` (`:149`) and emits a catch fx keyed to the wild; loss never reaches bench step-in or trainer death. Loss tests call `w.damage(...)` directly and miss it. Fix: call `this.damage(q, dmg, a.id)` unconditionally there and guard `winDuel` with `q.wild && !a.wild`; add a wild-`useMove`-kills-trainer test.
- `movement.js:112` checks `p.flying`/`q.flying`, but `flying` is never assigned anywhere; Fly already ends the duel explicitly at `:62`.
- Test coverage missing vs the contract list: respawn, quiet, teams, Battle Royale, room-intent `throw` flag, input-level keyboard/pad/touch chord, static sweep, and the wild-kills-trainer path above.
- Stale leftovers: `snapshot.js:47` `ball` field; `render.js:555` `!b.ball`; `input.js:166-168` `bindThrow` alias; `progression.js:106-108` compat fields and `:378` `p.catching > 0`; `sound.js:55,159,189-190,258` and `audio.js:244` throw cue; `gamepad.js:10` comment "throw (LB)"; unused `duelWith`/`loseDuel`; `wantCatch` is not initialised in `reset`.
- Residual edge notes: a strike or zone launched by a duelist before the duel ends keeps ticking after `endDuel` and can hit bystanders once `duelOkay` sees the cleared fields; `main.js:648` prefers the catcher row's snapshot `sh` over the fresh `e.sh` from the catch fx.

## 7. Tests plan (`test/duel.test.mjs`)

Fixture-safe data loading like `test/sim.test.mjs`. Landed (28 tests): chord and no-op cases (`:61-136`); C+attack starts a duel (`:138`), fallback normal attack with no target (`:179`), out-of-cone (`:215`), trainer exclusion (`:232`), boss exclusion (`:256`); 600-tick hostile-bystander isolation (`:279-340`); AOE-only-hits-target (`:342-374`); moves aimed at a bystander (`:376-429`); follower suppression (`:430-486`); win into party with one catch fx and no KO/streak (`:487-534`), full party into PC (`:535-576`), PC overflow at 30 (`:577-624`); trainer death (`:626-658`), bench step-in (`:660-698`); timeout (`:700`), leash (`:735`), Fly (`:765`), disconnect (`:803`), target killed by non-duel source (`:845`); snapshot/mine JSON (`:883-937`); same-seed hash (`:939-961`); `makeMon` deterministic/default draws (`:963-1002`); `giveMon` party-then-PC (`:1004-1038`); `swapTo` refused (`:1039-1065`).

Still planned from the BR-CATCH contract: respawn, quiet, teams and Battle Royale cases; room `intent` preserving `throw`/`use`; input-level keyboard (`KeyC`), pad LB and touch `bindCatch` chord tests; a static sweep (currently would flag the stale leftovers in §6); and a wild-`useMove`-kills-trainer test that exercises the `hit()` path (F1).

## 8. Risks and edge cases

- Determinism: isolation guards run before any `rand()` in `hit`, `effects`, `applyStatus`, `stage`, `damage`, selection and `startDuel`; ordinary fights keep identical seeds and hashes, and only fights that start a duel diverge. Old replays carrying `throw: true` plus an attack now read as a duel chord. The lava burn roll at `movement.js:178` still consumes a draw even when the duelist's burn is rejected.
- Isolation completeness: every damage ingress (`hit`, `damage`, `stepProj`, `stepAreas`, `contact`, `reactHit`, `effects`, `stage`, `applyStatus`, DoT and lava ticks, `stepZone`, Intimidate, followers, bot/leader/wild targeting) needs the partner guard; one missed site leaks damage, status or a stage. F1 shows why a bypass around `damage` is risky.
- Soft-locks: timeout, leash, Fly, death, orphaned partner and disconnect all funnel through `endDuel`; a release that forgets aggro or leaves `duel` on the wild would freeze or mis-aggro it.
- Party/PC: `giveMon` fills the party first and shifts the oldest PC entry at 30; the `makeMon` record must match `MON_KEYS` so `pack`/`load`/`swapTo` keep working.
- Compat fields: `balls`, `throwCd`, `wantThrow`, `catching` and the projectile `ball` field remain as harmless placeholders until a cleanup pass; decide after the blocker fixes whether to drop them.
- Balance: bots never issue the catch flag, so tournament and dominance results stay unchanged; players lose the 3-95% roll and boss catches by design.
- Training gap: removing trainer copy-catch and the `balls` reward leaves the EXP conversion as the only replacement; quest labels moved to EXP, while the server whitelist keeps `'balls'` for legacy clients.

## 9. Provenance

All rules here are plain JavaScript in this repository. Reference repositories under `C:\_GH\_insp\pokemon` are idea-level inspiration only; no code or art is copied from them, and no new assets are added. `data/`, `public/sprites/`, `public/items/` and `public/cries/` are untouched.
