// Input error hints: observes typed rejected-input errors (server errors and offline ERR_TEXT chat
// lines) and surfaces a short plain-language toast plus an Input Errors panel entry. Pure mapping
// helpers are exported; simulation state and outgoing messages are never touched.

const STORAGE_KEY = 'pk_input_errors_v1';
const ROOT_ID = 'feat-input-errors';
const OVERLAY_ID = 'feat-input-errors-overlay';
const RING_CAP = 8;
const SHOW_MS = 2500;
const THROTTLE_MS = 2000;
const UNKNOWN = Object.freeze({
  code: 'unknown',
  title: 'Input ignored',
  hint: 'Something did not go through.',
  tone: 'mute',
});

export const ERROR_HINTS = Object.freeze({
  'stale-epoch': Object.freeze({
    title: 'Respawned',
    hint: 'Old input was dropped after you respawned.',
    tone: 'info',
  }),
  'duplicate-q': Object.freeze({
    title: 'Already applied',
    hint: 'That input was already received.',
    tone: 'info',
  }),
  'bad-input': Object.freeze({
    title: 'Input ignored',
    hint: 'That key or command is not valid right now.',
    tone: 'warn',
  }),
  illegal: Object.freeze({
    title: 'Not legal',
    hint: 'That action is not allowed in this state.',
    tone: 'warn',
  }),
});

const TOKENS = Object.freeze({
  ink: 'var(--pk-ink)',
  soft: 'var(--pk-ink-soft)',
  muted: 'var(--pk-muted)',
  surface: 'var(--pk-surface)',
  paper: 'var(--pk-paper)',
  sunken: 'var(--pk-sunken)',
});
const TONE_TOKENS = Object.freeze({
  info: TOKENS.soft,
  warn: TOKENS.ink,
  mute: TOKENS.muted,
});

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clamp = (s, n) => (typeof s === 'string' ? (s.length > n ? s.slice(0, n) : s) : '');

function fallbackText(v) {
  if (typeof v !== 'string') return '';
  const t = v.trim();
  if (!t || t.length > 80) return '';
  return clamp(t, 72);
}

function firstText(...vals) {
  for (let i = 0; i < vals.length; i++) {
    const t = fallbackText(vals[i]);
    if (t) return t;
  }
  return '';
}

export function classifyLine(text) {
  if (typeof text !== 'string') return null;
  const t = text.trim().toLowerCase();
  if (!t) return null;
  if (t.startsWith('respawned: stale input dropped')) return 'stale-epoch';
  if (t.startsWith('input already applied')) return 'duplicate-q';
  if (t.startsWith('invalid input ignored') || t.startsWith('input ignored') || t.startsWith('invalid input')) return 'bad-input';
  if (t.startsWith('action not legal') || t.startsWith('invalid action')) return 'illegal';
  return null;
}

export function errorLabel(input) {
  try {
    if (typeof input === 'string') {
      const t = input.trim();
      if (!t) return 'unknown';
      return own(ERROR_HINTS, t) ? t : 'illegal';
    }
    if (!input || typeof input !== 'object') return 'unknown';
    const raw = typeof input.c === 'string' ? input.c : typeof input.code === 'string' ? input.code : '';
    const t = raw.trim();
    if (t) return own(ERROR_HINTS, t) ? t : 'illegal';
    const line = classifyLine(typeof input.s === 'string' ? input.s : typeof input.text === 'string' ? input.text : '');
    return line || 'unknown';
  } catch {
    return 'unknown';
  }
}

export function describeError(code, extra = {}) {
  try {
    const src = code && typeof code === 'object' ? code : null;
    const ex = extra && typeof extra === 'object' ? extra : {};
    let raw = typeof code === 'string' ? code : src ? (typeof src.c === 'string' ? src.c : typeof src.code === 'string' ? src.code : '') : '';
    let t = typeof raw === 'string' ? raw.trim() : '';
    if (!t && src) {
      const line = classifyLine(typeof src.s === 'string' ? src.s : typeof src.text === 'string' ? src.text : '');
      if (line) t = line;
    }
    if (!t) return { ...UNKNOWN };
    if (own(ERROR_HINTS, t)) {
      const row = ERROR_HINTS[t];
      return { code: t, title: row.title, hint: row.hint, tone: row.tone };
    }
    const hint = firstText(ex.s, ex.text, src && src.s, src && src.text) || ERROR_HINTS.illegal.hint;
    return { code: 'illegal', title: 'Action rejected', hint: clamp(hint, 72), tone: ERROR_HINTS.illegal.tone };
  } catch {
    return { ...UNKNOWN };
  }
}

export function throttleOk(now, lastAt, ms = THROTTLE_MS) {
  if (!Number.isFinite(lastAt)) return true;
  if (!Number.isFinite(now) || !Number.isFinite(ms)) return false;
  return now - lastAt >= ms;
}

