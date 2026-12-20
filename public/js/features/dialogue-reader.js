// Client dialogue reader overlay: pages story text queued in snapshot fragment `dialogue-reader`,
// reveals glyphs with hold-to-speed and tap-to-finish/advance keys, draws a bottom text box and
// exposes a small overlay panel with a remembered skip toggle. Read-only on state: never sends.
import { COLORS } from '../tokens.js';
import { READER, readerState, reveal, tap, autoAdvance } from '../../../shared/features/dialogue-reader.js';

export const ID = 'dialogue-reader';
const EL_ID = 'feat-dialogue-reader';
const STORE_KEY = 'pk_dialogue_reader_v1';
const BAD_KEYS = { __proto__: true, constructor: true, prototype: true };
const CONFIRM_CODES = { Space: true, Enter: true, KeyE: true };
const CONFIRM_KEYS = { ' ': true, Enter: true, e: true, E: true };
const PANEL_CSS =
  'box-sizing: border-box; max-width: 420px; margin: 6px auto; padding: 6px 10px; ' +
  'color: var(--pk-ink); background: var(--pk-paper); border: 2px solid var(--pk-trim); ' +
  'border-radius: 6px; font: 11px monospace; pointer-events: auto;';
const UI = {
  reader: null,
  read: 0,
  lastText: '',
  skip: null,
  lastNow: null,
  panelEl: null,
  parts: null,
  panelSig: '',
};

function isObj(v) {
  return !!v && typeof v === 'object';
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function color(key) {
  return isObj(COLORS) && typeof COLORS[key] === 'string' ? COLORS[key] : '';
}

function readSkip() {
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return false;
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return false;
    const obj = JSON.parse(raw);
    return !!(obj && obj.skip === true);
  } catch {
    return false;
  }
}

function skipOn() {
  if (UI.skip == null) UI.skip = readSkip();
  return UI.skip === true;
}

function writeSkip(on) {
  UI.skip = !!on;
  try {
    if (typeof localStorage === 'undefined' || !localStorage) return;
    localStorage.setItem(STORE_KEY, JSON.stringify({ skip: !!on }));
  } catch {}
}

function reduced(state) {
  if (isObj(state) && isObj(state.settings) && typeof state.settings.motion === 'boolean') return state.settings.motion === true;
  try {
    if (typeof matchMedia === 'function') return !!matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {}
  return false;
}

function pageLen(st) {
  const page = st && Array.isArray(st.pages) && st.pages[st.pi];
  return page && typeof page.text === 'string' ? page.text.length : 0;
}

function instant(st) {
  const len = pageLen(st);
  st.shown = len;
  st.done = true;
}

function closeReader() {
  UI.reader = null;
  UI.panelSig = '';
  if (UI.panelEl) UI.panelEl.hidden = true;
}

function rowQueue(state, f) {
  const fragA = isObj(f) && isObj(f[ID]) ? f[ID] : null;
  const fragB = isObj(state) && isObj(state.f) && isObj(state.f[ID]) ? state.f[ID] : null;
  const frag = fragA || fragB;
  if (!frag || !isObj(frag.p) || state.id == null) return null;
  const key = String(state.id);
  if (!key || BAD_KEYS[key]) return null;
  const arr = frag.p[key];
  return Array.isArray(arr) ? arr : null;
}

function openRow(row) {
  const who = row[0] == null ? '' : String(row[0]);
  const text = row[1] == null ? '' : String(row[1]);
  const st = readerState(text);
  if (!st.pages.length) return false;
  UI.reader = { st, who, held: false };
  return true;
}

function stepReader(dt, fast) {
  const r = UI.reader;
  if (!r) return;
  if (fast) instant(r.st);
  else reveal(r.st, dt, r.held);
  if (autoAdvance(r.st, dt) === 'close') {
    closeReader();
    return;
  }
  if (fast) instant(r.st);
}

export function onSnapshot(state, f) {
  try {
    if (!isObj(state)) return;
    const now = Number.isFinite(state.now) ? state.now : null;
    const dt = now != null && UI.lastNow != null ? clamp((now - UI.lastNow) / 1000, 0, 0.1) : 0;
    if (now != null) UI.lastNow = now;
    const fast = reduced(state);
    if (UI.reader) {
      stepReader(dt, fast);
      if (!UI.reader) return;
      const st = UI.reader.st;
      if (skipOn() && st.done && st.pi >= st.pages.length - 1) {
        closeReader();
        return;
      }
    }
    if (UI.reader) return;
    const q = rowQueue(state, f);
    if (!q || !q.length) {
      UI.read = 0;
      UI.lastText = '';
      return;
    }
    let idx = 0;
    if (UI.lastText) {
      const at = q.findIndex(row => Array.isArray(row) && typeof row[1] === 'string' && row[1] === UI.lastText);
      idx = at >= 0 ? at + 1 : 0;
    }
    while (idx < q.length) {
      const row = q[idx];
      idx += 1;
      if (!Array.isArray(row)) continue;
      if (!openRow(row)) continue;
      UI.read = idx;
      UI.lastText = typeof row[1] === 'string' ? row[1] : '';
      if (fast) instant(UI.reader.st);
      return;
    }
    UI.read = idx;
  } catch {}
}

export function keys(state, ev) {
  try {
    if (!isObj(ev) || !UI.reader) return false;
    const r = UI.reader;
    if (ev.code === 'Escape' || ev.key === 'Escape') {
      if (ev.type !== 'keyup') closeReader();
      return true;
    }
    const codeOk = typeof ev.code === 'string' && CONFIRM_CODES[ev.code] === true;
    const keyOk = typeof ev.key === 'string' && CONFIRM_KEYS[ev.key] === true;
    if (!codeOk && !keyOk) return false;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return false;
    if (ev.type === 'keyup') {
      r.held = false;
      return true;
    }
    r.held = true;
    if (ev.repeat) return true;
    const res = tap(r.st);
    if (res === 'close') closeReader();
    else if (reduced(state)) instant(r.st);
    return true;
  } catch {
    return false;
  }
}

function rounded(ctx, x, y, w, h, r) {
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return true;
  }
  if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.quadraticCurveTo === 'function') {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + rr, y);
    ctx.lineTo(x + w - rr, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
    ctx.lineTo(x + w, y + h - rr);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    ctx.lineTo(x + rr, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
    ctx.lineTo(x, y + rr);
    ctx.quadraticCurveTo(x, y, x + rr, y);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    return true;
  }
  return false;
}

