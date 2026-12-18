# Signature moves and ability interactions (BR-SIGNATURE)

Binding requirement: `user_requirement.md` item 5 — "Signature moves and ability interactions: more distinctive, per-species signature moves and real ability interactions that change how a fight is played."

## Rules landed

### Signature moves

- `shared/signatures.js` picks one signature attack per base species line (`signatureMoveId(data, form)` / `signatureInfo`), resolving any form through its species line (`species[sp].base`) so evolutions, Megas, Gigantamax and regional forms share their line's signature.
- Candidates come from the base line's learnset rows (any level) plus `TYPE_TUTOR` ladders for its types. A candidate must exist, be damaging, be one of the base line's own types, not be a Max/G-Max/Z move, and have raw power `<= 200`.
- The winner is deterministic: highest raw power, then earliest level, then lexicographically smaller move id. Results are cached per data object in a WeakMap; data is never mutated.
- Combat effect (`shared/rules.js` `SIGNATURE = { power: 1.25, crit: 1 }`): when a Pokémon uses its line's signature move, `powMul` multiplies power by 1.25 and the crit roll gains one stage (`hit()` uses the same single crit draw as before, so no extra RNG calls). `useMove` adds `sg: 1` to the fx object; projectiles/zones/strikes resolve the signature inside `hit()` from the stamped `move.id` and attacker form.
- Client: main.js marks the active signature move button (`sig`/★, title) and narrates own signature casts; render.js adds a token-based signature burst; CSS uses existing tokens only.

### Ability interactions

- `unaware`: attacker Unaware ignores the defender's defensive stat stages; defender Unaware ignores the attacker's offensive stages (Mold Breaker suppresses the defender's Unaware through the existing `qA` path).
- `arena-trap`: a living opposing holder within 260 px slows the victim to 0.45x speed (`movement.speedMul`) and refuses `fly()` with "Can't fly while trapped!". Team allies are not trapped; duel isolation mirrors `pressured()` (a duelist only feels its partner's trap).
- `rain-dish` / `ice-body`: heal 1% max HP per second only in matching weather (regional `skyAt` rain or snow/hail, or personal `p.wx` water/ice), instead of unconditionally.
- `dry-skin`: keeps Water immunity/heal and 1.25x Fire weakness; heals 12.5% max HP/s in rain and takes 12.5% max HP/s in sun (blocked by Magic Guard).
- Ability keys in `shared/abilities.js` now match the data's kebab-case ids; these four were previously silent or leaked unconditionally.

## Files

- `shared/signatures.js` (new), `shared/rules.js` (`m.id` stamp in `prep`, `SIGNATURE`, `SIGNATURE_RULE`).
- `shared/world/combat.js` (`signatureMove`, `isSignature`, `powMul`, crit roll, `fx.sg`, Unaware).
- `shared/world/movement.js` (`arenaTrapped`, speed/Fly hook, weather-gated regen, Dry Skin).
- `shared/abilities.js` (`unaware`, `arena-trap`, `rain-dish`, `ice-body`, `dry-skin`).
- `public/js/main.js`, `public/js/render.js`, `public/css/app.css` — signature HUD marker/narration/burst.
- `test/signature.test.mjs` — resolver invariants, 1.25x power, crit stage/no extra draws, Unaware, Arena Trap, weather abilities.

## Follow-ups

Additional silent abilities (about 120 data abilities remain unlisted), signature riders beyond power/crit (secondary effects, charge, field changes), balance/dominance reruns after combat changes, and doc `LICENSE`/`NOTICE` scope fixes remain queued.
