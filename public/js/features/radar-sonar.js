import { ID, onSnapshot } from './parts/radar-sonar/model.js';
import { drawHud } from './parts/radar-sonar/draw.js';
import { keys, panel } from './parts/radar-sonar/panel.js';

export default { id: ID, on: true, onSnapshot, drawHud, keys, panel };
