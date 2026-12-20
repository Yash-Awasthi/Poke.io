// Client half of delayed-attacks: reads the snapshot fragment and draws world charging
// markers plus a compact local HUD line. Read-only over state; no keys, no send, no RNG.
import { COLORS } from '../tokens.js';

const MAX_MARKERS = 8;
const TEXT_MAX = 24;
const RING_RADIUS = 26;
const TYPE_NAMES = ['Ground', 'Water', 'Rock', 'Flying'];
const TYPE_TOKENS = [
  ['typeGround', 'ground'],
  ['typeWater', 'water'],
  ['typeRock', 'rock'],
  ['typeFlying', 'flying'],
];
const FALLBACK_COLORS = ['#b08968', '#4a90d9', '#9a8a78', '#8fb8e8'];
const EMPTY = Object.freeze({ active: false, markers: Object.freeze([]), local: null, sig: '' });
const cache = new WeakMap();

let panelEl = null;
let panelHud = null;
let panelSig = null;

function isInt(value, min, max) {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function trunc(value) {
  return typeof value === 'string' ? value.slice(0, TEXT_MAX) : '';
}

function tokenColor(index) {
  const pair = TYPE_TOKENS[index] || TYPE_TOKENS[0];
  const fallback = FALLBACK_COLORS[index] || FALLBACK_COLORS[0];
  const source = COLORS && typeof COLORS === 'object' ? COLORS : null;
  if (source) {
    const direct = source[pair[0]];
    if (typeof direct === 'string' && direct) return direct;
    const plain = source[pair[1]];
    if (typeof plain === 'string' && plain) return plain;
    const nested = source.types && typeof source.types === 'object' ? (source.types[pair[0]] ?? source.types[pair[1]]) : null;
    if (typeof nested === 'string' && nested) return nested;
  }
  return fallback;
}

function readLocal(frag, state) {
  const id = state?.id ?? state?.me?.id;
  if (id == null || !frag.p || typeof frag.p !== 'object') return null;
  const row = frag.p[String(id)];
  if (!Array.isArray(row) || row.length < 5) return null;
  const mv = trunc(row[0]);
  if (!mv) return null;
  if (!isInt(row[2], 0, 11) || !isInt(row[3], 0, 100) || !isInt(row[4], 0, 999)) return null;
  const ty = typeof row[1] === 'string' ? trunc(row[1]) : isInt(row[1], 0, 3) ? row[1] : '';
  return { mv, ty, left: row[2], pct: row[3], canceled: row[4] };
}

function readMarkers(frag) {
  const out = [];
  if (!Array.isArray(frag.m)) return out;
  for (let i = 0; i < frag.m.length && out.length < MAX_MARKERS; i++) {
    const row = frag.m[i];
    if (!Array.isArray(row) || row.length < 5) continue;
    const x = row[0];
    const y = row[1];
    if (typeof x !== 'number' || !Number.isFinite(x) || typeof y !== 'number' || !Number.isFinite(y)) continue;
    if (!isInt(row[2], 0, 3) || !isInt(row[3], 0, 11) || !isInt(row[4], 0, 100)) continue;
    out.push({ x, y, ty: row[2], left: row[3], pct: row[4] });
  }
  return out;
}

function signatureOf(markers, local) {
  const parts = [];
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    parts.push(m.x + ',' + m.y + ',' + m.ty + ',' + m.left + ',' + m.pct);
  }
  const body = parts.join(';');
  if (!local) return body;
  return body + '|L:' + local.mv + ',' + local.left + ',' + local.pct + ',' + local.canceled;
}

function clearPanelDom() {
  if (panelEl && panelEl.parentNode) panelEl.parentNode.removeChild(panelEl);
  panelEl = null;
  panelHud = null;
  panelSig = null;
}

function readCache(state) {
  if (!state || (typeof state !== 'object' && typeof state !== 'function')) return EMPTY;
  return cache.get(state) || EMPTY;
}

/**
 * Parse the delayed-attacks fragment once per frame. Malformed fragments and rows clear or
 * are skipped; valid markers are capped at eight and cached for the draw hooks.
 */
export function onSnapshot(state, f) {
  if (!state || (typeof state !== 'object' && typeof state !== 'function')) return;
  const src = f && typeof f === 'object' ? f : state.f && typeof state.f === 'object' ? state.f : null;
  const frag = src && typeof src === 'object' ? src['delayed-attacks'] : null;
  if (!frag || typeof frag !== 'object' || Array.isArray(frag) || (frag.on !== 0 && frag.on !== 1)) {
    cache.set(state, EMPTY);
    return;
  }
  if (frag.on !== 1) {
    cache.set(state, EMPTY);
    return;
  }
  const markers = readMarkers(frag);
  const local = readLocal(frag, state);
  const sig = signatureOf(markers, local);
  cache.set(state, { active: true, markers, local, sig });
}