function wrapLines(text, maxChars, maxLines) {
  const lines = [];
  const src = typeof text === 'string' ? text : '';
  for (let i = 0; i < src.length && lines.length < maxLines; i += maxChars) lines.push(src.slice(i, i + maxChars));
  return lines;
}

export function drawHud(ctx, state) {
  try {
    if (!ctx || !isObj(state) || !state.inGame || state.menu || state.replay) return;
    const r = UI.reader;
    if (!r) return;
    const st = r.st;
    const page = Array.isArray(st.pages) ? st.pages[st.pi] : null;
    if (!page || typeof page.text !== 'string') return;
    const W = Number.isFinite(state.W) && state.W > 0 ? state.W : ctx.canvas && Number.isFinite(ctx.canvas.width) && ctx.canvas.width > 0 ? ctx.canvas.width : 640;
    const H = Number.isFinite(state.H) && state.H > 0 ? state.H : ctx.canvas && Number.isFinite(ctx.canvas.height) && ctx.canvas.height > 0 ? ctx.canvas.height : 360;
    const boxW = Math.max(40, Math.min(W - 20, 560));
    const boxH = 76;
    const x = Math.max(4, Math.round((W - boxW) / 2));
    const y = Math.max(4, Math.round(H - boxH - 10));
    const shown = Math.max(0, Math.floor(Number.isFinite(st.shown) ? st.shown : 0));
    if (typeof ctx.save === 'function') ctx.save();
    try {
      if (rounded(ctx, x, y, boxW, boxH, 6) && typeof ctx.fill === 'function') {
        ctx.fillStyle = color('paper');
        ctx.fill();
        ctx.strokeStyle = color('trim');
        if (typeof ctx.lineWidth === 'number') ctx.lineWidth = 2;
        if (typeof ctx.stroke === 'function') ctx.stroke();
      } else if (typeof ctx.fillRect === 'function') {
        ctx.fillStyle = color('paper');
        ctx.fillRect(x, y, boxW, boxH);
        ctx.fillStyle = color('trim');
        ctx.fillRect(x, y, boxW, 2);
        ctx.fillRect(x, y + boxH - 2, boxW, 2);
      }
      if (typeof ctx.fillText !== 'function') return;
      const left = x + 12;
      const right = x + boxW - 12;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.font = 'bold 10px monospace';
      ctx.fillStyle = color('inkSoft');
      ctx.fillText(String(r.who || '').slice(0, 24), left, y + 16);
      ctx.textAlign = 'right';
      ctx.fillStyle = color('muted');
      ctx.fillText(`${(Number.isInteger(st.pi) ? st.pi : 0) + 1}/${st.pages.length}`, right, y + 16);
      ctx.textAlign = 'left';
      const chars = Math.max(16, Math.floor((boxW - 24) / 7));
      const lines = wrapLines(page.text, chars, 3);
      ctx.fillStyle = color('ink');
      ctx.font = '10px monospace';
      let rem = shown;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (rem <= 0) break;
        const part = line.slice(0, Math.min(line.length, rem));
        rem -= part.length;
        ctx.fillText(part, left, y + 32 + i * 12);
      }
      ctx.font = '8px monospace';
      if (!st.done) {
        ctx.fillStyle = color('inkSoft');
        ctx.fillText(READER.holdHint, left, y + boxH - 10);
      } else {
        ctx.fillStyle = color('trim');
        ctx.fillText('v', right, y + boxH - 10);
      }
    } finally {
      if (typeof ctx.restore === 'function') ctx.restore();
    }
  } catch {}
}

