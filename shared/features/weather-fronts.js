// Weather-fronts feature shell: re-exports pure path geometry and default hooks.

import { init, playerTick, input, snapshot } from './parts/weather-fronts/hooks.js';

export { FRONT, frontsAt } from './parts/weather-fronts/path.js';

export default {
  id: 'weather-fronts',
  on: true,
  init,
  playerTick,
  input,
  snapshot,
};
