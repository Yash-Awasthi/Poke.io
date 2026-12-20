// Battle diagnostics client panel (61a observe-sinks). Opt-in diagnostics view over the shared
// observe-sinks fragment. Off by default; when off the panel shows one hint line and play is unchanged.
import { COLORS } from '../tokens.js';

const STORE_KEY = 'pk_observe_sinks_v1';
const FEATURE = 'observe-sinks';
const KIND_NAMES = ['dmg', 'ko', 'cast', 'status', 'duel', 'spawn', 'other'];
const MAX = { ticks: 1e9, label: 24, count: 1e9, kind: 6, str: 32, rolls: 8, traces: 32, shownTraces: 6, text: 400 };

const INK = COLORS?.ink || 'var(--pk-ink)';
const INK_SOFT = COLORS?.inkSoft || 'var(--pk-ink-soft)';
const MUTED = COLORS?.muted || 'var(--pk-muted)';
const PAPER = COLORS?.paper || 'var(--pk-paper)';
const SURFACE = COLORS?.surface || 'var(--pk-surface)';
const SUNKEN = COLORS?.sunken || 'var(--pk-sunken)';

const CSS = [
  '.os-root{background:' + SURFACE + ';color:' + INK + ';border:2px solid ' + INK_SOFT + ';',
  'border-radius:6px;padding:8px 10px;margin:6px;max-width:320px;font:11px/1.5 monospace;',
  'box-shadow:2px 2px 0 ' + SUNKEN + ';position:static;}',
  '.os-head{font-weight:bold;color:' + PAPER + ';background:' + INK + ';padding:3px 6px;border-radius:4px;margin-bottom:6px;}',
  '.os-line{color:' + INK_SOFT + ';padding:1px 2px;word-break:break-word;}',
  '.os-hint{color:' + MUTED + ';padding:2px;}',
  '.os-btns{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap;}',
  '.os-btn{font:inherit;color:' + INK + ';background:' + SUNKEN + ';border:2px solid ' + INK_SOFT + ';',
  'border-radius:4px;padding:2px 8px;cursor:pointer;}',
  '.os-btn:hover{background:' + PAPER + ';}',
].join('');

let el = null;
let bound = false;
let lastState = null;
let lastSig = '';
let sentOnce = false;
let cache = emptyCache(false);

function emptyCache(onFlag) {
  return { on: !!onFlag, ticks: 0, rolls: [], traces: [], htmlSig: '' };
}

function resetCache() {
  const had = cache.on || cache.ticks > 0 || cache.rolls.length > 0 || cache.traces.length > 0;
  cache = emptyCache(false);
  if (had) lastSig = '';
}

/** Reset module-local panel/session state (tests and session teardown). */
export function resetObserveSinks() {
  el = null;
  bound = false;
  lastState = null;
  lastSig = '';
  sentOnce = false;
  cache = emptyCache(false);
}

/** Read the persisted preference lazily; default off. */
export function readPref() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return false;
    return localStorage.getItem(STORE_KEY) === 'on';
  } catch {
    return false;
  }
}

/** Persist the preference under the feature's own key. */
export function writePref(on) {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return;
    localStorage.setItem(STORE_KEY, on ? 'on' : 'off');
  } catch {}
}

