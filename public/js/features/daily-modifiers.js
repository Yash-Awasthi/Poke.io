// Daily modifiers client feature: HUD contract strip and compact HUD panel with the accept trigger.
// Parts: state (constants/rows/snapshot), draw (HUD strip), panel (DOM panel).
import { ID, onSnapshot } from './parts/daily-modifiers/state.js';
import { drawHud } from './parts/daily-modifiers/draw.js';
import { panel } from './parts/daily-modifiers/panel.js';

export { onSnapshot, drawHud, panel };

export default { id: ID, on: true, onSnapshot, drawHud, panel };
