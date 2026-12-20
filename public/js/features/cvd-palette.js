/**
 * Color-blind safe type palette and hatch patterns (feature `cvd-palette`).
 * Overrides paintType custom properties and adds a per-type hatch; persists under `'cvd'`,
 * announces mode on `html[data-cvd]` and via the `pk-cvd` window event.
 */
import { TYPE_UI, STATUS_UI } from '../tokens.js';

const CSS_ID = 'feat-cvd-css';
const TOGGLE_ID = 'feat-cvd-toggle';
const TOGGLE_WRAP_ID = 'feat-cvd-toggle-wrap';
const STORAGE_KEY = 'cvd';
const TYPE_ATTR = 'data-cvd-type';
const STATUS_ATTR = 'data-cvd-status';
const TARGET_SELECTOR = '.badge, .move, [style*="--pk-type-bg"]';
const PANEL_THROTTLE_MS = 500;
const MUTATION_DELAY_MS = 120;
const HATCH_ALPHA = 0.34;

/* Frozen color-blind safe palette: 18 type entries as [bg, fg, sub]. Six deep-polarity
 * types keep light ink; light types keep dark ink. Hex literals live only in these tables. */
export const CVD_PALETTE = Object.freeze({
  normal: ['#e8e6dc', '#1f2430', '#5a5750'],
  fire: ['#fde2c8', '#1f2430', '#9a4b00'],
  water: ['#d4e9f7', '#1f2430', '#005a8c'],
  electric: ['#fdf3b8', '#1f2430', '#7a5c00'],
  grass: ['#d8f0df', '#1f2430', '#006b4f'],
  ice: ['#d9f3f4', '#1f2430', '#1f6b7a'],
  fighting: ['#9a3412', '#fffdf6', '#ffd0b0'],
  poison: ['#6a2c91', '#fffdf6', '#e3c5f7'],
  ground: ['#f2e6cf', '#1f2430', '#7a5a1f'],
  flying: ['#e2e0fa', '#1f2430', '#4b3f9e'],
  psychic: ['#fbd9e8', '#1f2430', '#9c2b6b'],
  bug: ['#e9f0c2', '#1f2430', '#5a6b00'],
  rock: ['#5c4a1f', '#fffdf6', '#e8d9a8'],
  ghost: ['#3f3a7a', '#fffdf6', '#c9c3f0'],
  dragon: ['#2b5fa8', '#fffdf6', '#bfe0ff'],
  dark: ['#3b2f2a', '#fffdf6', '#d0c3b8'],
  steel: ['#e3e7ee', '#1f2430', '#4d5a70'],
  fairy: ['#fde0ee', '#1f2430', '#a33b78'],
});

/* Frozen hatch patterns cycled across the 18 types (and reused for status chips). */
export const CVD_PATTERN = Object.freeze([
  { angle: 45, gap: 5, line: '#3f4756', width: 2 },
  { angle: 135, gap: 5, line: '#3f4756', width: 2 },
  { angle: 0, gap: 6, line: '#8a8f99', width: 2 },
  { angle: 90, gap: 6, line: '#8a8f99', width: 2 },
  { angle: 45, gap: 8, line: '#8a8f99', width: 3 },
  { angle: 135, gap: 8, line: '#3f4756', width: 3 },
  { angle: 0, gap: 9, line: '#3f4756', width: 3 },
  { angle: 90, gap: 9, line: '#8a8f99', width: 3 },
]);

const TYPE_NAMES = Object.keys(TYPE_UI);
const BG_TO_TYPE = new Map();
const CODE_TO_TYPE = new Map();
const LABEL_TO_STATUS = new Map();

for (let i = 0; i < TYPE_NAMES.length; i++) {
  const name = TYPE_NAMES[i];
  const ui = TYPE_UI[name];
  if (!ui) continue;
  BG_TO_TYPE.set(normalizeBg(ui.bg), name);
  if (ui.code) CODE_TO_TYPE.set(String(ui.code), name);
}

for (const key of Object.keys(STATUS_UI)) {
  const ui = STATUS_UI[key];
  if (ui && ui.label) LABEL_TO_STATUS.set(String(ui.label), key);
}

let modeOn = false;
let inited = false;
let observer = null;
let pendingTimer = null;
let lastPanelAt = -Infinity;

/** Normalize a custom-property background value for map lookup. */
function normalizeBg(value) {
  const raw = String(value == null ? '' : value)
    .trim()
    .toLowerCase();
  if (!raw) return '';
  return raw.replace(/\s+/g, '');
}

/** Convert a hex colour to rgba() at the given alpha; returns the input when invalid. */
function hexToRgba(hex, alpha) {
  const h = String(hex == null ? '' : hex)
    .trim()
    .replace('#', '');
  if (h.length !== 6) return String(hex == null ? '' : hex);
  const n = parseInt(h, 16);
  if (!Number.isFinite(n)) return String(hex == null ? '' : hex);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
}

