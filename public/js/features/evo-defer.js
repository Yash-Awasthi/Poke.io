// Client half of evo-defer: HUD chip and dock panel for a pending evolution choice.
// Reads only state.f['evo-defer']; sends only paired ops { op: 'evolve' } / { op: 'defer' }.
import { COLORS } from '../tokens.js';

const ID = 'evo-defer';
const ROOT_ID = 'feat-evo-defer';
const FONT = 'bold 12px sans-serif';
const UI = { row: null, on: false, state: null, el: null, sig: '', sentKey: '', sentOp: '' };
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

function speciesName(state, sp) {
  const key = String(sp);
  const s = state && state.snap;
  const maps = [s && s.species, s && s.sp, s && s.data && s.data.species, state && state.data && state.data.species];
  for (const m of maps) {
    if (!m || typeof m !== 'object') continue;
    const hit = Array.isArray(m) ? m[sp] : m[key];
    if (typeof hit === 'string' && hit.trim()) return clip(hit, 16);
  }
  return clip(key, 16) || '?';
}

// Merged shared snapshot: { on: 0|1, p: { [id]: [pending(0|1), toSp, lvl, offered] } }.
// The shared row has no wall-clock countdown (leftSec); the chip shows target/lvl/offered only.
function parse(f, id) {
  if (id == null || !f || typeof f !== 'object') return { on: false, row: null };
  const frag = f[ID];
  if (!frag || typeof frag !== 'object') return { on: false, row: null };
  const on = !!frag.on;
  const map = frag.p && typeof frag.p === 'object' ? frag.p : null;
  const raw = map ? map[String(id)] : null;
  if (!Array.isArray(raw) || raw.length < 4) return { on, row: null };
  if (!Number.isFinite(Number(raw[0]))) return { on, row: null };
  const toSp = clip(raw[1], 32);
  if (!Number.isFinite(Number(raw[2])) || !Number.isFinite(Number(raw[3]))) return { on, row: null };
  return {
    on,
    row: {
      pending: !!Number(raw[0]),
      toSp,
      lvl: intIn(raw[2], 0, 9999),
      offered: intIn(raw[3], 0, 999),
    },
  };
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') {
    UI.row = null;
    UI.on = false;
    return;
  }
  UI.state = state;
  const parsed = parse(f, state.id);
  UI.on = parsed.on;
  UI.row = parsed.row;
  if (!UI.row) {
    UI.sentKey = '';
    UI.sentOp = '';
  }
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (!state || typeof state !== 'object' || state.id == null || !state.me) return;
  if (state.menu === true || state.replay === true) return;
  const row = UI.row;
  if (!row || !row.pending) return;
  const W = Number.isFinite(state.W) && state.W > 0 ? state.W : (ctx.canvas && ctx.canvas.width) || 0;
  const H = Number.isFinite(state.H) && state.H > 0 ? state.H : (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W >= 160) || !(H > 0)) return;
  const text = clip('Evolve ' + speciesName(state, row.toSp) + '? L' + row.lvl, 44);
  const margin = Math.max(8, Math.min(16, Math.round(Math.min(W, H) * 0.03)));
  const x = margin;
  const y = Math.max(margin, H - margin - 44);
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

function rowKey(row) {
  return row ? row.toSp + '|' + row.lvl + '|' + row.offered : '';
}

function sendOp(op) {
  const s = UI.state;
  if (!canSend(s)) return;
  const row = UI.row;
  if (!row || !row.pending) return;
  if (op !== 'evolve' && op !== 'defer') return;
  const key = rowKey(row);
  if (UI.sentKey === key && UI.sentOp === op) return;
  UI.sentKey = key;
  UI.sentOp = op;
  s.send({ f: ID, op });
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

function render(root, state, row, on) {
  root.textContent = '';
  const sp = speciesName(state, row.toSp || '?');
  add(root, mk('div', 'Evo Defer'));
  add(root, mk('div', row.pending ? 'Evolve ' + sp + '? L' + row.lvl : 'No pending evolution'));
  add(root, mk('div', 'Offered: ' + row.offered + (on ? ' - active' : ' - off')));
  const ok = canSend(state) && row.pending;
  button(root, 'Defer', !ok, () => sendOp('defer'));
  button(root, 'Evolve', !ok, () => sendOp('evolve'));
}

export function panel(state) {
  if (state && typeof state === 'object') UI.state = state;
  const st = state && typeof state === 'object' ? state : UI.state;
  const root = ensureRoot();
  if (!root) return null;
  const parsed = st && st.f && typeof st.f === 'object' ? parse(st.f, st.id) : { on: UI.on, row: UI.row };
  const row = parsed.row;
  const on = parsed.on;
  if (!row) {
    root.hidden = true;
    root.textContent = '';
    UI.sig = '';
    return null;
  }
  const sig = [speciesName(st, row.toSp || '?'), row.pending ? 1 : 0, row.lvl, row.offered, on ? 1 : 0, canSend(st) ? 1 : 0].join('|');
  if (UI.sig !== sig) {
    UI.sig = sig;
    render(root, st, row, on);
  }
  root.hidden = false;
  return root;
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
