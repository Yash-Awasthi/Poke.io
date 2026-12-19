// Move Depth client: four-slot grade strip and status panel for the move-depth fragment.
import { COLORS } from '../tokens.js';

const ID = 'move-depth';
const SLOTS = 4;
const GRADES = Object.freeze(['F', 'D', 'C', 'B', 'A', 'S']);
const TITLE = 'Move Depth — slot grades';
const RULE =
  'Dead status moves score 4 (single-target heals 6); S >= 60, A >= 45, B >= 30, C >= 12, D > 4, else F.';
const RANKS = Object.freeze({ 60: 'S', 45: 'A', 30: 'B', 12: 'C', 4: 'D' });

const PANEL_ID = 'feat-move-depth';
const STRIP_MAX = 224;
const STRIP_PAD = 32;
const STRIP_TOP = 86;
const STRIP_H = 24;
const CHIP_GAP = 4;
const STRIP_FONT = 'bold 11px sans-serif';

const PANEL_STYLE = Object.freeze({
  color: COLORS.ink,
  background: COLORS.paper,
  border: `2px solid ${COLORS.trim}`,
  padding: '6px 8px',
  font: '12px sans-serif',
  borderRadius: '4px',
  maxWidth: '320px',
  whiteSpace: 'pre-line',
});

const UI = { t: -1, id: null, slots: [], html: '', el: null };

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

export function grade(score) {
  const s = Math.max(0, isFiniteNumber(score) ? score : Number(score) || 0);
  if (s >= 60) return RANKS[60];
  if (s >= 45) return RANKS[45];
  if (s >= 30) return RANKS[30];
  if (s >= 12) return RANKS[12];
  if (s > 4) return RANKS[4];
  return GRADES[0];
}

export function resetUI(state) {
  UI.slots = [];
  UI.html = '';
  UI.t = state && state.snap && isFiniteNumber(state.snap.t) ? state.snap.t : -1;
  UI.id = state && state.id !== undefined ? state.id : null;
}

function readRows(raw) {
  if (!Array.isArray(raw)) return [];
  const rows = [];
  for (let i = 0; i < SLOTS; i++) {
    const entry = raw[i];
    if (Array.isArray(entry) && entry.length >= 2) {
      const score = entry[0];
      const dead = entry[1];
      const deadFlag = dead === 1 || dead === true ? 1 : dead === 0 || dead === false ? 0 : -1;
      if (isFiniteNumber(score) && score >= 0 && deadFlag >= 0) {
        rows.push([score, deadFlag]);
        continue;
      }
    }
    rows.push([0, 1]);
  }
  return rows;
}

export function onSnapshot(state, f) {
  try {
    if (!state || typeof state !== 'object') {
      UI.slots = [];
      return;
    }
    const snap = state.snap;
    const t = snap && isFiniteNumber(snap.t) ? snap.t : -1;
    if (state.id !== UI.id || t < UI.t) resetUI(state);
    UI.id = state.id === undefined ? null : state.id;
    UI.t = t;
    const src = f && typeof f === 'object' ? f['move-depth'] : null;
    const bag = src && typeof src === 'object' && src.p && typeof src.p === 'object' ? src.p : null;
    const raw = bag && state.id != null ? bag[state.id] : null;
    const rows = readRows(raw);
    UI.slots = rows.map(([score, dead]) => ({
      score: Math.round(score),
      dead: dead ? 1 : 0,
      grade: grade(score),
    }));
  } catch {
    UI.slots = [];
  }
}

export function best() {
  let top = null;
  for (let i = 0; i < UI.slots.length; i++) {
    const slot = UI.slots[i];
    if (!slot || slot.dead) continue;
    if (top === null || slot.score > top.score) top = { score: slot.score, index: i };
  }
  return top;
}

export function colorFor(slot) {
  if (!slot || slot.dead) return COLORS.red;
  if (slot.grade === 'S' || slot.grade === 'A') return COLORS.green;
  if (slot.grade === 'B') return COLORS.gold;
  if (slot.grade === 'C') return COLORS.amber;
  return COLORS.muted;
}

function drawChip(ctx, slot, index, x, y, w, h, isBest) {
  ctx.fillStyle = slot.dead ? COLORS.scrim : COLORS.surface;
  ctx.fillRect(x, y, w, h);
  const lw = isBest ? 2 : 1;
  ctx.lineWidth = lw;
  ctx.strokeStyle = isBest ? COLORS.gold : COLORS.trim;
  ctx.strokeRect(x + lw / 2, y + lw / 2, w - lw, h - lw);
  ctx.font = STRIP_FONT;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colorFor(slot);
  ctx.fillText(`${index + 1} ${slot.grade}`, x + w / 2, y + h / 2);
  if (slot.dead) {
    ctx.strokeStyle = COLORS.red;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 3, y + h - 3);
    ctx.lineTo(x + w - 3, y + 3);
    ctx.stroke();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || !state) return;
  if (state.id == null || !state.me || !UI.slots.length) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!isFiniteNumber(W) || !isFiniteNumber(H) || W < 280) return;
  const sw = Math.min(STRIP_MAX, W - STRIP_PAD);
  const cw = (sw - 3 * CHIP_GAP) / SLOTS;
  const x0 = (W - sw) / 2;
  const y = H - STRIP_TOP;
  const top = best();
  if (typeof ctx.save === 'function') ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x0, y, sw, STRIP_H);
    for (let i = 0; i < SLOTS; i++) {
      const slot = UI.slots[i] || { score: 0, dead: 1, grade: 'F' };
      const x = x0 + i * (cw + CHIP_GAP);
      const isBest = top !== null && top.index === i;
      drawChip(ctx, slot, i, x, y, cw, STRIP_H, isBest);
    }
  } catch {
    /* malformed canvas context: leave HUD untouched */
  } finally {
    if (typeof ctx.restore === 'function') ctx.restore();
  }
}

function applyPanelStyle(el) {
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
  if (UI.el && UI.el.parentNode) return UI.el;
  if (typeof document === 'undefined' || !document) return UI.el || null;
  let el = UI.el;
  if (!el && typeof document.getElementById === 'function') {
    try {
      el = document.getElementById(PANEL_ID);
    } catch {
      el = null;
    }
  }
  if (!el) {
    if (typeof document.createElement !== 'function') return null;
    el = document.createElement('div');
    el.id = PANEL_ID;
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    let host = null;
    if (typeof document.getElementById === 'function') {
      try {
        host = document.getElementById('hud');
      } catch {
        host = null;
      }
    }
    if (!host) host = document.body || null;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
  }
  UI.el = el;
  applyPanelStyle(el);
  return el;
}

export function panel(state) {
  try {
    const el = ensureEl();
    if (!el) return;
    const lines = [TITLE, RULE];
    if (!state || !state.me) {
      lines.push('Move Depth: spectating');
    } else if (!UI.slots.length) {
      lines.push('Waiting for move grades...');
    } else {
      for (let i = 0; i < UI.slots.length; i++) {
        const slot = UI.slots[i];
        lines.push(`Slot ${i + 1}: ${slot.grade} (${slot.score})${slot.dead ? ' · DEAD' : ''}`);
      }
      const top = best();
      lines.push(`Best slot: ${top ? top.index + 1 : 'none'}`);
      const deadCount = UI.slots.filter((s) => s.dead).length;
      lines.push(`Dead slots: ${deadCount}`);
    }
    const text = lines.join('\n');
    if (text !== UI.html) {
      el.textContent = text;
      UI.html = text;
    }
  } catch {
    /* never throw from panel */
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, panel };
