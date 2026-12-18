# Partner assist

Benched party members trail behind you and occasionally add an attack of their own when they can supplement your active Pokémon. This replaces the old fixed 2.5 s follower volley.
Status: landed on branch `loop/iter-12-br-assist` (BR-ASSIST, `user_requirement.md` item 11). Design notes: `docs/loop/designs/partner-assist.md`.

## How partners help now

- Your party list holds benched Pokémon only. `PARTY_MAX` is 2 in `shared/world/util.js`, so you field one active Pokémon plus up to two benched partners (three in total).
- The benched partners follow your trail. Bench slot 0 sits 6 trail marks behind you and slot 1 sits 9 marks behind (`followerPos(p, i + 1)` in `shared/world/movement.js`; a trail mark is recorded each time you move more than 14 px from the last one, up to 30 marks).
- One assist tick runs every 0.5 s (`ASSIST.tick`). On each tick, ready and healthy partners are checked in bench order, each gets at most one chance roll, and at most one partner can assist per tick.
- An assist is the partner's own attack, not a copy of your shot. It uses the partner's damaging move of its own type, that move's type, and the partner's own types for same-type bonus (STAB).
- The shot starts at the partner's trail position and flies at the nearest eligible target. Its power is scaled by the partner's level relative to yours and capped at 12% of the target's maximum HP. The damage formula still uses your level and attacking stats; the partner contributes its move, type, STAB types and scaled power.

## When a partner assists

At each assist tick, a bench partner assists only if every condition below holds (checked in this order):

- **Ready:** the cooldown for its bench slot has reached 0. A partner that just assisted waits `ASSIST.cooldown` (3.0 s) before it is ready again.
- **Healthy:** the partner is not `fainted` and has HP above 0. A knocked-out bench partner is skipped until it recovers.
- **Owner able:** you are alive, not in a catch duel, and have at least one benched partner. During a duel `followers()` returns at its duel guard before the tick timer and cooldowns are updated, so they freeze and resume when the duel ends.
- **Target in range:** the nearest target within `ASSIST.range` (380) of the partner's trail position is taken. A target is eligible when it is alive, not spawn-protected, not in a duel, and in team mode not on your team. Any non-teammate counts (wilds, bosses, bots, NPCs, other players); your aim is ignored and distance is measured to the target's centre, with no target radius added. Ties keep the first in entity order.
- **Own-type damaging move:** the partner must have a damaging move (`c !== 'status'`) whose type is one of the partner form's own types (`pokemon[form].t`) and that is not immune against the chosen target. Among those moves the partner takes the best score: power × effectiveness ÷ cooldown^0.35, where cooldown is `0.35 + 9 / PP + power / 110`; ties keep the earlier move. The target is picked first, so a partner with no move that can hit it skips this tick without trying another target. A partner with only status or off-type moves never assists.
- **Supplement:** at least one of these must hold for the chosen move:
  - **Super effective:** the move's type multiplier on the target is at least `ASSIST.supplement` (1.25). The type chart values are 0, 0.5 and 2 per type, so this means ×2 or ×4.
  - **No matching active move:** your active Pokémon has no damaging move of the same type as the partner's chosen move.
  - **Active move recharging:** your first damaging move of that type has more than 0.2 s of cooldown left.
- **Chance roll:** the partner then makes one seeded roll; it fires when `this.rand() < ASSIST.chance` (0.25). A failed roll costs no cooldown, and the next bench slot still gets its own roll in the same tick.
- **One per tick:** once a partner fires, the tick stops, so only one assist projectile is created per 0.5 s tick even with two partners.

No roll is drawn when a check before the chance roll fails (no target, no own-type move, no supplement), so the same seed and inputs replay the same assists.

## Numbers

`ASSIST` and `ASSIST_RULE` live in `shared/rules.js`:

| Constant     | Value | Meaning                                                                              |
| ------------ | ----: | ------------------------------------------------------------------------------------ |
| `tick`       |   0.5 | Seconds between assist ticks.                                                        |
| `chance`     |  0.25 | Probability that an eligible roll fires.                                             |
| `cooldown`   |   3.0 | Seconds a partner waits after its own assist before it is ready again.               |
| `range`      |   380 | Maximum distance in pixels from the partner's trail position to the target's centre. |
| `power`      |   0.5 | Power multiplier: shot power = move power × 0.5 × level ratio, minimum 10.           |
| `cap`        |  0.12 | Maximum share of the target's max HP one assist hit can deal.                        |
| `supplement` |  1.25 | Type-effectiveness threshold for the super-effective supplement case.                |

