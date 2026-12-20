import { ID, countBits, rowsOf, nearest, onSnapshot } from './parts/wanderer-codex/state.js';
import { drawWorld, drawHud } from './parts/wanderer-codex/draw.js';
import { keys, panel } from './parts/wanderer-codex/panel.js';

export { countBits, rowsOf, nearest };

export default {
  id: ID,
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
