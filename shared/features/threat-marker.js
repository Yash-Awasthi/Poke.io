import { ID, RANGE, SCAN_CD, MAX_ROWS, DEFAULT_TYPE, TYPE_MAX, MSG, isHuman, alive, actor, distanceBetween, hostile, nearest, typesOf, primaryType, bestEff } from './parts/threat-marker/read.js';
import { cooldownLeft, input, tick, threatRow, snapshot, init } from './parts/threat-marker/scan.js';

export {
  ID,
  RANGE,
  SCAN_CD,
  MAX_ROWS,
  DEFAULT_TYPE,
  TYPE_MAX,
  MSG,
  isHuman,
  alive,
  actor,
  distanceBetween,
  hostile,
  nearest,
  typesOf,
  primaryType,
  bestEff,
  cooldownLeft,
  input,
  tick,
  threatRow,
  snapshot,
  init,
};

export default { id: ID, on: true, init, tick, input, snapshot };
