# Over-time sustain and own-party AOE (BR-HOT + BR-AOE)

Binding requirement: `user_requirement.md` item 12 — "AOE attacks affect all of our own Pokémon together; healing Pokémon can cast healing over time; many more such mechanics are welcome." Iteration 13 lands both named mechanics.

## Before

- Only instantaneous self-healing existed (`combat.js` `if (m.hl > 0) p.hp = ...` inside `kind === 'self'`). `heal-pulse`, `floral-healing` and `purify` were classified as projectiles and their `hl` was never applied (dead moves); `life-dew`/`jungle-healing` healed only the caster.
- AOE/quake (`kind === 'aoe' | 'quake'`) called `hitIn` over other entities only: the caster and its bench were never touched, so "AOE affects all of our own Pokémon together" did not exist.

## Rules landed

- `shared/rules.js`: `HOT = { time: 4.0, tick: 0.5, cap: 0.10, maxStacks: 3 }`, `OWN_AOE = { benchScale: 0.15 }`, `SUSTAIN_RULE`, and `KIND.heal = { label: 'HEAL', range: 320 }`. `moveKind(m)` classifies every status move with `hl > 0` as kind `'heal'` (16 data moves; non-heal status moves are unchanged).
- `shared/world/combat.js`:
  - `ownSide(p)` = the active Pokémon plus every living, non-fainted bench partner.
  - `applyHot(target, mvName, hl, by)` queues one entry `{ mv, t: 4, tickT: 0.5, heal, by }` on `target.hots` with `heal = min(mh * hl / 100 / 8, mh * 0.10)` per tick. It never heals instantly; casting the same move refreshes its entry; entries past `HOT.maxStacks` drop the oldest.
  - `kind === 'heal'` in `useMove`: self-target heal moves (recover, soft-boiled, milk-drink, morning-sun, synthesis, moonlight, swallow, slack-off, roost, heal-order, shore-up) apply to the caster; `life-dew`/`jungle-healing` (and `user-and-allies`/`all-allies`) apply to the whole own side; `heal-pulse`/`floral-healing`/`purify` (and `ally`/`selected-pokemon` heal moves) pick the most-injured living own-side member only; foes never receive a HoT. The old instant-heal branch in `kind === 'self'` is gone.
  - `benchBlast(p, type)` runs for damaging `aoe`/`quake` casts unless the caster was in a duel when the cast started (`duelLocked`) or `this.quiet`. Each living bench partner takes `ceil(m.mh * 0.15 * scale)` typed collateral (scale 1.5 for 2x/4x weak, 0.5 for resisted, 1 neutral, 0 immune); at 0 HP the partner is marked fainted; no EXP, KO credit, streak or kill counter is granted.
- `shared/world/movement.js`: each `step()` ticks active `p.hots` (8 ticks over 4 s, healing while `hp < mh` and alive) and bench `m.hots` (never heals or revives a fainted partner), dropping expired entries; dead players are not healed.
- `shared/world/progression.js`: `reset` initialises `hots: []`; `pack` clones `hots` into the bench snapshot; `load` restores it; `swapTo` carries HoTs between active and bench via pack/load; `MON_KEYS` is unchanged.
- `shared/world/snapshot.js`: player entries and `mine(p)` carry `hots: [{ mv, t, heal }]`; party entries carry `ht` (HoT count) and the projectile list carries a `sup` flag for assist rings.
- Client: `public/js/main.js` narrates own heal casts and shows `REGEN Ns` / party regen badges from snapshot `hots`; `public/js/render.js` shows a token-based heal burst, `REGEN` plate and `KIND.heal` label; `public/css/app.css` styles `.badge.regen`.

## Non-goals / follow-ups

Bench stat-stage buffs from ally-target status moves, ally-wide shield/heal for foes, grass-terrain heal zones, leech-seed self-heal, and enemy-side bench collateral are not implemented. Weakness-scaled bench collateral (1.5x) exceeds the 15% base; revisit during a balance pass. Balance tables were not rerun in this tick.

## Tests

`test/heal.test.mjs` (kind classification, no instant heal, tick timing/expiry/total, clamp at max HP, ally heals on active+bench, fainted skip, most-injured target, snapshot/pack/load/swap/reset) and `test/aoe-party.test.mjs` (bench collateral amount, immunity, fainted at 0 without credit, quiet/duel skips, determinism). Run `node --test test/heal.test.mjs test/aoe-party.test.mjs`; CI runs the full suite.
