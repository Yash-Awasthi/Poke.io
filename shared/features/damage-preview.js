// Damage preview: read-only battle intel shared by the HUD card and the scan action.
// Derives type effectiveness, power and a coarse damage band for each active move slot
// against the nearest hostile target. Never casts, draws RNG or mutates combat state.

export {
  RANGE,
  SLOTS,
  SCAN_CD,
  MAX_PLAYERS,
  MV_MAX,
  TYPE_MAX,
  MV_ROW_MAX,
  TYPE_ROW_MAX,
  STATUS_KIND,
  PHYSICAL_KIND,
  SPECIAL_KIND,
  BAND_WORDS,
  BAND_TAGS,
  MSG,
  isHuman,
  alive,
  actor,
  hostile,
  nearestTarget,
  targetTypes,
  kindOf,
  powerOf,
  effectiveness,
  bandOf,
} from './parts/damage-preview/model.js';
export { slotRows, bestRow } from './parts/damage-preview/intel.js';
export { init, tick, input, snapshot } from './parts/damage-preview/hooks.js';

import { init, tick, input, snapshot } from './parts/damage-preview/hooks.js';

export default { id: 'damage-preview', on: true, init, tick, input, snapshot };
