// Comeback mods HUD client feature (client half of shared feature `comeback-mods`).
// Reads snapshot fragments only: draws a compact chip near the local HUD and a
// read-only overlay panel listing the HP-deficit, flank, band and multiplier.
// No keys, no sends, no state mutation, no DOM during canvas drawing.
import { COLORS } from '../tokens.js';

export const ID = 'comeback-mods';
const EL_ID = 'feat-comeback-mods';
const TEXT_MAX = 24;
const BAD_KEYS = { __proto__: true, constructor: true, prototype: true };
const CHIP = Object.freeze({ x: 8, y: 58, w: 150, h: 22, r: 5, pad: 6, labelW: 32 });

const UI = { id: null, key: '', row: null, html: '', el: null };

function isObj(v) {
  return !!v && typeof v === 'object';
}

function trunc(text, max) {
  const s = typeof text === 'string' ? text : text == null ? '' : String(text);
  return s.length > max ? s.slice(0, max) : s;
}

function token(key, fallback) {
  if (isObj(COLORS)) {
    const v = COLORS[key];
    if (typeof v === 'string' && v) return v;
  }
  return fallback;
}

function mulText(mul100) {
  return `x${(mul100 / 100).toFixed(2)}`;
}

function bandLabel(band) {
  return band === 1 ? 'near' : band === -1 ? 'far' : 'mid';
}

function localId(state) {
  if (!isObj(state)) return null;
  if (state.id != null) return state.id;
  const me = state.me;
  if (isObj(me)) return me.id != null ? me.id : null;
  return me != null ? me : null;
}

function fragOf(state, f) {
  const fromF = isObj(f) ? f[ID] : null;
  if (isObj(fromF)) return fromF;
  const fromState = isObj(state) && isObj(state.f) ? state.f[ID] : null;
  return isObj(fromState) ? fromState : null;
}

function intIn(v, lo, hi) {
  if (typeof v !== 'number' || !Number.isInteger(v)) return null;
  return v < lo || v > hi ? null : v;
}

function readRow(frag, id) {
  if (!isObj(frag) || id == null) return null;
  const on = frag.on;
  if (on !== 0 && on !== 1) return null;
  if (on !== 1) return null;
  const pack = frag.p;
  if (!isObj(pack) || Array.isArray(pack)) return null;
  const key = String(id);
  if (BAD_KEYS[key]) return null;
  if (!Object.prototype.hasOwnProperty.call(pack, key)) return null;
  const raw = pack[key];
  if (!Array.isArray(raw) || raw.length < 4) return null;
  const hpPct = intIn(raw[0], 0, 100);
  if (hpPct === null) return null;
  if (raw[1] !== 0 && raw[1] !== 10) return null;
  const flank10 = raw[1];
  const band = raw[2];
  if (band !== -1 && band !== 0 && band !== 1) return null;
  const mul100 = intIn(raw[3], 75, 130);
  if (mul100 === null) return null;
  return { hpPct, flank10, band, mul100, key: key + '|' + raw.slice(0, 4).join(',') };
}

export function onSnapshot(state, f) {
  const id = localId(state);
  const next = readRow(fragOf(state, f), id);
  const key = next ? next.key : '';
  if (key === UI.key && (key === '' || String(id) === String(UI.id))) {
    if (!key) UI.row = null;
    return;
  }
  UI.id = id;
  UI.key = key;
  UI.row = next;
  UI.html = '';
}

function currentRow(state) {
  const id = localId(state);
  const frag = fragOf(state, null);
  const row = readRow(frag, id);
  if (row) return row;
  if (!frag && UI.row && String(UI.id) === String(id)) return UI.row;
  return null;
}

function tintOf(mul100) {
  if (mul100 > 100) return token('green', '#888');
  if (mul100 < 100) return token('red', '#888');
  return token('trim', '#888');
}

function pipText(row) {
  const parts = [];
  if (row.hpPct > 0) parts.push('HP');
  if (row.flank10 === 10) parts.push('FLANK');
  if (row.band !== 0) parts.push(row.band === 1 ? 'BAND NEAR' : 'BAND FAR');
  return trunc(parts.join(' '), TEXT_MAX);
}