function makeEl(doc, tag, parent) {
  let el = null;
  try {
    el = typeof doc.createElement === 'function' ? doc.createElement(tag) : null;
  } catch {
    el = null;
  }
  if (!el) return null;
  if (parent && typeof parent.appendChild === 'function') parent.appendChild(el);
  return el;
}

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.panelEl && UI.panelEl.parentNode) return UI.panelEl;
  let root = typeof document.getElementById === 'function' ? document.getElementById(EL_ID) : null;
  if (!root) root = makeEl(document, 'div', null);
  if (!root) return null;
  root.id = EL_ID;
  if (typeof root.setAttribute === 'function') {
    root.setAttribute('data-feat-overlay', '1');
    root.setAttribute('role', 'region');
    root.setAttribute('aria-label', 'Story reader');
  }
  if (root.style) root.style.cssText = PANEL_CSS;
  if (!root.parentNode) {
    const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    const host = hud || document.body || document.documentElement;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(root);
  }
  UI.panelEl = root;
  if (!UI.parts || UI.parts.root !== root) {
    const who = makeEl(document, 'div', root);
    const body = makeEl(document, 'div', root);
    const hint = makeEl(document, 'div', root);
    const label = makeEl(document, 'label', root);
    const skip = makeEl(document, 'input', label);
    const skipText = makeEl(document, 'span', label);
    const close = makeEl(document, 'button', root);
    if (skip) {
      skip.type = 'checkbox';
      if (typeof skip.addEventListener === 'function') {
        skip.addEventListener('change', e => {
          const on = !!(e && e.target ? e.target.checked : skip.checked);
          writeSkip(on);
        });
      }
    }
    if (skipText) skipText.textContent = 'Skip story text';
    if (close) {
      close.type = 'button';
      close.textContent = 'Close';
      if (typeof close.addEventListener === 'function') close.addEventListener('click', () => closeReader());
    }
    UI.parts = { root, who, body, hint, skip, close };
  }
  UI.panelSig = '';
  return root;
}

export function panel(state) {
  try {
    const root = ensurePanel();
    if (!root) return null;
    const r = UI.reader;
    if (!r) {
      root.hidden = true;
      return root;
    }
    const st = r.st;
    const page = Array.isArray(st.pages) && st.pages[st.pi] ? st.pages[st.pi] : { text: '' };
    const shown = Math.max(0, Math.floor(Number.isFinite(st.shown) ? st.shown : 0));
    const shownText = page.text.slice(0, shown);
    const skip = skipOn();
    const sig = `${r.who}|${shownText}|${st.done ? 1 : 0}|${skip ? 1 : 0}|${st.pi}`;
    root.hidden = false;
    if (sig === UI.panelSig && UI.parts) return root;
    UI.panelSig = sig;
    const parts = UI.parts;
    if (!parts) return root;
    if (parts.who) {
      parts.who.textContent = String(r.who || '');
      parts.who.hidden = !r.who;
    }
    if (parts.body) parts.body.textContent = shownText;
    if (parts.hint) {
      parts.hint.textContent = READER.holdHint;
      parts.hint.hidden = !!st.done;
    }
    if (parts.skip) parts.skip.checked = skip;
    if (parts.close) parts.close.hidden = false;
    return root;
  } catch {
    return null;
  }
}

const dialogueReader = { id: ID, on: true, onSnapshot, drawHud, keys, panel };

export default dialogueReader;
