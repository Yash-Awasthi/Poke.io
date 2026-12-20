// Client field-permits feature: compact HUD chip and read-only Field Permits panel.
import { COLORS } from '../tokens.js';

const ID = 'field-permits';
const ROOT_ID = 'feat-field-permits';
const MAX_MASK = 15;
const MAX_CROSSED = 999;
const FONT = "'Press Start 2P', 'Courier New', monospace";

const PERMITS = Object.freeze([
  Object.freeze({ bit: 0, ty: 'water', label: 'Water crossing', keys: ['water', 'sky', 'info'], fallback: '#4b7fa8' }),
  Object.freeze({ bit: 1, ty: 'flying', label: 'Sky crossing', keys: ['flying', 'sky', 'accent'], fallback: '#a9d4f5' }),
  Object.freeze({ bit: 2, ty: 'fire', label: 'Lava crossing', keys: ['fire', 'warn', 'accent'], fallback: '#e07040' }),
  Object.freeze({ bit: 3, ty: 'ground', label: 'Rock crossing', keys: ['ground', 'rock', 'muted'], fallback: '#b08a54' }),
]);

function colorOf(keys, fallback) {
  for (const key of keys) {
    const value = COLORS && COLORS[key];
    if (typeof value === 'string' && value) return value;
  }
  return fallback;
}

const TINT = Object.freeze(PERMITS.map(p => colorOf(p.keys, p.fallback)));
const BG = colorOf(['surface', 'panel', 'ink'], '#1d1830');
const INK = colorOf(['ink', 'text', 'paper'], '#f4effa');
const DIM = colorOf(['muted', 'trim', 'inkSoft'], '#6d6288');

function isObj(v) {
  return v != null && typeof v === 'object';
}

function hasOwn(obj, key) {
  return obj != null && Object.prototype.hasOwnProperty.call(obj, key);
}

function stateKey(state) {
  if (!isObj(state)) return '';
  const raw = state.id != null ? state.id : isObj(state.me) ? state.me.id : null;
  if (raw == null) return '';
  const k = String(raw);
  return k ? k : '';
}

function parseFrag(src, state) {
  if (!isObj(src)) return null;
  if (!hasOwn(src, ID)) return null;
  const frag = src[ID];
  if (!isObj(frag)) return null;
  const on = frag.on;
  if (on !== 0 && on !== 1) return null;
  const key = stateKey(state);
  if (!key) return null;
  let hasRow = false;
  let mask = 0;
  let crossed = 0;
  const rows = frag.p;
  if (isObj(rows) && hasOwn(rows, key) && Array.isArray(rows[key])) {
    const row = rows[key];
    const m = row[0];
    const c = row[1];
    if (Number.isInteger(m) && m >= 0 && m <= MAX_MASK && Number.isInteger(c) && c >= 0 && c <= MAX_CROSSED) {
      hasRow = true;
      mask = m;
      crossed = c;
    }
  }
  return { on, hasRow, mask, crossed, key, sig: on + '|' + (hasRow ? 1 : 0) + '|' + mask + '|' + crossed + '|' + key };
}

const ui = {
  snap: null,
  snapSig: '',
  root: null,
  rootSig: '',
};

function onSnapshot(state, f) {
  const src = arguments.length >= 2 ? f : isObj(state) && isObj(state.f) ? state.f : null;
  const info = parseFrag(src, state);
  const sig = info ? info.sig : '';
  if (sig === ui.snapSig) return;
  ui.snapSig = sig;
  ui.snap = info;
}

