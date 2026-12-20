// sound-cut: cuts any cry that is still audible the moment the mixer goes muted.
// Wraps audio.cry(id, stage) so every HTMLAudioElement created by the original cry
// implementation is tracked, then polls audio.on every frame (plus a same-tick click
// hook on #muteBtn) so clicks, the M key and external audio.on flips all cut playback.
import { ID } from './parts/sound-cut/state.js';
import { panel as cutPanel } from './parts/sound-cut/hooks.js';

export function panel(state) {
  return cutPanel(state);
}

export default { id: ID, on: true, panel };
