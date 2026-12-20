// aim-template client overlay: draws the held move's ground footprint under entities and shows
// a small dock panel with slot preview and hide buttons. Reads state only; sends through state.send.
import { COLORS, THEME, cssVar } from '../tokens.js';

const ID = 'aim-template';
const SHAPES = Object.freeze(['lane', 'wedge', 'disc', 'ring', 'arc']);
const SHAPE_COLOR = Object.freeze([COLORS.info, COLORS.amber, COLORS.green, COLORS.gold, COLORS.purple]);
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const MAX_RANGE = 480;
const LAST = { state: null, row: null };
const UI = { doc: null, root: null, state: null, buttons: [], hide: null, label: null };

function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function readRaw(state, f) {
  if (!state || typeof state !== 'object' || state.id == null) return null;
  const bag = f && typeof f === 'object' ? f : state.f;
  const frag = bag && typeof bag === 'object' ? bag[ID] : null;
  const rows = frag && frag.p;
  if (!rows || typeof rows !== 'object') return null;
  return rows[String(state.id)] ?? null;
}

function parseRow(raw) {
  if (!Array.isArray(raw) || raw.length < 5) return null;
  for (let i = 0; i < 5; i++) if (!finite(raw[i])) return null;
  const slot = clamp(Math.trunc(raw[0]), 0, 3);
  const sh = clamp(Math.trunc(raw[1]), 0, SHAPES.length - 1);
  const len = clamp(raw[2], 0, MAX_RANGE);
  const rad = clamp(raw[3], 0, MAX_RANGE);
  const ang = ((raw[4] % 360) + 360) % 360;
  return { slot, sh, len, rad, ang };
}

function rowOf(state, f) {
  return parseRow(readRaw(state, f));
}

export function onSnapshot(state, f) {
  const row = rowOf(state, f);
  LAST.state = state || null;
  LAST.row = row;
  if (UI.root && UI.state === state) syncPressed(row);
}

function syncPressed(row) {
  for (let i = 0; i < UI.buttons.length; i++) {
    const b = UI.buttons[i];
    if (!b || !b.setAttribute) continue;
    const on = !!(row && row.slot === i);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (b.style) b.style.background = on ? cssVar('gold-tint') : cssVar('surface');
  }
}

export function drawUnderWorld(ctx, cam, state) {
  void cam;
  if (!ctx || typeof ctx.beginPath !== 'function' || !state || typeof state !== 'object') return;
  if (state.menu || state.replay) return;
  const me = state.me;
  if (!me || typeof me !== 'object') return;
  if (me.dead === true || me.dead === 1) return;
  if (finite(me.hp) && me.hp <= 0) return;
  const row = rowOf(state);
  if (!row) return;
  const x = finite(me.x) ? me.x : 0;
  const y = finite(me.y) ? me.y : 0;
  const shape = SHAPES[row.sh] || 'lane';
  const color = SHAPE_COLOR[row.sh] || SHAPE_COLOR[0];
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(row.ang * DEG);
  ctx.beginPath();
  if (shape === 'lane') {
    const w = row.rad > 0 ? row.rad : 13;
    ctx.rect(0, -w, row.len, w * 2);
  } else if (shape === 'wedge') {
    const half = 25 * DEG;
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, row.len, -half, half);
    ctx.closePath();
  } else if (shape === 'disc') {
    ctx.arc(0, 0, row.rad > 0 ? row.rad : 90, 0, TAU);
  } else if (shape === 'ring') {
    ctx.arc(0, 0, row.rad > 0 ? row.rad : 46, 0, TAU);
  } else {
    const half = 32 * DEG;
    ctx.arc(0, 0, row.rad > 0 ? row.rad : row.len, -half, half);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.9;
  ctx.stroke();
  ctx.strokeStyle = THEME.colors.ink;
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.35;
  ctx.stroke();
  ctx.restore();
}

function listen(el, fn) {
  if (!el) return;
  if (typeof el.addEventListener === 'function') el.addEventListener('click', fn);
  else el.onclick = fn;
}

function makeButton(doc, text, title, onClick) {
  const b = doc.createElement('button');
  b.type = 'button';
  b.textContent = text;
  if (b.setAttribute) b.setAttribute('aria-label', title);
  if (b.style) {
    b.style.background = cssVar('surface');
    b.style.color = cssVar('ink');
    b.style.border = '2px solid ' + cssVar('rule');
    b.style.borderRadius = cssVar('r-sm');
    b.style.cursor = 'pointer';
  }
  listen(b, onClick);
  return b;
}

function build(doc, hud) {
  const root = doc.createElement('div');
  root.id = 'feat-aim-template';
  root.className = 'feat-panel feat-aim-template';
  if (root.style) {
    root.style.display = 'flex';
    root.style.flexWrap = 'wrap';
    root.style.alignItems = 'center';
    root.style.gap = cssVar('sp-2');
    root.style.background = cssVar('surface');
    root.style.color = cssVar('ink');
    root.style.border = '2px solid ' + cssVar('rule');
    root.style.borderRadius = cssVar('r-md');
    root.style.padding = cssVar('sp-2');
  }
  const label = doc.createElement('span');
  label.textContent = 'Aim Template';
  if (label.style) label.style.color = cssVar('ink-soft');
  root.appendChild(label);
  const buttons = [];
  for (let i = 0; i < 4; i++) {
    const b = makeButton(doc, 'Preview ' + (i + 1), 'Preview slot ' + (i + 1), () => {
      sendTo(UI.state, { f: ID, op: 'preview', slot: i });
    });
    buttons.push(b);
    root.appendChild(b);
  }
  const hide = makeButton(doc, 'Hide', 'Hide aim footprint', () => {
    sendTo(UI.state, { f: ID, op: 'hide' });
  });
  root.appendChild(hide);
  if (hud && typeof hud.appendChild === 'function') hud.appendChild(root);
  UI.doc = doc;
  UI.root = root;
  UI.buttons = buttons;
  UI.hide = hide;
  UI.label = label;
  return root;
}

function sendTo(state, payload) {
  if (!state || typeof state.send !== 'function') return;
  try {
    state.send(payload);
  } catch {
    // a failed send must never break the panel
  }
}

export function panel(state) {
  if (typeof document === 'undefined' || !document || typeof document.getElementById !== 'function') return null;
  const doc = document;
  const hud = doc.getElementById('hud');
  if (!hud) return UI.doc === doc ? UI.root : null;
  let root = UI.doc === doc && UI.root ? UI.root : null;
  if (!root) root = build(doc, hud);
  else if (typeof root.isConnected === 'boolean' && !root.isConnected && typeof hud.appendChild === 'function') hud.appendChild(root);
  UI.state = state && typeof state === 'object' ? state : null;
  if (UI.label) UI.label.textContent = state && state.menu ? 'Aim Template (menu)' : 'Aim Template';
  syncPressed(LAST.state === state ? LAST.row : rowOf(state));
  return root;
}

export default { id: ID, on: true, onSnapshot, drawUnderWorld, panel };
