import { SCAN_CAP, THROTTLE_MS, MIN_SIDE, COARSE_QUERY, INTERACTIVE, HIT_ATTR } from './model.js';
import { state, now, getDoc, getWin, coarseNow, isDocument, release, clearMarked, pruneMarked, eligible, addHit, nearestGapOK, collectRoots } from './dom.js';

export function audit(root) {
  const d = getDoc();
  if (!coarseNow()) {
    clearMarked(d);
    return 0;
  }
  let roots;
  if (!root) roots = collectRoots(d);
  else if (isDocument(root, d)) roots = collectRoots(root);
  else roots = [root];
  const visited = new Set();
  let scanned = 0;
  for (const r of roots) {
    if (scanned >= SCAN_CAP) break;
    if (!r || typeof r.querySelectorAll !== 'function') continue;
    let nodes;
    try {
      nodes = r.querySelectorAll(INTERACTIVE);
    } catch (e) {
      continue;
    }
    for (const el of nodes) {
      if (scanned >= SCAN_CAP) break;
      if (!el || visited.has(el)) continue;
      visited.add(el);
      scanned++;
      if (!eligible(el)) continue;
      let rect;
      try {
        rect = el.getBoundingClientRect();
      } catch (e) {
        continue;
      }
      if (!rect || rect.width <= 0 || rect.height <= 0) continue;
      const own = !!(el.dataset && el.dataset[HIT_ATTR] === '1');
      if (rect.width >= MIN_SIDE && rect.height >= MIN_SIDE) {
        if (own) release(el);
        continue;
      }
      if (!nearestGapOK(el, rect)) {
        if (own) release(el);
        continue;
      }
      addHit(el);
    }
  }
  pruneMarked();
  return scanned;
}

export function runAuditNow() {
  try {
    if (!coarseNow()) {
      clearMarked(getDoc());
      return;
    }
    state.lastAudit = now();
    audit();
  } catch (e) {}
}

// Coalesce mutation/resize bursts and throttle real passes to THROTTLE_MS.
export function queueAudit() {
  if (state.auditRaf || state.auditTimer) return;
  if (!getDoc()) return;
  const run = () => {
    state.auditRaf = false;
    state.auditTimer = 0;
    try {
      if (!coarseNow()) {
        clearMarked(getDoc());
        return;
      }
      const wait = THROTTLE_MS - (now() - state.lastAudit);
      if (wait > 0) {
        state.auditTimer = setTimeout(run, wait);
        return;
      }
      runAuditNow();
    } catch (e) {}
  };
  try {
    const win = getWin();
    if (win && typeof win.requestAnimationFrame === 'function') {
      state.auditRaf = true;
      win.requestAnimationFrame(run);
    } else {
      state.auditTimer = setTimeout(run, Math.max(0, THROTTLE_MS - (now() - state.lastAudit)));
    }
  } catch (e) {
    state.auditRaf = false;
    state.auditTimer = 0;
  }
}

export function onViewport() {
  try {
    if (coarseNow()) queueAudit();
    else clearMarked(getDoc());
  } catch (e) {}
}

export function bindWindow() {
  if (state.winBound) return;
  const win = getWin();
  if (!win || typeof win.addEventListener !== 'function') return;
  try {
    win.addEventListener('resize', onViewport, { passive: true });
    win.addEventListener('orientationchange', onViewport, { passive: true });
    state.winBound = true;
  } catch (e) {
    try {
      win.addEventListener('resize', onViewport, false);
      win.addEventListener('orientationchange', onViewport, false);
      state.winBound = true;
    } catch (e2) {}
  }
}

export function onMediaChange() {
  try {
    if (coarseNow()) queueAudit();
    else clearMarked(getDoc());
  } catch (e) {}
}

export function bindMedia() {
  if (state.mediaBound) return;
  const win = getWin();
  if (!win || typeof win.matchMedia !== 'function') return;
  let mq = null;
  try {
    mq = win.matchMedia(COARSE_QUERY);
  } catch (e) {
    return;
  }
  if (!mq) return;
  try {
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMediaChange);
    else if (typeof mq.addListener === 'function') mq.addListener(onMediaChange);
    else return;
    state.mediaBound = true;
  } catch (e) {}
}

export function onMutation() {
  try {
    if (coarseNow()) queueAudit();
    else if (state.marked.size) clearMarked(getDoc());
  } catch (e) {}
}

export function bindObserver() {
  if (state.bodyObserved) return;
  const doc = getDoc();
  if (!doc || !doc.body) return;
  let MO = null;
  try {
    if (typeof MutationObserver === 'function') MO = MutationObserver;
    else if (typeof window !== 'undefined' && typeof window.MutationObserver === 'function') MO = window.MutationObserver;
  } catch (e) {
    MO = null;
  }
  if (!MO) return;
  try {
    state.observer = new MO(onMutation);
    state.observer.observe(doc.body, { childList: true, subtree: true });
    state.bodyObserved = true;
  } catch (e) {
    state.observer = null;
  }
}

// Idempotent DOM setup; safe to call at top level before the game loop starts.
