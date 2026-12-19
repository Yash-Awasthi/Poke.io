import { COLORS } from '../tokens.js';

export const SLOTS = 4;
export const CD_MAX = 4;
export const TITLE = 'Slot Cast — click a slot or press \\ · [ ] select';
export const RULE = 'Each button casts that move slot once at your current aim; a cooling slot shows its seconds.';
export const ARIA = 'Move slots';
export const KEY_HINT = '[ ] select · \\ cast';

const ID = 'slot-cast';
const PANEL_ID = 'feat-slot-cast';

const UI = {
  t: -1,
  id: null,
  row: null,
  sel: 0,
  html: '',
  el: null,
  btns: [],
  bound: false,
  state: null,
  sig: '',
  msgEl: null,
  rowEl: null,
};

function css(el, props) {
  if (!el || !el.style) return el;
  for (const k of Object.keys(props)) {
    try {
      el.style[k] = props[k];
    } catch (_) {
      /* ignore style assignment failures on fake elements */
    }
  }
  return el;
}

function makeEl(tag, props) {
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  const el = document.createElement(tag);
  if (tag === 'button') el.type = 'button';
  if (props) css(el, props);
  return el;
}

function appendTo(parent, child) {
  if (!parent || !child) return;
  if (typeof parent.appendChild === 'function') parent.appendChild(child);
}

function clampSel() {
  const n = Number(UI.sel);
  UI.sel = Number.isFinite(n) ? Math.min(SLOTS - 1, Math.max(0, Math.trunc(n))) : 0;
}

function clearRowEl() {
  UI.btns = [];
  const el = UI.rowEl;
  if (!el) return;
  if (typeof el.replaceChildren === 'function') el.replaceChildren();
  else if ('textContent' in el) el.textContent = '';
}

function resetUI(state) {
  UI.t = -1;
  UI.id = state && state.id !== undefined ? state.id : null;
  UI.row = null;
  UI.html = '';
  UI.sig = '';
  UI.btns = [];
  clampSel();
  clearRowEl();
}

function validRow(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const srcCd = raw.cd;
  const srcMv = raw.mv;
  if (!Array.isArray(srcCd) || !Array.isArray(srcMv)) return null;
  if (srcCd.length !== SLOTS || srcMv.length !== SLOTS) return null;
  const cd = [];
  const mv = [];
  for (let i = 0; i < SLOTS; i++) {
    const v = srcCd[i];
    const s = srcMv[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    if (typeof s !== 'string') return null;
    cd.push(Math.max(0, v));
    mv.push(s.slice(0, 16));
  }
  return { cd, mv };
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') {
    UI.state = state || null;
    return;
  }
  const snapT = state.snap && typeof state.snap === 'object' ? state.snap.t : undefined;
  const t = Number.isFinite(snapT) ? snapT : null;
  const nextId = state.id !== undefined ? state.id : null;
  if (nextId !== UI.id || (t !== null && t < UI.t)) resetUI(state);
  UI.id = nextId;
  if (t !== null) UI.t = t;
  UI.state = state;
  clampSel();
  const src = f ? f[ID] : null;
  const raw = src && src.p && state.id !== null && state.id !== undefined ? src.p[state.id] : null;
  UI.row = validRow(raw);
}

export function localReady() {
  const st = UI.state;
  return !!(UI.row && UI.row.cd[UI.sel] <= 0 && st && st.me && !st.me.d);
}

export function sendCast(state, slot) {
  if (!state || typeof state.send !== 'function') return false;
  if (!state.me || state.me.d || state.me.id === null || state.me.id === undefined) return false;
  if (!UI.row) return false;
  if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot > SLOTS - 1) return false;
  if (UI.row.cd[slot] > 0) return true;
  const aim = Number.isFinite(state.me.a) ? state.me.a : 0;
  try {
    state.send({ f: ID, op: 'cast', slot, aim });
  } catch (_) {
    return false;
  }
  return true;
}

