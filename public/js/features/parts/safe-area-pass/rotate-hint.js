import { ST, DISMISS_KEY, DISMISS_ID, HINT_ID, HINT_TEXT, DISMISS_TEXT, DISMISS_LABEL, NARROW_MAX, toDim } from './state.js';

export function loadDismissed() {
  if (ST.dismissedMemory) return true;
  try {
    const store = globalThis.sessionStorage;
    if (store && typeof store.getItem === 'function' && store.getItem(DISMISS_KEY) === '1') {
      ST.dismissedMemory = true;
      return true;
    }
  } catch {
    // sessionStorage may be blocked (private mode); module flag still works
  }
  return ST.dismissedMemory;
}

export function rememberDismissed() {
  ST.dismissedMemory = true;
  try {
    const store = globalThis.sessionStorage;
    if (store && typeof store.setItem === 'function') store.setItem(DISMISS_KEY, '1');
  } catch {
    // ignore storage failures; in-session flag remains set
  }
}

export function hasCoarsePointer(win) {
  try {
    if (win && typeof win.matchMedia === 'function') {
      const mq = win.matchMedia('(pointer: coarse)');
      return !!(mq && mq.matches);
    }
  } catch {
    // fall through to width heuristic
  }
  const w = toDim(win && win.innerWidth);
  return w > 0 && w <= NARROW_MAX;
}

export function shouldShowHint(win) {
  if (loadDismissed()) return false;
  if (!win) return false;
  const w = toDim(win.innerWidth);
  const h = toDim(win.innerHeight);
  if (w <= 0 || h <= 0) return false;
  if (h <= w) return false;
  if (w > NARROW_MAX) return false;
  return hasCoarsePointer(win);
}

export function findDismissButton(doc, hint) {
  let btn = null;
  try {
    if (hint && typeof hint.querySelector === 'function') btn = hint.querySelector('#' + DISMISS_ID);
  } catch {
    btn = null;
  }
  if (!btn) {
    try {
      if (doc && typeof doc.getElementById === 'function') btn = doc.getElementById(DISMISS_ID);
    } catch {
      btn = null;
    }
  }
  return btn;
}

export function hideHint(doc) {
  try {
    const root = doc && typeof doc.getElementById === 'function' ? doc.getElementById(HINT_ID) : null;
    if (root) root.hidden = true;
  } catch {
    // ignore
  }
}

export function bindDismiss(doc, hint) {
  const btn = findDismissButton(doc, hint);
  if (!btn || ST.boundHints.has(btn)) return;
  try {
    if (typeof btn.addEventListener !== 'function') return;
    btn.addEventListener('click', () => {
      rememberDismissed();
      hideHint(doc);
    });
    ST.boundHints.add(btn);
  } catch {
    // ignore listener failures on exotic DOM shims
  }
}

export function ensureHint(doc) {
  if (!doc || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return null;
  let hint = null;
  try {
    hint = doc.getElementById(HINT_ID);
  } catch {
    hint = null;
  }
  if (hint) {
    bindDismiss(doc, hint);
    return hint;
  }
  try {
    const host = doc.body || doc.documentElement;
    if (!host || typeof host.appendChild !== 'function') return null;
    hint = doc.createElement('div');
    hint.id = HINT_ID;
    if (typeof hint.setAttribute === 'function') {
      hint.setAttribute('role', 'status');
      hint.setAttribute('aria-live', 'polite');
    }
    hint.hidden = true;
    const text = doc.createElement('span');
    text.textContent = HINT_TEXT;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.id = DISMISS_ID;
    btn.className = 'btn small';
    if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-label', DISMISS_LABEL);
    btn.textContent = DISMISS_TEXT;
    hint.appendChild(text);
    hint.appendChild(btn);
    host.appendChild(hint);
    bindDismiss(doc, hint);
    return hint;
  } catch {
    return null;
  }
}

export function updateHint(doc, win) {
  const hint = ensureHint(doc);
  if (!hint) return;
  const show = shouldShowHint(win);
  try {
    if (hint.hidden === show) hint.hidden = !show;
  } catch {
    // ignore read-only fake nodes
  }
}
