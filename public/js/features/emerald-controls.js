import { COLORS } from '../tokens.js';

const ID = 'emerald-controls';
const PANEL_ID = 'feat-emerald-controls';
const STEADY_NEED = 0.5;
const STEADY_MAX = 1;
const SLOTS = 4;
const TITLE = 'Emerald Controls — Q roll · hold R steady aim';
const RULE = 'Q rolls along held movement keys or your aim; hold R 0.5 s to release the selected slot with aim snap.';
const MSG_HINT = 'Waiting for snapshot...';

const UI = {
  t: -1,
  id: null,
  row: null,
  slot: 0,
  holding: false,
  html: '',
  el: null,
  keysDown: new Set(),
  bound: false,
};

let winRef = null;
let docRef = null;
let view = null;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
function flag(v) {
  return v > 0 ? 1 : 0;
}
function round2(v) {
  const r = +v.toFixed(2);
  return r === 0 ? 0 : r;
}

function isEditableTarget(target) {
  if (!target) return false;
  if (target.id === 'chatIn') return true;
  const tag = typeof target.tagName === 'string' ? target.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable === true;
}

function safeSend(state, msg) {
  try {
    if (state && typeof state.send === 'function') {
      state.send(msg);
      return true;
    }
  } catch (err) {
    return false;
  }
  return false;
}

function resetUI(state) {
  UI.t = -1;
  UI.id = state && state.id != null ? state.id : null;
  UI.row = null;
  UI.holding = false;
  UI.html = '';
}

function syncCache(state) {
  const t = Number(state?.snap?.t);
  const id = state && state.id != null ? state.id : null;
  const rewound = Number.isFinite(t) && UI.t >= 0 && t < UI.t;
  if (UI.id !== id || rewound) resetUI(state);
  if (Number.isFinite(t)) UI.t = t;
}

function releaseHold() {
  UI.holding = false;
  const slot = UI.slot;
  safeSend(UI.state, { f: ID, op: 'hold', on: 0, slot });
}

function onKeyDown(ev) {
  if (!ev || isEditableTarget(ev.target)) return;
  const code = ev.code;
  if (typeof code === 'string' && code.length > 0) UI.keysDown.add(code);
}

function onKeyUp(ev) {
  if (!ev || isEditableTarget(ev.target)) return;
  const code = ev.code;
  if (typeof code === 'string' && code.length > 0) UI.keysDown.delete(code);
  if (code === 'KeyR' && UI.holding) releaseHold();
}

function ensureListeners() {
  if (typeof window === 'undefined' || !window) return;
  if (typeof window.addEventListener !== 'function') return;
  if (UI.bound && winRef === window) return;
  winRef = window;
  UI.bound = true;
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
}

function validRow(raw) {
  if (!Array.isArray(raw) || raw.length !== 4) return false;
  for (let i = 0; i < 4; i++) {
    if (typeof raw[i] !== 'number' || !Number.isFinite(raw[i])) return false;
  }
  return true;
}

export function onSnapshot(state, f) {
  ensureListeners();
  if (!state || typeof state !== 'object') {
    UI.state = state || null;
    UI.row = null;
    return;
  }
  UI.state = state;
  syncCache(state);

  const src = f && typeof f === 'object' ? f[ID] : null;
  const raw = state.id == null || !src || !src.p ? null : src.p[state.id];

  UI.row = validRow(raw) ? [flag(raw[0]), clamp(raw[1], 0, 1), flag(raw[2]), Math.max(0, raw[3])] : null;

  if (UI.row) {
    if (UI.row[2] === 1) {
      UI.holding = true;
    } else if (UI.row[2] === 0 && !UI.keysDown.has('KeyR')) {
      UI.holding = false;
    }
  }
}

function aimAngle(me) {
  let a = me.a == null ? NaN : Number(me.a);
  if (!Number.isFinite(a)) a = me.fa == null ? NaN : Number(me.fa);
  if (!Number.isFinite(a)) a = 0;
  return a;
}

function heldDirection() {
  const k = c => UI.keysDown.has(c);
  const right = k('KeyD') || k('ArrowRight') ? 1 : 0;
  const left = k('KeyA') || k('ArrowLeft') ? 1 : 0;
  const down = k('KeyS') || k('ArrowDown') ? 1 : 0;
  const up = k('KeyW') || k('ArrowUp') ? 1 : 0;
  return { dx: right - left, dy: down - up };
}

