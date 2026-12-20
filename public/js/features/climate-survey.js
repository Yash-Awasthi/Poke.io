// Climate Survey client feature: HUD progress strip and DOM panel for visited climates.
import { ID, onSnapshot } from './parts/climate-survey/state.js';
import { drawHud } from './parts/climate-survey/draw.js';
import { panel } from './parts/climate-survey/panel.js';

export { onSnapshot, drawHud, panel };

export default { id: ID, on: true, onSnapshot, drawHud, panel };
