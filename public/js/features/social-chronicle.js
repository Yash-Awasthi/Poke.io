import { MILESTONE_UI, UI, parseFragment, onSnapshot, allowed, summary, nameOf, myHistory } from './parts/social-chronicle/model.js';
import { drawHud } from './parts/social-chronicle/draw.js';
import { panel } from './parts/social-chronicle/panel.js';
import { keys } from './parts/social-chronicle/keys.js';

export { MILESTONE_UI, UI, parseFragment, onSnapshot, allowed, summary, nameOf, myHistory, drawHud, panel, keys };
export default { id: 'social-chronicle', on: true, onSnapshot, drawHud, keys, panel };
