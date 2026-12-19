// Mobile landscape safe-area pass: insets HUD, dialogs and menus by env(safe-area-inset-*)
// and shows a dismissible rotate-to-landscape hint on narrow portrait touch devices.

const ID = 'safe-area-pass';
const STYLE_ID = 'feat-safe-area-css';
const PROBE_ID = 'feat-safe-probe';
const HINT_ID = 'feat-rotate-hint';
const DISMISS_ID = 'feat-rotate-dismiss';
const DISMISS_KEY = 'rotateHintDismissed';
const MAX_INSET = 64;
const REFRESH_MS = 500;
const NARROW_MAX = 900;
const HINT_TEXT = 'Rotate your device to landscape for the full arena.';
const DISMISS_TEXT = 'GOT IT';
const DISMISS_LABEL = 'Dismiss rotate hint';

const SIDES = ['top', 'right', 'bottom', 'left'];
const VARS = {
  top: '--feat-sat',
  right: '--feat-sar',
  bottom: '--feat-sab',
  left: '--feat-sal',
};

const PROBE_CSS =
  'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1;' +
  'box-sizing:border-box;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) ' +
  'env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';

// Frozen CSS string: custom properties resolve env() on the root; positional rules mirror
// app.css base, mobile and short-landscape offsets additively via calc(). No raw hex here.
const SAFE_CSS = `
:root{--feat-sat:env(safe-area-inset-top,0px);--feat-sar:env(safe-area-inset-right,0px);--feat-sab:env(safe-area-inset-bottom,0px);--feat-sal:env(safe-area-inset-left,0px);}
#me{top:calc(10px + var(--feat-sat))!important;left:calc(10px + var(--feat-sal))!important;} #lb{top:calc(10px + var(--feat-sat))!important;right:calc(10px + var(--feat-sar))!important;}
#mini{right:calc(10px + var(--feat-sar))!important;bottom:calc(10px + var(--feat-sab))!important;} #questBox{top:calc(190px + var(--feat-sat))!important;right:calc(10px + var(--feat-sar))!important;}
#tools{top:calc(10px + var(--feat-sat))!important;left:calc(282px + var(--feat-sal))!important;} #moves{bottom:calc(10px + var(--feat-sab))!important;}
#chat{bottom:calc(240px + var(--feat-sab))!important;left:calc(10px + var(--feat-sal))!important;} #info{top:calc(254px + var(--feat-sat))!important;left:calc(10px + var(--feat-sal))!important;}
#prompt{bottom:calc(176px + var(--feat-sab))!important;} #dialog{bottom:calc(84px + var(--feat-sab))!important;}
#brBox{top:calc(50px + var(--feat-sat))!important;} #hud:has(#spectate:not([hidden])) #brBox{top:calc(88px + var(--feat-sat))!important;}
#areaSign{top:calc(130px + var(--feat-sat))!important;} #feed{top:calc(200px + var(--feat-sat))!important;} #banner{top:calc(30% + var(--feat-sat))!important;}
#settings .setBox,#death .box,#dex .box,#journey .box,#worldMap,#menu .panel,#feat-keymap .feat-keymap-box,#feat-onboarding .feat-onb-box{margin-top:var(--feat-sat)!important;margin-bottom:var(--feat-sab)!important;max-height:calc(100vh - var(--feat-sat) - var(--feat-sab) - 16px)!important;}
#learn{max-height:calc(100vh - var(--feat-sat) - var(--feat-sab) - 32px)!important;}
@media (max-width: 900px), (pointer: coarse) {
#me{top:calc(8px + var(--feat-sat))!important;left:calc(8px + var(--feat-sal))!important;} #lb{top:calc(8px + var(--feat-sat))!important;right:calc(8px + var(--feat-sar))!important;}
#mini{top:calc(122px + var(--feat-sat))!important;right:calc(8px + var(--feat-sar))!important;bottom:auto!important;} #moves{right:calc(8px + var(--feat-sar))!important;bottom:calc(8px + var(--feat-sab))!important;}
#dodgeBtn{left:calc(8px + var(--feat-sal))!important;bottom:calc(8px + var(--feat-sab))!important;} #tools{top:calc(240px + var(--feat-sat))!important;left:calc(8px + var(--feat-sal))!important;}
#ups{top:calc(386px + var(--feat-sat))!important;left:calc(8px + var(--feat-sal))!important;} #touchBar{left:calc(8px + var(--feat-sal))!important;bottom:calc(76px + var(--feat-sab))!important;}
#areaSign{top:calc(240px + var(--feat-sat))!important;left:calc(148px + var(--feat-sal))!important;right:calc(8px + var(--feat-sar))!important;}
#prompt{top:calc(308px + var(--feat-sat))!important;left:calc(148px + var(--feat-sal))!important;right:calc(8px + var(--feat-sar))!important;bottom:auto!important;}
#dialog{bottom:calc(152px + var(--feat-sab))!important;left:calc(8px + var(--feat-sal))!important;right:calc(8px + var(--feat-sar))!important;}
#feed{bottom:calc(180px + var(--feat-sab))!important;left:calc(8px + var(--feat-sal))!important;right:calc(8px + var(--feat-sar))!important;}
#chat{bottom:calc(152px + var(--feat-sab))!important;left:calc(8px + var(--feat-sal))!important;right:calc(8px + var(--feat-sar))!important;}
#info{top:calc(328px + var(--feat-sat))!important;left:calc(8px + var(--feat-sal))!important;right:calc(8px + var(--feat-sar))!important;}
#learn{left:calc(8px + var(--feat-sal))!important;right:calc(8px + var(--feat-sar))!important;}
#spectate,#toast{top:calc(8px + var(--feat-sat))!important;left:calc(8px + var(--feat-sal))!important;right:calc(8px + var(--feat-sar))!important;}
#brBox{top:calc(240px + var(--feat-sat))!important;left:calc(148px + var(--feat-sal))!important;right:calc(8px + var(--feat-sar))!important;}
#hud:has(#spectate:not([hidden])) #brBox{top:calc(240px + var(--feat-sat))!important;}
}
@media (max-height: 480px) and (orientation: landscape) {
#me{top:calc(8px + var(--feat-sat))!important;left:calc(8px + var(--feat-sal))!important;} #lb{top:calc(8px + var(--feat-sat))!important;right:calc(8px + var(--feat-sar))!important;}
#mini{top:calc(122px + var(--feat-sat))!important;right:calc(8px + var(--feat-sar))!important;bottom:auto!important;} #moves{bottom:calc(44px + var(--feat-sab))!important;}
#dodgeBtn{left:calc(8px + var(--feat-sal))!important;bottom:calc(8px + var(--feat-sab))!important;} #touchBar{bottom:calc(72px + var(--feat-sab))!important;left:calc(8px + var(--feat-sal))!important;}
#tools{bottom:calc(8px + var(--feat-sab))!important;} #ups{top:calc(202px + var(--feat-sat))!important;left:calc(8px + var(--feat-sal))!important;}
#spectate,#toast,#brBox{top:calc(8px + var(--feat-sat))!important;left:calc(252px + var(--feat-sal))!important;right:calc(212px + var(--feat-sar))!important;}
}
#feat-rotate-hint{position:fixed;top:calc(8px + var(--feat-sat));left:50%;transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:8px;max-width:calc(100vw - var(--feat-sal) - var(--feat-sar) - 16px);padding:8px 10px;background:var(--pk-paper);color:var(--pk-ink);border:var(--pk-bw-3) solid var(--pk-ink);border-radius:var(--pk-r-sm);box-shadow:var(--pk-shadow-dom);font-size:var(--pk-text);line-height:var(--pk-leading);text-align:left;}
#feat-rotate-hint[hidden]{display:none!important;}
@media (pointer: coarse){#feat-rotate-hint .btn,#feat-rotate-dismiss{min-height:44px;min-width:44px;}}
`;

