import { ID, UI, onSnapshot, nearest } from './parts/relic-mystery/state.js';
import { drawWorld, drawHud } from './parts/relic-mystery/draw.js';
import { panel } from './parts/relic-mystery/panel.js';

export { UI, onSnapshot, nearest, drawWorld, drawHud, panel };

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, panel };
