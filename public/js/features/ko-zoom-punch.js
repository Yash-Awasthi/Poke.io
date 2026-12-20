// Knockout zoom punch: gives the camera one short zoom-in pulse when a KO
// happens near the local player. It runs in onSnapshot before renderer.draw and
// pre-compensates the renderer's 0.05 zoom lerp so the drawn zoom is base + pulse.

import { ID } from './parts/ko-zoom-punch/state.js';
import { onSnapshot } from './parts/ko-zoom-punch/hooks.js';

export { onSnapshot };
export default { id: ID, on: true, onSnapshot };
