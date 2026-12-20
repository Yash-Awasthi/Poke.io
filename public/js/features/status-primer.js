// Status primer client feature: first-seen ailment toasts and a dock panel listing primer entries.
import { COLORS } from '../tokens.js';
import { PRIMER, STATUS_IDS, THROTTLE_MS, SEEN_MAX, primerFor, primerText, statusIdsOf } from '../../../shared/features/status-primer.js';

export const ID = 'status-primer';
export const KEY = 'pk_status_primer_v1';
const RADIUS = 420;

const ui = { seen: new Set(), lastId: null, lastAt: null, count: 0 };
let loaded = false;
let rootEl = null;
let lastSig = '';

function hasDoc() {
  return typeof document !== 'undefined' && !!document && typeof document.createElement === 'function';
}

function loadSeen() {
  if (loaded) return;
  loaded = true;
  try {
    const ls = globalThis.localStorage;
    const raw = ls && typeof ls.getItem === 'function' ? ls.getItem(KEY) : null;
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return;
    for (const id of arr) {
      if (typeof id !== 'string' || !STATUS_IDS.includes(id) || ui.seen.has(id)) continue;
      ui.seen.add(id);
      dropOldest();
    }
  } catch {}
}

function saveSeen() {
  try {
    const ls = globalThis.localStorage;
    if (ls && typeof ls.setItem === 'function') ls.setItem(KEY, JSON.stringify([...ui.seen]));
  } catch {}
}

function clearStored() {
  try {
    const ls = globalThis.localStorage;
    if (ls && typeof ls.removeItem === 'function') ls.removeItem(KEY);
  } catch {}
}

function dropOldest() {
  while (ui.seen.size > SEEN_MAX) {
    const oldest = ui.seen.values().next().value;
    if (oldest === undefined) break;
    ui.seen.delete(oldest);
  }
}

function toastActive(state) {
  if (!ui.lastId || !primerFor(ui.lastId)) return false;
  if (ui.lastAt == null) return true;
  const now = state && Number.isFinite(state.now) ? state.now : null;
  if (now == null) return true;
  return now - ui.lastAt < THROTTLE_MS;
}

export function onSnapshot(state, f) {
  if (!state || state.menu || state.replay) return;
  const rows = state.snap && state.snap.p;
  if (!Array.isArray(rows)) return;
  loadSeen();
  const ids = statusIdsOf(rows, state.id, RADIUS, {
    x: state.me && Number.isFinite(state.me.x) ? state.me.x : 0,
    y: state.me && Number.isFinite(state.me.y) ? state.me.y : 0,
  });
  if (!ids.length) return;
  const now = Number.isFinite(state.now) ? state.now : null;
  for (const id of STATUS_IDS) {
    if (!ids.includes(id) || ui.seen.has(id)) continue;
    if (now != null && ui.lastAt != null && now - ui.lastAt < THROTTLE_MS) return;
    const line = primerText(id);
    if (!line) continue;
    ui.seen.add(id);
    dropOldest();
    saveSeen();
    ui.lastId = id;
    ui.lastAt = now;
    ui.count += 1;
    lastSig = '';
    const queue = state.presentationQueue;
    if (queue && typeof queue.toast === 'function') {
      try {
        queue.toast(line);
      } catch {}
    }
    return;
  }
}

function mk(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function append(parent, child) {
  if (parent && child && typeof parent.appendChild === 'function') parent.appendChild(child);
  return child;
}

function attr(el, name, value) {
  if (el && typeof el.setAttribute === 'function') el.setAttribute(name, String(value));
}

function badge(row) {
  const el = mk('span', 'sp-badge', row.n);
  const bg = COLORS[row.color] || COLORS.slate;
  if (el.style) {
    el.style.background = bg;
    el.style.color = COLORS.onDark;
    el.style.borderRadius = '4px';
    el.style.padding = '1px 5px';
    el.style.marginRight = '4px';
  }
  return el;
}

function ensureRoot() {
  if (!hasDoc()) return null;
  if (rootEl && rootEl.parentNode) return rootEl;
  const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
  const host = hud || document.body;
  if (!host || typeof host.appendChild !== 'function') return null;
  let el = typeof document.getElementById === 'function' ? document.getElementById('feat-' + ID) : null;
  if (!el) {
    el = document.createElement('div');
    if (!el) return null;
    el.id = 'feat-' + ID;
    attr(el, 'data-feat-overlay', '1');
    attr(el, 'role', 'region');
    attr(el, 'aria-label', 'Status Primer');
    host.appendChild(el);
  } else {
    attr(el, 'data-feat-overlay', '1');
  }
  rootEl = el;
  return el;
}

function clearNode(el) {
  try {
    if (typeof el.replaceChildren === 'function') {
      el.replaceChildren();
      return;
    }
  } catch {}
  try {
    while (el.firstChild && typeof el.removeChild === 'function') el.removeChild(el.firstChild);
  } catch {}
  if (!el.firstChild) el.textContent = '';
}

function resetPrimers(state) {
  ui.seen.clear();
  ui.lastId = null;
  ui.lastAt = null;
  ui.count = 0;
  loaded = true;
  lastSig = '';
  clearStored();
  panel(state);
}

function render(root, state, active) {
  clearNode(root);
  if (active && ui.lastId) {
    const row = primerFor(ui.lastId);
    if (row) {
      const toast = mk('div', 'sp-toast');
      attr(toast, 'data-feat-overlay', '1');
      attr(toast, 'role', 'status');
      attr(toast, 'aria-live', 'polite');
      append(toast, badge(row));
      append(toast, mk('span', 'sp-what', row.what + ' '));
      append(toast, mk('span', 'sp-clear', row.clear));
      append(root, toast);
    }
  }
  const body = mk('div', 'sp-body');
  append(body, mk('div', 'sp-title', 'Status Primer'));
  const list = mk('div', 'sp-list');
  const seenIds = STATUS_IDS.filter(id => ui.seen.has(id));
  if (!seenIds.length) {
    append(list, mk('div', 'sp-empty', 'No ailments seen yet.'));
  } else {
    for (const id of seenIds) {
      const row = PRIMER[id];
      if (!row) continue;
      const line = mk('div', 'sp-row');
      append(line, badge(row));
      append(line, mk('span', 'sp-what', row.what + ' '));
      append(line, mk('span', 'sp-clear', row.clear));
      append(list, line);
    }
  }
  append(body, list);
  const btn = mk('button', 'sp-reset', 'Reset primers');
  btn.type = 'button';
  const click = () => resetPrimers(state);
  btn.onclick = click;
  if (typeof btn.addEventListener === 'function') {
    try {
      btn.addEventListener('click', click);
    } catch {}
  }
  append(body, btn);
  append(root, body);
}

export function panel(state) {
  loadSeen();
  const root = ensureRoot();
  if (!root) return null;
  const active = toastActive(state);
  const seenList = STATUS_IDS.filter(id => ui.seen.has(id)).join(',');
  const sig = seenList + '|' + (ui.lastId || '') + '|' + (active ? '1' : '0');
  if (sig === lastSig && rootEl === root) return root;
  lastSig = sig;
  render(root, state, active);
  return root;
}

export default { id: ID, on: true, onSnapshot, panel };