// Module-level runtime state (kept small so panel() stays cheap and idempotent).
let initialized = false;
let lastRefresh = 0;
let lastKey = '';
let currentInsets = zeroInsets();
let latestState = null;
let dismissedMemory = false;
let boundWin = null;
const boundHints = new WeakSet();

function zeroInsets() {
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

function getDocument() {
  try {
    return typeof document !== 'undefined' && document ? document : null;
  } catch {
    return null;
  }
}

function getWindow() {
  try {
    return typeof window !== 'undefined' && window ? window : null;
  } catch {
    return null;
  }
}

function clockMs() {
  try {
    const perf = globalThis.performance;
    if (perf && typeof perf.now === 'function') return perf.now();
  } catch {
    // fall through to Date.now
  }
  return Date.now();
}

function parsePx(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function clampInset(value) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= MAX_INSET) return MAX_INSET;
  return Math.round(value * 100) / 100;
}

function toDim(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function copyInsets(src) {
  const out = zeroInsets();
  if (!src || typeof src !== 'object') return out;
  for (const side of SIDES) {
    out[side] = clampInset(Number(src[side]));
  }
  return out;
}

function ensureStyle(doc) {
  if (!doc || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return null;
  let style = null;
  try {
    style = doc.getElementById(STYLE_ID);
  } catch {
    style = null;
  }
  if (style) return style;
  try {
    style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = SAFE_CSS;
    const host = doc.head || doc.documentElement || doc.body;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(style);
    return style;
  } catch {
    return null;
  }
}

function ensureProbe(doc) {
  if (!doc || typeof doc.getElementById !== 'function' || typeof doc.createElement !== 'function') return null;
  let probe = null;
  try {
    probe = doc.getElementById(PROBE_ID);
  } catch {
    probe = null;
  }
  if (probe) return probe;
  try {
    const host = doc.body || doc.documentElement;
    if (!host || typeof host.appendChild !== 'function') return null;
    probe = doc.createElement('div');
    probe.id = PROBE_ID;
    if (typeof probe.setAttribute === 'function') probe.setAttribute('aria-hidden', 'true');
    if (probe.style) probe.style.cssText = PROBE_CSS;
    host.appendChild(probe);
    return probe;
  } catch {
    return null;
  }
}

function measureInsets(doc, win) {
  const zero = zeroInsets();
  const probe = ensureProbe(doc);
  if (!probe) return zero;
  let cs = null;
  try {
    const view = win || (doc && doc.defaultView) || globalThis;
    if (view && typeof view.getComputedStyle === 'function') {
      cs = view.getComputedStyle(probe, null);
    }
  } catch {
    cs = null;
  }
  if (!cs) return zero;
  try {
    return {
      top: clampInset(parsePx(cs.paddingTop)),
      right: clampInset(parsePx(cs.paddingRight)),
      bottom: clampInset(parsePx(cs.paddingBottom)),
      left: clampInset(parsePx(cs.paddingLeft)),
    };
  } catch {
    return zero;
  }
}

function exposeUi(insets) {
  try {
    const g = globalThis;
    let ui = g.UI;
    if (!ui || (typeof ui !== 'object' && typeof ui !== 'function')) {
      ui = {};
      g.UI = ui;
    }
    ui.insets = {
      top: insets.top,
      right: insets.right,
      bottom: insets.bottom,
      left: insets.left,
    };
  } catch {
    // UI global may be frozen in some embeddings
  }
}

function applyInsets(doc, insets) {
  const safe = copyInsets(insets);
  const root = doc && doc.documentElement;
  if (root && root.style && typeof root.style.setProperty === 'function') {
    for (const side of SIDES) {
      try {
        root.style.setProperty(VARS[side], safe[side] + 'px');
      } catch {
        // property write blocked; CSS env() fallback rules still apply
      }
    }
  }
  exposeUi(safe);
}

function loadDismissed() {
  if (dismissedMemory) return true;
  try {
    const store = globalThis.sessionStorage;
    if (store && typeof store.getItem === 'function' && store.getItem(DISMISS_KEY) === '1') {
      dismissedMemory = true;
      return true;
    }
  } catch {
    // sessionStorage may be blocked (private mode); module flag still works
  }
  return dismissedMemory;
}

function rememberDismissed() {
  dismissedMemory = true;
  try {
    const store = globalThis.sessionStorage;
    if (store && typeof store.setItem === 'function') store.setItem(DISMISS_KEY, '1');
  } catch {
    // ignore storage failures; in-session flag remains set
  }
}

function hasCoarsePointer(win) {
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

function shouldShowHint(win) {
  if (loadDismissed()) return false;
  if (!win) return false;
  const w = toDim(win.innerWidth);
  const h = toDim(win.innerHeight);
  if (w <= 0 || h <= 0) return false;
  if (h <= w) return false;
  if (w > NARROW_MAX) return false;
  return hasCoarsePointer(win);
}

function findDismissButton(doc, hint) {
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

function hideHint(doc) {
  try {
    const root = doc && typeof doc.getElementById === 'function' ? doc.getElementById(HINT_ID) : null;
    if (root) root.hidden = true;
  } catch {
    // ignore
  }
}

function bindDismiss(doc, hint) {
  const btn = findDismissButton(doc, hint);
  if (!btn || boundHints.has(btn)) return;
  try {
    if (typeof btn.addEventListener !== 'function') return;
    btn.addEventListener('click', () => {
      rememberDismissed();
      hideHint(doc);
    });
    boundHints.add(btn);
  } catch {
    // ignore listener failures on exotic DOM shims
  }
}

function ensureHint(doc) {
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

function updateHint(doc, win) {
  const hint = ensureHint(doc);
  if (!hint) return;
  const show = shouldShowHint(win);
  try {
    if (hint.hidden === show) hint.hidden = !show;
  } catch {
    // ignore read-only fake nodes
  }
}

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
  if (!win || boundWin === win) return;
  if (typeof win.addEventListener !== 'function') return;
  try {
    win.addEventListener('resize', onViewportChange);
    win.addEventListener('orientationchange', onViewportChange);
    boundWin = win;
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
  if (!doc) return currentInsets;
  const win = getWindow() || doc.defaultView || null;
  const now = clockMs();
  if (!force && now - lastRefresh < REFRESH_MS) return currentInsets;
  lastRefresh = now;
  ensureStyle(doc);
  const insets = measureInsets(doc, win);
  const key = viewportKey(win, insets);
  if (force || key !== lastKey) {
    lastKey = key;
    currentInsets = copyInsets(insets);
    applyInsets(doc, currentInsets);
  }
  updateHint(doc, win);
  if (win) bindWindow(win);
  return currentInsets;
}

function initSafeArea() {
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
  const force = !initialized;
  if (ready) initialized = true;
  refresh(force);
  return true;
}

function onSnapshot(state, f) {
  latestState = state || null;
  // f is kept by reference for callers that inspect it; no DOM work is required per frame.
  void f;
}

function panel(state) {
  try {
    latestState = state || null;
    initSafeArea();
    refresh(false);
  } catch {
    // contract: panel never throws
  }
  return undefined;
}

// Top-level init so the start screen already uses safe-area insets before any run starts.
if (typeof document !== 'undefined') {
  try {
    initSafeArea();
  } catch {
    // DOM may still be parsing; panel() retries every frame
  }
}

export { initSafeArea, onSnapshot, panel };
export default { id: ID, on: true, onSnapshot, panel };
