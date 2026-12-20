import { STYLE_ID, HIT_CLASS, HIT_ATTR, COARSE_QUERY, TOUCH_WIDTH, MIN_GAP, ROOTS, STYLE_TEXT } from './model.js';

export const state = {
  styleReady: false,
  winBound: false,
  mediaBound: false,
  bodyObserved: false,
  observer: null,
  auditRaf: false,
  auditTimer: 0,
  lastAudit: -1e9,
  marked: new Set(),
};

export function now() {
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
  } catch (e) {}
  return Date.now();
}

export function getDoc() {
  try {
    return typeof document !== 'undefined' ? document : null;
  } catch (e) {
    return null;
  }
}

export function getWin() {
  try {
    return typeof window !== 'undefined' ? window : null;
  } catch (e) {
    return null;
  }
}

// Coarse pointer detection; touch + narrow viewport is the guarded fallback.
export function coarseNow() {
  const win = getWin();
  if (!win) return false;
  try {
    if (typeof win.matchMedia === 'function') {
      const mq = win.matchMedia(COARSE_QUERY);
      if (mq && typeof mq.matches === 'boolean') return mq.matches;
    }
  } catch (e) {}
  try {
    if ('ontouchstart' in win && (win.innerWidth || 0) <= TOUCH_WIDTH) return true;
  } catch (e) {}
  return false;
}

export function injectStyle(doc) {
  if (!doc || !doc.head) return null;
  try {
    const existing = doc.getElementById ? doc.getElementById(STYLE_ID) : null;
    if (existing) {
      state.styleReady = true;
      return existing;
    }
  } catch (e) {}
  try {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_TEXT;
    doc.head.appendChild(style);
    state.styleReady = true;
    return style;
  } catch (e) {
    return null;
  }
}

export function isDocument(node, doc) {
  if (!node) return false;
  if (doc && node === doc) return true;
  try {
    if (node.nodeType === 9) return true;
    if (node.body && node.head && typeof node.querySelectorAll === 'function') return true;
  } catch (e) {}
  return false;
}

// Remove our slop class only when the data attribute shows we added it.
export function release(el) {
  try {
    if (el.dataset && el.dataset[HIT_ATTR] === '1') {
      if (el.classList) el.classList.remove(HIT_CLASS);
      delete el.dataset[HIT_ATTR];
    }
  } catch (e) {}
  state.marked.delete(el);
}

export function clearMarked(doc) {
  try {
    for (const el of Array.from(state.marked)) release(el);
    state.marked.clear();
  } catch (e) {
    state.marked.clear();
  }
  if (!doc || !doc.querySelectorAll) return;
  try {
    for (const el of doc.querySelectorAll('.' + HIT_CLASS + '[data-feat-hit="1"]')) {
      try {
        if (el.classList) el.classList.remove(HIT_CLASS);
        if (el.dataset) delete el.dataset[HIT_ATTR];
      } catch (e) {}
    }
  } catch (e) {}
}

export function pruneMarked() {
  for (const el of Array.from(state.marked)) {
    try {
      if (el.isConnected === false) state.marked.delete(el);
    } catch (e) {
      state.marked.delete(el);
    }
  }
}

export function nodeVisible(el) {
  if (!el) return false;
  try {
    if (el.hidden || (el.closest && el.closest('[hidden]'))) return false;
    if (typeof el.getClientRects === 'function') {
      const rects = el.getClientRects();
      if (rects && rects.length === 0) return false;
    }
  } catch (e) {
    return false;
  }
  return true;
}

export function bodyVisible(body) {
  if (!body) return false;
  try {
    if (body.hidden || (body.closest && body.closest('[hidden]'))) return false;
  } catch (e) {
    return false;
  }
  return true;
}

export function addHit(el) {
  try {
    if (el.classList) el.classList.add(HIT_CLASS);
    if (el.dataset) el.dataset[HIT_ATTR] = '1';
    state.marked.add(el);
  } catch (e) {}
}

// Slop may only expand into a gap of at least MIN_GAP; skip densely packed rows.
export function nearestGapOK(el, rect) {
  try {
    const parent = el.parentElement;
    if (!parent) return true;
    const kids = parent.children;
    if (!kids || kids.length <= 1) return true;
    let best = Infinity;
    let seen = 0;
    for (let i = 0; i < kids.length && seen < 16; i++) {
      const sib = kids[i];
      if (sib === el || typeof sib.getBoundingClientRect !== 'function') continue;
      if (!nodeVisible(sib)) continue;
      const sr = sib.getBoundingClientRect();
      if (!sr || sr.width <= 0 || sr.height <= 0) continue;
      seen++;
      const dx = Math.max(sr.left - rect.right, rect.left - sr.right, 0);
      const dy = Math.max(sr.top - rect.bottom, rect.top - sr.bottom, 0);
      const gap = dx > 0 || dy > 0 ? Math.max(dx, dy) : 0;
      if (gap < best) best = gap;
      if (best < MIN_GAP) return false;
    }
    return true;
  } catch (e) {
    return false;
  }
}

export function eligible(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  try {
    if (el.disabled === true) return false;
    if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return false;
    if (el.id === 'game') return false;
    const tag = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (tag === 'CANVAS') return false;
    if (!nodeVisible(el)) return false;
  } catch (e) {
    return false;
  }
  return true;
}

export function collectRoots(doc) {
  const roots = [];
  const seen = new Set();
  const push = el => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    roots.push(el);
  };
  if (!doc) return roots;
  try {
    for (const sel of ROOTS) {
      for (const node of doc.querySelectorAll(sel)) {
        if (node && nodeVisible(node)) push(node);
      }
    }
  } catch (e) {}
  try {
    if (doc.body && bodyVisible(doc.body)) push(doc.body);
  } catch (e) {}
  return roots;
}

// Public audit pass: adds/removes the slop class on controls that stay small.