function storageRef() {
  try {
    const s = globalThis.localStorage;
    return s && typeof s.getItem === 'function' ? s : null;
  } catch {
    return null;
  }
}

function loadMuted() {
  try {
    const s = storageRef();
    return !!s && s.getItem(STORAGE_KEY) === 'mute';
  } catch {
    return false;
  }
}

function saveMuted(v) {
  try {
    const s = storageRef();
    if (s && typeof s.setItem === 'function') s.setItem(STORAGE_KEY, v ? 'mute' : 'on');
  } catch {}
}

const st = {
  seen: [],
  lastAt: -Infinity,
  lastCode: '',
  muted: null,
  toastUntil: 0,
  overlay: null,
  seq: 0,
};

function mutedNow() {
  if (st.muted === null) st.muted = loadMuted();
  return st.muted;
}

function nowOf(state) {
  const n = state && state.now;
  if (typeof n === 'number' && Number.isFinite(n)) return n;
  st.seq += 1;
  return st.seq;
}

function findEntry(code) {
  for (let i = 0; i < st.seen.length; i++) if (st.seen[i].code === code) return st.seen[i];
  return null;
}

function bumpCount(code) {
  const entry = findEntry(code);
  if (!entry) return;
  entry.count += 1;
  if (st.overlay && st.overlay.code === code) st.overlay.count = entry.count;
}

function handleError(input, state) {
  if (mutedNow()) return;
  const code = errorLabel(input);
  const now = nowOf(state);
  if (!throttleOk(now, st.lastAt)) {
    if (st.lastCode === code) bumpCount(code);
    return;
  }
  const desc = describeError(input);
  let entry = findEntry(code);
  if (entry) {
    entry.count += 1;
    entry.title = desc.title;
    entry.hint = desc.hint;
    entry.at = now;
    st.seen = [entry].concat(st.seen.filter(e => e !== entry));
  } else {
    entry = { code, title: desc.title, hint: desc.hint, at: now, count: 1 };
    st.seen.unshift(entry);
  }
  if (st.seen.length > RING_CAP) st.seen.length = RING_CAP;
  st.lastAt = now;
  st.lastCode = code;
  st.overlay = {
    code,
    title: clamp(desc.title, 28),
    hint: clamp(desc.hint, 72),
    at: now,
    count: entry.count,
  };
  st.toastUntil = now + SHOW_MS;
  try {
    const q = state && state.presentationQueue;
    if (q && typeof q.toast === 'function') q.toast(entry.title + ': ' + entry.hint);
  } catch {}
}

export function observeError(input, state) {
  try {
    handleError(input, state);
  } catch {}
  return null;
}

let observerBound = false;
let liveState = null;

function docRef() {
  try {
    return typeof document !== 'undefined' && document ? document : null;
  } catch {
    return null;
  }
}

function observerCtor() {
  try {
    return typeof MutationObserver === 'function' ? MutationObserver : null;
  } catch {
    return null;
  }
}

function observeLineText(text) {
  const code = classifyLine(text);
  if (!code) return;
  observeError({ t: 'err', c: code, s: typeof text === 'string' ? text.trim() : '' }, liveState);
}

function bindObserver(state) {
  if (state) liveState = state;
  if (observerBound) return;
  const doc = docRef();
  if (!doc || typeof doc.getElementById !== 'function') return;
  const log = doc.getElementById('chatLog');
  if (!log) return;
  const MO = observerCtor();
  if (!MO) return;
  try {
    const obs = new MO(list => {
      try {
        const recs = list || [];
        for (let i = 0; i < recs.length; i++) {
          const rec = recs[i];
          if (!rec) continue;
          if (rec.type === 'characterData') {
            observeLineText(rec.target && rec.target.textContent);
            continue;
          }
          const nodes = rec.addedNodes || [];
          for (let j = 0; j < nodes.length; j++) {
            const node = nodes[j];
            if (node) observeLineText(node.textContent);
          }
        }
      } catch {}
    });
    obs.observe(log, { childList: true, subtree: true, characterData: true });
    observerBound = true;
  } catch {}
}

function onSnapshot(state, f) {
  if (!state || state.menu || state.replay || !state.inGame) return;
  bindObserver(state);
  const now = state.now;
  if (st.overlay && typeof now === 'number' && Number.isFinite(now) && now > st.toastUntil) {
    st.overlay = null;
    st.toastUntil = 0;
  }
}

let panelSig = '';
let panelRoot = null;
let lastState = null;

function overlayActive(state) {
  if (!st.overlay) return false;
  const now = state && state.now;
  if (typeof now === 'number' && Number.isFinite(now)) return now <= st.toastUntil;
  return true;
}