function dodgeVector(state) {
  const { dx: mx, dy: my } = heldDirection();
  let dx = mx;
  let dy = my;
  if (dx === 0 && dy === 0) {
    const a = aimAngle(state.me);
    dx = Math.cos(a);
    dy = Math.sin(a);
  }
  const len = Math.hypot(dx, dy) || 1;
  return { dx: round2(dx / len), dy: round2(dy / len) };
}

export function keys(state, ev) {
  ensureListeners();
  if (state && typeof state === 'object') UI.state = state;
  if (!ev || typeof ev !== 'object') return false;

  const code = ev.code;
  if (code === 'KeyQ') {
    if (ev.repeat) return true;
    if (!state || !state.me || state.me.d || state.me.id == null || typeof state.send !== 'function') {
      return false;
    }
    const vec = dodgeVector(state);
    safeSend(state, { f: ID, op: 'dodge', dx: vec.dx, dy: vec.dy });
    return true;
  }

  if (code === 'KeyR') {
    if (ev.repeat) return true;
    if (!state || !state.me || state.me.d || typeof state.send !== 'function') return false;
    UI.holding = true;
    safeSend(state, { f: ID, op: 'hold', on: 1, slot: UI.slot });
    return true;
  }

  if (typeof code === 'string') {
    const match = /^Digit([1-4])$/.exec(code);
    if (match) {
      if (UI.holding) UI.slot = Number(match[1]) - 1;
      return false;
    }
  }

  return false;
}

function drawSteady(ctx, W, H, row) {
  const cx = W / 2 - 70;
  const y = H - 90;
  const frac = clamp(row[1] / STEADY_MAX, 0, 1);
  const ready = row[1] >= STEADY_NEED;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(cx, y, 140, 10);
    ctx.fillStyle = ready ? COLORS.green : COLORS.gold;
    ctx.fillRect(cx, y, 140 * frac, 10);
    ctx.strokeStyle = COLORS.trim;
    ctx.lineWidth = 1;
    ctx.strokeRect(cx, y, 140, 10);
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(ready ? 'STEADY READY' : 'STEADY AIM', W / 2, y - 4);
  } finally {
    ctx.restore();
  }
}

function drawChip(ctx, x, y, text, color) {
  ctx.save();
  try {
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const width = Math.max(64, Math.round(text.length * 6.2) + 12);
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, width, 16);
    ctx.fillStyle = color;
    ctx.fillText(text, x + 6, y + 8);
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state || state.id == null || !state.me || !UI.row) return;
  const W = Number(state.W || ctx.canvas?.width) || 0;
  const H = Number(state.H || ctx.canvas?.height) || 0;
  if (!Number.isFinite(W) || !Number.isFinite(H) || W < 260 || H <= 0) return;

  const row = UI.row;
  if (row[2] === 1) {
    drawSteady(ctx, W, H, row);
    return;
  }
  if (row[3] > 0) drawChip(ctx, 12, H - 84, `DODGE ${row[3].toFixed(1)}s`, COLORS.amber);
  if (row[0] === 1) drawChip(ctx, 12, H - 84, 'DODGE READY', COLORS.green);
}

function stylePanel(el) {
  if (!el || !el.style) return;
  const s = el.style;
  s.background = COLORS.ink;
  s.color = COLORS.paper;
  s.border = `1px solid ${COLORS.trim}`;
  s.padding = '8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '320px';
  s.lineHeight = '1.45';
  s.boxSizing = 'border-box';
}

function makeEl(doc, tag, styles, text) {
  const node = doc.createElement(tag);
  if (node && node.style && styles) {
    const names = Object.keys(styles);
    for (let i = 0; i < names.length; i++) {
      node.style[names[i]] = styles[names[i]];
    }
  }
  if (text != null) node.textContent = text;
  return node;
}

function pickSlot(i) {
  if (!Number.isInteger(i) || i < 0 || i >= SLOTS) return;
  UI.slot = i;
  if (!UI.holding) {
    UI.holding = true;
    safeSend(UI.state, { f: ID, op: 'hold', on: 1, slot: i });
  }
  renderPanel(UI.state);
}

