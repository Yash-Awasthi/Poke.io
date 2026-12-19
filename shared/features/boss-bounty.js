// Boss bounty reward table: deterministic payout when a legendary boss is defeated.
// Hooks the shared `ko` fx event; no RNG draws, no timers other than world.time.
// Thin shell: parts live under ./parts/boss-bounty/ (table <- reward <- hooks).

import { bountyTier, bountyFor } from './parts/boss-bounty/table.js';
import { init, snapshot, onEvent } from './parts/boss-bounty/hooks.js';

export { bountyTier, bountyFor, init, snapshot, onEvent };

export default { id: 'boss-bounty', on: true, init, snapshot, onEvent };