- Level ratio is `clamp(partnerLevel / ownerLevel, 0.5, 1.5)`; a missing partner level falls back to your level (ratio 1).
- Assist projectiles use a 0.6 radius scale (normal single shots use 1). Your Protean and Adaptability do not change an assist's STAB; the partner's own types decide it.
- Rate: a ready, eligible partner rolls once per 0.5 s with a 0.25 chance, so while ready and eligible it would expect 0.5 assists/s if nothing else limited it. The 3.0 s cooldown dominates: one partner can never assist more than once per 3.0 s. With an expected 4 rolls per success (1 / 0.25) spaced 0.5 s apart, an always-eligible partner settles at about one assist per 4.5-5 s (roughly 0.20-0.22 assists/s) in expectation. Two partners still share the one-per-tick limit.

## Examples

- **Water active, Grass partner, Fire wild in range:** the partner's Grass move is ×2 on Fire, which is at least 1.25, so supplement holds. Each 0.5 s tick rolls 0.25; on a hit the partner fires its Grass move with Grass STAB and then waits 3.0 s.
- **Water active using Water Gun, Water partner, Water target:** the partner's Water move is ×0.5 on Water (below 1.25) and your active Pokémon has a ready damaging Water move of the same type, so there is no supplement and no roll. If your Water Gun had more than 0.2 s of cooldown left, the same partner would be allowed to assist.
- **Normal-only partner, Ghost target:** Ghost is immune to Normal (×0), so the move is skipped; with no other own-type damaging move the partner does not roll this tick.
- **Fainted partner:** a knocked-out partner on the bench does not assist until it recovers.
- **Team battle:** a same-team ally standing nearest to the partner is not a target; the partner takes the nearest non-teammate in range instead, or waits if none is there.
- **Catch duel and swap:** no assists run during your catch duel. Swapping your active Pokémon clears the tick timer and all partner cooldowns, so every partner is ready on the next tick pass.

## Snapshot and client

- Every player entry in `snapshot().p` carries `sup: { cd, t }`: `cd` is the per-bench-slot remaining cooldown in seconds and `t` is the time until the next assist tick, both rounded to 0.1 s and clamped at 0. `mine()` returns the same `sup` object for your own player.
- Your own assists narrate `<Partner> assisted with <Move>!` and play the hit cue. Bots' assists push no assist fx. The renderer adds a small type-coloured burst at the target when an `assist` fx arrives.
- The status area shows `ASSIST READY` when a live bench partner is off cooldown, or `ASSIST CD Ns` while every live partner is recharging. The badge is hidden during a duel, where `DUEL` takes its place.

## Testing

- Feature tests: `node --test test/assist.test.mjs` (the CI command; the full suite stays `npm test`).
- `test/assist.test.mjs` checks the `ASSIST` constants; the three supplement cases (super-effective target, owner with no damaging move of the partner's type, owner's matching-type slot on cooldown) and the negative cases (resisted or immune target while the owner's matching move is ready, status-only or off-type partner moves, fainted partner, zero-HP partner, target beyond `ASSIST.range`, teammate-only target in team mode, owner in a duel, dead owner); a target behind the owner still being assisted; and static guards for the `p.duel` return before any shot logic and for no host randomness or clock in `shared/world/movement.js` and `shared/world/combat.js`.

## Tuning

- Change the values of `ASSIST` in `shared/rules.js`; `followers()` in `shared/world/movement.js` reads every number from that object. Update `ASSIST_RULE` only if the rule text itself changes.
- Tuning is a balance change: rerun the balance tools (`node tools/tournament.mjs --matches 1000 --seed 20260815 --level 20 --md docs/BALANCE.md` and `node tools/dominance.mjs`; see `docs/BALANCE.md` and `docs/DOMINANCE.md`) before treating new numbers as settled, and let the BR-FUN play-feel work confirm the change.
