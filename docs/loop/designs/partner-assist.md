# Partner assist design (BR-ASSIST)

Binding requirement: `user_requirement.md` item 11 — helper/partner Pokémon can assist in attacks randomly when they can supplement the player. Iteration 12 replaces the old fixed 2.5 s deterministic follower volley with a seeded random, conditional, partner-identified assist.

## Before

`followers(p, dt)` in `shared/world/movement.js` fired the bench partner's highest raw-power move every 2.5 s whenever any entity was within 320 px of the follower slot. It drew no RNG, ignored the target's type matchup, ignored whether the partner could add anything the active Pokémon could not already do, and used the owner's stats/types/abilities for the hit. Partners felt like automatic turrets; in duels the function had to be suppressed wholesale.

## Rules (landed)

Constants live in `shared/rules.js`:

```js
export const ASSIST = Object.freeze({ tick: 0.5, chance: 0.25, cooldown: 3.0, range: 380, power: 0.5, cap: 0.12, supplement: 1.25 });
```

- **Who can assist:** every living benched party member (`fainted` false, `hp > 0`, valid `moves` array) with at least one damaging move whose type is in the partner form's own types. Off-type and status moves are never used.
- **Cadence and randomness:** `followers()` ticks every `ASSIST.tick` seconds; per eligible partner with cooldown 0 it makes at most one `this.rand()` draw per tick pass and fires when `rand() < ASSIST.chance` (25%). No draw happens unless a target, an own-type damaging move and the supplement condition all exist. At most one assist fires per tick across the whole party.
- **Targeting:** nearest eligible entity to `followerPos(p, i + 1)` inside `ASSIST.range` (380 px), excluding the owner, dead/protected entities, duelists, same-team allies in team mode, and the owner's duel partner.
- **Supplement condition** (the partner adds something the player cannot already do right now):
  1. the partner's move type is super-effective against the target (`typeMul >= ASSIST.supplement`), or
  2. the active Pokémon has no damaging move of that type, or
  3. the active Pokémon's matching-type damaging slot is on cooldown (`p.cd[slot] > 0.2`).
- **Move choice:** among the partner's own-type damaging moves with non-zero effectiveness, pick the best deterministic score `power × effectiveness / cooldown(pp, power) ** 0.35` (ties keep move-slot order).
- **Partner identity:** the shot is fired from the follower slot at the target with `shoot(p, mv, type, ang, 0.6, ASSIST.cap, fx, fy, { pw, stabTypes })` where `pw = max(10, move.power × ASSIST.power × clamp(partnerLvl / ownerLvl, 0.5, 1.5))` and `stabTypes` are the partner form's types. `combat.js` stores `b.pw`, `b.stabTypes`, `b.sup = true`; `stepProj` passes `pw`/`stabTypes` into `hit()`, and the STAB multiplier uses the partner's types (owner Protean/Adaptability do not leak onto partner shots). Damage still routes through the normal type chart, combo, crit and per-hit cap (`0.12` max HP).
- **Cooldown:** firing sets `p.supCds[i] = ASSIST.cooldown` (3 s) for that bench slot; cooldowns tick down every `step()` including while no target is present. `swapTo`, `load` and `reset` clear/reinitialize the cooldown tracking; benches are indexed by party slot.
- **Suppression:** `followers()` returns immediately while the owner is in a catch duel (`if (p.duel) return;`, also the static guard asserted by `test/duel.test.mjs`); dead owners, fainted partners, owners with empty parties and out-of-range situations produce no assist and no RNG draw.
- **Feedback:** non-bot owners emit `{ k: 'assist', id, sup, mv, ty, x, y, s: '<Partner> assisted with <Move>!' }`; the client narrates own assists with a `hit` cue, draws a dashed type-tinted ring around the assisted projectile, renders a small burst at the target, and shows an `ASSIST READY` / `ASSIST CD Ns` badge from snapshot `sup: { cd[], t }` (duel badge takes priority).

## Determinism

Only `this.rand()` in `followers()` drives the random proc, and only after all eligibility checks pass, so runs that never assist draw nothing extra. Same seed and inputs replay identical assist timing, projectiles and snapshot hashes; reset/pack/load unchanged RNG counts.

## Files

- `shared/rules.js` — `ASSIST`, `ASSIST_RULE`.
- `shared/world/movement.js` — rewritten `followers()`.
- `shared/world/combat.js` — `shoot(..., opts)` partner fields, `stepProj` pass-through, `hit()` partner STAB.
- `shared/world/progression.js` — `supT`/`supCds` in reset/load/swapTo; bot `poke-ball` EXP skip.
- `shared/world/snapshot.js` — player `sup: { cd, t }`.
- `public/js/main.js`, `public/js/render.js` — narration, burst/ring, assist badge.
- `test/assist.test.mjs` — trigger/rate/cooldown/supplement negatives/partner identity/determinism/static duel guard.

## Non-goals and follow-ups

AOE/ally-target assists, partner-triggered status moves, team-mode cross-assist coordination, boss raid share attribution for partner shots, and a playtest-driven rate tune remain open; balance tables were not rerun for this change (bots now may assist when they carry a bench, so a future tournament refresh should note the shift).
