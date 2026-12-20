// Sound options: pause music while the Options dialog is open, and add accessible
// valuetext/output readouts plus a polite live status region for the audio sliders.
import { ID as STATE_ID } from './parts/sound-options/state.js';
import { panel as runPanel } from './parts/sound-options/hooks.js';

export const ID = STATE_ID;
export function panel(state) {
  return runPanel(state);
}

export default { id: ID, on: true, panel };
