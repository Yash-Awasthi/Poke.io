import { ST, REFRESH_MS, getDocument, getWindow, clockMs, toDim, copyInsets, ensureStyle, ensureProbe, measureInsets, applyInsets } from './state.js';
import { ensureHint, updateHint } from './rotate-hint.js';

function viewportKey(win, insets) {
  const w = toDim(win && win.innerWidth);
  const h = toDim(win && win.innerHeight);
  return insets.top + ',' + insets.right + ',' + insets.bottom + ',' + insets.left + ',' + w + ',' + h;
}

function onViewportChange() {
  try {
    refresh(true);
  } catch {
    // never let a resize handler break the page
  }
}

function bindWindow(win) {
  if (!win || ST.boundWin === win) return;
  if (typeof win.addEventListener !== 'function') return;
  try {
    win.addEventListener('resize', onViewportChange);
    win.addEventListener('orientationchange', onViewportChange);
    ST.boundWin = win;
  } catch {
    return;
  }
  try {
    if (typeof win.matchMedia === 'function') {
      const mq = win.matchMedia('(pointer: coarse)');
      if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', onViewportChange);
    }
  } catch {
    // optional coarse-pointer change subscription
  }
}

function refresh(force) {
  const doc = getDocument();
  if (!doc) return ST.currentInsets;
  const win = getWindow() || doc.defaultView || null;
  const now = clockMs();
  if (!force && now - ST.lastRefresh < REFRESH_MS) return ST.currentInsets;
  ST.lastRefresh = now;
  ensureStyle(doc);
  const insets = measureInsets(doc, win);
  const key = viewportKey(win, insets);
  if (force || key !== ST.lastKey) {
    ST.lastKey = key;
    ST.currentInsets = copyInsets(insets);
    applyInsets(doc, ST.currentInsets);
  }
  updateHint(doc, win);
  if (win) bindWindow(win);
  return ST.currentInsets;
}

export function initSafeArea() {
  const doc = getDocument();
  if (!doc) return false;
  const win = getWindow() || doc.defaultView || null;
  const style = ensureStyle(doc);
  const probe = ensureProbe(doc);
  const hint = ensureHint(doc);
  if (win) bindWindow(win);
  const ready = !!(style && probe);
  if (!ready) return false;
  if (hint) updateHint(doc, win);
  const force = !ST.initialized;
  if (ready) ST.initialized = true;
  refresh(force);
  return true;
}

export function onSnapshot(state, f) {
  ST.latestState = state || null;
  // f is kept by reference for callers that inspect it; no DOM work is required per frame.
  void f;
}

export function panel(state) {
  try {
    ST.latestState = state || null;
    initSafeArea();
    refresh(false);
  } catch {
    // contract: panel never throws
  }
  return undefined;
}
