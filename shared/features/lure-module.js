// Lure module: GO-style incense that draws wild Pokemon towards a walking human.
import { init, tick, playerTick, input, snapshot } from './parts/lure-module/runtime.js';

export default {
  id: 'lure-module',
  on: true,
  init,
  tick,
  playerTick,
  input,
  snapshot,
};
