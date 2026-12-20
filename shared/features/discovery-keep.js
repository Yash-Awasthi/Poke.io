// Server-validated restore of a returning trainer's discovery ledger.
// Restores discovered sites, regional relics and regional mystery steps from a
// client-supplied list after validating every id against the live world tables.
// Never pays discovery rewards again and never trusts client coordinates/seed.
import { KEEP, MSG, init, validSiteIds, validRelicIds, cleanIds, cleanMyst, findPlayer, parseLedger } from './parts/discovery-keep/store.js';
import { ready, mergeLedger } from './parts/discovery-keep/apply.js';
import { input, snapshot } from './parts/discovery-keep/hooks.js';

export { KEEP, MSG, init, validSiteIds, validRelicIds, cleanIds, cleanMyst, findPlayer, parseLedger, ready, mergeLedger, input, snapshot };

export default { id: 'discovery-keep', on: true, init, input, snapshot };
