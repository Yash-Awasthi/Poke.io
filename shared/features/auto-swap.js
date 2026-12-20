// 28-2a Auto-swap: voluntary party switching for trainers and bots.
// Shared feature module for the registry (id 'auto-swap').
// Reads world state and calls world.swapTo only; no RNG, timers, DOM or network.

import { ID, init } from './parts/auto-swap/shared.js';
import { playerTick } from './parts/auto-swap/pick.js';
import { input } from './parts/auto-swap/panel.js';
import { snapshot } from './parts/auto-swap/snapshot.js';

export { SWAP, MSG, init } from './parts/auto-swap/shared.js';
export { playerTick } from './parts/auto-swap/pick.js';
export { bestCounter } from './parts/auto-swap/pick.js';
export { input } from './parts/auto-swap/panel.js';
export { snapshot } from './parts/auto-swap/snapshot.js';

export default { id: ID, on: true, init, playerTick, input, snapshot };
