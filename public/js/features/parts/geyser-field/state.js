import { COLORS } from '../../../tokens.js';

export const ID = 'geyser-field';
export const RADIUS = 90;
export const NEAR_HUD = 240;
export const PLUME_MS = 1500;
export const MAX_ROWS = 6;
export const TAU = Math.PI * 2;
export const FONT = 'bold 12px sans-serif';

export const BARS = Object.freeze([Object.freeze({ w: 12, h: 72, fill: COLORS.paper }), Object.freeze({ w: 8, h: 54, fill: COLORS.info }), Object.freeze({ w: 6, h: 38, fill: COLORS.paper })]);

export const TXT = Object.freeze({
  title: 'Geyser Field — seeded vents',
  rule: 'Vents warn for 3 s then erupt for 1.5 s: within 90 px you are launched and soaked; every third eruption drops a Rare Candy.',
  spectating: 'Geyser Field: spectating',
  noVents: 'No geysers in this world.',
  nearestNone: 'none within 240 px',
});

export const WORLD_METHODS = Object.freeze(['save', 'restore', 'beginPath', 'ellipse', 'arc', 'fill', 'stroke', 'moveTo', 'lineTo', 'fillRect', 'strokeRect', 'strokeText', 'fillText']);
export const HUD_METHODS = Object.freeze(['save', 'restore', 'fillRect', 'strokeRect', 'fillText']);

export const UI = { t: -1, id: null, v: [], near: null, html: '', el: null, open: true };

export function finite(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

export function clockOf(state) {
  const t = state && state.snap ? state.snap.t : undefined;
  return finite(t) ? t : -1;
}

export function idOf(state) {
  return state && state.id !== undefined ? state.id : null;
}

export function resetUI(state) {
  UI.t = clockOf(state);
  UI.id = idOf(state);
  UI.v = [];
  UI.near = null;
  UI.html = '';
}

export function syncUI(state) {
  const t = clockOf(state);
  if (idOf(state) !== UI.id || t < UI.t) resetUI(state);
  else UI.t = t;
}

export function validRow(raw) {
  if (!Array.isArray(raw) || raw.length !== 6) return null;
  const id = raw[0],
    x = raw[1],
    y = raw[2],
    ph = raw[3],
    rem = raw[4],
    name = raw[5];
  if (!Number.isInteger(id)) return null;
  if (!finite(x) || !finite(y)) return null;
  if (ph !== 0 && ph !== 1 && ph !== 2) return null;
  if (!finite(rem) || rem < 0) return null;
  if (typeof name !== 'string') return null;
  return [id, x, y, ph, rem, name.trim().slice(0, 20)];
}

export function readRows(src) {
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

export const keys = {};