function drawHud(ctx, state) {
  if (typeof ctx?.save !== 'function') return;
  const info = ui.snap;
  if (!info || info.on === 0 || !info.hasRow) return;
  const x = 8;
  const y = 8;
  const w = 148;
  const h = 26;
  ctx.save();
  ctx.fillStyle = BG;
  if (typeof ctx.fillRect === 'function') ctx.fillRect(x, y, w, h);
  if (typeof ctx.strokeRect === 'function') {
    ctx.strokeStyle = DIM;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);
  }
  ctx.font = '8px ' + FONT;
  ctx.textBaseline = 'middle';
  for (const p of PERMITS) {
    const lit = ((info.mask >> p.bit) & 1) === 1;
    const px = x + 6 + p.bit * 17;
    const py = y + 6;
    ctx.fillStyle = lit ? TINT[p.bit] : DIM;
    if (typeof ctx.fillRect === 'function') ctx.fillRect(px, py, 12, 12);
    if (lit && typeof ctx.fillText === 'function') {
      ctx.fillStyle = BG;
      ctx.fillText(p.label[0], px + 4, py + 7);
    }
  }
  if (typeof ctx.fillText === 'function') {
    ctx.fillStyle = INK;
    ctx.fillText('Crossed ' + String(info.crossed), x + 78, y + 13);
  }
  if (typeof ctx.restore === 'function') ctx.restore();
}

function makeEl(doc, tag, css, text) {
  const el = doc.createElement(tag);
  if (css && el.style) el.style.cssText = css;
  if (text != null) el.textContent = text;
  return el;
}

function clearEl(el) {
  if (typeof el.innerHTML === 'string') {
    try {
      el.innerHTML = '';
      return;
    } catch {}
  }
  if (Array.isArray(el.children)) {
    el.children.length = 0;
    el.firstChild = null;
    return;
  }
  if (typeof el.removeChild === 'function') {
    while (el.firstChild) el.removeChild(el.firstChild);
  }
}

const ROOT_CSS = [
  'position:fixed',
  'right:8px',
  'top:150px',
  'z-index:45',
  'max-width:240px',
  'padding:6px',
  'background:var(--pk-surface,#1d1830)',
  'color:var(--pk-ink,#f4effa)',
  'border:2px solid var(--pk-trim,#6d6288)',
  'border-radius:6px',
  'font:10px ' + FONT,
  'box-sizing:border-box',
].join(';');

const TITLE_CSS = 'margin-bottom:4px;color:var(--pk-accent,#f6d36b);';
const ROW_CSS = 'line-height:14px;';
const OFF_CSS = 'line-height:14px;color:var(--pk-warn,#f3d37a);';

function panel(state) {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  const doc = document;
  const info = isObj(state) && isObj(state.f) ? parseFrag(state.f, state) : ui.snap;
  if (!info) return null;
  if (info.on !== 0 && !info.hasRow) return null;
  const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
  if (!hud || typeof hud.appendChild !== 'function') return null;
  if (!ui.root) {
    const root = doc.createElement('div');
    root.id = ROOT_ID;
    if (typeof root.setAttribute === 'function') root.setAttribute('data-feat-overlay', '1');
    if (root.style) root.style.cssText = ROOT_CSS;
    ui.root = root;
    hud.appendChild(root);
  }
  if (ui.rootSig === info.sig) return ui.root;
  ui.rootSig = info.sig;
  clearEl(ui.root);
  ui.root.appendChild(makeEl(doc, 'div', TITLE_CSS, 'Field Permits'));
  if (info.on === 0) ui.root.appendChild(makeEl(doc, 'div', OFF_CSS, 'permits off'));
  for (const p of PERMITS) {
    const lit = info.on === 1 && ((info.mask >> p.bit) & 1) === 1;
    const row = makeEl(doc, 'div', ROW_CSS, p.label + ': ' + (lit ? 'on' : 'off'));
    if (typeof row.setAttribute === 'function') {
      row.setAttribute('data-bit', String(p.bit));
      row.setAttribute('data-state', lit ? 'on' : 'off');
    }
    ui.root.appendChild(row);
  }
  if (info.hasRow) ui.root.appendChild(makeEl(doc, 'div', ROW_CSS, 'Crossed: ' + String(info.crossed)));
  return ui.root;
}

export default {
  id: ID,
  on: true,
  onSnapshot,
  drawHud,
  panel,
};
