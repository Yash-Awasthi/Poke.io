import { keys, panel } from './parts/keyboard-nav/hooks.js';
import { install } from './parts/keyboard-nav/skip.js';

export { keys, panel };

if (typeof document !== 'undefined' && document) {
  try {
    if (document.body) install();
    else if (typeof document.addEventListener === 'function') document.addEventListener('DOMContentLoaded', install, { once: true });
  } catch {}
}

export default { id: 'keyboard-nav', on: true, keys, panel };
