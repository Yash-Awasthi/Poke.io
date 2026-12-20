import { audit } from './parts/touch-targets/audit.js';
import { initTouch, panel } from './parts/touch-targets/hooks.js';

export { audit, initTouch, panel };

try {
  if (typeof document !== 'undefined') initTouch();
} catch (e) {}

export default { id: 'touch-targets', on: true, panel };
