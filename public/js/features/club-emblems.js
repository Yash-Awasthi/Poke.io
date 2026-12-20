// Client side of the club-emblems feature (card 9-2b): map emblems, HUD badge, DOM club page.
import { onSnapshot } from './parts/club-emblems/state.js';
import { drawWorld, drawHud } from './parts/club-emblems/draw.js';
import { keys, panel } from './parts/club-emblems/panel.js';

export default {
  id: 'club-emblems',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
