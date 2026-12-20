import { ID, onSnapshot, nameOf } from './parts/relic-offer/state.js';
import { drawHud } from './parts/relic-offer/draw.js';
import { panel } from './parts/relic-offer/panel.js';

export { onSnapshot, nameOf, drawHud, panel };

export default { id: ID, on: true, onSnapshot, drawHud, panel };
