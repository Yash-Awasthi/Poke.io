import { HINTS, HINT_IDS, STORE_KEY, setNearRow } from './data.js';

export const UI = {
  seen: new Set(),
  pending: new Set(),
  queue: [],
  current: null,
  shownAt: 0,
  nextAt: 0,
  lastCheck: 0,
  el: null,
  timer: 0,
  loaded: false,
  styled: false,
};

export const CSS = [
  '#feat-context-hint { position: fixed; left: 50%; top: calc(18% + env(safe-area-inset-top, 0px)); transform: translateX(-50%); max-width: min(420px, 92vw); padding: 8px 12px; background: var(--pk-toast-bg); color: var(--pk-paper); border: var(--pk-bw-2) solid var(--pk-trim); border-radius: var(--pk-r-md); font-size: 8px; line-height: 1.5; pointer-events: none; z-index: 900; text-align: center; }',
  '#feat-context-hint[hidden] { display: none; }',
  '@media (prefers-reduced-motion: reduce) { #feat-context-hint { transition: none; animation: none; } }',
].join('\n');

export function hasDocument() {
  return typeof document !== 'undefined' && !!document;
}

export function byId(id) {
  if (!hasDocument()) return null;
  try {
    return typeof document.getElementById === 'function' ? document.getElementById(id) : null;
  } catch (e) {
    return null;
  }
}

export function rowsOf(state) {
  const rows = state && state.snap ? state.snap.p : null;
  return Array.isArray(rows) ? rows : [];
}

export function mineRowOf(state, rows) {
  if (!state || state.id == null) return null;
  for (const row of rows) {
    if (row && row.id === state.id) return row;
  }
  return null;
}

export function isNear(rows, mineRow, match, radius) {
  if (!mineRow || !Number.isFinite(mineRow.x) || !Number.isFinite(mineRow.y)) return false;
  for (const q of rows) {
    if (!q || typeof q !== 'object') continue;
    if (!match(q)) continue;
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
    if (Math.hypot(q.x - mineRow.x, q.y - mineRow.y) <= radius) return true;
  }
  return false;
}

export function nearRow(rows, mineRow, match, radius) {
  return isNear(rows, mineRow, match, radius);
}

export function storageGet() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return null;
    return localStorage.getItem(STORE_KEY);
  } catch (e) {
    return null;
  }
}

export function storageSet(value) {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return false;
    localStorage.setItem(STORE_KEY, value);
    return true;
  } catch (e) {
    return false;
  }
}

export function parseStored(raw) {
  if (typeof raw !== 'string' || !raw) return [];
  let data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return [];
  }
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    if (Array.isArray(data.seen)) return data.seen;
    if (Array.isArray(data.ids)) return data.ids;
    const out = [];
    for (const key of Object.keys(data)) if (data[key]) out.push(key);
    return out;
  }
  return [];
}

export function saveSeen() {
  const list = [];
  for (const hint of HINTS) if (UI.seen.has(hint.id)) list.push(hint.id);
  storageSet(JSON.stringify(list));
}

export function loadSeen() {
  if (UI.loaded) return;
  UI.loaded = true;
  let pruned = false;
  for (const item of parseStored(storageGet())) {
    if (typeof item !== 'string' || !HINT_IDS.has(item)) {
      pruned = true;
      continue;
    }
    UI.seen.add(item);
  }
  if (pruned) saveSeen();
}

export function markSeen(id) {
  if (UI.seen.has(id)) return;
  UI.seen.add(id);
  saveSeen();
}

setNearRow(nearRow);
