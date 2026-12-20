// @source arena-league.js 420-447
import { CFG, S, playerAt } from './shared.js';

export function snapshot(world) {
  if (!world || typeof world !== 'object') return undefined;
  const st = S.get(world);
  if (!st) return undefined;
  const cur = st.cur;
  const e = cur ? [cur.host, cur.size, cur.fee, cur.reg, Math.ceil(Math.max(0, cur.lim - cur.t)), cur.ent.slice(0, 8), cur.items.size] : null;
  const boardRows = [];
  for (const [pid, row] of st.board) {
    if (!row || !(row.events > 0)) continue;
    if (!playerAt(world, pid)) continue;
    boardRows.push([pid, row.events, row.wins, row.pts]);
  }
  boardRows.sort((a, b) => b[3] - a[3] || b[2] - a[2] || a[0] - b[0]);
  const b = boardRows.slice(0, CFG.MAX_BOARD);
  const r = st.hist.length ? st.hist[st.hist.length - 1] : null;
  const h = st.hist.slice(-CFG.MAX_HIST);
  return { e, b, r, h };
}
