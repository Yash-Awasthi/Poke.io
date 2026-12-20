import { init, onEvent, playerTick, input, snapshot } from './parts/terrain-react/pips.js';

export default {
  id: 'terrain-react',
  on: true,
  init,
  playerTick,
  input,
  snapshot,
  onEvent,
};
