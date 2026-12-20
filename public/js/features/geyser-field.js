import { ID, onSnapshot, keys } from './parts/geyser-field/state.js';
import { drawWorld, drawHud } from './parts/geyser-field/world.js';
import { panel } from './parts/geyser-field/panel.js';

export { onSnapshot, drawWorld, drawHud, keys, panel };

export default {
  id: ID,
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
