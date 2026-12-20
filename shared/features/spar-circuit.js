// Spar circuit: wagered friendly duels with invites (shared feature, requirement 27 / BR-SOCIAL).
// Thin parent shell: the implementation lives in parts/spar-circuit/:
//   state.js   constants, MSG, per-world WeakMap state and shared helpers
//   invites.js doInvite
//   duel.js    doAccept, doDecline, doCancel
//   hooks.js   input, tick, snapshot
// The one-key world.friendlyDuelWith path stays untouched; this feature adds invite/accept/decline prompts
// and a bond wager on top of the shared spar scoring helpers.

import { stateOf, isHuman, ready, init } from './parts/spar-circuit/state.js';
import { input, tick, snapshot } from './parts/spar-circuit/hooks.js';

export { stateOf, isHuman, ready, init, input, tick, snapshot };

export default { id: 'spar-circuit', on: true, init, tick, input, snapshot };