export const keys = {
  BracketLeft(state, ev) {
    if (!state || !state.me) return false;
    UI.sel = (UI.sel + SLOTS - 1) % SLOTS;
    return true;
  },
  BracketRight(state, ev) {
    if (!state || !state.me) return false;
    UI.sel = (UI.sel + 1) % SLOTS;
    return true;
  },
  Backslash(state, ev) {
    if (ev && ev.repeat) return true;
    if (!state || !state.me || state.me.d || state.me.id === null || state.me.id === undefined) return false;
    return sendCast(state, UI.sel);
  },
};

function roundedRect(ctx, x, y, w, h, r) {
  if (typeof ctx.beginPath !== 'function' || typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function') return false;
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  if (typeof ctx.quadraticCurveTo === 'function') {
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
  } else {
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
  }
  if (typeof ctx.closePath === 'function') ctx.closePath();
  return true;
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id === null || state.id === undefined) return;
  if (!UI.row || !state.me || state.me.d) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!Number.isFinite(W) || !Number.isFinite(H) || W < 300 || H <= 0) return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  const sw = Math.min(260, W - 32);
  const cw = (sw - 18) / 4;
  const x0 = (W - sw) / 2;
  const y = H - 56;
  const row = UI.row;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    if (roundedRect(ctx, x0, y, sw, 32, 4) && typeof ctx.fill === 'function') ctx.fill();
    ctx.textBaseline = 'middle';
    ctx.font = '11px sans-serif';
    for (let i = 0; i < SLOTS; i++) {
      const cx = x0 + 3 + i * (cw + 4);
      const cy = y + 3;
      const ch = 26;
      const cd = Number.isFinite(row.cd[i]) ? Math.max(0, row.cd[i]) : 0;
      const selected = i === UI.sel;
      ctx.fillStyle = COLORS.surface;
      ctx.fillRect(cx, cy, cw, ch);
      if (typeof ctx.strokeRect === 'function') {
        ctx.lineWidth = selected ? 2 : 1;
        ctx.strokeStyle = selected ? COLORS.gold : COLORS.trim;
        ctx.strokeRect(cx, cy, cw, ch);
      }
      if (cd > 0) {
        const frac = Math.min(1, cd / CD_MAX);
        const oh = ch * frac;
        ctx.fillStyle = COLORS.cdMask;
        ctx.fillRect(cx, cy + ch - oh, cw, oh);
      }
      const mv = row.mv[i] || '';
      const label = `${i + 1} ${mv.slice(0, 8)}`;
      ctx.fillStyle = cd > 0 ? COLORS.muted : COLORS.green;
      ctx.textAlign = 'left';
      const maxLabelW = cd > 0 ? Math.max(8, cw - 32) : Math.max(8, cw - 8);
      ctx.fillText(label, cx + 4, cy + ch / 2, maxLabelW);
      if (cd > 0) {
        ctx.fillStyle = COLORS.paper;
        ctx.textAlign = 'right';
        ctx.fillText(`${cd.toFixed(1)}s`, cx + cw - 4, cy + ch / 2);
      }
    }
  } finally {
    ctx.restore();
  }
}

function ensureRoot() {
  if (UI.el && UI.el.isConnected !== false) return UI.el;
  if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
  let host = null;
  if (typeof document.getElementById === 'function') host = document.getElementById('hud');
  if (!host) host = document.body || null;
  if (!host || typeof host.appendChild !== 'function') return null;
  const el = document.createElement('div');
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-label', ARIA);
  }
  css(el, {
    background: COLORS.paper,
    color: COLORS.ink,
    border: `1px solid ${COLORS.trim}`,
    padding: '7px',
    font: '12px sans-serif',
    borderRadius: '4px',
    maxWidth: '320px',
    boxSizing: 'border-box',
    margin: '4px 0',
    lineHeight: '1.35',
  });
  const title = makeEl('div', { fontWeight: 'bold', color: COLORS.ink, marginBottom: '2px' });
  if (title) title.textContent = TITLE;
  const rule = makeEl('div', { color: COLORS.muted, fontSize: '11px', marginBottom: '4px' });
  if (rule) rule.textContent = RULE;
  const msg = makeEl('div', { color: COLORS.muted, fontSize: '11px', margin: '2px 0 4px', minHeight: '14px' });
  const row = makeEl('div', { display: 'flex', gap: '4px', flexWrap: 'wrap', alignItems: 'center' });
  if (row && typeof row.setAttribute === 'function') row.setAttribute('aria-label', ARIA);
  appendTo(el, title);
  appendTo(el, rule);
  appendTo(el, msg);
  appendTo(el, row);
  UI.el = el;
  UI.msgEl = msg;
  UI.rowEl = row;
  UI.btns = [];
  UI.sig = '';
  UI.html = '';
  UI.bound = true;
  appendTo(host, el);
  return el;
}

