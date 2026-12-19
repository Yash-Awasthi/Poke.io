// Team Relay input and snapshot hooks (part of shared/features/team-relay.js).

import { RELAY, MSG, stateOf, getPlayer, isBlocked, tallySide, pushTxt, clampInt, sideRow } from './shared.js';

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

// Resolve the txt recipient id for the "Not now." reply when the acting player
// is blocked or missing. Falls back to the message sender id, then zero.
function fallbackId(me, p) {
  if (me && me.id != null) return me.id;
  if (p && p.id != null) return p.id;
  return 0;
}

// Handle 'team-relay' input messages. The only op is 'inspect', which sends a
// personal txt narrating both sides' current points and surge counts. A dead,
// missing or non-human player gets the "Not now." line; in non-team modes a
// valid human is told Team Relay only runs in Team battle mode. Malformed
// messages and unknown ops are ignored silently.
export function input(world, p, msg) {
  if (!world || !msg || typeof msg !== 'object') return;
  if (msg.op !== 'inspect') return;

  const me = getPlayer(world, p?.id) || null;
  if (isBlocked(me)) {
    pushTxt(world, fallbackId(me, p), MSG.bad());
    return;
  }

  if (!world.teamsOn) {
    pushTxt(world, me.id, MSG.off());
    return;
  }

  const st = stateOf(world);
  const red = [st.red.pts, st.red.surges];
  const blue = [st.blue.pts, st.blue.surges];
  pushTxt(world, me.id, MSG.inspect(red, blue));
}

// ---------------------------------------------------------------------------
// Snapshot
// ---------------------------------------------------------------------------

// Snapshot fragment for clients: { r: [redPts, redSurges, bluePts, blueSurges],
// n: [redMembers, redAlive, blueMembers, blueAlive], th }. Members count every
// human trainer assigned to a side; alive counts those still standing. Returns
// undefined in non-team modes and whenever there are no human side members and
// no points or surges recorded, so legacy snapshots stay untouched.
export function snapshot(world) {
  if (!world || !world.teamsOn) return undefined;
  const st = stateOf(world);

  const red = tallySide(world, 'red');
  const blue = tallySide(world, 'blue');
  const r = [...sideRow(st.red), ...sideRow(st.blue)];
  const n = [clampInt(red.members), clampInt(red.alive), clampInt(blue.members), clampInt(blue.alive)];

  const hasMembers = n[0] + n[2] > 0;
  const hasLedger = r[0] + r[1] + r[2] + r[3] > 0;
  if (!hasMembers && !hasLedger) return undefined;

  return { r, n, th: RELAY.threshold };
}
