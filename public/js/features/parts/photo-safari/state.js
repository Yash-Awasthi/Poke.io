// Field Safari client state: fragment cache, view helpers and snapshot parsing.

export const FRAG = 'photo-safari';
export const TIME = 60;
export const SHOTS = 3;
export const FLASH_MS = 1500;
export const MAX_BOARD = 8;
export const RING_R = 34;
export const TITLE = 'Field Safari - F2 start/snap, Shift+F2 cancel';
export const RULES = '3 shots in 60 s; nearest wild (320 px) or site (240 px); repeats score 1';

// Local view cache; wiped on world change (snap.t goes backwards) or local id change.
export const UI = {
  t: -1,
  id: null,
  a: {},
  b: [],
  my: null,
  last: '',
  lastPts: 0,
  lastAt: -99,
  flashAt: -1e9,
  html: '',
  el: null,
  lastKey: '',
};

export function isFn(v) {
  return typeof v === 'function';
}

export function isNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function resetCache(id, t) {
  UI.t = isNum(t) ? t : -1;
  UI.id = id;
  UI.a = {};
  UI.b = [];
  UI.my = null;
  UI.last = '';
  UI.lastPts = 0;
  UI.lastAt = -99;
  UI.flashAt = -1e9;
  UI.lastKey = '';
}

function syncFrame(state) {
  if (!state) return;
  const t = isNum(state.snap?.t) ? state.snap.t : null;
  const id = state.id ?? null;
  const worldReset = t !== null && UI.t >= 0 && t < UI.t;
  const idChange = id !== UI.id;
  if (worldReset || idChange) {
    resetCache(id, t);
    return;
  }
  UI.id = id;
  if (t !== null) UI.t = t;
}

// Coerce one fragment array cell to a primitive value.
function prim(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string') return v.length > 24 ? v.slice(0, 24) : v;
  if (typeof v === 'boolean') return v;
  return null;
}

function copyA(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(raw)) {
    const row = raw[key];
    if (!Array.isArray(row)) continue;
    const arr = row.slice(0, 13).map(prim);
    while (arr.length < 13) arr.push(null);
    out[key] = arr;
  }
  return out;
}

function copyB(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const row of raw) {
    if (!Array.isArray(row)) continue;
    const arr = row.slice(0, 3).map(prim);
    while (arr.length < 3) arr.push(null);
    out.push(arr);
    if (out.length >= MAX_BOARD) break;
  }
  return out;
}

export function rowOf(state, id) {
  const rows = state?.snap?.p;
  if (!Array.isArray(rows)) return null;
  return rows.find(r => r && r.id === id) || null;
}

export function nameOf(state, id) {
  const row = rowOf(state, id);
  if (row && typeof row.n === 'string' && row.n) return row.n;
  return 'Trainer ' + id;
}

export function myActive() {
  const my = UI.my;
  if (!Array.isArray(my)) return false;
  return isNum(my[0]) && my[0] >= 0 && isNum(my[1]) && isNum(my[2]) && my[1] < my[2] + 0.01;
}

export function shotsOf() {
  const n = UI.my && isNum(UI.my[3]) ? Math.floor(UI.my[3]) : 0;
  return Math.max(0, Math.min(SHOTS, n));
}

export function ptsOf() {
  return UI.my && isNum(UI.my[4]) ? UI.my[4] : 0;
}

export function rivalOf() {
  return UI.my && isNum(UI.my[5]) ? UI.my[5] : 0;
}

export function secondsLeft() {
  if (!UI.my) return 0;
  const lim = isNum(UI.my[2]) ? UI.my[2] : TIME;
  const t = isNum(UI.my[1]) ? UI.my[1] : 0;
  return Math.max(0, Math.ceil(lim - t));
}

export function onSnapshot(state, f) {
  if (!state) return;
  syncFrame(state);
  const frag = f && typeof f === 'object' ? f[FRAG] : null;
  UI.a = copyA(frag?.a);
  UI.b = copyB(frag?.b);
  UI.my = state.id != null && UI.a[state.id] ? UI.a[state.id] : null;
  if (UI.my) {
    const lastAt = UI.my[8];
    const lastPts = UI.my[7];
    if (lastAt !== UI.lastAt || lastPts !== UI.lastPts) {
      UI.lastAt = lastAt;
      UI.last = typeof UI.my[6] === 'string' ? UI.my[6] : '';
      UI.lastPts = isNum(lastPts) ? lastPts : 0;
      UI.flashAt = isNum(state.now) ? state.now : 0;
    }
  }
}