function clearButtons() {
  if (UI.sig === '' && UI.btns.length === 0) return;
  UI.sig = '';
  clearRowEl();
}

function rebuildButtons() {
  const el = UI.rowEl;
  if (!el) {
    UI.btns = [];
    return;
  }
  if (typeof el.replaceChildren === 'function') el.replaceChildren();
  else if ('textContent' in el) el.textContent = '';
  const btns = [];
  for (let i = 0; i < SLOTS; i++) {
    const b = document.createElement('button');
    b.className = 'btn small';
    b.type = 'button';
    const onClick = () => {
      const st = UI.state;
      sendCast(st, i);
      UI.sel = i;
    };
    if (typeof b.addEventListener === 'function') b.addEventListener('click', onClick);
    else b.onclick = onClick;
    css(b, {
      padding: '3px 6px',
      borderRadius: '3px',
      fontSize: '12px',
      fontFamily: 'sans-serif',
      background: COLORS.surface,
      color: COLORS.ink,
      border: `1px solid ${COLORS.trim}`,
      cursor: 'pointer',
    });
    appendTo(el, b);
    btns.push(b);
  }
  UI.btns = btns;
}

function syncButtons(state) {
  const row = UI.row;
  if (!row || !UI.rowEl) return;
  const coolMask = row.cd.map(v => (v > 0 ? 1 : 0)).join('');
  const sig = row.mv.join('\u0001') + '|' + coolMask;
  if (UI.sig !== sig || UI.btns.length !== SLOTS) {
    rebuildButtons();
    UI.sig = sig;
  }
  const dead = !!(state.me && state.me.d);
  for (let i = 0; i < SLOTS; i++) {
    const b = UI.btns[i];
    if (!b) continue;
    const cd = row.cd[i];
    const cool = cd > 0;
    const text = `${i + 1} ${row.mv[i]}${cool ? ` (${cd}s)` : ''}`;
    if (b.textContent !== text) b.textContent = text;
    const dis = cool || dead;
    if (b.disabled !== dis) b.disabled = dis;
    if (b.style) {
      const sel = i === UI.sel;
      b.style.background = cool ? COLORS.cdMask : COLORS.surface;
      b.style.color = dead ? COLORS.red : cool ? COLORS.onDark : COLORS.ink;
      b.style.border = `${sel ? 2 : 1}px solid ${sel ? COLORS.gold : COLORS.trim}`;
      b.style.cursor = dis ? 'default' : 'pointer';
      b.style.opacity = dis && !cool && !dead ? '0.7' : '1';
    }
  }
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const st = state && typeof state === 'object' ? state : {};
  UI.state = st;
  clampSel();
  const el = ensureRoot();
  if (!el) return;
  const me = st.me || null;
  let info = '';
  let color = COLORS.muted;
  if (!me) {
    clearButtons();
    info = 'Spectating — no move slots.';
    color = COLORS.amber;
  } else if (!UI.row) {
    clearButtons();
    info = 'Waiting for slot data…';
    color = COLORS.muted;
  } else if (me.d) {
    syncButtons(st);
    info = 'Down — no casting.';
    color = COLORS.red;
  } else {
    syncButtons(st);
    info = KEY_HINT;
    color = COLORS.muted;
  }
  if (UI.msgEl) {
    if (UI.html !== info) {
      UI.msgEl.textContent = info;
      UI.html = info;
    }
    if (UI.msgEl.style) UI.msgEl.style.color = color;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, keys, panel };