function ringPath(ctx, x, y, radius, start, end) {
  if (typeof ctx.beginPath === 'function') ctx.beginPath();
  if (typeof ctx.arc === 'function') ctx.arc(x, y, radius, start, end);
  if (typeof ctx.stroke === 'function') ctx.stroke();
}

/** Draw one charging ring and countdown arc per pending marker in world space. */
export function drawWorld(ctx, cam, state) {
  if (typeof ctx?.save !== 'function') return;
  const c = readCache(state);
  if (!c.active || !c.markers.length) return;
  if (typeof ctx.save === 'function') ctx.save();
  if (typeof ctx.lineCap !== 'undefined') ctx.lineCap = 'round';
  for (let i = 0; i < c.markers.length; i++) {
    const m = c.markers[i];
    const color = tokenColor(m.ty);
    if (typeof ctx.strokeStyle !== 'undefined') ctx.strokeStyle = color;
    if (typeof ctx.lineWidth !== 'undefined') ctx.lineWidth = 3;
    if (typeof ctx.globalAlpha !== 'undefined') ctx.globalAlpha = 0.35;
    ringPath(ctx, m.x, m.y, RING_RADIUS, 0, Math.PI * 2);
    if (typeof ctx.globalAlpha !== 'undefined') ctx.globalAlpha = 1;
    const sweep = (m.pct / 100) * Math.PI * 2;
    if (sweep > 0) ringPath(ctx, m.x, m.y, RING_RADIUS, -Math.PI / 2, -Math.PI / 2 + sweep);
    if (typeof ctx.fillStyle !== 'undefined') ctx.fillStyle = color;
    if (typeof ctx.beginPath === 'function') ctx.beginPath();
    if (typeof ctx.arc === 'function') ctx.arc(m.x, m.y, 4, 0, Math.PI * 2);
    if (typeof ctx.fill === 'function') ctx.fill();
  }
  if (typeof ctx.restore === 'function') ctx.restore();
}

/** Draw one compact screen-space line for the local player's pending cast. */
export function drawHud(ctx, state) {
  if (typeof ctx?.save !== 'function') return;
  const c = readCache(state);
  const row = c.active ? c.local : null;
  if (!row) return;
  const seconds = (row.left / 10).toFixed(1);
  const line = trunc(row.mv) + ' ' + seconds + 's ' + row.pct + '%';
  const color = tokenColor(typeof row.ty === 'number' ? row.ty : 0);
  const height = typeof ctx.canvas?.height === 'number' && Number.isFinite(ctx.canvas.height) ? ctx.canvas.height : 0;
  const y = height > 24 ? height - 12 : 16;
  if (typeof ctx.save === 'function') ctx.save();
  if (typeof ctx.fillStyle !== 'undefined') ctx.fillStyle = color;
  if (typeof ctx.font !== 'undefined') ctx.font = "12px 'Press Start 2P', 'Courier New', monospace";
  if (typeof ctx.textBaseline !== 'undefined') ctx.textBaseline = 'alphabetic';
  if (typeof ctx.fillText === 'function') ctx.fillText(line, 12, y);
  if (typeof ctx.restore === 'function') ctx.restore();
}

function panelText(c) {
  const parts = [];
  for (let i = 0; i < c.markers.length; i++) {
    const m = c.markers[i];
    const label = TYPE_NAMES[m.ty] || TYPE_NAMES[0];
    parts.push(label + ' ' + (m.left / 10).toFixed(1) + 's ' + m.pct + '%');
  }
  return trunc(parts.join(' | '));
}

/** Read-only overlay panel listing pending markers; removed when absent, off or no DOM. */
export function panel(state) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) return null;
  const c = readCache(state);
  const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
  if (!c.active || !hud) {
    clearPanelDom();
    return null;
  }
  if (!panelEl || panelHud !== hud || panelEl.parentNode !== hud) {
    if (panelEl && panelEl.parentNode) panelEl.parentNode.removeChild(panelEl);
    const make = typeof doc.createElement === 'function' ? doc.createElement('div') : null;
    if (!make) return null;
    panelEl = make;
    panelHud = hud;
    panelSig = null;
    panelEl.id = 'feat-delayed-attacks';
    if (typeof panelEl.setAttribute === 'function') panelEl.setAttribute('data-feat-overlay', '1');
    hud.appendChild(panelEl);
  }
  if (panelSig !== c.sig) {
    panelSig = c.sig;
    panelEl.textContent = panelText(c);
  }
  return panelEl;
}

const feature = { id: 'delayed-attacks', on: true, onSnapshot, drawWorld, drawHud, panel };
export default feature;
