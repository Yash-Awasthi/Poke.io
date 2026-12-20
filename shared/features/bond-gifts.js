import { FEATURE_ID } from './parts/bond-gifts/shared.js';
import { init, tick, playerTick, input, snapshot } from './parts/bond-gifts/hooks.js';

export default {
  id: FEATURE_ID,
  on: true,
  init,
  tick,
  playerTick,
  input,
  snapshot,
};
