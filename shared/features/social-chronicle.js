import { socialMilestones } from './parts/social-chronicle/shared.js';
import { init } from './parts/social-chronicle/wrap.js';
import { input, snapshot } from './parts/social-chronicle/hooks.js';

export { socialMilestones, init, input, snapshot };

export default {
  id: 'social-chronicle',
  on: true,
  init,
  input,
  snapshot,
};
