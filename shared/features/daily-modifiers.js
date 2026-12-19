import { init, ensureRow } from './parts/daily-modifiers/state.js';
import { input, playerTick, onEvent, complete, snapshot } from './parts/daily-modifiers/hooks.js';

export { DM, MODS, today, goalIndex, goalText, planFor, ready } from './parts/daily-modifiers/plan.js';
export { ensureRow, init };
export { input, playerTick, onEvent, complete, snapshot };

export default { id: 'daily-modifiers', on: true, init, playerTick, input, snapshot, onEvent };
