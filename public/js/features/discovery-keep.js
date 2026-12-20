import { ID } from './parts/discovery-keep/model.js';
import { onSnapshot } from './parts/discovery-keep/hooks.js';
import { drawHud } from './parts/discovery-keep/hud.js';
import { panel } from './parts/discovery-keep/panel.js';

export { onSnapshot, drawHud, panel };

export default { id: ID, on: true, onSnapshot, drawHud, panel };
