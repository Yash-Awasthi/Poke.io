// Item snatch client: a compact HUD chip and a read-only panel fed by the shared
// `item-snatch` snapshot fragment. Reads only state.f / state.id / state.me.id, never
// sends input, never mutates state and never touches storage or the DOM while drawing.
import { COLORS } from '../tokens.js';

const FRAG_KEY = 'item-snatch';
const PANEL_ID = 'feat-item-snatch';
const MAX_INT = 9999;
const STR_MAX = 24;
const CHIP_W = 150;
const CHIP_H = 22;

const UI = {
  key: '',
  id: null,
  row: null,
  last: null,
  el: null,
  text: '',
};

function finiteInt(v) {
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(MAX_INT, Math.floor(n));
}

function cleanStr(v) {
  if (typeof v !== 'string') return '';
  return v.length > STR_MAX ? v.slice(0, STR_MAX) : v;
}

function localIds(state) {
  const ids = [];
  if (state.id != null) ids.push(String(state.id));
  const me = state.me;
  if (me && typeof me === 'object' && me.id != null) {
    const s = String(me.id);
    if (ids.indexOf(s) === -1) ids.push(s);
  }
  return ids;
}

function fragmentOf(state, f) {
  if (f && typeof f === 'object' && f[FRAG_KEY] !== undefined) return f[FRAG_KEY];
  if (state && typeof state === 'object' && state.f && typeof state.f === 'object') return state.f[FRAG_KEY];
  return null;
}

function parseFragment(state, f) {
  if (!state || typeof state !== 'object') return null;
  const frag = fragmentOf(state, f);
  if (!frag || typeof frag !== 'object') return null;
  const rows = frag.p;
  if (!rows || typeof rows !== 'object') return null;
  const ids = localIds(state);
  if (ids.length === 0) return null;
  let raw = null;
  for (let i = 0; i < ids.length; i++) {
    const candidate = rows[ids[i]];
    if (Array.isArray(candidate) && candidate.length >= 3) {
      raw = candidate;
      break;
    }
  }
  if (!raw) return null;
  const row = [finiteInt(raw[0]), finiteInt(raw[1]), finiteInt(raw[2])];
  let last = null;
  if (frag.l && typeof frag.l === 'object') {
    const item = cleanStr(frag.l.item);
    const q = cleanStr(frag.l.q);
    if (item || q) last = { q, item };
  }
  return { row, last };
}

// Per-frame fragment read for the local player; memoised by the joined row string so
// steady-state frames do not reallocate a row when nothing changed.
export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') {
    UI.key = '';
    UI.id = null;
    UI.row = null;
    UI.last = null;
    return;
  }
  const parsed = parseFragment(state, f);
  const id = state.id != null ? state.id : state.me && state.me.id != null ? state.me.id : null;
  if (!parsed) {
    UI.key = '';
    UI.id = id;
    UI.row = null;
    UI.last = null;
    return;
  }
  const lastKey = parsed.last ? parsed.last.q + ':' + parsed.last.item : '';
  const key = [String(id), parsed.row[0], parsed.row[1], parsed.row[2], lastKey].join('|');
  if (key === UI.key && UI.row && UI.id === id) return;
  UI.key = key;
  UI.id = id;
  UI.row = parsed.row;
  UI.last = parsed.last;
}

function current(state) {
  if (!state || typeof state !== 'object') return null;
  const fresh = parseFragment(state);
  if (fresh) return fresh;
  if (!UI.row || UI.id == null) return null;
  const ids = localIds(state);
  return ids.indexOf(String(UI.id)) !== -1 ? { row: UI.row, last: UI.last } : null;
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.save !== 'function' || !state || typeof state !== 'object') return;
  const cur = current(state);
  if (!cur) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W >= 120) || !(H > 0)) return;
  const item = cur.last && cur.last.item ? ' · ' + cur.last.item.slice(0, 12) : '';
  const label = 'SNATCH ' + cur.row[0] + item;
  const x = 12;
  const y = Math.max(8, Math.min(H - (CHIP_H + 8), 100));
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, CHIP_W, CHIP_H);
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 1.5;
    if (typeof ctx.strokeRect === 'function') ctx.strokeRect(x + 0.75, y + 0.75, CHIP_W - 1.5, CHIP_H - 1.5);
    ctx.beginPath();
    if (typeof ctx.arc === 'function') ctx.arc(x + 11, y + CHIP_H / 2, 5, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.gold;
    if (typeof ctx.fill === 'function') ctx.fill();
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.onDark;
    if (typeof ctx.fillText === 'function') ctx.fillText(label, x + 21, y + CHIP_H / 2);
  } finally {
    ctx.restore();
  }
}

function stylePanel(el) {
  if (!el || !el.style) return;
  el.style.background = COLORS.paper;
  el.style.color = COLORS.ink;
  el.style.border = '2px solid ' + COLORS.trim;
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.maxWidth = '260px';
  el.style.boxSizing = 'border-box';
  el.style.whiteSpace = 'pre-line';
  el.style.pointerEvents = 'none';
}

function ensurePanel() {
  try {
    if (typeof document === 'undefined' || !document) return null;
    if (typeof document.createElement !== 'function') return null;
    let el = typeof document.getElementById === 'function' ? document.getElementById(PANEL_ID) : null;
    if (!el) {
      el = document.createElement('div');
      if (!el) return null;
      el.id = PANEL_ID;
    }
    if (UI.el !== el) {
      UI.el = el;
      UI.text = '';
    }
    if (typeof el.setAttribute === 'function') {
      const overlay = typeof el.getAttribute === 'function' ? el.getAttribute('data-feat-overlay') : null;
      if (overlay !== '1') el.setAttribute('data-feat-overlay', '1');
      if (typeof el.getAttribute !== 'function' || el.getAttribute('role') == null) el.setAttribute('role', 'status');
      if (typeof el.getAttribute !== 'function' || el.getAttribute('aria-label') == null) el.setAttribute('aria-label', 'Item Snatch');
    }
    stylePanel(el);
    if (!el.parentNode) {
      const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
      if (!host || typeof host.appendChild !== 'function') return null;
      host.appendChild(el);
    }
    return el;
  } catch {
    return null;
  }
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return null;
  if (!state || typeof state !== 'object') return null;
  const cur = parseFragment(state);
  if (!cur) return null;
  const el = ensurePanel();
  if (!el) return null;
  const row = cur.row;
  const last = cur.last;
  const lastLine = last ? 'Last: ' + (last.item || '?') + ' from ' + (last.q || '?') : 'Last: none';
  const text = ['Item Snatch', 'Stole ' + row[0] + ' · Denied ' + row[1] + ' · Healed ' + row[2], lastLine].join('\n');
  if (text !== UI.text) {
    UI.text = text;
    if ('textContent' in el) el.textContent = text;
    else el.innerText = text;
  }
  return el;
}

export default { id: 'item-snatch', on: true, onSnapshot, drawHud, panel };
