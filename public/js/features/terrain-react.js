// Terrain resonance HUD.
// Display-only client feature: reads the `terrain-react` fragment produced by
// shared/features/terrain-react.js and draws pips, a detonation flash, and a
// compact bottom-right status label. The Slash key asks the server for the
// current resonance line.

import { onSnapshot, drawWorld, drawHud, keys } from './parts/terrain-react/hooks.js';

export default {
  id: 'terrain-react',
  on: true,
  v: null,
  prevN: 0,
  flashAt: -9999,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
};
