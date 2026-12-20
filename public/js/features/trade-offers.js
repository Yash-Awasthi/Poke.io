// Trade offers client feature: links pending escrow trades, prompts incoming offers,
// sends/accepts/declines/cancels through the shared `trade-offers` feature and lists them in a HUD panel.
import { ID, onSnapshot } from './parts/trade-offers/model.js';
import { drawWorld, drawHud } from './parts/trade-offers/draw.js';
import { keys, panel } from './parts/trade-offers/panel.js';

export { onSnapshot, drawWorld, drawHud, keys, panel };

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud, keys, panel };
