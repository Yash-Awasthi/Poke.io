export const ID = 'social-chronicle';
export const MAX_HIST = 24;
export const MAX_ROWS = 3;
export const FLASH_MS = 500;
export const STRIP_X = 8;
export const STRIP_Y = 146;
export const STRIP_W = 218;
export const STRIP_H = 22;
export const STRIP_PAD = 8;
export const STRIP_BORDER = 2;
export const STRIP_FONT = 'bold 10px sans-serif';
export const TITLE = 'Social Chronicle';
export const SUMMARY_TEXT = 'Summary';
export const SPECTATING_TEXT = 'Social chronicle: spectating';
export const EMPTY_HISTORY_TEXT = 'No social history yet - trade, duel or win a team challenge.';
export const BLOCKED_KEYS = Object.freeze(['__proto__', 'constructor', 'prototype']);
export const CODE_LABEL = Object.freeze({
  T: 'Trade',
  W: 'Duel win',
  L: 'Duel loss',
  C: 'Team win',
});
export const MILESTONE_UI = Object.freeze([
  Object.freeze({ bit: 1, label: 'First Trade', need: '1 trade' }),
  Object.freeze({ bit: 2, label: 'Trader x5', need: '5 trades' }),
  Object.freeze({ bit: 4, label: 'Duelist x3', need: '3 duel wins' }),
  Object.freeze({ bit: 8, label: 'Team Spirit', need: '1 team win' }),
]);
export const UI = {
  t: -1,
  id: null,
  p: {},
  h: [],
  my: null,
  prev: null,
  flashAt: -1e9,
  dom: null,
  statusEl: null,
  histEl: null,
  sumBtn: null,
  lastSig: '',
  lastState: null,
};
function isRecord(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}
function isPid(value) {
  return isFiniteNumber(value) || typeof value === 'string';
}
function nonNegInt(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0;
}
export function nowOf(state) {
  return isRecord(state) && isFiniteNumber(state.now) ? state.now : 0;
}
function resetRows() {
  UI.p = {};
  UI.h = [];
  UI.my = null;
  UI.prev = null;
}
function clipText(value, max) {
  if (typeof value === 'string') return value.slice(0, max);
  if (isFiniteNumber(value)) return String(value).slice(0, max);
  return '';
}
function clipRef(value, max) {
  if (isFiniteNumber(value)) return value;
  return typeof value === 'string' ? value.slice(0, max) : '';
}
function fragmentOf(state, fallbackF) {
  const direct = isRecord(state) && isRecord(state.f) ? state.f : null;
  const fallback = isRecord(fallbackF) ? fallbackF : null;
  if (direct && isRecord(direct[ID])) return direct[ID];
  return fallback && isRecord(fallback[ID]) ? fallback[ID] : null;
}
function copyRows(rawP) {
  const out = {};
  if (!isRecord(rawP)) return out;
  const keys = Object.keys(rawP);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (BLOCKED_KEYS.indexOf(key) >= 0) continue;
    if (!Object.prototype.hasOwnProperty.call(rawP, key)) continue;
    const row = rawP[key];
    if (!Array.isArray(row)) continue;
    out[key] = {
      trades: nonNegInt(row[0]),
      wins: nonNegInt(row[1]),
      losses: nonNegInt(row[2]),
      teamWins: nonNegInt(row[3]),
      mask: nonNegInt(row[4]) & 15,
    };
  }
  return out;
}
function copyHistory(rawH) {
  const out = [];
  if (!Array.isArray(rawH)) return out;
  const start = Math.max(0, rawH.length - MAX_HIST);
  for (let i = start; i < rawH.length; i++) {
    const row = rawH[i];
    if (!Array.isArray(row) || !isPid(row[0])) continue;
    const code = clipText(row[1], 1);
    if (!Object.prototype.hasOwnProperty.call(CODE_LABEL, code)) continue;
    out.push({ pid: row[0], code, other: clipRef(row[2], 12), extra: clipText(row[3], 18) });
  }
  return out;
}
export function parseFragment(state, fallbackF) {
  const st = isRecord(state) ? state : {};
  const fr = fragmentOf(st, fallbackF);
  UI.p = copyRows(fr && isRecord(fr.p) ? fr.p : null);
  UI.h = copyHistory(fr && Array.isArray(fr.h) ? fr.h : null);
  const id = st.id != null ? st.id : null;
  UI.my = id != null && Object.prototype.hasOwnProperty.call(UI.p, id) ? UI.p[id] : null;
  const my = UI.my;
  const prev = UI.prev;
  if (my && prev) {
    const gainedBit = (my.mask & ~prev.mask) !== 0;
    const grew = my.trades > prev.trades || my.wins > prev.wins || my.losses > prev.losses || my.teamWins > prev.teamWins;
    if (gainedBit || grew) UI.flashAt = nowOf(st);
  }
  UI.prev = my ? { trades: my.trades, wins: my.wins, losses: my.losses, teamWins: my.teamWins, mask: my.mask } : null;
}
export function onSnapshot(state, f) {
  const st = isRecord(state) ? state : {};
  const snap = isRecord(st.snap) ? st.snap : null;
  const id = st.id != null ? st.id : null;
  const hasT = !!snap && isFiniteNumber(snap.t);
  const t = hasT ? snap.t : UI.t;
  if (id !== UI.id || t < UI.t) resetRows();
  UI.id = id;
  if (hasT) UI.t = t;
  UI.lastState = st;
  parseFragment(st, f);
}
export function allowed(state) {
  return !!(state && state.id != null && state.me && !state.me.dead && typeof state.send === 'function');
}
export function summary(state) {
  if (!allowed(state)) return false;
  try {
    state.send({ f: ID, op: 'summary' });
    return true;
  } catch {
    return false;
  }
}
export function nameOf(state, id) {
  const snap = isRecord(state) && isRecord(state.snap) ? state.snap : null;
  const rows = snap && Array.isArray(snap.p) ? snap.p : null;
  if (rows) {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!isRecord(row) || row.id !== id) continue;
      const name = typeof row.n === 'string' ? row.n.trim() : '';
      if (name) return name;
      break;
    }
  }
  return 'Trainer ' + id;
}
export function myHistory(state) {
  const st = isRecord(state) ? state : null;
  if (!st || st.id == null) return [];
  const mine = [];
  for (let i = 0; i < UI.h.length; i++) {
    const row = UI.h[i];
    if (row && row.pid === st.id) mine.push(row);
  }
  const recent = mine.slice(-MAX_ROWS);
  const out = [];
  for (let i = 0; i < recent.length; i++) {
    const row = recent[i];
    const label = CODE_LABEL[row.code] || '';
    if (!label) continue;
    out.push({ pid: row.pid, code: row.code, label, other: row.other, extra: row.extra, name: nameOf(st, row.other) });
  }
  return out;
}
export function historyLine(row) {
  return row.code + ' ' + row.label + ' with ' + row.name + ' (' + row.extra + ')';
}
