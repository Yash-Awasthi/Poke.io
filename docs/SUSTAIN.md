# Own-party sustain

Damaging area attacks also touch your own benched partners, and healing moves cast a heal over time (HoT) instead of restoring HP instantly.
Status: landed on branch `loop/iter-13-br-sustain` (BR-HOT + BR-AOE, `user_requirement.md` item 12). Design notes: `docs/loop/designs/over-time-sustain.md`.

## How healing over time works

- Healing moves are status moves with `hl > 0`. `moveKind()` in `shared/rules.js` classifies them as the `heal` archetype, and `KIND.heal` is `{ label: 'HEAL', range: 320 }`.
- There are 16 such moves. None of them restores HP on cast; each cast queues a heal-over-time entry on its target(s):
  - Self heals (`user` target, HoT on the caster): recover, soft-boiled, milk-drink, morning-sun, synthesis, moonlight, swallow, slack-off, roost, heal-order, shore-up.
  - Ally heals (`selected-pokemon` target, HoT on the most-injured living own-side Pokémon, active or bench, never a foe): heal-pulse, floral-healing, purify.
  - Party heals (`user-and-allies` target, HoT on the active Pokémon and every living bench partner): life-dew, jungle-healing.
- Each entry is `{ mv, t, tickT, heal, by }`: the move name, seconds left, time to the next tick, the HP restored per tick and the caster's id.
- An entry ticks every `HOT.tick` (0.5 s) for `HOT.time` (4.0 s), up to 8 ticks. One tick restores at most `HOT.cap` (10%) of the target's max HP.
- `applyHot()` in `shared/world/combat.js` splits the move's `hl`% of max HP across the 8 ticks and caps each tick at `HOT.cap`: a 50% move heals 6.25% of max HP per tick, a 25% move heals 3.125% per tick.
- Casting the same move again refreshes its entry instead of stacking it. A target holds at most `HOT.maxStacks` (3) entries, and a fourth distinct move pushes out the oldest.
- Bench Pokémon's HoTs tick too. The tick loop is in `shared/world/movement.js`. A fainted bench partner is never healed or revived by a HoT, though its timers still run out.
- HoTs travel with the Pokémon across swaps: `pack()` copies the active Pokémon's `hots` onto its bench snapshot and `load()` restores them. A player or bench snapshot without `hots` loads with none.

## Numbers

`HOT`, `OWN_AOE` and `SUSTAIN_RULE` live in `shared/rules.js`:

| Constant             | Value | Meaning                                                            |
| -------------------- | ----: | ------------------------------------------------------------------ |
| `HOT.time`           |   4.0 | Seconds a heal-over-time entry lasts.                              |
| `HOT.tick`           |   0.5 | Seconds between ticks (8 ticks per cast).                          |
| `HOT.cap`            |  0.10 | Maximum share of the target's max HP one tick can restore.         |
| `HOT.maxStacks`      |     3 | Maximum HoT entries on one Pokémon; recasting a move refreshes it. |
| `OWN_AOE.benchScale` |  0.15 | Share of a bench partner's max HP one AOE collateral hit deals.    |

`SUSTAIN_RULE` is the one-line rule text: `AOE attacks also touch your own bench partners; healing moves heal over 4 s.`

## Own-party AOE

- Damaging `aoe` and `quake` moves also hit the caster's own living bench partners (`benchBlast()` in `shared/world/combat.js`). Status moves never hit the bench.
- Collateral is typed: the move's type is checked against the partner's types, and an immune partner (×0) takes nothing.
- The hit deals `ceil(max HP × OWN_AOE.benchScale × scale)`, where scale is 1.5 for super effective (×2 or more), 0.5 for resisted (×0.5) and 1 otherwise.
- Collateral is silent: no exp, no knockout, no streak and no kill credit. A partner reduced to 0 HP becomes `fainted` (not dead), and a swap refuses a fainted partner until bench regen clears the faint at half HP.
- Quiet/explore mode and catch duels skip the collateral. Team friendly-fire stays off, and a solo trainer with an empty party sees no change.

## Examples

- **Recover (self):** the caster gets one HoT entry for 4.0 s. It ticks 8 times at 6.25% of max HP each (50% total, capped at 10% per tick).
- **Life Dew (user-and-allies):** the active Pokémon and every living bench partner each get a 25% HoT entry (3.125% of max HP per tick for 8 ticks). A fainted partner is skipped.
- **Heal Pulse (ally):** the most-injured living own-side Pokémon (lowest HP ratio, active or bench first on ties) gets the 50% HoT entry. Foes are never targeted.
- **Earthquake (own bench):** a Ground quake hits foes as before and also deals `ceil(max HP × 0.15 × scale)` to each living bench partner, with no exp or KO credit. A Flying partner is immune and takes nothing.
- **Fainted partner:** a bench Pokémon fainted by collateral or anything else is not healed or revived by a HoT; its timers still expire.

## Snapshot and client

- Every player entry in `snapshot().p` carries `hots: [{ mv, t, heal }]` (`t` rounded to 0.1 s, `heal` rounded), and each bench slot in `pf` carries its HoT count as a fourth number.
- `mine()` returns the same `hots` array for your active Pokémon, and each entry in `mine().party` carries `ht`, the number of HoTs on that bench partner.
- The status area shows `REGEN Ns` while your active Pokémon has a live HoT (longest remaining time, rounded up) and `PARTY REGEN ×N` when bench partners have HoTs, where N is the total bench HoT count.
- A heal cast emits a `heal` fx at the caster: the renderer draws plus particles and a `REGEN` plate (at most 8 plates per frame). Your own heal casts narrate `Healing over time` and play a cue, at most once every 1.5 s.

## Testing

- Feature tests: `node --test test/heal.test.mjs test/aoe-party.test.mjs` (the full suite stays `npm test`).
- Typecheck and syntax: `npm run typecheck`, `npm run lint:syntax`.

## Tuning

- Change the values of `HOT` and `OWN_AOE` in `shared/rules.js`; `applyHot()` and `benchBlast()` in `shared/world/combat.js` and the tick loop in `shared/world/movement.js` read every number from those objects. Update `SUSTAIN_RULE` only if the rule text itself changes.
- Tuning is a balance change: rerun the balance tools before treating new numbers as settled, as with `docs/PARTNER_ASSIST.md`.
