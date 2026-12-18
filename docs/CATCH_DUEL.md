# Catch duel

Catching is a 1v1 duel between your active Pokémon and one wild Pokémon. Start it by holding `C` while you attack, then knock the target out inside the duel to catch it.
Throwing Poké Balls is removed. The design rationale is in `docs/loop/designs/catch-duel.md`.

## How to catch

1. Get near an eligible wild Pokémon. Eligible targets are living wilds that are not bosses, NPCs or trainers, not humans, not already in a duel, and not in Battle Royale.
2. Aim at the target. The server picks the nearest eligible wild inside the aim cone and range.
3. Hold `C` (the catch control) and issue an attack in the same intent. `C` alone does nothing.
4. If a target is found, starting the duel consumes the chord: the triggering attack is not cast, spends no cooldown and deals no damage. With no eligible target, the attack fires normally.
5. Both participants are locked into the duel until it ends. No other Pokémon can hit either side while it runs.
6. Reduce the target's HP to 0 inside the duel. The catch runs through `makeMon` and `giveMon`: the Pokémon joins your party if there is room, otherwise it goes to the PC.
   The catch plays one catch fx and grants 35% of the wild's EXP (`q.exp * CATCH.expShare`) through `gain`, with one `Catch EXP!` floating text. It awards no knockout or streak credit.
   The catch EXP runs through the normal `gain` and `levelUp` path, so a catch can level the active Pokémon up, including evolution or move learning from level-up.

You cannot start a duel while dead, stunned, asleep or frozen, already in a duel, or in Battle Royale. Bots never issue the catch control and never duel.

## Constants and duel state

`DUEL` in `shared/rules.js` holds the tuning values: `range: 260`, `leash: 360`, `time: 60`, `aimCone: 0.9` (radians). `DUEL_RULE` in the same file holds the one-line rule text.

`CATCH` in `shared/rules.js` holds the catch reward tuning: `expShare: 0.35`. `CATCH_RULE` in the same file holds the one-line rule text.

- Both participants carry `p.duel = { id, t }`: `id` is the other participant's id and `t` is elapsed duel time in seconds. The trainer's clock is authoritative; the wild mirrors it.
- A duel times out when `t > DUEL.time` and breaks on leash when the two participants are more than `DUEL.leash` apart.
- `swapTo` is refused while the player is in a duel, so the partner cannot be swapped mid-duel.

## Duel lock

- While either side carries `duel`, third-party damage, status, stat stages, knockback, AOE, zones, strikes, DoT, projectiles, beams, melee hits and trainer-wild fights are blocked both ways.
- Only the two duel partners can damage each other. Duelist attacks cannot hit bystanders, and bystanders take no damage from the duel.
- Followers do not fire while their trainer is in a duel and never target a duelist.

## What ends a duel

- **Win:** the target reaches 0 HP inside the duel. It is caught through `makeMon` and `giveMon` (party, or PC when the party is full), with one catch fx, 35% of the wild's EXP (`q.exp * CATCH.expShare`) granted through `gain` with one `Catch EXP!` text, and no KO or streak credit.
- **Loss:** your active Pokémon faints. A healthy bench partner steps in if you have one; otherwise your trainer dies. The target is released.
- **Timeout:** `t` passes `DUEL.time` (60 s) and the target is released.
- **Leash:** the participants separate by more than `DUEL.leash` (360) and the target is released.
- **Fly:** using Fly while in a duel ends the duel and releases the target. A trainer still in mid-battle calm cannot fly until it settles.
- **Disconnect:** removing a player who is in a duel ends the duel and releases the target.
- **Exclusions:** Battle Royale never starts a catch duel. Bosses, NPCs, trainers, bots and other humans are never valid targets.

## Party and PC storage

- On a win the wild becomes a plain mon record from `makeMon` (species, form, regional form, level, IVs, nature, upgrades, shiny, current moves; no RNG draw) and goes through `giveMon(p, mon)`.
- `giveMon` joins your party while `p.party.length < PARTY_MAX` (2 in `shared/world/util.js`).
- Otherwise it goes to the player's PC (`p.pc = []`, `PC_MAX = 30`). A caught Pokémon overflows to the PC and is never discarded; when the PC is full the oldest entry is dropped.
- Snapshots expose `pc` (PC count) on every player and `mine().pc` in the own-player block.

## Removed ball throw

- `C` no longer throws a ball; on its own it does nothing.
- `throwBall`, `catchChance`, `resolveCatch`, the ball projectile, the 5% HP floor ("Too weak to catch!"), the pending catch queue, the old `#ballBtn` / `THROW` button (replaced by the CATCH button) and trainer copy-catch are removed.
- Ball rewards are repurposed. A `balls` reward in `shared/world/progression.js` becomes bonus EXP (`lvlChunk(p) * 6`), and a `poke-ball` orb counts as minor food.
- `public/js/quests.js` no longer offers Poké Balls (`REWARDS` is `exp`, `candy`, `item`); a saved quest that still carries `balls` is switched to bonus EXP.

## Controls

- **Keyboard:** hold `C` and fire an attack (`1`-`4`, left click, right click, Space, `E`) in the same intent.
- **Gamepad:** hold `LB` and fire an attack (A/B/X/Y or RT/LT). The right stick keeps aiming.
- **Touch:** hold the on-screen `CATCH` button and tap a move button. The old `THROW` button is gone.
- **Mouse:** hold `C` (or the `CATCH` button) and click to attack.

## UI and fx

- The duel draws a dashed arena ring around each live pair and a `DUEL Ns` remaining-time label above it, and shows one start dialog line (`<name> challenges Wild <species> (LvN)!`) and a `DUEL` status badge. Under reduced motion the ring is static.
- A successful catch plays one catch fx and, when EXP is granted, one `Catch EXP!` floating text; a released duel shows one `duelEnd` dialog line (timeout, break-off, loss or end).
- The bag shows the PC count (`PC N`, from snapshot `pc`), and an empty party slot reads `C + attack` with a hover title explaining hold `C` + attack to start a 1v1 duel; win to catch it.

## Testing and determinism

- Duel tests: `node --test test/duel.test.mjs` (the full suite stays `npm test`).
- The simulation draws all randomness from the seeded PRNG in `shared/rng.js`, so a replay is `{seed, players, input log, tick length}`.
  The same seed plus input log produces the same snapshot hash.
- Duel state is part of the snapshot (`dl` on every player, `mine.duel` in the own-player block), so the client renders the ring, label and lock state without extra messages.