function panelSignature(state) {
  const m = mutedNow() ? '1' : '0';
  const entries = st.seen
    .slice(0, 6)
    .map(e => `${e.code}:${e.count}:${e.title}:${e.hint}`)
    .join('\n');
  const o = overlayActive(state) && st.overlay ? `${st.overlay.code}:${st.overlay.count}:${st.overlay.title}:${st.overlay.hint}` : '';
  return `${m}|${entries}|${o}|${state.menu ? '1' : '0'}|${state.replay ? '1' : '0'}`;
}

function toneOf(code) {
  return own(ERROR_HINTS, code) ? ERROR_HINTS[code].tone : 'mute';
}

function mk(doc, tag, text) {
  const node = doc.createElement(tag);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function style(node, props) {
  try {
    for (const k in props) if (own(props, k)) node.style[k] = props[k];
  } catch {}
}

function onClick(node, fn) {
  if (typeof node.addEventListener === 'function') node.addEventListener('click', fn);
  else node.onclick = fn;
}

function clearNode(node) {
  try {
    while (node && node.firstChild && typeof node.removeChild === 'function') node.removeChild(node.firstChild);
  } catch {}
  try {
    if (node) node.textContent = '';
  } catch {}
  try {
    if (node && Array.isArray(node.children)) node.children.length = 0;
  } catch {}
}

function makeButton(doc, label, fn) {
  const btn = mk(doc, 'button', label);
  try {
    btn.type = 'button';
  } catch {}
  if (typeof btn.setAttribute === 'function') btn.setAttribute('type', 'button');
  style(btn, {
    color: TOKENS.ink,
    background: TOKENS.surface,
    border: '1px solid ' + TOKENS.sunken,
    marginRight: '4px',
    cursor: 'pointer',
  });
  onClick(btn, fn);
  return btn;
}

function toggleMute(v) {
  st.muted = !!v;
  saveMuted(st.muted);
  panelSig = '';
  if (lastState) {
    try {
      panel(lastState);
    } catch {}
  }
}

function clearRing() {
  st.seen.length = 0;
  panelSig = '';
  if (lastState) {
    try {
      panel(lastState);
    } catch {}
  }
}

function renderPanel(doc, root, state) {
  clearNode(root);
  const head = mk(doc, 'div', 'Input Errors');
  style(head, { color: TOKENS.ink, fontWeight: 'bold', marginBottom: '2px' });
  root.appendChild(head);
  if (mutedNow()) {
    const msg = mk(doc, 'div', 'Input error hints are muted.');
    style(msg, { color: TOKENS.muted });
    root.appendChild(msg);
    root.appendChild(makeButton(doc, 'Unmute', () => toggleMute(false)));
  } else {
    const list = st.seen.slice(0, 6);
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const row = mk(doc, 'div', `${e.title} — ${e.hint} (x${e.count})`);
      style(row, { color: TONE_TOKENS[toneOf(e.code)] || TOKENS.ink });
      root.appendChild(row);
    }
    const bar = mk(doc, 'div');
    bar.appendChild(makeButton(doc, 'Mute', () => toggleMute(true)));
    bar.appendChild(makeButton(doc, 'Clear', () => clearRing()));
    root.appendChild(bar);
  }
  if (overlayActive(state) && st.overlay) {
    const o = st.overlay;
    const title = clamp(o.title, 28);
    const hint = clamp(o.hint, 72);
    const text = title + ': ' + hint + (o.count > 1 ? ` (x${o.count})` : '');
    const toast = mk(doc, 'div', text);
    toast.id = OVERLAY_ID;
    if (typeof toast.setAttribute === 'function') toast.setAttribute('data-feat-overlay', '1');
    else toast['data-feat-overlay'] = '1';
    style(toast, {
      color: TONE_TOKENS[toneOf(o.code)] || TOKENS.ink,
      background: TOKENS.surface,
      border: '1px solid ' + TOKENS.sunken,
      padding: '2px 6px',
      marginTop: '4px',
    });
    root.appendChild(toast);
  }
}

function panel(state) {
  try {
    if (!state || state.menu || state.replay) return null;
    const doc = docRef();
    if (!doc || typeof doc.getElementById !== 'function') return null;
    bindObserver(state);
    lastState = state;
    const hud = doc.getElementById('hud');
    if (!hud) return null;
    let root = doc.getElementById(ROOT_ID);
    if (!root) {
      root = doc.createElement('div');
      root.id = ROOT_ID;
      hud.appendChild(root);
    }
    const sig = panelSignature(state);
    if (root === panelRoot && panelSig === sig) return root;
    panelRoot = root;
    panelSig = sig;
    renderPanel(doc, root, state);
    return root;
  } catch {
    return null;
  }
}

const inputErrors = {
  id: 'input-errors',
  on: true,
  onSnapshot,
  panel,
};

export default inputErrors;
