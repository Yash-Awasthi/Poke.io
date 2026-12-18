# Friendship and bonding (BR-FRIENDSHIP)

Binding requirement: `user_requirement.md` item 15 — "Friendship and bonding: travelling and fighting together builds bonds that give real rewards (stat/ability/move perks, evolution or behaviour changes)."

## Constants

`shared/friendship.js` exports `BOND = { start: 50, wildStart: 25, max: 255, walkDist: 400, walkGain: 1, koGain: 3, lvlGain: 2, catchGain: 5, friendly: 100, bonded: 180, hpBonus: 1.08, dmgBonus: 1.05, critBonus: 1, assistCdMul: 0.8 }`, three tiers (`new`, `friendly`, `bonded`), `clampBond`, `bondTier`, `bondInfo` and `BOND_RULE`.

## Assignment and growth

- Human trainers start at bond 50, wild Pokémon at 25; `makeMon` defaults to 50 and accepts/exposes `bd`. Earned bond persists across respawns, `pack`/`load` and `swapTo`; caught partners keep the wild's bond and trait through `winDuel`.
- Gains (deterministic, no RNG draws): +1 bond per 400 px travelled on foot (`bdDist` accumulator, non-wild/non-NPC living trainers), +2 per level gained, +3 per KO credited to a non-wild killer, +5 to the catcher on a duel catch. Cap 255; tier-ups emit a text fx for humans.
- A `reset` still draws the same 8 main RNG values (shiny + 6 IV + nature); bond uses none.

## Perks

- **Friendly (bond >= 100):** +8% max HP (`recalc` applies the multiplier once to the freshly computed base max HP; `makeMon` applies it to generated partners), +5% damage on the Pokémon's own attacks (`powMul`, not partner assist shots), and partner-assist cooldown reduced by 20% for that bench partner (`followers` sets `ASSIST.cooldown * 0.8`).
- **Bonded (bond >= 180):** additionally +1 crit stage (`hit`, same single crit RNG draw, stacked and capped at stage 3 with signature/bold/super-luck/item stages).
- Tier/perk copy is available from `bondInfo(bd)` (`{ bd, id, n, d, next, perks }`).

## Snapshot and client

`shared/world/snapshot.js` carries `bd` on every player entry and `mine(p)`, appends `bd` as the sixth element of each party `pf` tuple, and adds `bd` to `mine(p).party` entries. `public/js/main.js` shows the active bond value/tier in the Info panel, HUD badge and party tooltips (token-only `.badge.bond` styling).

## Tests

`test/friendship.test.mjs` covers constants/tiers, assignment and persistence, RNG parity, gains (level, KO, catch, cap), walking accumulation, HP/damage/crit/assist-cooldown perks and snapshot fields. Run `node --test test/friendship.test.mjs`.

## Follow-ups

Bond-based evolution or move unlocks, ability perks (e.g. once-per-run partner revive), profile persistence across LAN rooms, and a balance/dominance rerun after bond bonuses.
