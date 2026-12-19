import { COLORS } from '../tokens.js';

const ID = 'geyser-field';
const RADIUS = 90;
const NEAR_HUD = 240;
const PLUME_MS = 1500;
const MAX_ROWS = 6;
const TAU = Math.PI * 2;
const FONT = 'bold 12px sans-serif';

const BARS = Object.freeze([
  Object.freeze({ w: 12, h: 72, fill: COLORS.paper }),
  Object.freeze({ w: 8, h: 54, fill: COLORS.info }),
  Object.freeze({ w: 6, h: 38, fill: COLORS.paper }),
]);

const TXT = Object.freeze({
  title: 'Geyser Field — seeded vents',
  rule: 'Vents warn for 3 s then erupt for 1.5 s: within 90 px you are launched and soaked; every third eruption drops a Rare Candy.',
  spectating: 'Geyser Field: spectating',
  noVents: 'No geysers in this world.',
  nearestNone: 'none within 240 px',
});

const WORLD_METHODS = Object.freeze(['save', 'restore', 'beginPath', 'ellipse', 'arc', 'fill', 'stroke', 'moveTo', 'lineTo', 'fillRect', 'strokeRect', 'strokeText', 'fillText']);
const HUD_METHODS = Object.freeze(['save', 'restore', 'fillRect', 'strokeRect', 'fillText']);

const UI = { t: -1, id: null, v: [], near: null, html: '', el: null, open: true };

function finite(v) { return typeof v === 'number' && Number.isFinite(v); }

function clockOf(state) {
  const t = state && state.snap ? state.snap.t : undefined;
  return finite(t) ? t : -1;
}

function idOf(state) {
  return state && state.id !== undefined ? state.id : null;
}

function resetUI(state) {
  UI.t = clockOf(state);
  UI.id = idOf(state);
  UI.v = [];
  UI.near = null;
  UI.html = '';
}

function syncUI(state) {
  const t = clockOf(state);
  if (idOf(state) !== UI.id || t < UI.t) resetUI(state);
  else UI.t = t;
}

function validRow(raw) {
  if (!Array.isArray(raw) || raw.length !== 6) return null;
  const id = raw[0], x = raw[1], y = raw[2], ph = raw[3], rem = raw[4], name = raw[5];
  if (!Number.isInteger(id)) return null;
  if (!finite(x) || !finite(y)) return null;
  if (ph !== 0 && ph !== 1 && ph !== 2) return null;
  if (!finite(rem) || rem < 0) return null;
  if (typeof name !== 'string') return null;
  return [id, x, y, ph, rem, name.trim().slice(0, 20)];
}

function readRows(src) {
  const raw = src && Array.isArray(src.v) ? src.v : [];
  const rows = [];
  for (const item of raw) {
    const row = validRow(item);
    if (!row) continue;
    rows.push(row);
    if (rows.length >= MAX_ROWS) break;
  }
  return rows;
}

export function onSnapshot(state, f) {
  const st = state || {};
  syncUI(st);
  const src = f ? f[ID] : null;
  UI.v = readRows(src);
  UI.near = null;
  const me = st.me;
  if (!me || !finite(me.x) || !finite(me.y)) return;
  let best = null;
  for (const row of UI.v) {
    const d = Math.hypot(me.x - row[1], me.y - row[2]);
    if (!Number.isFinite(d)) continue;
    if (!best || d < best.d) best = { row, d };
  }
  if (best && best.d <= NEAR_HUD) UI.near = best;
}

function hasMethods(ctx, methods) {
  if (!ctx) return false;
  for (const key of methods) {
    if (typeof ctx[key] !== 'function') return false;
  }
  return true;
}

function dash(ctx, parts) {
  if (typeof ctx.setLineDash === 'function') ctx.setLineDash(parts);
}

