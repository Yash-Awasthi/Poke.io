// Mobile landscape safe-area pass: insets HUD, dialogs and menus by env(safe-area-inset-*)
// and shows a dismissible rotate-to-landscape hint on narrow portrait touch devices.
import { ID } from './parts/safe-area-pass/state.js';
import { initSafeArea, onSnapshot, panel } from './parts/safe-area-pass/hooks.js';

// Top-level init so the start screen already uses safe-area insets before any run starts.
if (typeof document !== 'undefined') {
  try {
    initSafeArea();
  } catch {
    // DOM may still be parsing; panel() retries every frame
  }
}

export { initSafeArea, onSnapshot, panel };
export default { id: ID, on: true, onSnapshot, panel };
