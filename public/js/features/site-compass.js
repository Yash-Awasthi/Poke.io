// Site Compass client module (card 43-2b): HUD arrow for the local player's
// nearest undiscovered site, pace label, and Ping panel wired to the shared
// site-compass feature fragment.

import { COLORS } from '../tokens.js';

const ID = 'site-compass';

const TYPES = Object.freeze([
  Object.freeze({ n: 'Hidden Cave', glyph: '▲', tint: 'green' }),
  Object.freeze({ n: 'Ancient Ruin', glyph: '◆', tint: 'amber' }),
  Object.freeze({ n: 'Underwater Grotto', glyph: '≈', tint: 'info' }),
  Object.freeze({ n: 'Secret Island', glyph: '✦', tint: 'gold' }),
]);

const TITLE = 'Site Compass';
const RULE = 'Arrow points at the nearest hidden site; Ping narrates direction and paces.';
const MAX_SHOW = 8;
const ARROW_R = 22;
const ARROW_INSET = 74;
const DISC_R = ARROW_R - 5;

const DIRS = Object.freeze([
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
  'north',
  'north-east',
]);

const ALL_FOUND = 'All hidden sites discovered.';
const SPECTATING = 'Site Compass: spectating';
const PING_MSG = Object.freeze({ f: ID, op: 'ping' });

const UI = {
  t: -1,
  id: null,
  rows: new Map(),
  built: false,
  el: null,
  html: '',
  btn: null,
  last: null,
};

function resetUI(state) {
  const id = state && state.id != null ? state.id : null;
  const rawT = state && state.snap ? state.snap.t : undefined;
  const t = Number.isFinite(rawT) ? rawT : -1;
  if (id !== UI.id || t < UI.t) {
    UI.id = id;
    UI.t = t;
    UI.rows = new Map();
    UI.html = '';
  } else {
    UI.t = t;
  }
}

function tintOf(ti) {
  const type = TYPES[ti];
  const key = type ? type.tint : '';
  return COLORS[key] || COLORS.trim;
}

function pacesText(dist) {
  const d = Number.isFinite(dist) ? Math.max(0, dist) : 0;
  if (d < 1000) return Math.max(1, Math.round(d / 4)) + ' paces';
  return (d / 400).toFixed(1) + 'k paces';
}

function dirWord(dx, dy) {
  const x = Number.isFinite(dx) ? dx : 0;
  const y = Number.isFinite(dy) ? dy : 0;
  if (x === 0 && y === 0) return 'here';
  const k = Math.round(Math.atan2(y, x) / (Math.PI / 4));
  const i = ((k % 8) + 8) % 8;
  return DIRS[i];
}

function validRow(r) {
  if (!Array.isArray(r) || r.length < 6) return false;
  for (let i = 0; i < 6; i++) {
    if (!Number.isFinite(r[i])) return false;
  }
  const ti = r[5];
  return Number.isInteger(ti) && ti >= 0 && ti < TYPES.length;
}

export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  resetUI(state);
  const src = f ? f[ID] : null;
  const list = src && Array.isArray(src.n) ? src.n : [];
  const next = new Map();
  const cap = Math.min(list.length, MAX_SHOW);
  for (let i = 0; i < cap; i++) {
    const r = list[i];
    if (!validRow(r)) continue;
    const pid = r[0];
    next.set(pid, {
      siteId: r[1],
      dx: r[2],
      dy: r[3],
      dist: r[4],
      ti: r[5],
    });
  }
  UI.rows = next;
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx !== 'object') return;
  if (!state || typeof state !== 'object') return;
  if (state.id == null || !state.me) return;
  resetUI(state);
  const row = UI.rows.get(state.id);
  if (!row) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width);
  const H = state.H || (ctx.canvas && ctx.canvas.height);
  if (!Number.isFinite(W) || !Number.isFinite(H)) return;
  if (W < 300) return;

  const cx = W / 2;
  const cy = Math.min(H - 40, ARROW_INSET + 26);
  const len = Math.hypot(row.dx, row.dy) || 1;
  const ux = row.dx / len;
  const uy = row.dy / len;
  const px = -uy;
  const py = ux;
  const tint = tintOf(row.ti);
  const type = TYPES[row.ti] || TYPES[0];

  ctx.save();
  try {
    ctx.beginPath();
    ctx.arc(cx, cy, DISC_R, 0, Math.PI * 2);
    ctx.fillStyle = COLORS.scrim;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.trim;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - ux * 9, cy - uy * 9);
    ctx.lineTo(cx + ux * 9, cy + uy * 9);
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.strokeStyle = tint;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + ux * 13, cy + uy * 13);
    ctx.lineTo(cx + ux * 8 + px * 4.5, cy + uy * 8 + py * 4.5);
    ctx.lineTo(cx + ux * 8 - px * 4.5, cy + uy * 8 - py * 4.5);
    ctx.closePath();
    ctx.fillStyle = tint;
    ctx.fill();

    ctx.fillStyle = COLORS.onDark;
    ctx.font = 'bold 9px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(type.glyph, cx, cy + 1);

    const label = pacesText(row.dist);
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeText(label, cx, cy + 24);
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(label, cx, cy + 24);
  } finally {
    ctx.restore();
  }
}

