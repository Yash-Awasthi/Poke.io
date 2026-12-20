// sound-mix: persisted mute reflection + Master volume slider in Options.
// Client feature module (registry shape: id, on, panel). Works with the global
// window.__pokeio.audio instance created by public/js/main.js. No shared module,
// no keys hook, no canvas hooks, no state writes, no storage access, no timers.
// Missing DOM/audio is tolerated: nothing is injected and nothing throws.
import { ID } from './parts/sound-mix/state.js';
import { init, panel } from './parts/sound-mix/panel.js';

if (typeof document !== 'undefined') {
  try {
    init();
  } catch {}
}

export { panel };
export default { id: ID, on: true, panel };
