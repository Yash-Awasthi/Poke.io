import { CHECK, CHECK_MS, GAP_MS, HINTS, HINT_BY_ID, QUEUE_MAX, SHOW_MS } from './data.js';
import { CSS, UI, byId, hasDocument, loadSeen, markSeen, mineRowOf, rowsOf } from './state.js';

export function injectStyle() {
  if (UI.styled || !hasDocument()) return;
  const existing = byId('feat-hints-css');
  if (existing) {
    UI.styled = true;
    return;
  }
  if (typeof document.createElement !== 'function') return;
  const head = document.head || document.documentElement;
  if (!head || typeof head.appendChild !== 'function') return;
  const style = document.createElement('style');
  if (!style) return;
  style.id = 'feat-hints-css';
  style.textContent = CSS;
  head.appendChild(style);
  UI.styled = true;
}

export function ensureEl() {
  if (!hasDocument()) return null;
  if (UI.el && UI.el.parentNode) return UI.el;
  let el = byId('feat-context-hint');
  if (!el) {
    if (typeof document.createElement !== 'function') return null;
    el = document.createElement('div');
    if (!el) return null;
    el.id = 'feat-context-hint';
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      el.setAttribute('data-hint-id', '');
    }
    el.hidden = true;
    const host = byId('hud') || document.body || document.documentElement;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(el);
  }
  UI.el = el;
  return el;
}

export function initHints() {
  if (!hasDocument()) return;
  injectStyle();
  loadSeen();
  if (byId('hud') || document.body) ensureEl();
}

export function hideHint(now) {
  UI.current = null;
  UI.shownAt = 0;
  UI.nextAt = (Number.isFinite(now) ? now : 0) + GAP_MS;
  const el = UI.el || ensureEl();
  if (el) el.hidden = true;
}

export function showHint(id, state, now) {
  const hint = HINT_BY_ID[id];
  if (!hint) return false;
  UI.pending.delete(id);
  markSeen(id);
  const el = ensureEl();
  if (el) {
    el.textContent = hint.text;
    if (typeof el.setAttribute === 'function') el.setAttribute('data-hint-id', hint.id);
    el.hidden = false;
  }
  UI.current = id;
  UI.shownAt = now;
  return true;
}

export function enqueueHint(id) {
  if (!HINT_BY_ID[id] || UI.seen.has(id) || UI.pending.has(id)) return false;
  if (UI.current === id) return false;
  while (UI.queue.length >= QUEUE_MAX) {
    const dropped = UI.queue.shift();
    if (dropped) UI.pending.delete(dropped);
  }
  UI.queue.push(id);
  UI.pending.add(id);
  return true;
}

export function checkCondition(id, state, mineRow, rows) {
  const fn = CHECK[id];
  if (typeof fn !== 'function') return false;
  try {
    return !!fn(state, mineRow, rows);
  } catch (e) {
    return false;
  }
}

export function evaluateTriggers(state, mineRow, rows) {
  for (const hint of HINTS) {
    if (UI.seen.has(hint.id) || UI.pending.has(hint.id)) continue;
    if (UI.current === hint.id) continue;
    if (checkCondition(hint.id, state, mineRow, rows)) {
      enqueueHint(hint.id);
      break;
    }
  }
}

export function pumpQueue(state, now) {
  if (UI.current || now < UI.nextAt) return;
  while (UI.queue.length) {
    const id = UI.queue.shift();
    if (id) UI.pending.delete(id);
    if (!id || !HINT_BY_ID[id] || UI.seen.has(id)) continue;
    showHint(id, state, now);
    break;
  }
}

export function panel(state) {
  if (!hasDocument()) return;
  initHints();
  if (!state || !state.me || !state.snap || state.id == null) return;
  const now = Number.isFinite(state.now) ? state.now : 0;
  const menu = byId('menu');
  if (menu && !menu.hidden) return;
  const onboarding = byId('feat-onboarding');
  if (onboarding && !onboarding.hidden) {
    if (UI.current) hideHint(now);
    return;
  }
  if (UI.current && now - UI.shownAt >= SHOW_MS) hideHint(now);
  const rows = rowsOf(state);
  const mineRow = mineRowOf(state, rows);
  if (mineRow && mineRow.d === 1) {
    pumpQueue(state, now);
    return;
  }
  if (now - UI.lastCheck >= CHECK_MS) {
    UI.lastCheck = now;
    evaluateTriggers(state, mineRow, rows);
  }
  pumpQueue(state, now);
}
