// Radar sonar parent shell: scan part owns pure constants/helpers/scan and
// hooks part owns per-world state, init, input and snapshot.

import { init, input, snapshot } from './parts/radar-sonar/hooks.js';

export { init, input, snapshot };

export {
  RADAR_CD,
  RADAR_R,
  RADAR_R2,
  BLIP_MAX,
  HUMANS_MAX,
  NAME_MAX,
  TXT,
  finite,
  human,
  livingHuman,
  nowOf,
  spName,
  pushTxt,
  distance2,
  bearingDeg,
  blipFor,
  formatBlips,
  compareFound,
  scan,
} from './parts/radar-sonar/scan.js';

export default { id: 'radar-sonar', on: true, init, input, snapshot };