function canvasReady(ctx) {
  return isObj(ctx) && typeof ctx.save === 'function' && typeof ctx.restore === 'function' && typeof ctx.fillText === 'function';
}

function roundRectPath(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, r);
    return;
  }
  if (typeof ctx.moveTo !== 'function' || typeof ctx.lineTo !== 'function' || typeof ctx.quadraticCurveTo !== 'function') {
    if (typeof ctx.rect === 'function') ctx.rect(x, y, w, h);
    return;
  }
  const rr = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  if (typeof ctx.closePath === 'function') ctx.closePath();
}

function drawChip(ctx, row) {
  const tint = tintOf(row.mul100);
  const x = CHIP.x;
  const y = CHIP.y;
  const w = CHIP.w;
  const h = CHIP.h;
  if (typeof ctx.beginPath === 'function') {
    ctx.beginPath();
    roundRectPath(ctx, x, y, w, h, CHIP.r);
    if (typeof ctx.fill === 'function') {
      ctx.fillStyle = token('ink', '#888');
      ctx.fill();
    }
    if (typeof ctx.stroke === 'function') {
      ctx.lineWidth = 2;
      ctx.strokeStyle = tint;
      ctx.stroke();
    }
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillStyle = tint;
  ctx.fillText(trunc(mulText(row.mul100), TEXT_MAX), x + CHIP.pad, y + h / 2);
  ctx.font = 'bold 8px sans-serif';
  ctx.fillStyle = token('onDark', '#fff');
  ctx.fillText(pipText(row), x + CHIP.pad + CHIP.labelW, y + h / 2);
}

export function drawHud(ctx, state) {
  if (typeof ctx?.save !== 'function') return;
  if (!canvasReady(ctx)) return;
  const row = currentRow(state);
  if (!row) return;
  ctx.save();
  try {
    drawChip(ctx, row);
  } finally {
    ctx.restore();
  }
}

function panelStyle() {
  const ink = token('ink', '#888');
  const paper = token('paper', '#fff');
  const trim = token('trim', '#888');
  return `color: ${ink}; background: ${paper}; border: 2px solid ${trim}; ` + 'padding: 4px 8px; font: 11px sans-serif; border-radius: 4px; white-space: pre-line; ' + 'pointer-events: none;';
}

function panelText(row) {
  const lines = [`Comeback ${mulText(row.mul100)}`, `HP deficit ${row.hpPct}%`, `Flank ${row.flank10 === 10 ? 'on' : 'off'}`, `Band ${bandLabel(row.band)}`];
  return lines.map(line => trunc(line, TEXT_MAX)).join('\n');
}

function dropEl() {
  const el = UI.el;
  UI.el = null;
  UI.html = '';
  if (el && el.parentNode && typeof el.parentNode.removeChild === 'function') {
    el.parentNode.removeChild(el);
  }
}

function ensureEl(doc) {
  let el = typeof doc.getElementById === 'function' ? doc.getElementById(EL_ID) : null;
  if (el && el.parentNode) {
    UI.el = el;
    return el;
  }
  if (!el && typeof doc.createElement === 'function') el = doc.createElement('div');
  if (!el) return null;
  el.id = EL_ID;
  if (typeof el.setAttribute === 'function') el.setAttribute('data-feat-overlay', '1');
  if (el.style) el.style.cssText = panelStyle();
  if (!el.parentNode) {
    const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    const host = hud || doc.body || null;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(el);
  }
  UI.el = el;
  return el;
}

export function panel(state) {
  if (typeof document === 'undefined' || !document) return null;
  const row = currentRow(state);
  if (!row) {
    dropEl();
    return null;
  }
  const el = ensureEl(document);
  if (!el) return null;
  const text = panelText(row);
  if (UI.html !== text || el.textContent !== text) {
    UI.html = text;
    if (el.textContent !== text) el.textContent = text;
  }
  return el;
}

const comebackMods = {
  id: ID,
  on: true,
  onSnapshot,
  drawHud,
  panel,
};

export default comebackMods;
