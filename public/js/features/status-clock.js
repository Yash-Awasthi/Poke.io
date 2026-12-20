// Active-time status clock HUD: ring around the local HUD plus a small panel readout.
// Canvas only; no keys, no sends, no state mutation.

import { COLORS } from '../tokens.js';

const ID = 'status-clock';
const PANEL_ID = 'feat-status-clock';
const RING = Object.freeze({ x: 30, y: 30, r: 17, width: 4, textCap: 10 });
const TOKEN = Object.freeze({
  burn: 'red',
  poison: 'purple',
  paralysis: 'gold',
  sleep: 'muted',
  freeze: 'info',
  confusion: 'purpleHover',
  trap: 'slate',
  'leech-seed': 'green',
});
const UI = { id: null, row: null, html: '', el: null };

function finiteInt(value, fallback) {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? Math.round(num) : fallback;
}

function clampInt(value, min, max, fallback) {
  return Math.max(min, Math.min(max, finiteInt(value, fallback)));
}

function cleanText(value, cap) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, cap);
}

function colorOf(status) {
  const key = TOKEN[String(status || '').toLowerCase()] || 'trim';
  return COLORS[key] || COLORS.trim;
}

function rowOf(state) {
  if (!state || typeof state !== 'object' || state.id == null) return null;
  const frag = state.f && typeof state.f === 'object' ? state.f[ID] : null;
  const pack = frag && typeof frag === 'object' ? frag.p : null;
  if (!pack || typeof pack !== 'object') return null;
  const raw = pack[String(state.id)];
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const status = cleanText(raw[0], 16);
  if (!status) return null;
  return {
    status,
    rem10: clampInt(raw[1], 0, 999, 0),
    pct: clampInt(raw[2], 0, 100, 0),
    condN: clampInt(raw[3], 0, 8, 0),
  };
}

export function onSnapshot(state) {
  const id = state && typeof state === 'object' && state.id != null ? state.id : null;
  const next = rowOf(state);
  if (String(UI.id) !== String(id)) UI.html = '';
  UI.id = id;
  UI.row = next;
}

function canvasReady(ctx) {
  return (
    !!ctx &&
    typeof ctx === 'object' &&
    typeof ctx.save === 'function' &&
    typeof ctx.restore === 'function' &&
    typeof ctx.beginPath === 'function' &&
    typeof ctx.arc === 'function' &&
    typeof ctx.stroke === 'function' &&
    typeof ctx.fillText === 'function'
  );
}

function drawRing(ctx, row) {
  const x = RING.x;
  const y = RING.y;
  const r = RING.r;
  const tint = colorOf(row.status);
  const frac = Math.max(0, Math.min(1, row.pct / 100));
  ctx.lineWidth = RING.width;
  ctx.strokeStyle = COLORS.track;
  ctx.beginPath();
  ctx.arc(x, y, r, -Math.PI / 2, Math.PI * 1.5);
  ctx.stroke();
  if (frac > 0) {
    ctx.strokeStyle = tint;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillStyle = COLORS.onDark;
  ctx.fillText(`${row.pct}%`, x, y);
  const label = row.status.toUpperCase().slice(0, RING.textCap);
  ctx.font = 'bold 9px sans-serif';
  ctx.fillStyle = tint;
  ctx.fillText(label, x, y + r + 10);
  if (row.condN > 0) {
    ctx.fillStyle = COLORS.gold;
    ctx.fillText(`+${row.condN}`, x + r + 8, y - r + 2);
  }
}

export function drawHud(ctx, state) {
  if (!canvasReady(ctx)) return;
  const row = rowOf(state);
  if (!row) return;
  ctx.save();
  try {
    drawRing(ctx, row);
  } finally {
    ctx.restore();
  }
}

function panelStyle() {
  return (
    `color: ${COLORS.ink}; background: ${COLORS.paper}; border: 2px solid ${COLORS.trim}; ` +
    'padding: 4px 8px; font: 11px sans-serif; border-radius: 4px; white-space: pre-line; ' +
    'pointer-events: none;'
  );
}

function ensurePanel(doc) {
  if (UI.el && UI.el.parentNode) return UI.el;
  let el = null;
  if (typeof doc.getElementById === 'function') el = doc.getElementById(PANEL_ID);
  if (!el && typeof doc.createElement === 'function') el = doc.createElement('div');
  if (!el) return null;
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('data-feat-overlay', '1');
    el.setAttribute('aria-live', 'polite');
  }
  if (el.style) el.style.cssText = panelStyle();
  if (!el.parentNode) {
    const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    const host = hud || doc.body || null;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
  }
  UI.el = el;
  return el;
}

function panelText(row) {
  if (!row) return '';
  const cond = row.condN > 0 ? ` (+${row.condN} cond)` : '';
  return `Status clock: ${row.status} ${row.pct}% · ${(row.rem10 / 10).toFixed(1)}s${cond}`;
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  const el = ensurePanel(document);
  if (!el) return;
  const row = rowOf(state);
  UI.row = row;
  const next = panelText(row);
  if (UI.html !== next || el.textContent !== next) {
    UI.html = next;
    if (el.textContent !== next) el.textContent = next;
  }
}

const statusClock = {
  id: ID,
  on: true,
  onSnapshot,
  drawHud,
  panel,
};

export default statusClock;
