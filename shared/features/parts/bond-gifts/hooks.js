import { clampBond } from '../../../friendship.js';
import { gift, inspect } from './gift.js';
import { pruneKeep, dropKeepsake } from './keepsake.js';
import {
  KEEP_BONDED,
  KEEP_DROP_GATE,
  KEEP_FRIENDLY,
  KEEP_LIVE_MAX,
  KEEP_LIVE_ROW_CAP,
  KEEP_STEP_BONDED,
  KEEP_STEP_FRIENDLY,
  KEEP_TELEPORT_GUARD,
  KEEP_WINDOW,
  KEEP_WINDOW_MAX,
  S,
  activePlayer,
  nowOf,
  pxOf,
  pyOf,
  rowOf,
  stateOf,
} from './shared.js';

export function init(world) {
  if (world && typeof world === 'object') stateOf(world);
}

export function tick(world) {
  if (!world || typeof world !== 'object') return;
  const st = S.get(world);
  if (!st) return;
  const players = world.players;
  for (const pid of Array.from(st.rows.keys())) {
    if (!players || typeof players.has !== 'function' || !players.has(pid)) st.rows.delete(pid);
  }
}

export function playerTick(world, p, dt) {
  const me = activePlayer(world, p);
  if (!me) return;
  const row = rowOf(world, p);
  const x = pxOf(p);
  const y = pyOf(p);
  const d = Math.hypot(x - row.lx, y - row.ly);
  row.lx = x;
  row.ly = y;
  // Teleports (fly, fast travel, respawn) and inactive activities do not earn walk credit.
  if (!(d > 0) || d > KEEP_TELEPORT_GUARD) return;
  if (p.duel || p.race || world.over || world.mode === 'br') return;
  const bd = clampBond(p.bd);
  if (bd < KEEP_FRIENDLY) return;
  row.dist += d;
  const interval = bd >= KEEP_BONDED ? KEEP_STEP_BONDED : KEEP_STEP_FRIENDLY;
  if (row.dist < interval) return;
  const now = nowOf(world);
  if (now - row.winT >= KEEP_WINDOW) {
    row.winT = now;
    row.winN = 0;
  }
  if (row.winN >= KEEP_WINDOW_MAX) return;
  pruneKeep(world, row);
  if (row.keep.length >= KEEP_LIVE_MAX) return;
  if (now < row.dropT) return;
  row.dist -= interval;
  row.dropT = now + KEEP_DROP_GATE;
  dropKeepsake(world, p, row);
}

export function input(world, p, msg) {
  const me = activePlayer(world, p);
  if (!me) return;
  if (!msg || typeof msg !== 'object') return;
  const op = msg.op;
  if (op === 'gift') {
    gift(world, p, rowOf(world, p));
  } else if (op === 'inspect') {
    inspect(world, p, rowOf(world, p));
  }
}

export function snapshot(world) {
  if (!world || typeof world !== 'object') return undefined;
  const st = S.get(world);
  if (!st || !st.rows.size) return undefined;
  const players = world.players;
  if (!players || typeof players.get !== 'function') return undefined;
  const rows = [];
  for (const [pid, row] of st.rows) {
    if (rows.length >= KEEP_LIVE_ROW_CAP) break;
    const pl = players.get(pid);
    if (!pl) continue;
    if (!(row.drops || row.gifts || row.ribbon)) continue;
    rows.push([pid, clampBond(pl.bd), row.drops, row.gifts, row.ribbon ? 1 : 0]);
  }
  if (!rows.length) return undefined;
  return { g: rows };
}
