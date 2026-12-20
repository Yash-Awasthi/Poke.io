import { ID } from './parts/onboarding-overlay/state.js';
import { initOnboarding } from './parts/onboarding-overlay/overlay.js';
import { keys, panel } from './parts/onboarding-overlay/hooks.js';

if (typeof document !== 'undefined') {
  initOnboarding();
}

export default { id: ID, on: true, keys, panel };
