import { onSnapshot } from './parts/type-font/model.js';
import { drawWorld, drawHud } from './parts/type-font/draw.js';
import { keys, panel } from './parts/type-font/panel.js';

export default { id: 'type-font', on: true, onSnapshot, drawWorld, drawHud, keys, panel };
