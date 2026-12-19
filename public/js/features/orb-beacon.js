import { COLORS } from '../tokens.js';

const ID = 'orb-beacon';
const PANEL_ID = 'feat-orb-beacon';
const PANEL_ARIA = 'polite';
const TITLE = 'Orb Beacon \u2014 dark-mode readability';
const RULE =
  'Up to eight nearby orbs within 420 px glow in night and cave darkness so you can see pickups.';
const SPECTATING = 'Orb Beacon: spectating';
const EMPTY_TEXT = 'No orbs within 420 px.';
const POOL_R = 58;
const RING_R = 15;
const CORE_R = 5;
const PULSE = 260;
const MAX_ROWS = 8;
const KIND_MAX = 12;
const CHIP_W = 132;
const CHIP_H = 22;
const CHIP_X = 12;
const CHIP_Y_BASE = 44;
const HUD_MIN_W = 220;
const TAU = Math.PI * 2;

const WORLD_METHODS = Object.freeze([
  'save',
  'restore',
  'beginPath',
  'arc',
  'fill',
  'stroke',
]);
const HUD_METHODS = Object.freeze(['save', 'restore', 'fillRect', 'strokeRect', 'fillText']);

const UI = { t: -1, id: null, rows: [], html: '', el: null, open: true };

function roundCoord(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return Number.isFinite(rounded) ? rounded : null;
}

function parseRow(row) {
  if (!Array.isArray(row) || row.length !== 3) return null;
  const x = roundCoord(row[0]);
  const y = roundCoord(row[1]);
  if (x === null || y === null) return null;
  if (typeof row[2] !== 'string') return null;
  const k = row[2].trim().slice(0, KIND_MAX);
  return { x, y, k };
}

function parseRows(raw) {
  if (!Array.isArray(raw)) return [];
  const rows = [];
  const cap = Math.min(raw.length, MAX_ROWS);
  for (let i = 0; i < cap; i++) {
    const row = parseRow(raw[i]);
    if (row) rows.push(row);
  }
  return rows;
}

function resetUI(state) {
  const snap = state && state.snap ? state.snap : null;
  const t = snap ? snap.t : null;
  UI.t = typeof t === 'number' && Number.isFinite(t) ? t : -1;
  UI.id = state && state.id !== undefined ? state.id : null;
  UI.rows = [];
  UI.html = '';
}

function onSnapshot(state, f) {
  const s = state || {};
  const snap = s.snap || null;
  const id = s.id !== undefined ? s.id : null;
  const rawT = snap ? snap.t : null;
  const hasT = typeof rawT === 'number' && Number.isFinite(rawT);
  const wentBack = hasT && UI.t !== -1 && rawT < UI.t;
  if (id !== UI.id || wentBack) resetUI(s);
  UI.id = id;
  if (hasT) UI.t = rawT;
  const src = f ? f[ID] : null;
  const table = src && src.p ? src.p : null;
  const raw = table && id != null ? table[id] : null;
  UI.rows = parseRows(raw);
}

function haloFor(kind) {
  if (kind === 'rare-candy') return { fill: COLORS.gold, ring: COLORS.gold };
  if (kind === 'e') return { fill: COLORS.info, ring: COLORS.green };
  return { fill: COLORS.amber, ring: COLORS.paper };
}

function hasMethods(target, names) {
  if (!target) return false;
  for (let i = 0; i < names.length; i++) {
    if (typeof target[names[i]] !== 'function') return false;
  }
  return true;
}

function safeRestore(ctx) {
  try {
    ctx.restore();
    return true;
  } catch (err) {
    return false;
  }
}

