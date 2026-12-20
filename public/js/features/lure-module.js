// Lure module client: incense-style scent ring in the world, HUD burn-down badge and DOM panel.
// Reads the shared lure-module fragment and sends light/inspect messages; never mutates shared state.
import { ID, onSnapshot } from './parts/lure-module/state.js';
import { drawWorld, drawHud } from './parts/lure-module/draw.js';
import { keys, panel } from './parts/lure-module/panel.js';

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
