// Team Relay: a shared team-battle momentum feature.
//
// Thin parent shell: the implementation lives in parts/team-relay/:
//   shared.js  RELAY, MSG, per-world WeakMap ledger, roster and fx helpers
//   score.js   init, tick, event scoring, surge resolution and rewards
//   hooks.js   input (inspect) and snapshot hooks
//
// While a Team battle is running (world.teamsOn === true) each side, Red and
// Blue, builds relay momentum from the actions of its human members: KOs (+2),
// orb pickups (+1) and site discoveries (+2). Bots, wilds and NPCs never score.
// At RELAY.threshold (12) points a side's living humans heal 12% of max HP,
// gain +1 bond, receive an 'e' orb at their feet and get txt/feed lines.
//
// State is stored per world in a WeakMap and persists for the whole team
// battle. The feature draws zero world RNG, uses no clocks and no DOM. It only
// reacts to fx events already emitted by the world tick, so it works the same
// in offline and LAN worlds. In any non-team mode (teamsOn false) nothing is
// scored and the snapshot fragment is omitted.
//
// Exports:
//   default { id: 'team-relay', on: true, init, tick, input, onEvent, snapshot }
//   RELAY, MSG, stateOf, isHuman, isParticipant, init, tick, onEvent,
//   resolveSurges, applySurge, input, snapshot

import { RELAY, MSG, stateOf, isHuman, isParticipant } from './parts/team-relay/shared.js';
import { init, tick, onEvent, resolveSurges, applySurge } from './parts/team-relay/score.js';
import { input, snapshot } from './parts/team-relay/hooks.js';

export { RELAY, MSG, stateOf, isHuman, isParticipant };
export { init, tick, onEvent, resolveSurges, applySurge };
export { input, snapshot };

export default { id: 'team-relay', on: true, init, tick, input, onEvent, snapshot };
