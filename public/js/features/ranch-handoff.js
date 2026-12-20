// Client half of ranch-handoff: HUD chip and dock panel for the player's ranch box.
// Reads only state.f['ranch-handoff']; sends only paired ops { op: 'deposit', idx } / { op: 'take', idx }.
import { COLORS } from '../tokens.js';

const ID = 'ranch-handoff';
const ROOT_ID = 'feat-ranch-handoff';
const MAX_ROWS = 4;
const FONT = 'bold 12px sans-serif';
const UI = { rows: [], state: null, el: null, sig: '' };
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

// Merged shared snapshot: { b: [[pid, sp, lvl, qLen], ...] } (flattened box rows, max 6).
function rowsFrom(f, id) {
  if (id == null || !f || typeof f !== 'object') return [];
  const frag = f[ID];
  const list = frag && typeof frag === 'object' ? frag.b : null;
  if (!Array.isArray(list)) return [];
  const me = String(id);
  const rows = [];
  for (let i = 0; i < list.length && rows.length < MAX_ROWS; i++) {
    const r = list[i];
    if (!Array.isArray(r) || r.length < 4) continue;
    if (r[0] == null || String(r[0]) !== me) continue;
    rows.push({
      pid: clip(r[0], 16),
      sp: clip(r[1], 16) || '?',
      lvl: intIn(r[2], 0, 999),
      qLen: intIn(r[3], 0, 99),
    });
  }
  return rows;
}

function partyOf(state) {
  const party = state && state.me && Array.isArray(state.me.party) ? state.me.party : null;
  if (!party) return [];
  const out = [];
  for (let i = 1; i < party.length && out.length < 5; i++) {
    const mon = party[i] || {};
    out.push({ idx: i, sp: clip(mon.sp, 16) || 'partner', lvl: intIn(mon.lvl, 0, 999) });
  }
  return out;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') {
    UI.rows = [];
    return;
  }
  UI.state = state;
  UI.rows = rowsFrom(f, state.id);
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (!state || typeof state !== 'object' || state.id == null || !state.me) return;
  if (state.menu === true || state.replay === true) return;
  if (!UI.rows.length) return;
  const W = Number.isFinite(state.W) && state.W > 0 ? state.W : (ctx.canvas && ctx.canvas.width) || 0;
  const H = Number.isFinite(state.H) && state.H > 0 ? state.H : (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W >= 160) || !(H > 0)) return;
  const first = UI.rows[0];
  const text = clip('Ranch: ' + UI.rows.length + ' away - ' + first.sp + ' L' + first.lvl, 44);
  const margin = Math.max(8, Math.min(16, Math.round(Math.min(W, H) * 0.03)));
  const x = margin;
  const y = Math.max(margin, H - margin - 22);
  const w = Math.min(240, text.length * 6 + 16);
  const h = 22;
  if (typeof ctx.save === 'function') ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = COLORS.gold;
    ctx.font = FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + 8, y + h / 2);
  } finally {
    if (typeof ctx.restore === 'function') ctx.restore();
  }
}

function canSend(state) {
  return !!state && state.inGame === true && typeof state.send === 'function' && state.menu !== true && state.replay !== true && state.spectating !== true;
}

function sendOp(op, idx) {
  const s = UI.state;
  if (!canSend(s)) return;
  if (op !== 'deposit' && op !== 'take') return;
  if (!Number.isFinite(Number(idx))) return;
  s.send({ f: ID, op, idx: Math.trunc(Number(idx)) });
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

function button(root, label, disabled, fn) {
  const btn = mk('button', label);
  if (!btn) return;
  btn.type = 'button';
  if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-label', label);
  btn.disabled = !!disabled;
  onClick(btn, fn);
  add(root, btn);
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

function render(root, state, rows, party) {
  root.textContent = '';
  add(root, mk('div', 'Ranch Handoff'));
  add(root, mk('div', 'In ranch: ' + rows.length + '/6'));
  const ok = canSend(state);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    add(root, mk('div', 'Partner ' + r.sp + ' L' + r.lvl + ' - queue ' + r.qLen));
    button(root, 'Take ' + r.sp, !ok, () => sendOp('take', i));
  }
  if (!party.length) {
    button(root, 'Deposit bench partner', !ok, () => sendOp('deposit', 1));
  } else {
    for (const p of party) {
      button(root, 'Deposit ' + p.sp + ' L' + p.lvl, !ok, () => sendOp('deposit', p.idx));
    }
  }
}

export function panel(state) {
  if (state && typeof state === 'object') UI.state = state;
  const st = state && typeof state === 'object' ? state : UI.state;
  const root = ensureRoot();
  if (!root) return null;
  const rows = st && st.f && typeof st.f === 'object' ? rowsFrom(st.f, st.id) : UI.rows;
  if (!rows.length) {
    root.hidden = true;
    root.textContent = '';
    UI.sig = '';
    return null;
  }
  const party = partyOf(st);
  const rsig = rows.map(r => r.sp + ':' + r.lvl + ':' + r.qLen).join(',');
  const psig = party.map(p => p.idx + ':' + p.sp + ':' + p.lvl).join(',');
  const sig = [rsig, psig, canSend(st) ? 1 : 0].join('|');
  if (UI.sig !== sig) {
    UI.sig = sig;
    render(root, st, rows, party);
  }
  root.hidden = false;
  return root;
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
