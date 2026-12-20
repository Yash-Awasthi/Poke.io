// Opt-in friendly-duel clauses: species clause, held-item clause and level cap.
// Per-world state lives in a WeakMap; the world's friendlyDuelWith method is
// wrapped once in init so illegal opt-in duels are refused before delegation.

import { init, input } from './parts/clause-duel/guard.js';
import { tick, snapshot } from './parts/clause-duel/snapshot.js';

export {
  LEVEL_CAP,
  CODES,
  CODE_WORD,
  ROW_CAP,
  CLAUSES,
  MSG,
  stateOf,
  isHuman,
  livingHuman,
  actor,
  isClauseOn,
  setClauseOn,
  team,
  legality,
  clauseWord,
  clauseState,
  reportLine,
} from './parts/clause-duel/model.js';
export { init, input, tick, snapshot };

// Duel wrapper: opt-in callers (and their resolved target) must be legal.
export default { id: 'clause-duel', on: true, init, tick, input, snapshot };
