// Daily Draft client feature: panel and top-centre HUD strip for the shared daily-draft fragment.
// Parts: state (texts/offers/snapshot), draw (HUD strip), panel (DOM panel).
import { ID, onSnapshot } from './parts/daily-draft/state.js';
import { drawHud } from './parts/daily-draft/draw.js';
import { panel } from './parts/daily-draft/panel.js';

export { onSnapshot, drawHud, panel };

export default { id: ID, on: true, onSnapshot, drawHud, panel };
