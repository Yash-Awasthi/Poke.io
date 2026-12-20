// Daily draft feature (27-2a): one deterministic three-species partner draft per UTC day, shared by every
// trainer in a world. Parts: offers (state/offer pool), hooks (init/input actions), snapshot (fragment).
import { DRAFT, MSG, hash32, offersFor, ready } from './parts/daily-draft/offers.js';
import { init, input } from './parts/daily-draft/hooks.js';
import { todayOffers, snapshot } from './parts/daily-draft/snapshot.js';

export { DRAFT, MSG, hash32, offersFor, ready, init, input, todayOffers, snapshot };

export default { id: 'daily-draft', on: true, init, input, snapshot };
