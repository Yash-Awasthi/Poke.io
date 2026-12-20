// Documented key map overlay (requirement U2).
// F1, ? (Shift+Slash) or the KEYS buttons open a modal key map grouped into
// Movement, Combat, Catching, Panels and Activities. Plain letters, '/' and
// Escape outside the open map are never intercepted.

import { ID } from './parts/keymap-help/data.js';
import { initTriggers } from './parts/keymap-help/dom.js';
import { keys, panel } from './parts/keymap-help/hooks.js';

try {
  // Keep boot light: only add the trigger button now; the stylesheet is injected
  // on the first panel cycle and the ~40-row dialog is mounted lazily on open.
  initTriggers();
} catch {
  // Top-level init is guarded; hooks retry it from panel().
}

export default { id: ID, on: true, keys, panel };
