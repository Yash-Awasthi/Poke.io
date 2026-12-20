// 27-1a Run nodes: deterministic five-depth roguelike node path and finale.
// Offers come from hash32 only (zero world RNG); per-world state lives in S @ WeakMap.
// Player stats are written only through world.gain / world.gainBond / world.spawnOrb.

import hooks from './parts/run-nodes/hooks.js';

const { init, playerTick, input, onEvent, snapshot } = hooks;

export default { id: 'run-nodes', on: true, init, playerTick, input, onEvent, snapshot };
