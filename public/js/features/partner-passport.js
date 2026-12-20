// Client half of partner-passport: compact passport summary panel with a local Copy button.
// Reads only state.f['partner-passport']; never sends shared ops.
import { COLORS } from '../tokens.js';

const ID = 'partner-passport';
const ROOT_ID = 'feat-partner-passport';
const UI = { row: null, state: null, el: null, sig: '', copied: '' };
const STYLE =
  'color:' + COLORS.ink + ';background:' + COLORS.surface + ';border:2px solid ' + COLORS.trim + ';padding:6px 8px;font:12px sans-serif;border-radius:4px;max-width:320px;white-space:pre-line;';

function intIn(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  const i = Math.trunc(n);
  return i < lo ? lo : i > hi ? hi : i;
}

function clip(v, n) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, n);
}

// Merged shared snapshot: { p: { [id]: [total, distinct, bondSum] } } (max 6 humans).
function rowFrom(f, id) {
  if (id == null || !f || typeof f !== 'object') return null;
  const frag = f[ID];
  const map = frag && typeof frag === 'object' ? frag.p : null;
  if (!map || typeof map !== 'object') return null;
  const raw = map[String(id)];
  if (!Array.isArray(raw) || raw.length < 3) return null;
  if (!Number.isFinite(Number(raw[0])) || !Number.isFinite(Number(raw[1])) || !Number.isFinite(Number(raw[2]))) return null;
  const total = intIn(raw[0], 0, 9999);
  const distinct = intIn(raw[1], 0, 9999);
  const bond = intIn(raw[2], 0, 9999);
  return { total, distinct, bond, code: clip('P' + id + '-' + total + '-' + distinct + '-' + bond, 24) };
}

function displayName(state, id) {
  const me = state && state.me;
  if (me && typeof me === 'object' && typeof me.name === 'string' && me.name.trim()) return clip(me.name, 20);
  if (typeof me === 'string' && me.trim()) return clip(me, 20);
  const p = state && state.snap && state.snap.p;
  if (Array.isArray(p)) {
    for (const r of p) {
      if (r && typeof r === 'object' && (r.i === id || r.id === id) && typeof r.name === 'string' && r.name.trim()) return clip(r.name, 20);
    }
  }
  return clip('Partner ' + id, 20);
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') {
    UI.row = null;
    UI.copied = '';
    return;
  }
  UI.state = state;
  UI.row = rowFrom(f, state.id);
  if (!UI.row) UI.copied = '';
}

function mk(tag, text) {
  const d = typeof document !== 'undefined' ? document : null;
  if (!d || typeof d.createElement !== 'function') return null;
  const e = d.createElement(tag);
  if (e && text != null) e.textContent = String(text);
  return e;
}

function add(root, child) {
  if (root && child && typeof root.appendChild === 'function') root.appendChild(child);
}

function onClick(el, fn) {
  if (!el) return;
  if (typeof el.addEventListener === 'function') el.addEventListener('click', fn);
  else el.onclick = fn;
}

function ensureRoot() {
  const d = typeof document !== 'undefined' ? document : null;
  if (!d || typeof d.getElementById !== 'function' || typeof d.createElement !== 'function') return null;
  const hud = d.getElementById('hud');
  if (!hud || typeof hud.appendChild !== 'function') return null;
  let root = d.getElementById(ROOT_ID);
  if (root && root.parentNode !== hud) root = null;
  if (!root) {
    root = d.createElement('div');
    root.id = ROOT_ID;
    if (typeof root.setAttribute === 'function') root.setAttribute('aria-live', 'polite');
    if (root.style) root.style.cssText = STYLE;
    hud.appendChild(root);
    UI.sig = '';
  }
  UI.el = root;
  return root;
}

function copyCode(code, sig, btn) {
  if (!code) return;
  UI.copied = sig;
  if (btn) btn.textContent = 'Copied';
  try {
    const nav = typeof navigator !== 'undefined' ? navigator : null;
    const cb = nav && nav.clipboard;
    if (cb && typeof cb.writeText === 'function') {
      const p = cb.writeText(String(code));
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
  } catch {}
}

function render(root, state, id, row, sig) {
  root.textContent = '';
  add(root, mk('div', 'Partner Passport'));
  add(root, mk('div', 'Name: ' + displayName(state, id)));
  add(root, mk('div', 'Stamps: ' + row.total + ' - Species: ' + row.distinct));
  add(root, mk('div', 'Bond: ' + row.bond));
  add(root, mk('div', 'Code: ' + row.code));
  const btn = mk('button', UI.copied === sig ? 'Copied' : 'Copy');
  if (btn) {
    btn.type = 'button';
    if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-label', 'Copy passport code');
    btn.disabled = !row.code;
    onClick(btn, () => copyCode(row.code, sig, btn));
    add(root, btn);
  }
}

export function panel(state) {
  if (state && typeof state === 'object') UI.state = state;
  const st = state && typeof state === 'object' ? state : UI.state;
  const root = ensureRoot();
  if (!root) return null;
  const row = st && st.f && typeof st.f === 'object' ? rowFrom(st.f, st.id) : UI.row;
  if (!row) {
    root.hidden = true;
    root.textContent = '';
    UI.sig = '';
    UI.copied = '';
    return null;
  }
  const id = st && st.id != null ? st.id : '';
  const sig = [displayName(st, id), row.total, row.distinct, row.bond, row.code].join('|');
  if (UI.sig !== sig) {
    if (UI.copied !== sig) UI.copied = '';
    UI.sig = sig;
    render(root, st, id, row, sig);
  }
  root.hidden = false;
  return root;
}

export default { id: ID, on: true, onSnapshot, panel };