function drawText(ctx, text, x, y, fill, stroke, font) {
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 3;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function drawBase(ctx, x, y) {
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = COLORS.muted;
  ctx.beginPath();
  ctx.ellipse(x, y + 4, 24, 10, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = COLORS.ink;
  ctx.beginPath();
  ctx.ellipse(x, y + 4, 12, 5, 0, 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawIdle(ctx, x, y) {
  ctx.globalAlpha = 0.35;
  ctx.strokeStyle = COLORS.paper;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - 3, y - 12);
  ctx.lineTo(x - 3, y - 22);
  ctx.moveTo(x + 3, y - 12);
  ctx.lineTo(x + 3, y - 22);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function warnRadius(rem) {
  const r = 30 + (rem / 3) * 60;
  return Math.max(30, Math.min(RADIUS, r));
}

function drawWarn(ctx, x, y, rem) {
  ctx.globalAlpha = 0.85;
  ctx.strokeStyle = COLORS.amber;
  ctx.lineWidth = 3;
  dash(ctx, []);
  ctx.beginPath();
  ctx.arc(x, y, warnRadius(rem), 0, TAU);
  ctx.stroke();
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 2;
  dash(ctx, [6, 6]);
  ctx.beginPath();
  ctx.arc(x, y, RADIUS, 0, TAU);
  ctx.stroke();
  dash(ctx, []);
  ctx.globalAlpha = 1;
  drawText(ctx, 'GEYSER ' + Math.ceil(rem) + 's', x, y - 78, COLORS.paper, COLORS.ink, FONT);
}

function drawPlume(ctx, x, y) {
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 2;
  for (const bar of BARS) {
    const bx = x - bar.w / 2;
    const by = y - bar.h;
    ctx.fillStyle = bar.fill;
    ctx.fillRect(bx, by, bar.w, bar.h);
    ctx.strokeRect(bx, by, bar.w, bar.h);
  }
}

function drawDrops(ctx, x, y) {
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = COLORS.info;
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * TAU + 0.35;
    const rad = 24 + (i % 2) * 9;
    const dx = Math.cos(ang) * rad;
    const dy = Math.sin(ang) * rad * 0.8;
    ctx.beginPath();
    ctx.arc(x + dx, y - 40 + dy, 2.5 - (i % 2) * 0.5, 0, TAU);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function eruptionFade(rem) {
  if (!finite(rem)) return 0;
  return Math.max(0, Math.min(1, (rem * 1000) / PLUME_MS));
}

function drawErupt(ctx, x, y, rem) {
  ctx.globalAlpha = 0.6 * eruptionFade(rem);
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 2.5;
  dash(ctx, []);
  ctx.beginPath();
  ctx.arc(x, y, RADIUS, 0, TAU);
  ctx.stroke();
  drawPlume(ctx, x, y);
  drawDrops(ctx, x, y);
  ctx.globalAlpha = 1;
  drawText(ctx, 'ERUPT!', x, y - 92, COLORS.red, COLORS.ink, FONT);
}

function drawVent(ctx, row) {
  const x = row[1], y = row[2], ph = row[3], rem = row[4];
  drawBase(ctx, x, y);
  if (ph === 0) drawIdle(ctx, x, y);
  else if (ph === 1) drawWarn(ctx, x, y, rem);
  else drawErupt(ctx, x, y, rem);
  ctx.globalAlpha = 1;
  dash(ctx, []);
}

export function drawWorld(ctx, cam, state) {
  if (!hasMethods(ctx, WORLD_METHODS)) return;
  if (!state || state.id == null || !state.snap || !UI.v.length) return;
  ctx.save();
  try {
    for (const row of UI.v) drawVent(ctx, row);
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!hasMethods(ctx, HUD_METHODS)) return;
  if (!state || state.id == null || !state.me || !UI.near) return;
  const W = Number(state.W) || Number(ctx.canvas && ctx.canvas.width) || 0;
  const H = Number(state.H) || Number(ctx.canvas && ctx.canvas.height) || 0;
  if (W < 240) return;
  const { row, d } = UI.near;
  const ph = row[3];
  const w = Math.min(400, W - 24);
  const x = (W - w) / 2;
  const y = Math.max(10, H - 66);
  const accent = ph === 2 ? COLORS.red : ph === 1 ? COLORS.amber : COLORS.trim;
  const text = ph === 2
    ? 'GEYSER ' + row[5] + ' — ERUPTING! stay back'
    : 'GEYSER ' + row[5] + ' · erupts in ' + Math.ceil(row[4]) + 's';
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, 26);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, 26);
    ctx.font = FONT;
    ctx.fillStyle = COLORS.paper;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, W / 2, y + 13, Math.max(1, W - 60));
    if (ph === 1 && row[4] <= 1) {
      ctx.font = 'bold 14px sans-serif';
      ctx.fillStyle = COLORS.red;
      ctx.fillText('GET CLEAR', W / 2, y + 42);
    }
    if (d <= RADIUS) {
      const ty = Math.max(12, H - 96);
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(12, ty, 136, 22);
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 2;
      ctx.strokeRect(12, ty, 136, 22);
      ctx.fillStyle = COLORS.red;
      ctx.font = FONT;
      ctx.textAlign = 'left';
      ctx.fillText('IN BLAST RANGE', 20, ty + 11);
    }
  } finally {
    ctx.restore();
  }
}

export const keys = {};

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el) return UI.el;
  if (typeof document.createElement !== 'function') return null;
  const el = document.createElement('div');
  if (!el) return null;
  el.id = 'feat-geyser-field';
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  const s = el.style || {};
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = '2px solid ' + COLORS.trim;
  s.padding = '6px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '320px';
  s.whiteSpace = 'pre-line';
  const root = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
  if (root && typeof root.appendChild === 'function') root.appendChild(el);
  UI.el = el;
  return el;
}

function nearestLine() {
  if (!UI.near) return 'Nearest: ' + TXT.nearestNone;
  return 'Nearest: ' + UI.near.row[5] + ' (' + Math.round(UI.near.d) + ' px)';
}

function phaseName(ph) {
  if (ph === 2) return 'ERUPTING';
  if (ph === 1) return 'warning';
  return 'idle';
}

function panelText(state) {
  const me = state ? state.me : null;
  const lines = [TXT.title, TXT.rule];
  if (!me) {
    lines.push(TXT.spectating);
  } else if (!UI.v.length) {
    lines.push(TXT.noVents);
  } else {
    lines.push('Vents: ' + UI.v.length);
    lines.push(nearestLine());
    for (const row of UI.v) {
      const phase = phaseName(row[3]);
      lines.push(row[5] + ' (' + row[1] + ', ' + row[2] + ') — ' + phase + ' ' + row[4].toFixed(1) + 's');
    }
  }
  return lines.join('\n');
}

export function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  const text = panelText(state);
  if (text === UI.html) return;
  UI.html = text;
  el.textContent = text;
}

export default {
  id: ID,
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
