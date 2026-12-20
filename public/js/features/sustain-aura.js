// Sustain aura HUD: orbit motes, stack bar, bench mend row and Second Wind pip. Canvas only, no DOM.

import { S } from './parts/sustain-aura/state.js';
import { onSnapshot, drawHud, drawWorld, keys } from './parts/sustain-aura/hooks.js';

Object.assign(S, { id: 'sustain-aura', on: true, onSnapshot, drawHud, drawWorld, keys });

export default S;
