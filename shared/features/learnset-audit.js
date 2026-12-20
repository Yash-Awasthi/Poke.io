// T7 R2 data-layer audit and in-game moveset validation.
// Thin shell: pure audit/validation live in parts/learnset-audit/data-audit.js; hooks live in parts/learnset-audit/feature.js.
import { auditData, validateMoves } from './parts/learnset-audit/data-audit.js';
import { init, playerTick, input, snapshot } from './parts/learnset-audit/feature.js';

export { auditData, validateMoves, init };
export default { id: 'learnset-audit', on: true, init, playerTick, input, snapshot };
