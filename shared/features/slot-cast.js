// slot-cast: direct server-authoritative action-slot casting.
//
// Action controls on the client normally only feed the held-input loop in
// movement.js (p.use -> world.useMove). This feature adds a discrete cast op
// keyed by slot so clickable / on-screen controls can fire one chosen slot
// exactly once with an optional explicit aim. It validates the actor, busy
// state, slot bounds, move presence and cooldown before delegating to
// world.useMove, which owns all writes to cooldown, protection, facing, fx
// and projectiles. The snapshot exposes live slot cooldowns and move names
// for every living human so the action bar can draw timers and pick slots.

import { AIM_MAX, AIM_MIN, MAX_ROWS, MSG, NAME_MAX } from './parts/slot-cast/validate.js';
import { input } from './parts/slot-cast/apply.js';
import { snapshot } from './parts/slot-cast/snapshot.js';

export { input, snapshot };

export const SLOT_CAST = Object.freeze({
  MAX_ROWS,
  NAME_MAX,
  AIM_MIN,
  AIM_MAX,
  MSG,
});

export default {
  id: 'slot-cast',
  on: true,
  input,
  snapshot,
};
