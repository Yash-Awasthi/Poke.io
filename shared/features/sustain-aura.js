import { SUSTAIN, init, onEvent } from './parts/sustain-aura/events.js';
import { playerTick, input, snapshot } from './parts/sustain-aura/ticks.js';

export { SUSTAIN };

export default {
  id: 'sustain-aura',
  on: true,
  init,
  playerTick,
  input,
  snapshot,
  onEvent,
};