function drawPool(ctx, x, y, radius, fill, alpha) {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function drawLightPool(ctx, x, y, fill, zoom, now) {
  const r =
    (POOL_R / zoom) * (1 + 0.08 * Math.sin(now / PULSE + x * 0.01));
  drawPool(ctx, x, y, r, fill, 0.1);
  drawPool(ctx, x, y, r * 0.62, fill, 0.14);
  drawPool(ctx, x, y, r * 0.34, fill, 0.18);
}

function strokeRing(ctx, x, y, radius, width, color, alpha) {
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.stroke();
}

function drawPickupRing(ctx, x, y, kind, ringColor, zoom, now) {
  const pulse = 1 + 0.12 * Math.sin(now / PULSE + y * 0.013);
  strokeRing(ctx, x, y, (RING_R / zoom) * pulse, 2, ringColor, 1);
  strokeRing(ctx, x, y, CORE_R / zoom, 1.5, COLORS.paper, 1);
  if (kind === 'rare-candy') {
    strokeRing(ctx, x, y, (RING_R + 6) / zoom, 1.5, COLORS.paper, 0.7);
  }
}

function drawWorld(ctx, cam, state) {
  const s = state || {};
  if (s.id == null || !s.snap || !UI.rows.length) return;
  if (!hasMethods(ctx, WORLD_METHODS)) return;
  const z = cam && cam.z ? cam.z : 1;
  const zoom = Math.max(0.65, z);
  const now = Number.isFinite(s.now) ? s.now : 0;
  let saved = false;
  try {
    ctx.save();
    saved = true;
    for (let i = 0; i < UI.rows.length; i++) {
      const row = UI.rows[i];
      if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
      const kind = typeof row.k === 'string' ? row.k : '';
      const halo = haloFor(kind);
      drawLightPool(ctx, row.x, row.y, halo.fill, zoom, now);
      drawPickupRing(ctx, row.x, row.y, kind, halo.ring, zoom, now);
    }
  } catch (err) {
    return;
  } finally {
    if (saved) safeRestore(ctx);
  }
}

function drawHud(ctx, state) {
  const s = state || {};
  if (s.id == null || !s.me || !UI.rows.length) return;
  if (!hasMethods(ctx, HUD_METHODS)) return;
  const W = s.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = s.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (W < HUD_MIN_W) return;
  const x = CHIP_X;
  const y = Math.min(H - 34, CHIP_Y_BASE);
  const text = 'ORBS NEARBY ' + UI.rows.length;
  let saved = false;
  try {
    ctx.save();
    saved = true;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, CHIP_W, CHIP_H);
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.trim;
    ctx.strokeRect(x, y, CHIP_W, CHIP_H);
    ctx.font = 'bold 10px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.onDark;
    ctx.fillText(text, x + 8, y + CHIP_H / 2 + 0.5);
  } catch (err) {
    return;
  } finally {
    if (saved) safeRestore(ctx);
  }
}

function panelLines(state) {
  const s = state || {};
  const lines = [TITLE, RULE];
  if (!s.me) {
    lines.push(SPECTATING);
    return lines;
  }
  if (!UI.rows.length) {
    lines.push(EMPTY_TEXT);
    return lines;
  }
  let nE = 0;
  let nR = 0;
  let nO = 0;
  for (let i = 0; i < UI.rows.length; i++) {
    const k = UI.rows[i].k;
    if (k === 'e') nE++;
    else if (k === 'rare-candy') nR++;
    else nO++;
  }
  const first = UI.rows[0];
  lines.push('Nearby orbs: ' + UI.rows.length);
  lines.push('EXP: ' + nE);
  lines.push('Rare Candy: ' + nR);
  lines.push('Other: ' + nO);
  lines.push('Nearest: (' + first.x + ', ' + first.y + ') ' + first.k);
  return lines;
}

function applyPanelStyle(el) {
  const style = el && el.style;
  if (!style) return;
  style.color = COLORS.ink;
  style.background = COLORS.paper;
  style.backgroundColor = COLORS.paper;
  style.border = '1px solid ' + COLORS.trim;
  style.padding = '6px 8px';
  style.font = '12px sans-serif';
  style.fontSize = '12px';
  style.fontFamily = 'sans-serif';
  style.borderRadius = '4px';
  style.maxWidth = '300px';
  style.whiteSpace = 'pre-line';
  style.boxSizing = 'border-box';
}

function ensurePanel() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  const doc = document;
  let el = null;
  if (typeof doc.getElementById === 'function') {
    el = doc.getElementById(PANEL_ID);
  }
  if (!el) {
    if (typeof doc.createElement !== 'function') return null;
    el = doc.createElement('div');
    if (!el) return null;
    el.id = PANEL_ID;
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('id', PANEL_ID);
      el.setAttribute('aria-live', PANEL_ARIA);
    }
    const parent =
      (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body;
    if (!parent || typeof parent.appendChild !== 'function') return null;
    parent.appendChild(el);
  } else if (typeof el.setAttribute === 'function') {
    el.setAttribute('aria-live', PANEL_ARIA);
  }
  applyPanelStyle(el);
  UI.el = el;
  return el;
}

function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  let el = null;
  try {
    el = ensurePanel();
  } catch (err) {
    return;
  }
  if (!el) return;
  const text = panelLines(state).join('\n');
  if (UI.html === text) return;
  try {
    el.textContent = text;
    UI.html = text;
  } catch (err) {
    return;
  }
}

export default {
  id: ID,
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  panel,
};
