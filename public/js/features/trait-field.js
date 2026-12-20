// Client feature: trait field (BR-PERSONALITY, user_requirement.md item 14).
// Thin shell: snapshot parsing, canvas drawing and DOM panel/key handling live in parts.
import { onSnapshot } from './parts/trait-field/state.js';
import { drawWorld, drawHud } from './parts/trait-field/draw.js';
import { keys, panel } from './parts/trait-field/panel.js';

export default {
  id: 'trait-field',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
