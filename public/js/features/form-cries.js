// Client feature: form-cries
// Plays the modern species cry with the right evolution stage when the local
// player enters a temporary Mega Evolution or Dynamax form. Reads the
// authoritative snapshot (`state.me.temp` plus the local row sp/f/tm) rather
// than the fx array, so it works offline and on LAN where fx may be empty.

import { ID } from './parts/form-cries/state.js';
import { onSnapshot } from './parts/form-cries/hooks.js';
import { panel } from './parts/form-cries/panel.js';

export { onSnapshot, panel };
export default { id: ID, on: true, onSnapshot, panel };
