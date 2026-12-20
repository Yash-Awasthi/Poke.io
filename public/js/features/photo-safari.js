// Field Safari client: viewfinder ring, shot pips, HUD strip, snap flash, panel and F2 keys.
import { FRAG, onSnapshot } from './parts/photo-safari/state.js';
import { drawWorld, drawHud } from './parts/photo-safari/draw.js';
import { keys } from './parts/photo-safari/keys.js';
import { panel } from './parts/photo-safari/panel.js';

export { onSnapshot, drawWorld, drawHud, keys, panel };

export default { id: FRAG, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
