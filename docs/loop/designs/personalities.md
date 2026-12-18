# Personalities (BR-PERSONALITY)

Binding requirement: `user_requirement.md` item 14 — "Pokémon behaviors and personalities: individuals have traits (timid, aggressive, curious, protective, …) that change AI, movement, targeting and reactions."

## Traits

`shared/personality.js` exports `TRAITS = ['timid', 'aggressive', 'curious', 'protective', 'bold', 'calm']`, `TRAIT_INFO` (name + plain description) and `traitInfo(tr)` for UI.

Assignment is a pure FNV-1a hash of `seed | species | regional form | IVs | id`, so every player and every `makeMon` snapshot gets a trait without drawing from the main RNG stream (reset still draws exactly three values: shiny, IVs, nature; `makeMon` with explicit IVs/nature draws zero). Traits persist on the individual through `pack`/`load` and `swapTo`; respawning rolls a fresh trait; `makeMon(..., { tr })` can override with any valid trait.

## Behaviour effects

| Trait      | Effect                                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| aggressive | +8% outgoing damage (own attacks only, not partner assists); wilds/bots notice foes 15% farther and target the lowest-HP foe in reach. |
| protective | −8% incoming damage.                                                                                                                   |
| bold       | +1 crit stage while at or above half HP.                                                                                               |
| timid      | +12% movement speed below half HP; wilds/bots below 35% HP flee instead of attacking (duelists stay in their catch duel).              |
| curious    | +25% orb pickup radius; wandering bots prefer the nearest orb within 400 px.                                                           |
| calm       | Notice radius reduced to 75% for wilds/bots.                                                                                           |

Combat hooks live in `shared/world/combat.js` (`persona()`, `powMul`, `takeMul`, crit index); movement hooks in `shared/world/movement.js` (`speedMul`, orb pickup radius); AI hooks in `shared/world/ai.js` (notice multipliers, lowest-HP targeting, low-HP flee, orb seeking). No trait adds a new RNG draw.

## Snapshot and client

`shared/world/snapshot.js` adds `tr` to every player entry and `mine(p)`, plus the fifth element of each party `pf` tuple; `main.js` shows the trait in the Info panel and move/party titles using `traitInfo`.

## Tests

`test/personality.test.mjs` covers module invariants, assignment/RNG parity, persistence, combat multipliers, bold crit stage, timid speed/flee, curious pickup radius and snapshot fields. Run `node --test test/personality.test.mjs`; CI runs the full suite.

## Follow-ups

More traits (e.g. lazy, brave, mischievous), trait-aware partner assist/AI healing, client trait badges in the party panel, and a balance/dominance rerun after trait combat modifiers.
