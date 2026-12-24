// Mobile landscape safe-area pass: insets HUD, dialogs and menus by env(safe-area-inset-*)
// and shows a dismissible rotate-to-landscape hint on narrow portrait touch devices.

export const ID = 'safe-area-pass';
export const STYLE_ID = 'feat-safe-area-css';
export const PROBE_ID = 'feat-safe-probe';
export const HINT_ID = 'feat-rotate-hint';
export const DISMISS_ID = 'feat-rotate-dismiss';
export const DISMISS_KEY = 'rotateHintDismissed';
export const MAX_INSET = 64;
export const REFRESH_MS = 500;
export const NARROW_MAX = 900;
export const HINT_TEXT = 'Rotate your device to landscape for the full arena.';
export const DISMISS_TEXT = 'GOT IT';
export const DISMISS_LABEL = 'Dismiss rotate hint';

export const SIDES = ['top', 'right', 'bottom', 'left'];
export const VARS = {
  top: '--feat-sat',
  right: '--feat-sar',
  bottom: '--feat-sab',
  left: '--feat-sal',
};

export const PROBE_CSS =
  'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1;' +
  'box-sizing:border-box;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) ' +
  'env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';

// Frozen CSS string: custom properties resolve env() on the root; positional rules mirror
// app.css base, mobile and short-landscape offsets additively via calc(). No raw hex here.
export const SAFE_CSS = `
:root{--feat-sat:env(safe-area-inset-top,0px);--feat-sar:env(safe-area-inset-right,0px);--feat-sab:env(safe-area-inset-bottom,0px);--feat-sal:env(safe-area-inset-left,0px);}
#me{top:calc(10px + var(--feat-sat))!important;left:calc(10px + var(--feat-sal))!important;} #lb{top:calc(10px + var(--feat-sat))!important;right:calc(10px + var(--feat-sar))!important;}
#mini{right:calc(10px + var(--feat-sar))!important;bottom:calc(10px + var(--feat-sab))!important;} #questBox{top:calc(136px + var(--feat-sat))!important;right:calc(10px + var(--feat-sar))!important;}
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
#ups{top:auto!important;bottom:calc(190px + var(--feat-sab))!important;left:calc(8px + var(--feat-sal))!important;} #touchBar{left:calc(8px + var(--feat-sal))!important;bottom:calc(76px + var(--feat-sab))!important;}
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
export const ST = {
  initialized: false,
  lastRefresh: 0,
  lastKey: '',
  currentInsets: zeroInsets(),
  latestState: null,
  dismissedMemory: false,
  boundWin: null,
  boundHints: new WeakSet(),
};

export function zeroInsets() {
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

export function getDocument() {
  try {
    return typeof document !== 'undefined' && document ? document : null;
  } catch {
    return null;
  }
}

export function getWindow() {
  try {
    return typeof window !== 'undefined' && window ? window : null;
  } catch {
    return null;
  }
}

export function clockMs() {
  try {
    const perf = globalThis.performance;
    if (perf && typeof perf.now === 'function') return perf.now();
  } catch {
    // fall through to Date.now
  }
  return Date.now();
}

export function parsePx(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

export function clampInset(value) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= MAX_INSET) return MAX_INSET;
  return Math.round(value * 100) / 100;
}

export function toDim(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function copyInsets(src) {
  const out = zeroInsets();
  if (!src || typeof src !== 'object') return out;
  for (const side of SIDES) {
    out[side] = clampInset(Number(src[side]));
  }
  return out;
}

export function ensureStyle(doc) {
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

export function ensureProbe(doc) {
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

export function measureInsets(doc, win) {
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

export function exposeUi(insets) {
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

export function applyInsets(doc, insets) {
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
