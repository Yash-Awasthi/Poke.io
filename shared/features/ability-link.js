import { init, playerTick, input, snapshot } from './parts/ability-link/hooks.js';

export {
  LINK,
  THORNS,
  POWER_SELF,
  POWER_AMP,
  GUARD_A,
  GUARD_B,
  linkFor,
} from './parts/ability-link/rules.js';
export { init, playerTick, input, snapshot };

export default { id: 'ability-link', on: true, init, playerTick, input, snapshot };
