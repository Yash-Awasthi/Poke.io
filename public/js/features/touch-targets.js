// Touch target floor (U4): coarse-pointer controls get a 44px minimum tap area,
// and small controls that cannot grow receive an invisible 44px hit slop.

const STYLE_ID = 'feat-touch-css';
const HIT_CLASS = 'feat-hit44';
const HIT_ATTR = 'featHit';
const SCAN_CAP = 180;
const THROTTLE_MS = 400;
const MIN_SIDE = 43.5;
const MIN_GAP = 2;
const COARSE_QUERY = '(pointer: coarse)';
const TOUCH_WIDTH = 900;

const INTERACTIVE = [
  'button, .btn, .btn.small, .move, .up, #dodgeBtn, #catchBtn, #touchBar .btn, #tools button',
  'input:not([type="hidden"]), select, label.chk, #joinLink, a[href], [role="button"], [role="tab"]',
].join(', ');

const ROOTS = [
  '#menu', '#hud', '[role="dialog"]:not([hidden])', '#feat-start-hub', '#feat-best-runs',
  '#feat-keymap', '#feat-cvd-legend', '#feat-onboarding', '#feat-context-hint',
];

const STYLE_TEXT = [
  '@media (pointer: coarse), (max-width: 900px) {',
  '  :is(button, .btn, .btn.small, .move, .up, #dodgeBtn, #catchBtn, #touchBar .btn, #tools button, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), select, label.chk, #joinLink, a[href], [role="button"], [role="tab"]) { min-height: 44px !important; }',
  '  #touchBar .btn, #tools button, .btn.small, #joinCopyBtn, #swapBtn, [role="button"] { min-width: 44px !important; }',
  '  label.chk { display: inline-flex; align-items: center; gap: 8px; padding-block: 4px; }',
  '  input[type="checkbox"], input[type="radio"] { min-width: 24px; min-height: 24px; width: 24px; height: 24px; }',
  '  #tools { max-width: calc(100vw - 16px); flex-wrap: wrap; justify-content: center; }',
  '}',
  '.feat-hit44 { position: relative !important; }',
  ".feat-hit44::after { content: ''; position: absolute; left: 50%; top: 50%; width: max(100%, 44px); height: max(100%, 44px); transform: translate(-50%, -50%); }",
].join('\n');

// Module state: listeners and observers install once; audit work is coalesced.
let styleReady = false;
let winBound = false;
let mediaBound = false;
let bodyObserved = false;
let observer = null;
let auditRaf = false;
let auditTimer = 0;
let lastAudit = -1e9;
const marked = new Set();

function now() {
  try {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
  } catch (e) {}
  return Date.now();
}

function getDoc() {
  try { return typeof document !== 'undefined' ? document : null; } catch (e) { return null; }
}

function getWin() {
  try { return typeof window !== 'undefined' ? window : null; } catch (e) { return null; }
}

// Coarse pointer detection; touch + narrow viewport is the guarded fallback.
function coarseNow() {
  const win = getWin();
  if (!win) return false;
  try {
    if (typeof win.matchMedia === 'function') {
      const mq = win.matchMedia(COARSE_QUERY);
      if (mq && typeof mq.matches === 'boolean') return mq.matches;
    }
  } catch (e) {}
  try { if ('ontouchstart' in win && (win.innerWidth || 0) <= TOUCH_WIDTH) return true; } catch (e) {}
  return false;
}

function injectStyle(doc) {
  if (!doc || !doc.head) return null;
  try {
    const existing = doc.getElementById ? doc.getElementById(STYLE_ID) : null;
    if (existing) { styleReady = true; return existing; }
  } catch (e) {}
  try {
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE_TEXT;
    doc.head.appendChild(style);
    styleReady = true;
    return style;
  } catch (e) { return null; }
}

function isDocument(node, doc) {
  if (!node) return false;
  if (doc && node === doc) return true;
  try {
    if (node.nodeType === 9) return true;
    if (node.body && node.head && typeof node.querySelectorAll === 'function') return true;
  } catch (e) {}
  return false;
}

// Remove our slop class only when the data attribute shows we added it.
function release(el) {
  try {
    if (el.dataset && el.dataset[HIT_ATTR] === '1') {
      if (el.classList) el.classList.remove(HIT_CLASS);
      delete el.dataset[HIT_ATTR];
    }
  } catch (e) {}
  marked.delete(el);
}

function clearMarked(doc) {
  try {
    for (const el of Array.from(marked)) release(el);
    marked.clear();
  } catch (e) { marked.clear(); }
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

function pruneMarked() {
  for (const el of Array.from(marked)) {
    try { if (el.isConnected === false) marked.delete(el); } catch (e) { marked.delete(el); }
  }
}

function nodeVisible(el) {
  if (!el) return false;
  try {
    if (el.hidden || (el.closest && el.closest('[hidden]'))) return false;
    if (typeof el.getClientRects === 'function') {
      const rects = el.getClientRects();
      if (rects && rects.length === 0) return false;
    }
  } catch (e) { return false; }
  return true;
}

function bodyVisible(body) {
  if (!body) return false;
  try { if (body.hidden || (body.closest && body.closest('[hidden]'))) return false; } catch (e) { return false; }
  return true;
}

function addHit(el) {
  try {
    if (el.classList) el.classList.add(HIT_CLASS);
    if (el.dataset) el.dataset[HIT_ATTR] = '1';
    marked.add(el);
  } catch (e) {}
}

// Slop may only expand into a gap of at least MIN_GAP; skip densely packed rows.
function nearestGapOK(el, rect) {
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
  } catch (e) { return false; }
}

