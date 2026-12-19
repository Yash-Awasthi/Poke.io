// Per-player wanderer codex, friendly sparring and roster summary.
// Registry feature module: deterministic sim logic, no RNG, clocks or DOM.
// Thin shell: parts hold state/roster (codex), hooks (spar) and snapshot.
import { init } from './parts/wanderer-codex/codex.js';
import { tick, playerTick, input } from './parts/wanderer-codex/spar.js';
import { snapshot } from './parts/wanderer-codex/snapshot.js';

export default {
  id: 'wanderer-codex',
  on: true,
  init,
  tick,
  playerTick,
  input,
  snapshot,
};