function buildView(el) {
  const doc = document;
  if (typeof el.replaceChildren === 'function') el.replaceChildren();
  else el.textContent = '';

  const title = makeEl(doc, 'div', { color: COLORS.paper, fontWeight: 'bold', marginBottom: '2px' }, TITLE);
  const rule = makeEl(
    doc,
    'div',
    {
      color: COLORS.inkSoft,
      fontSize: '11px',
      marginBottom: '4px',
      lineHeight: '1.35',
    },
    RULE,
  );
  const status = makeEl(doc, 'div', { color: COLORS.inkSoft }, '');
  const dodge = makeEl(doc, 'div', { color: COLORS.paper }, '');
  const aim = makeEl(doc, 'div', { color: COLORS.inkSoft }, '');
  const slots = makeEl(doc, 'div', { display: 'none', gap: '6px', marginTop: '6px' }, '');
  const buttons = [];

  for (let i = 0; i < SLOTS; i++) {
    const btn = makeEl(
      doc,
      'button',
      {
        background: COLORS.paper,
        color: COLORS.ink,
        border: `1px solid ${COLORS.trim}`,
        borderRadius: '4px',
        padding: '3px 9px',
        font: 'bold 12px sans-serif',
        cursor: 'pointer',
      },
      '',
    );
    btn.type = 'button';
    if (typeof btn.setAttribute === 'function') btn.setAttribute('aria-label', `Slot ${i + 1}`);
    btn.onclick = () => pickSlot(i);
    slots.appendChild(btn);
    buttons.push(btn);
  }

  for (const node of [title, rule, status, dodge, aim, slots]) el.appendChild(node);
  view = { el, status, dodge, aim, slots, buttons };
}

function ensurePanelEl() {
  if (typeof document === 'undefined' || !document) return null;
  if (docRef !== document) {
    docRef = document;
    UI.el = null;
    UI.html = '';
    view = null;
  }
  if (UI.el && UI.el.isConnected === false) {
    UI.el = null;
    UI.html = '';
    view = null;
  }
  if (!UI.el) {
    let el = typeof document.getElementById === 'function' ? document.getElementById(PANEL_ID) : null;
    if (!el) {
      const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
      const host = hud || document.body;
      if (!host || typeof host.appendChild !== 'function' || typeof document.createElement !== 'function') return null;
      el = document.createElement('div');
      el.id = PANEL_ID;
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      host.appendChild(el);
    }
    UI.el = el;
    UI.html = '';
    view = null;
    stylePanel(el);
  }
  if (!view || view.el !== UI.el) buildView(UI.el);
  return UI.el;
}

function renderPanel(state) {
  if (!view || !UI.el) return;

  let status = '';
  let dodge = '';
  let aim = '';
  let showSlots = false;

  if (!state || !state.me) {
    status = 'Emerald Controls: spectating';
  } else if (!UI.row) {
    status = MSG_HINT;
  } else {
    const row = UI.row;
    dodge = row[0] === 1 ? 'Dodge: ready' : `Dodge: ${row[3].toFixed(1)} s`;
    aim = `Steady aim: ${row[2] ? `${row[1].toFixed(1)} / 1.0 s` : 'idle'}`;
    showSlots = true;
  }

  const key = [status, dodge, aim, showSlots ? UI.slot : -1].join('\n');
  if (key === UI.html) return;
  UI.html = key;

  view.status.textContent = status;
  view.dodge.textContent = dodge;
  view.aim.textContent = aim;
  if (view.dodge.style) view.dodge.style.color = dodge === 'Dodge: ready' ? COLORS.green : COLORS.amber;
  if (view.aim.style) view.aim.style.color = aim && aim !== 'Steady aim: idle' ? COLORS.paper : COLORS.inkSoft;
  if (view.slots.style) view.slots.style.display = showSlots ? 'flex' : 'none';

  for (let i = 0; i < view.buttons.length; i++) {
    const btn = view.buttons[i];
    btn.textContent = showSlots ? String(i + 1) : '';
    if (btn.style) {
      btn.style.border = showSlots && i === UI.slot ? `2px solid ${COLORS.gold}` : `1px solid ${COLORS.trim}`;
    }
  }
}

export function panel(state) {
  ensureListeners();
  if (state) UI.state = state;
  const el = ensurePanelEl();
  if (!el) return;
  renderPanel(state);
}

export default { id: 'emerald-controls', on: true, onSnapshot, drawHud, keys, panel };
