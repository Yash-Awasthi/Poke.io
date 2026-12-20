import { RUN_LIMIT, label, parseRuns, score } from '../../../runs.js';
import {
  SECTION_ID,
  LIST_ID,
  EMPTY_ID,
  EMPTY_TEXT,
  MODE_NAMES,
  PANEL_MS,
  queryOne,
  setHidden,
  injectCss,
  buildSection,
  enhanceJoin,
  isBooted,
  markBooted,
  getLastKey,
  setLastKey,
  getLastPanelAt,
  setLastPanelAt,
  claimObserver,
  claimStorage,
  getRowSlot,
  setRowSlot,
} from './dom.js';

export function bindObservers(doc) {
  const menu = doc.getElementById('menu');
  if (menu && typeof MutationObserver !== 'undefined' && claimObserver()) {
    try {
      const obs = new MutationObserver(() => {
        try {
          const hidden = typeof menu.hasAttribute === 'function' ? menu.hasAttribute('hidden') : menu.hidden;
          if (!hidden) refreshRecords();
        } catch {}
      });
      obs.observe(menu, { attributes: true, attributeFilter: ['hidden'] });
    } catch {}
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && claimStorage()) {
    window.addEventListener('storage', ev => {
      try {
        if (!ev || ev.key === 'runs' || ev.key === null || ev.key === undefined) refreshRecords();
      } catch {}
    });
  }
}

function initRecords() {
  const doc = typeof document === 'undefined' ? null : document;
  if (!doc) return;
  try {
    if (doc.getElementById(SECTION_ID)) {
      refreshRecords();
      return;
    }
    if (isBooted()) return;
    const stack = queryOne(doc, '#menu .box.stack');
    if (!stack) return;
    markBooted();
    injectCss(doc);
    buildSection(doc, stack);
    enhanceJoin(doc);
    bindObservers(doc);
    refreshRecords();
  } catch {}
}

export function readRuns() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return { ok: false, raw: null };
    return { ok: true, raw: localStorage.getItem('runs') };
  } catch {
    return { ok: false, raw: null };
  }
}

export function modeName(mode) {
  const id = typeof mode === 'string' && mode.trim() ? mode.trim().toLowerCase() : 'ffa';
  if (Object.prototype.hasOwnProperty.call(MODE_NAMES, id)) return MODE_NAMES[id];
  return id.toUpperCase();
}

export function rowSlot(doc, index) {
  let slot = getRowSlot(index);
  if (slot) return slot;
  const li = doc.createElement('li');
  const ord = doc.createElement('span');
  ord.className = 'feat-best-ord';
  const line = doc.createElement('span');
  line.className = 'feat-best-line';
  const mode = doc.createElement('span');
  mode.className = 'feat-best-mode';
  li.appendChild(ord);
  li.appendChild(line);
  li.appendChild(mode);
  slot = { li, ord, line, mode };
  setRowSlot(index, slot);
  return slot;
}

export function fillRow(slot, run, index) {
  const top = index === 0;
  slot.li.className = top ? 'feat-best-row feat-best-top' : 'feat-best-row';
  slot.ord.textContent = top ? '#1 BEST' : `#${index + 1}`;
  slot.line.textContent = label(run, run.secs || 0);
  slot.mode.textContent = modeName(run && run.mode);
}

export function refreshRecords() {
  const doc = typeof document === 'undefined' ? null : document;
  if (!doc) return;
  try {
    const list = doc.getElementById(LIST_ID);
    const empty = doc.getElementById(EMPTY_ID);
    if (!list || !empty) return;
    const stored = readRuns();
    const key = stored.ok ? (stored.raw == null ? '' : String(stored.raw)) : '\u0000unreadable';
    if (key === getLastKey()) return;
    setLastKey(key);

    const rows = stored.ok
      ? parseRuns(stored.raw)
          .slice(0, RUN_LIMIT)
          .sort((a, b) => score(b) - score(a))
      : [];
    while (list.firstChild) list.removeChild(list.firstChild);

    if (!rows.length) {
      empty.textContent = EMPTY_TEXT;
      setHidden(empty, false);
      return;
    }

    empty.textContent = '';
    setHidden(empty, true);
    const count = Math.min(rows.length, RUN_LIMIT);
    for (let i = 0; i < count; i++) {
      const slot = rowSlot(doc, i);
      fillRow(slot, rows[i], i);
      if (slot.li.parentNode) slot.li.parentNode.removeChild(slot.li);
      list.appendChild(slot.li);
    }
  } catch {}
}

export function panel(state) {
  try {
    if (typeof document === 'undefined') return;
    const doc = document;
    if (!doc.getElementById('menu')) return;
    const now = Date.now();
    const prev = getLastPanelAt();
    if (prev && now - prev < PANEL_MS) return;
    setLastPanelAt(now);
    initRecords();
    refreshRecords();
  } catch {}
}

if (typeof document !== 'undefined') initRecords();
