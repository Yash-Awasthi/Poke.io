# Personality traits

Each individual Pokémon has one of six traits that change how it fights, moves and reacts. Landed on branch `loop/iter-16-br-personality` (BR-PERSONALITY, `user_requirement.md` item 14). Design notes: `docs/loop/designs/personalities.md`.

## How it plays

- **Timid:** moves 12% faster below half HP. A timid bot with a foe in reach, or a timid wild with an aggroed foe, below 35% HP flees from it instead of attacking; a Pokémon in a catch duel stays in the duel.
- **Aggressive:** its own hits deal 8% more damage (partner assist shots are unchanged). Aggressive bots and boss wilds notice foes 15% farther and target the lowest HP-share foe in reach, with ties going to the nearest.
- **Curious:** picks up orbs from 25% farther away (wild Pokémon never pick up orbs). A wandering curious wild or bot heads for the nearest orb within 400 px; a bot only detours while stuck, and only to orbs inside the Battle Royale zone margin.
- **Protective:** takes 8% less damage from hits (not damage over time, field effects or recoil).
- **Bold:** gains +1 crit stage while at or above half HP; the crit stage stays capped at 3.
- **Calm:** has no effect on a player's own Pokémon; bots and boss wilds notice foes 25% closer (0.75x radius). Ordinary wilds never scan for foes, so Calm does nothing for them.
- Every individual, including starters, caught Pokémon, wilds, bots and non-player character (NPC) leaders, gets a trait from a pure hash of the world seed, species, IVs and individual id; the hash key also carries a regional-form slot, but spawned wilds, bots and leaders hash their base species with no regional form. It draws nothing from the world's random-number generator (RNG), stays with the individual across pack/load and swaps, and a caught wild keeps the trait it fought with; respawn recomputes it from the new roll. NPC leaders carry a trait, but `thinkLeader` has no trait branch, so the notice-radius and aggressive target-pick rules above apply to bots and boss wilds only.
- Where to see it: the Info card (`I`) has a `Trait:` line with the name and rule; the HUD (heads-up display) shows a purple `.badge.trait` with the uppercase trait name and the rule on hover; party slot tooltips show the trait line, and move button tooltips append it. Snapshots without `tr` show nothing.

## Numbers

| Trait      | Effect                                                                          | Value      | Code anchor                |
| ---------- | ------------------------------------------------------------------------------- | ---------- | -------------------------- |
| Timid      | Speed below 50% HP                                                              | `1.12x`    | `shared/world/movement.js` |
| Timid      | Flee below HP threshold (bots and wilds)                                        | `35% HP`   | `shared/world/ai.js`       |
| Aggressive | Own outgoing damage (not partner assist shots)                                  | `1.08x`    | `shared/world/combat.js`   |
| Aggressive | Notice radius (bots 480 px, boss wilds 380 px)                                  | `1.15x`    | `shared/world/ai.js`       |
| Curious    | Orb pickup radius `(p.r + 10)`                                                  | `1.25x`    | `shared/world/movement.js` |
| Curious    | Wandering orb seek (bots stay inside the Battle Royale zone margin)             | `< 400 px` | `shared/world/ai.js`       |
| Protective | Incoming damage                                                                 | `0.92x`    | `shared/world/combat.js`   |
| Bold       | Crit stage at or above 50% HP (cap 3)                                           | `+1`       | `shared/world/combat.js`   |
| Calm       | Notice radius (bots 480 px, boss wilds 380 px)                                  | `0.75x`    | `shared/world/ai.js`       |
| All        | Trait pick: 32-bit FNV-1a hash mod 6 over seed, species, regional form, IVs, id | `hash % 6` | `shared/personality.js`    |

## Developer reference

- `shared/personality.js`: exports `TRAITS`, `TRAIT_INFO`, `traitFor(seed, sp, iv, id, rf)` and `traitInfo(tr)`. `traitFor` is a zero-import 32-bit FNV-1a hash modulo 6; `traitInfo` returns a fresh `{ id, n, d }` and falls back to `unknown` for invalid keys.
- `shared/world/progression.js`: `reset()` assigns `p.tr`; `makeMon()` computes `tr` and honours `extra.tr` only for a valid trait; `pack()`/`load()` carry `m.tr`; `swapTo()` routes through both; `respawn()` calls `reset()`.
- `shared/world/combat.js`: `persona(p)` returns a valid trait or `null`; `powMul()` applies Aggressive to own attacks (not partner shots carrying `o.stabTypes`); `takeMul()` applies Protective; `hit()` adds the Bold crit stage; `winDuel()` passes the wild's trait into `makeMon()`.
- `shared/world/movement.js`: `traitOf(p)`; `speedMul()` adds the Timid bonus; the orb loop in `step()` widens the Curious pickup radius.
- `shared/world/ai.js`: `noticeMul()` (1.15 / 0.75); bot `think()` and the boss branch of `thinkWild()` use notice radius and Aggressive lowest-HP targeting; timid bots/wilds call `flee()` below 35% HP; Curious uses `nearOrb(p, 400[, zone])`; `thinkLeader()` has no trait hook.
- `shared/world/snapshot.js`: `tr` on snapshot player entries and `mine(p)` (including its party entries); the `pf` party tuple carries `tr` as its fifth element.
- `public/js/main.js` and `public/css/app.css`: `traitRead()`/`traitText()`; Info card line in `card()`, HUD status badge, `renderParty()` slot titles and move button tooltip suffix; `.badge.trait` styles the badge.
- Determinism and safety: trait selection adds no RNG draws; `traitFor()`/`traitInfo()` tolerate missing and hostile inputs; `persona()`/`traitOf()` reject unknown, non-string and prototype names (`constructor`, `__proto__`, `toString`), so the hooks and interface labels are no-ops; snapshots without `tr` render as before.
- Tests: `node --test test/personality.test.mjs` (5 tests at commit `2950645`; notice-radius, aggressive targeting, boss aggro, curious bot orb seeking and bot flee are not asserted yet; not run by this docs slice).
- Follow-ups: more traits, tests for the notice-radius and targeting hooks, trait-aware partner assist and AI healing, and a balance/dominance rerun after the combat modifiers.