/** Build the repeating-linear-gradient value for one frozen hatch pattern. */
function patternCss(pat) {
  if (!pat) return '';
  const gap = Math.max(0, Number(pat.gap) || 0);
  const width = Math.max(1, Number(pat.width) || 1);
  const angleRaw = Number(pat.angle);
  const angle = Number.isFinite(angleRaw) ? angleRaw : 45;
  const line = hexToRgba(pat.line, HATCH_ALPHA);
  const end = gap + width;
  return 'repeating-linear-gradient(' + angle + 'deg,transparent 0 ' + gap + 'px,' + line + ' ' + gap + 'px ' + end + 'px)';
}

/**
 * Generate the full CSS text once: type selectors override paintType vars with !important
 * and add their hatch; status chips get the hatch over their existing background.
 */
function buildCss() {
  const parts = [];
  for (let i = 0; i < TYPE_NAMES.length; i++) {
    const type = TYPE_NAMES[i];
    const pal = CVD_PALETTE[type];
    const pat = CVD_PATTERN[i % CVD_PATTERN.length];
    if (!pal || !pat) continue;
    const bg = pal[0];
    const fg = pal[1];
    const sub = pal[2];
    parts.push(
      "html[data-cvd='on'] [" +
        TYPE_ATTR +
        "='" +
        type +
        "']{" +
        '--pk-type-bg:' +
        bg +
        ' !important;' +
        '--pk-type-fg:' +
        fg +
        ' !important;' +
        '--pk-type-sub:' +
        sub +
        ' !important;' +
        'background-image:' +
        patternCss(pat) +
        ' !important;' +
        'background-size:auto !important;' +
        'border-color:' +
        sub +
        ';' +
        '}',
    );
  }
  const statusNames = Object.keys(STATUS_UI);
  for (let i = 0; i < statusNames.length; i++) {
    const status = statusNames[i];
    const pat = CVD_PATTERN[(i + 3) % CVD_PATTERN.length];
    if (!pat) continue;
    parts.push("html[data-cvd='on'] [" + STATUS_ATTR + "='" + status + "']{" + 'background-image:' + patternCss(pat) + ' !important;' + 'background-size:auto !important;' + '}');
  }
  parts.push("html[data-cvd='on'] [" + TYPE_ATTR + '],' + "html[data-cvd='on'] [" + STATUS_ATTR + ']{letter-spacing:0.02em;}');
  return parts.join('\n');
}

/** Inject the generated stylesheet into document.head once, keyed by style element id. */
function ensureStyle(doc) {
  if (!doc || typeof doc.getElementById !== 'function') return null;
  const existing = doc.getElementById(CSS_ID);
  if (existing) return existing;
  const parent = doc.head || doc.documentElement;
  if (!parent || typeof doc.createElement !== 'function') return null;
  try {
    const style = doc.createElement('style');
    style.id = CSS_ID;
    style.textContent = buildCss();
    parent.appendChild(style);
    return style;
  } catch {
    return null;
  }
}

/** Read the persisted color-blind mode flag; false when storage is unavailable. */
function readStored() {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Persist the mode flag to localStorage, ignoring storage failures. */
function writeStored(on) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, on ? '1' : '0');
  } catch {}
}

/** Insert the Options checkbox before `#settings .setBox .actions` when missing and bind it. */
function ensureToggle(doc) {
  if (!doc || typeof doc.getElementById !== 'function') return null;
  const existing = doc.getElementById(TOGGLE_ID);
  if (existing) return existing;
  const box = typeof doc.querySelector === 'function' ? doc.querySelector('#settings .setBox') : null;
  if (!box) return null;
  try {
    const wrap = doc.createElement('label');
    wrap.className = 'chk';
    wrap.id = TOGGLE_WRAP_ID;
    const input = doc.createElement('input');
    input.type = 'checkbox';
    input.id = TOGGLE_ID;
    wrap.appendChild(input);
    wrap.appendChild(doc.createTextNode(' Color-blind safe types'));
    const actions = typeof box.querySelector === 'function' ? box.querySelector('.actions') : null;
    if (actions && actions.parentNode === box) box.insertBefore(wrap, actions);
    else box.appendChild(wrap);
    input.addEventListener('change', () => {
      applyMode(!!input.checked, true);
    });
    return input;
  } catch {
    return null;
  }
}

/**
 * Resolve the type name for one DOM element from its inline `--pk-type-bg` (paintType) or,
 * when no inline background is present, from an exact 3-letter `TYPE_UI[type].code` text.
 * An inline background outside the type table (e.g. a status chip) stops the code fallback so
 * labels such as PSN are not misread as a type card.
 * @param {Element} el target element
 * @returns {string} type name or empty string
 */
function resolveType(el) {
  if (!el) return '';
  const style = el.style;
  const rawBg = style && typeof style.getPropertyValue === 'function' ? style.getPropertyValue('--pk-type-bg') : '';
  const bg = normalizeBg(rawBg);
  if (bg) {
    const byBg = BG_TO_TYPE.get(bg);
    return byBg || '';
  }
  const text = String(el.textContent || '').trim();
  if (text.length === 3 && CODE_TO_TYPE.has(text)) return CODE_TO_TYPE.get(text);
  return '';
}