function isObj(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

function intIn(v, lo, hi) {
  return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;
}

function argOk(v) {
  if (typeof v === 'number') return Number.isInteger(v) && Number.isFinite(v);
  return typeof v === 'string' && v.length <= MAX.str;
}

function failParse() {
  resetCache();
  return null;
}

/**
 * Parse one shared observe-sinks fragment row `[2, snap]` into a fresh plain object. Malformed,
 * oversized or extra-shaped rows return null and clear cached state so stale data never survives.
 */
export function parseSinkRow(row) {
  if (!Array.isArray(row) || row.length !== 2 || row[0] !== 2) return failParse();
  const snap = row[1];
  if (!isObj(snap)) return failParse();
  const keys = Object.keys(snap);
  if (keys.length !== 4 || !('t' in snap) || !('r' in snap) || !('x' in snap) || !('c' in snap)) return failParse();
  const { t, r, x, c } = snap;
  if (!intIn(t, 0, MAX.ticks)) return failParse();
  if (!Array.isArray(r) || r.length > MAX.rolls) return failParse();
  if (!Array.isArray(x) || x.length > MAX.traces) return failParse();
  if (!Array.isArray(c) || c.length !== 3) return failParse();
  for (const v of c) {
    if (!intIn(v, 0, MAX.ticks)) return failParse();
  }
  const rolls = [];
  for (const entry of r) {
    if (!Array.isArray(entry) || entry.length !== 2) return failParse();
    const [label, count] = entry;
    if (typeof label !== 'string' || label.length > MAX.label) return failParse();
    if (!intIn(count, 0, MAX.count)) return failParse();
    rolls.push({ label, count });
  }
  const traces = [];
  for (const entry of x) {
    if (!Array.isArray(entry) || entry.length !== 3) return failParse();
    const [kind, a, b] = entry;
    if (!intIn(kind, 0, MAX.kind)) return failParse();
    if (!argOk(a) || !argOk(b)) return failParse();
    traces.push({ kind, a, b });
  }
  return { on: true, ticks: t, rolls, traces };
}

function capLines(lines, max) {
  const out = [];
  let total = 0;
  for (const line of lines) {
    const sep = out.length ? 1 : 0;
    if (total + sep + line.length <= max) {
      out.push(line);
      total += sep + line.length;
      continue;
    }
    const room = max - total - sep;
    if (room > 0) out.push(line.slice(0, room));
    break;
  }
  return out;
}

/** Format a parsed sink row into label lines (pure); total text capped at 400 chars. */
export function formatSinkRow(parsed) {
  if (!isObj(parsed)) return [];
  const lines = [];
  const ticks = intIn(parsed.ticks, 0, MAX.ticks) ? parsed.ticks : 0;
  lines.push('Ticks: ' + ticks);
  const rolls = Array.isArray(parsed.rolls) ? parsed.rolls.slice(0, MAX.rolls) : [];
  const parts = [];
  for (const r of rolls) {
    if (!isObj(r) || typeof r.label !== 'string') continue;
    const count = intIn(r.count, 0, MAX.count) ? r.count : 0;
    parts.push(r.label + ' x' + count);
  }
  if (parts.length) lines.push('Rolls: ' + parts.join(', '));
  const traces = Array.isArray(parsed.traces) ? parsed.traces.slice(-MAX.shownTraces) : [];
  for (const tr of traces) {
    if (!isObj(tr)) continue;
    const kind = intIn(tr.kind, 0, MAX.kind) ? KIND_NAMES[tr.kind] : 'other';
    const a = tr.a == null ? 0 : tr.a;
    const b = tr.b == null ? 0 : tr.b;
    lines.push('Trace: ' + kind + ' ' + String(a) + ' ' + String(b));
  }
  return capLines(lines, MAX.text);
}

function rowOf(state, f) {
  const src = state.f && typeof state.f === 'object' ? state.f : f;
  const frag = src ? src[FEATURE] : null;
  const p = frag && typeof frag === 'object' ? frag.p : null;
  return p && typeof p === 'object' ? p[String(state.id)] : undefined;
}

/** Per-frame snapshot hook: parse fragment row, cache it, never touches DOM/send/storage. */
export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') {
    resetCache();
    return;
  }
  let row;
  try {
    row = rowOf(state, f);
  } catch {
    resetCache();
    return;
  }
  if (row == null) {
    resetCache();
    return;
  }
  const parsed = parseSinkRow(row);
  if (!parsed) return;
  cache = {
    on: true,
    ticks: parsed.ticks,
    rolls: parsed.rolls,
    traces: parsed.traces,
    htmlSig: formatSinkRow(parsed).join('\n'),
  };
}

function canSend(state) {
  return !!state && state.inGame !== false && typeof state.send === 'function';
}

function sendOp(state, op) {
  if (!canSend(state)) return false;
  try {
    state.send({ f: FEATURE, op });
    return true;
  } catch {
    return false;
  }
}

/** Turn diagnostics on: persist preference and send `{ op: 'on' }` when allowed. */
export function turnOn(state) {
  writePref(true);
  cache = { on: true, ticks: cache.ticks, rolls: cache.rolls, traces: cache.traces, htmlSig: cache.htmlSig };
  sentOnce = true;
  lastSig = '';
  return sendOp(state, 'on');
}

/** Turn diagnostics off: persist preference, clear cache and send `{ op: 'off' }` when allowed. */
export function turnOff(state) {
  writePref(false);
  cache = emptyCache(false);
  lastSig = '';
  return sendOp(state, 'off');
}

/** Clear collectors while diagnostics are on; ignored when off. */
export function clearSinks(state) {
  if (!cache.on && !readPref()) return false;
  cache = { on: true, ticks: 0, rolls: [], traces: [], htmlSig: '' };
  lastSig = '';
  return sendOp(state, 'clear');
}

function displayOn() {
  return cache.on || readPref();
}

