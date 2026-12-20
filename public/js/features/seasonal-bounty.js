// Seasonal Bounty client feature: top strip HUD and DOM panel for the season bounty target.
import { ID, onSnapshot } from './parts/seasonal-bounty/state.js';
import { drawHud } from './parts/seasonal-bounty/draw.js';
import { panel } from './parts/seasonal-bounty/panel.js';

export { onSnapshot, drawHud, panel };

export default { id: ID, on: true, onSnapshot, drawHud, panel };