function eligible(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return false;
  try {
    if (el.disabled === true) return false;
    if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return false;
    if (el.id === 'game') return false;
    const tag = el.tagName ? String(el.tagName).toUpperCase() : '';
    if (tag === 'CANVAS') return false;
    if (!nodeVisible(el)) return false;
  } catch (e) { return false; }
  return true;
}

function collectRoots(doc) {
  const roots = [];
  const seen = new Set();
  const push = (el) => {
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
  try { if (doc.body && bodyVisible(doc.body)) push(doc.body); } catch (e) {}
  return roots;
}

// Public audit pass: adds/removes the slop class on controls that stay small.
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
    try { nodes = r.querySelectorAll(INTERACTIVE); } catch (e) { continue; }
    for (const el of nodes) {
      if (scanned >= SCAN_CAP) break;
      if (!el || visited.has(el)) continue;
      visited.add(el);
      scanned++;
      if (!eligible(el)) continue;
      let rect;
      try { rect = el.getBoundingClientRect(); } catch (e) { continue; }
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

function runAuditNow() {
  try {
    if (!coarseNow()) { clearMarked(getDoc()); return; }
    lastAudit = now();
    audit();
  } catch (e) {}
}

// Coalesce mutation/resize bursts and throttle real passes to THROTTLE_MS.
function queueAudit() {
  if (auditRaf || auditTimer) return;
  if (!getDoc()) return;
  const run = () => {
    auditRaf = false;
    auditTimer = 0;
    try {
      if (!coarseNow()) { clearMarked(getDoc()); return; }
      const wait = THROTTLE_MS - (now() - lastAudit);
      if (wait > 0) { auditTimer = setTimeout(run, wait); return; }
      runAuditNow();
    } catch (e) {}
  };
  try {
    const win = getWin();
    if (win && typeof win.requestAnimationFrame === 'function') {
      auditRaf = true;
      win.requestAnimationFrame(run);
    } else {
      auditTimer = setTimeout(run, Math.max(0, THROTTLE_MS - (now() - lastAudit)));
    }
  } catch (e) { auditRaf = false; auditTimer = 0; }
}

function onViewport() {
  try { if (coarseNow()) queueAudit(); else clearMarked(getDoc()); } catch (e) {}
}

function bindWindow() {
  if (winBound) return;
  const win = getWin();
  if (!win || typeof win.addEventListener !== 'function') return;
  try {
    win.addEventListener('resize', onViewport, { passive: true });
    win.addEventListener('orientationchange', onViewport, { passive: true });
    winBound = true;
  } catch (e) {
    try {
      win.addEventListener('resize', onViewport, false);
      win.addEventListener('orientationchange', onViewport, false);
      winBound = true;
    } catch (e2) {}
  }
}

function onMediaChange() {
  try { if (coarseNow()) queueAudit(); else clearMarked(getDoc()); } catch (e) {}
}

function bindMedia() {
  if (mediaBound) return;
  const win = getWin();
  if (!win || typeof win.matchMedia !== 'function') return;
  let mq = null;
  try { mq = win.matchMedia(COARSE_QUERY); } catch (e) { return; }
  if (!mq) return;
  try {
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMediaChange);
    else if (typeof mq.addListener === 'function') mq.addListener(onMediaChange);
    else return;
    mediaBound = true;
  } catch (e) {}
}

function onMutation() {
  try { if (coarseNow()) queueAudit(); else if (marked.size) clearMarked(getDoc()); } catch (e) {}
}

function bindObserver() {
  if (bodyObserved) return;
  const doc = getDoc();
  if (!doc || !doc.body) return;
  let MO = null;
  try {
    if (typeof MutationObserver === 'function') MO = MutationObserver;
    else if (typeof window !== 'undefined' && typeof window.MutationObserver === 'function') MO = window.MutationObserver;
  } catch (e) { MO = null; }
  if (!MO) return;
  try {
    observer = new MO(onMutation);
    observer.observe(doc.body, { childList: true, subtree: true });
    bodyObserved = true;
  } catch (e) { observer = null; }
}

// Idempotent DOM setup; safe to call at top level before the game loop starts.
export function initTouch() {
  try {
    const doc = getDoc();
    if (!doc || !doc.head) return false;
    injectStyle(doc);
    bindWindow();
    bindMedia();
    bindObserver();
    return true;
  } catch (e) { return false; }
}

export function panel(state) {
  try {
    initTouch();
    if (!coarseNow()) { if (marked.size) clearMarked(getDoc()); return; }
    if (marked.size) pruneMarked();
    queueAudit();
  } catch (e) {}
}

try {
  if (typeof document !== 'undefined') initTouch();
} catch (e) {}

export default { id: 'touch-targets', on: true, panel };
