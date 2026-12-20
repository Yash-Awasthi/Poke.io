// Ability link HUD: split into parts under ./parts/ability-link/.
// Default export keeps the registered id, hooks and shared state object.

import { onSnapshot, drawWorld, drawHud, keys } from './parts/ability-link/hooks.js';

export default { id: 'ability-link', on: true, v: null, onSnapshot, drawWorld, drawHud, keys };
