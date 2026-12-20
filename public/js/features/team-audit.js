import { ID } from './parts/team-audit/model.js';
import { onSnapshot, drawHud } from './parts/team-audit/hooks.js';
import { panel } from './parts/team-audit/panel.js';

export default { id: ID, on: true, onSnapshot, drawHud, panel };