function hasDoc() {
  return typeof document !== 'undefined' && !!document && typeof document.createElement === 'function';
}

function byId(id) {
  try {
    return document && typeof document.getElementById === 'function' ? document.getElementById(id) : null;
  } catch {
    return null;
  }
}

function injectStyle() {
  if (!hasDoc()) return;
  if (byId('feat-observe-sinks-css')) return;
  const head = document.head || document.documentElement;
  if (!head || typeof head.appendChild !== 'function') return;
  const style = document.createElement('style');
  if (!style) return;
  style.id = 'feat-observe-sinks-css';
  style.textContent = CSS;
  head.appendChild(style);
}

function onClick(ev) {
  let t = ev && ev.target;
  let act = '';
  for (let i = 0; i < 3 && t; i++) {
    if (typeof t.getAttribute === 'function') {
      act = t.getAttribute('data-act') || '';
      if (act) break;
    }
    if (t.dataset && t.dataset.act) {
      act = t.dataset.act;
      break;
    }
    t = t.parentNode;
  }
  if (!act) return;
  const state = lastState;
  if (act === 'on') turnOn(state);
  else if (act === 'off') turnOff(state);
  else if (act === 'clear') clearSinks(state);
  lastSig = '';
}

function bind(root) {
  if (bound || !root || typeof root.addEventListener !== 'function') return;
  root.addEventListener('click', onClick);
  bound = true;
}

function ensureRoot() {
  if (el) return el;
  if (!hasDoc()) return null;
  let root = byId('feat-observe-sinks');
  if (!root) {
    root = document.createElement('div');
    if (!root) return null;
    root.id = 'feat-observe-sinks';
    root.className = 'os-root';
    const host = byId('hud') || document.body || document.documentElement;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(root);
  }
  el = root;
  bind(root);
  return root;
}

function mk(tag, cls, text) {
  const node = document.createElement(tag);
  if (!node) return null;
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function mkButton(label, act) {
  const btn = mk('button', 'os-btn', label);
  if (!btn) return null;
  if (typeof btn.setAttribute === 'function') btn.setAttribute('data-act', act);
  if (btn.dataset) btn.dataset.act = act;
  return btn;
}

function sigOf(state, on, lines) {
  const id = state && state.id != null ? String(state.id) : '';
  return (
    id +
    '|' +
    (on ? 1 : 0) +
    '|' +
    cache.ticks +
    '|' +
    cache.rolls.length +
    ':' +
    cache.traces.length +
    ':' +
    lines.join('~') +
    '|' +
    (state && state.menu ? 1 : 0) +
    '|' +
    (state && state.replay ? 1 : 0)
  );
}

function fill(root, on, lines) {
  if ('textContent' in root) root.textContent = '';
  else if (typeof root.removeChild === 'function') {
    while (root.firstChild) root.removeChild(root.firstChild);
  }
  const head = mk('div', 'os-head', 'Battle Diagnostics');
  if (head) root.appendChild(head);
  if (!on) {
    const hint = mk('div', 'os-hint', 'Battle diagnostics are off.');
    if (hint) root.appendChild(hint);
  } else {
    for (const line of lines) {
      const row = mk('div', 'os-line', line);
      if (row) root.appendChild(row);
    }
  }
  const btns = mk('div', 'os-btns');
  if (!btns) return;
  if (on) {
    const clearBtn = mkButton('Clear', 'clear');
    const offBtn = mkButton('Turn off', 'off');
    if (clearBtn) btns.appendChild(clearBtn);
    if (offBtn) btns.appendChild(offBtn);
  } else {
    const onBtn = mkButton('Turn on', 'on');
    if (onBtn) btns.appendChild(onBtn);
  }
  root.appendChild(btns);
}

/** Throttled DOM panel hook. Returns the root element, or null when hidden/document-less. */
export function panel(state) {
  if (!state || typeof state !== 'object') return null;
  if (state.menu || state.replay) return null;
  if (!hasDoc()) return null;
  if (readPref() && !cache.on && !sentOnce) {
    sentOnce = true;
    sendOp(state, 'on');
  }
  lastState = state;
  const root = ensureRoot();
  if (!root) return null;
  injectStyle();
  const on = displayOn();
  const lines = on ? formatSinkRow(cache) : [];
  const sig = sigOf(state, on, lines);
  if (sig === lastSig && root) return root;
  lastSig = sig;
  fill(root, on, lines);
  return root;
}

export const id = FEATURE;
export const on = true;

export default { id: FEATURE, on: true, onSnapshot, panel };
