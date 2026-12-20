// Status primer table and pure helpers. DOM-free and localStorage-free; the client feature owns UI.

export const STATUS_IDS = Object.freeze(['burn', 'poison', 'sleep', 'freeze', 'paralysis']);
export const THROTTLE_MS = 4000;
export const SEEN_MAX = 16;

function primerRow(id, n, color, what, clear) {
  return Object.freeze({ id, n, color, what, clear });
}

export const PRIMER = Object.freeze({
  burn: primerRow('burn', 'Burn', 'amber', 'Loses HP over time.', 'Water can cool it.'),
  poison: primerRow('poison', 'Poison', 'purple', 'Takes damage over time.', 'An antidote or a Centre heals it.'),
  sleep: primerRow('sleep', 'Sleep', 'blue', 'Cannot act for a short time.', 'Wakes on its own after a while.'),
  freeze: primerRow('freeze', 'Freeze', 'info', 'Cannot move until thawed.', 'Fire thaws it.'),
  paralysis: primerRow('paralysis', 'Paralysis', 'gold', 'May fail to act.', 'A Centre heals it.'),
});

// Returns the frozen primer row for a known status id, or null for anything else
// (including non-strings and inherited prototype keys).
export function primerFor(status) {
  if (typeof status !== 'string') return null;
  if (!Object.prototype.hasOwnProperty.call(PRIMER, status)) return null;
  return PRIMER[status];
}

// One-line primer copy: "<Name>: <what> <clear>", or '' for an unknown status.
export function primerText(status) {
  const row = primerFor(status);
  if (!row) return '';
  return row.n + ': ' + row.what + ' ' + row.clear;
}

function coord(v) {
  return Number.isFinite(v) ? v : 0;
}

// Pure status collector for snapshot rows `{ id, s, x, y, d }`.
// The own row always counts; other rows count while living and within `radius` of `selfPos`.
// Returns unique known status ids in first-seen row order, capped at STATUS_IDS.length.
export function statusIdsOf(rows, selfId, radius, selfPos) {
  if (!Array.isArray(rows)) return [];
  const limit = Number.isFinite(radius) ? radius : 420;
  const sx = coord(selfPos && selfPos.x);
  const sy = coord(selfPos && selfPos.y);
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const status = row.s;
    if (typeof status !== 'string' || !STATUS_IDS.includes(status)) continue;
    const self = row.id != null && row.id === selfId;
    if (!self) {
      if (row.d) continue;
      if (Math.hypot(coord(row.x) - sx, coord(row.y) - sy) > limit) continue;
    }
    if (!out.includes(status)) out.push(status);
    if (out.length >= STATUS_IDS.length) break;
  }
  return out;
}

export default Object.freeze({ id: 'status-primer', on: true });