/**
 * Resolve a status key for an untyped `.badge` whose exact text is a STATUS_UI 3-letter label.
 * @param {Element} el target element
 * @param {string} type resolved type name (empty here)
 * @returns {string} status key or empty string
 */
function resolveStatus(el, type) {
  if (type || !el) return '';
  const cls = el.classList;
  if (cls && typeof cls.contains === 'function' && !cls.contains('badge')) return '';
  const text = String(el.textContent || '').trim();
  if (text.length !== 3) return '';
  return LABEL_TO_STATUS.get(text) || '';
}

/**
 * Annotate every type-coloured badge/move under `root` with `data-cvd-type` (or status chips
 * with `data-cvd-status`). Never touches innerHTML, aria attributes or existing typography.
 * @param {ParentNode|null|undefined} root scope; defaults to document
 */
function annotate(root) {
  if (!modeOn || typeof document === 'undefined') return;
  const scope = root || document;
  if (!scope || typeof scope.querySelectorAll !== 'function') return;
  let nodes;
  try {
    nodes = scope.querySelectorAll(TARGET_SELECTOR);
  } catch {
    return;
  }
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (!el || typeof el.getAttribute !== 'function' || typeof el.setAttribute !== 'function') continue;
    const type = resolveType(el);
    if (type) {
      if (el.getAttribute(TYPE_ATTR) !== type) el.setAttribute(TYPE_ATTR, type);
      if (el.getAttribute(STATUS_ATTR)) el.removeAttribute(STATUS_ATTR);
      continue;
    }
    const status = resolveStatus(el, type);
    if (status && el.getAttribute(STATUS_ATTR) !== status) el.setAttribute(STATUS_ATTR, status);
  }
}

/**
 * Schedule one trailing annotate pass after mutations (throttled to a single pending timer).
 */
function scheduleAnnotate() {
  if (pendingTimer !== null) return;
  const run = () => {
    pendingTimer = null;
    if (!modeOn || typeof document === 'undefined') return;
    try {
      annotate(document.body || document);
    } catch {}
  };
  try {
    pendingTimer = setTimeout(run, MUTATION_DELAY_MS);
  } catch {
    pendingTimer = null;
    run();
  }
}

/**
 * Start the body childList observer once; newly opened Journey/Dex/Info/move bars are picked up
 * on the next scheduled pass while the mode is on.
 */
function ensureObserver() {
  if (observer || typeof document === 'undefined') return;
  if (typeof MutationObserver !== 'function' || !document.body) return;
  try {
    observer = new MutationObserver(() => {
      if (modeOn) scheduleAnnotate();
    });
    observer.observe(document.body, { childList: true, subtree: true });
  } catch {
    observer = null;
  }
}

/**
 * Apply the color-blind palette mode to the document, stored flag and `pk-cvd` event.
 * @param {boolean} on enabled state
 * @param {boolean} [persist=false] write the state to localStorage (user toggle only)
 */
function applyMode(on, persist) {
  if (typeof document === 'undefined') return;
  const next = !!on;
  const changed = next !== modeOn;
  modeOn = next;
  try {
    if (document.documentElement) document.documentElement.dataset.cvd = next ? 'on' : 'off';
  } catch {}
  const cb = typeof document.getElementById === 'function' ? document.getElementById(TOGGLE_ID) : null;
  if (cb && cb.checked !== next) cb.checked = next;
  if (persist) writeStored(next);
  if (next) {
    annotate(document.body);
    ensureObserver();
  }
  if (!changed) return;
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('pk-cvd', { detail: { on: next } }));
    }
  } catch {}
}

/**
 * Idempotent DOM setup: inject CSS, add the Options toggle, read the stored flag on first run
 * and apply the mode. Safe to call at top level and again from panel()/onSnapshot().
 */
function initCvd() {
  if (typeof document === 'undefined') return;
  try {
    const doc = document;
    if (!doc || !doc.documentElement) return;
    ensureStyle(doc);
    const cb = ensureToggle(doc);
    if (!inited) {
      inited = true;
      const on = readStored();
      if (cb) cb.checked = on;
      applyMode(on, false);
    } else if (cb && cb.checked !== modeOn) {
      cb.checked = modeOn;
    }
  } catch {}
}

/**
 * Snapshot hook: keeps setup tolerant if the DOM became ready after module import.
 */
function onSnapshot() {
  initCvd();
}

/**
 * Panel hook: calls initCvd and re-annotates the body while on, at most every 500 ms.
 */
function panel() {
  try {
    initCvd();
    if (!modeOn || typeof document === 'undefined') return;
    const now = Date.now();
    if (now - lastPanelAt >= PANEL_THROTTLE_MS) {
      lastPanelAt = now;
      annotate(document.body || document);
    }
  } catch {}
}

initCvd();

export default { id: 'cvd-palette', on: true, onSnapshot, panel };
