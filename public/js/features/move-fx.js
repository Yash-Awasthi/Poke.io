// Move FX client: compact trait chip near the player HUD and a small panel
// for the move-fx fragment. Read-only: no keys, no state.send, no DOM in draw.
import { COLORS } from '../tokens.js';

const ID = 'move-fx';
const PANEL_ID = 'feat-move-fx';
const LABELS = Object.freeze({ heal: 'Heal', cleanse: 'Cleanse', guard: 'Guard', tempo: 'Tempo', field: 'Field' });
const CHIP_FONT = 'bold 10px sans-serif';
const CHIP_H = 16;
const CHIP_PAD = 8;
const CHIP_X = 8;
const CHIP_Y = 72;
const PANEL_STYLE = Object.freeze({
  color: COLORS.ink,
  background: COLORS.paper,
  border: `2px solid ${COLORS.trim}`,
  padding: '4px 6px',
  font: '12px sans-serif',
  borderRadius: '4px',
  maxWidth: '280px',
  whiteSpace: 'pre-line',
});

const UI = { row: null, html: '', el: null };

function isObject(v) {
  return !!v && typeof v === 'object';
}

function readRow(raw) {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const move = raw[0];
  const trait = raw[1];
  const count = Number(raw[2]);
  if (typeof move !== 'string' || !move) return null;
  if (typeof trait !== 'string' || !trait) return null;
  if (!Number.isFinite(count) || count <= 0) return null;
  return { move, trait, count: Math.floor(count) };
}

export function labelFor(trait) {
  return typeof trait === 'string' && Object.prototype.hasOwnProperty.call(LABELS, trait) ? LABELS[trait] : 'Trait';
}

export function chipText() {
  if (!UI.row) return '';
  return `${labelFor(UI.row.trait)} x${UI.row.count} · ${UI.row.move}`;
}

export function onSnapshot(state, f) {
  try {
    if (!isObject(state)) {
      UI.row = null;
      return;
    }
    const id = state.id != null ? String(state.id) : null;
    const frags = isObject(f) ? f : isObject(state.f) ? state.f : null;
    const frag = frags && Object.prototype.hasOwnProperty.call(frags, ID) ? frags[ID] : null;
    const bag = isObject(frag) ? frag.p : null;
    const raw = id != null && isObject(bag) && Object.prototype.hasOwnProperty.call(bag, id) ? bag[id] : null;
    UI.row = readRow(raw);
  } catch {
    UI.row = null;
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state || !state.snap) return;
  if (state.id == null || !UI.row) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!Number.isFinite(W) || !Number.isFinite(H) || W < 240 || H < 120) return;
  const text = chipText();
  if (!text) return;
  let tw = text.length * 6;
  try {
    if (typeof ctx.measureText === 'function') {
      ctx.font = CHIP_FONT;
      const m = ctx.measureText(text);
      if (m && Number.isFinite(m.width)) tw = m.width;
    }
  } catch {
    tw = text.length * 6;
  }
  const w = Math.min(W - CHIP_X * 2, Math.ceil(tw) + CHIP_PAD * 2);
  const tint = UI.row.trait === 'heal' || UI.row.trait === 'cleanse' ? COLORS.green : COLORS.amber;
  if (typeof ctx.save === 'function') ctx.save();
  try {
    ctx.fillStyle = COLORS.surface;
    ctx.fillRect(CHIP_X, CHIP_Y, w, CHIP_H);
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.trim;
    ctx.strokeRect(CHIP_X + 0.5, CHIP_Y + 0.5, w - 1, CHIP_H - 1);
    ctx.font = CHIP_FONT;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = tint;
    ctx.fillText(text, CHIP_X + CHIP_PAD, CHIP_Y + CHIP_H / 2 + 0.5);
  } catch {
    /* malformed canvas context: leave the HUD untouched */
  } finally {
    if (typeof ctx.restore === 'function') ctx.restore();
  }
}

function domReady() {
  if (typeof document === 'undefined' || !document) return false;
  const rs = document.readyState;
  if (rs && rs !== 'complete' && rs !== 'interactive') return false;
  return typeof document.getElementById === 'function';
}

function applyStyle(el) {
  if (!el || !el.style) return;
  for (const key of Object.keys(PANEL_STYLE)) {
    try {
      el.style[key] = PANEL_STYLE[key];
    } catch {
      /* ignore style key rejection */
    }
  }
}

function ensureEl() {
  if (!domReady()) return null;
  if (UI.el && UI.el.parentNode) return UI.el;
  const host = document.getElementById('hud');
  if (!host || typeof document.createElement !== 'function') return null;
  let el = document.getElementById(PANEL_ID);
  if (!el) {
    el = document.createElement('div');
    el.id = PANEL_ID;
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('data-feat-overlay', '1');
      el.setAttribute('aria-live', 'polite');
    }
    if (typeof host.appendChild === 'function') host.appendChild(el);
  }
  UI.el = el;
  applyStyle(el);
  return el;
}

export function panel(state) {
  try {
    const el = ensureEl();
    if (!el) return null;
    const text = UI.row ? `${labelFor(UI.row.trait)} trait: ${UI.row.move} (x${UI.row.count})` : 'Move traits: none yet';
    if (text !== UI.html) {
      el.textContent = text;
      UI.html = text;
    }
    return el;
  } catch {
    return null;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
