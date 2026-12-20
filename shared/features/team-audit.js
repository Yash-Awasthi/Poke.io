import { ID } from './parts/team-audit/cover.js';
import { input, init, tick, snapshot } from './parts/team-audit/hooks.js';

export {
  ID,
  AUDIT_CD,
  COV_ALLOW,
  GRADES,
  DEFAULT_GRADE,
  SNAP_MAX,
  SNAP_COV,
  SNAP_WEAK,
  SNAP_BYTES,
  COV_MAX,
  WEAK_MAX,
  TEAM_MAX,
  MOVES_MAX,
  MSG,
  TYPE_ORDER,
  members,
  typesOf,
  coverage,
  weaknesses,
  gradeFor,
  auditOf,
} from './parts/team-audit/cover.js';
export { isHuman, livingHuman, actor, input, init, tick, snapshotHumans, snapshot } from './parts/team-audit/hooks.js';

export default { id: ID, on: true, init, tick, input, snapshot };
