/**
 * Rival pact: persistent head-to-head rematch stakes for friendly duels.
 *
 * Thin shell composing parts/rival-pact: model keeps state, constants and
 * message tables; roster handles pair order, pruning, payouts and feed lines;
 * pact installs the duel wrapper and owns the head request and snapshot.
 * No state, wrappers or behaviour live in this file.
 */
import { rivalKey, rivalRecord } from './parts/rival-pact/model.js';
import { init, input, snapshot } from './parts/rival-pact/pact.js';

export { rivalKey, rivalRecord };
export default { id: 'rival-pact', on: true, init, input, snapshot };
