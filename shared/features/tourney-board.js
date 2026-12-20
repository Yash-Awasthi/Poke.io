// Tourney board: parent shell. Pure world state lives in parts/tourney-board/board.js.

import { init, tick, input, snapshot } from './parts/tourney-board/hooks.js';

export { WINDOW, RANGE, COOLDOWN, MIN_ENTRANTS, MAX_ENTRANTS, FEES, HIST_MAX, EXP_MUL, MSG } from './parts/tourney-board/table.js';
export { init, tick, input, snapshot };

export default { id: 'tourney-board', on: true, init, tick, input, snapshot };
