// Move Depth: dead-status-aware move scoring for bots and the client.
//
// `shared/world/progression.js` gives every status move with `hl > 0` a flat
// score of 55 and every other inert status move a score of 12. About 131
// status moves are no-ops in this game, so `bestSet` / `setScore` /
// `autoUpgrade` end up picking moves that do nothing (`heal-pulse`,
// `floral-healing`, `purify`, `growl`, ...). This feature wraps the world's
// `moveScore` instance method after `init(world)`:
//
//   - damaging moves keep the original score verbatim;
//   - status moves are scored from the effect the engine actually implements
//     (own-side heals, single-target heals, shields, weather, positive self
//     boosts, ailments and zones), and inert status moves fall to 4;
//   - `snapshot(world)` exposes each living human's active four slot scores
//     and a dead flag so the client can grade movesets.
//
// `progression.js` and the move table are never modified, and scoring is
// deterministic: no `world.rand`, `Math.random`, `Date`, DOM access or
// `world.featureState`.

import './parts/move-depth/state.js';
import { init } from './parts/move-depth/install.js';
import { snapshot } from './parts/move-depth/slot-rows.js';

export {
  HEAL_OWN,
  HEAL_SINGLE,
  HEAL_OWN_SCORE,
  HEAL_SINGLE_SCORE,
  SHIELD_SCORE,
  WEATHER_OWN,
  WEATHER_OTHER,
  SELF_BASE,
  SELF_STEP,
  AIL_STRONG,
  AIL_OTHER,
  INERT,
  DEAD_MAX,
  HUMANS_MAX,
  GRADE_S,
  GRADE_A,
  GRADE_B,
  GRADE_C,
  GRADE_D,
  statusScore,
  gradeOf,
} from './parts/move-depth/status-score.js';
export { slotScores, snapshot } from './parts/move-depth/slot-rows.js';
export { install, init } from './parts/move-depth/install.js';

export default { id: 'move-depth', on: true, init, snapshot };
