# Field weathers (BR-6)

Weather moves and weather abilities set one world-level field weather shared by every entity. It is not a
personal aura: `p.wx` no longer exists in the sim, and the active field overrides the region sky for all
weather checks while it lasts.

## State

- `world.field` is `null` or `{ k, t, by }` (`k` is the weather kind, `t` remaining seconds, `by` setter id).
- `setWeather(kindOrType, time, by)` accepts a kind (`rain`, `sun`, `sand`, `snow`, `electric`, `grassy`,
  `psychic`, `misty`) or a type (`water`, `fire`, `rock`, `ice`, `electric`, `grass`, `psychic`, `fairy`).
- Weather moves set the matching kind for `FIELD_WEATHER.time` (20 s). Weather abilities on a trainer's
  active Pokemon set it for `FIELD_WEATHER.abilityTime` (20 s) when the field is not already that kind.
- `weatherAt(x, y)` returns the active field kind, otherwise the region sky mapped through
  `skyWeatherKind` (`rain` -> rain, `sun` -> sun, `sand` -> sand, `snow`/`hail` -> snow, `clear`/`fog` -> none).
- `stepField(dt)` runs once per world tick, so the timer does not depend on how many entities are present.
- Snapshots expose `fw: { k, t }` and `mine(p)` exposes `fw: { k, s }` plus the legacy `wx` badge mirror only
  while a field weather is active; both are omitted when idle. `server/room.mjs` forwards `fw` in room meta.

## Effects (`shared/fieldWeather.js`)

| Kind     | Type boost                   | Speed                      | Hazard / heal                                                     | Status                                                                                                          |
| -------- | ---------------------------- | -------------------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| rain     | water 1.5x, fire 0.5x        | -                          | -                                                                 | -                                                                                                               |
| sun      | fire 1.5x, water 0.5x        | -                          | -                                                                 | -                                                                                                               |
| sand     | rock 1.3x, ground/steel 1.1x | non rock/ground/steel 0.9x | 1/16 max HP/s chip (rock/ground/steel immune, Magic Guard blocks) | -                                                                                                               |
| snow     | ice 1.3x                     | non-Ice 0.9x               | 1/16 max HP/s chip (Ice immune, Magic Guard blocks)               | -                                                                                                               |
| electric | electric 1.3x                | -                          | -                                                                 | blocks sleep on grounded targets                                                                                |
| grassy   | grass 1.3x                   | -                          | grounded heal 1/16 max HP/s                                       | -                                                                                                               |
| psychic  | psychic 1.3x                 | -                          | -                                                                 | blocks confusion on grounded targets                                                                            |
| misty    | fairy 1.3x                   | -                          | -                                                                 | blocks burn/poison/paralysis/sleep/freeze/confusion on grounded targets; Dragon damage 0.5x on grounded targets |

Speed abilities (`swift-swim`, `chlorophyll`, `sand-rush`, `slush-rush`, `surge-surfer`) match the weather
type of the active field or region sky. Terrain and hazard effects only apply to grounded entities
(Flying types and levitators are not grounded). All tables and lookups are pure and deterministic: no RNG,
clocks or host randomness.

## Gated abilities

- Rain Dish heals 1% max HP/s only when the effective weather is rain (field rain, or regional rain sky).
- Ice Body heals 1% max HP/s only when the effective weather is snow/hail (field snow, or sky snow/hail).
- Dry Skin heals 12.5% max HP/s in rain and takes 12.5% max HP/s in sun (Magic Guard blocks the burn).
- Clear weather and the old personal `p.wx` aura heal nothing.

## Tests

`test/field-weather.test.mjs`: pure table, weather move/ability field state, timer/snapshot/mine expiry,
boost/penalty damage for every entity, speed abilities and field slows, sand/snow hazards, terrain status
blocks and Dragon resist, Grassy Terrain heal, Rain Dish/Ice Body/Dry Skin gating, and same-seed determinism.
`test/signature.test.mjs` keeps the original sky-gated ability test.