function hasDocument() {
  return typeof document !== 'undefined' && document !== null;
}

function applyPanelStyle(el) {
  if (!el || !el.style) return;
  el.style.background = COLORS.scrim;
  el.style.color = COLORS.paper;
  el.style.border = '1px solid ' + COLORS.trim;
  el.style.borderRadius = '6px';
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.maxWidth = '300px';
  el.style.marginTop = '6px';
  el.style.whiteSpace = 'pre-line';
}

function panelEl() {
  if (!hasDocument()) return null;
  if (UI.el && typeof UI.el === 'object') return UI.el;
  let existing = null;
  if (typeof document.getElementById === 'function') {
    existing = document.getElementById('feat-site-compass');
  }
  if (existing) {
    UI.el = existing;
    UI.built = true;
    return existing;
  }
  if (typeof document.createElement !== 'function') return null;
  let host = null;
  if (typeof document.getElementById === 'function') {
    host = document.getElementById('hud');
  }
  if (!host) host = document.body;
  if (!host || typeof host.appendChild !== 'function') return null;
  const el = document.createElement('div');
  el.id = 'feat-site-compass';
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  applyPanelStyle(el);
  host.appendChild(el);
  UI.el = el;
  UI.built = true;
  return el;
}

function sendPing() {
  const st = UI.last;
  if (!st || typeof st.send !== 'function') return;
  try {
    st.send({ f: ID, op: 'ping' });
  } catch (err) {
    // Sending must never break rendering or panel updates.
  }
}

function pingButton() {
  if (UI.btn && typeof UI.btn === 'object') return UI.btn;
  if (!hasDocument() || typeof document.createElement !== 'function') return null;
  const b = document.createElement('button');
  b.type = 'button';
  if (typeof b.setAttribute === 'function') {
    b.setAttribute('aria-label', 'Ping nearest hidden site');
  }
  b.textContent = 'Ping';
  if (b.style) {
    b.style.marginLeft = '6px';
    b.style.padding = '2px 8px';
    b.style.font = 'bold 11px sans-serif';
    b.style.color = COLORS.ink;
    b.style.background = COLORS.gold;
    b.style.border = '1px solid ' + COLORS.trim;
    b.style.borderRadius = '4px';
    b.style.cursor = 'pointer';
  }
  if (typeof b.addEventListener === 'function') {
    b.addEventListener('click', sendPing);
  }
  UI.btn = b;
  return b;
}

function panelLines(state) {
  const lines = [TITLE, RULE];
  if (!state.me) {
    lines.push(SPECTATING);
    return { lines, showBtn: false };
  }
  const row = UI.rows.get(state.id);
  if (!row) {
    lines.push(ALL_FOUND);
    return { lines, showBtn: false };
  }
  const type = TYPES[row.ti] || TYPES[0];
  const dir = dirWord(row.dx, row.dy);
  const pace = pacesText(row.dist);
  lines.push('Nearest: ' + type.n + ' — ' + dir + ' — ' + pace);
  return { lines, showBtn: true };
}

export function panel(state) {
  const st = state && typeof state === 'object' ? state : {};
  resetUI(st);
  if (!hasDocument()) return;
  const el = panelEl();
  if (!el) return;
  UI.last = st;

  const { lines, showBtn } = panelLines(st);
  const html = lines.join('\n');
  const key = html + (showBtn ? '\n[Ping]' : '');
  if (key === UI.html) return;

  UI.html = key;
  el.textContent = html;
  if (showBtn) {
    const b = pingButton();
    if (b && typeof el.appendChild === 'function') el.appendChild(b);
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
