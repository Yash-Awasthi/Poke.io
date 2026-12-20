// Stride ailments HUD: compact stride-tick progress bar, poise pips and braced count for the
// local player, plus a read-only panel. Canvas and read-only DOM only; no input hooks, no
// outbound actions, no state mutation.

import { COLORS } from '../tokens.js';

const ID = 'stride-ailments';
const PANEL_ID = 'feat-stride-ailments';
const STEP_UNITS = 18;
const POISE_MAX = 2;
const HUD = Object.freeze({
  x: 76,
  y: 20,
  w: 64,
  h: 6,
  pipY: 32,
  pipR: 3,
  pipGap: 9,
  textY: 44,
  textCap: 24,
});
const ROW_LABELS = Object.freeze(['Stride', 'Poise', 'Braced', 'Ticks']);
const UI = {
  sig: '',
  row: null,
  el: null,
  rows: null,
  panelSig: '',
  panelEl: null,
};

function token(name, fallback) {
  const table = COLORS && typeof COLORS === 'object' ? COLORS : null;
  if (!table) return '';
  return table[name] || table[fallback] || '';
}

function cleanInt(value, min, max) {
  if (!Number.isInteger(value)) return null;
  if (value < min || value > max) return null;
  return value;
}

function playerId(state) {
  if (!state || typeof state !== 'object') return null;
  if (state.id != null) return state.id;
  const me = state.me;
  if (me && typeof me === 'object' && me.id != null) return me.id;
  return null;
}

function fragmentOf(state, f) {
  if (f && typeof f === 'object') {
    const given = f[ID];
    if (given && typeof given === 'object') return given;
  }
  const map = state && typeof state === 'object' ? state.f : null;
  if (!map || typeof map !== 'object') return null;
  const frag = map[ID];
  return frag && typeof frag === 'object' ? frag : null;
}

function rowOf(state, f) {
  const id = playerId(state);
  if (id == null) return null;
  const frag = fragmentOf(state, f);
  if (!frag) return null;
  const pack = frag.p;
  if (!pack || typeof pack !== 'object') return null;
  const rowKey = String(id);
  if (!Object.prototype.hasOwnProperty.call(pack, rowKey)) return null;
  const raw = pack[rowKey];
  if (!Array.isArray(raw) || raw.length < 4) return null;
  const dist10 = cleanInt(raw[0], 0, 9999);
  if (dist10 === null) return null;
  const poise = cleanInt(raw[1], 0, POISE_MAX);
  if (poise === null) return null;
  const braced = cleanInt(raw[2], 0, 999);
  if (braced === null) return null;
  const step = cleanInt(raw[3], 0, 999);
  if (step === null) return null;
  return { id: rowKey, dist10, poise, braced, step };
}

function rowSig(row) {
  if (!row) return '';
  return [row.id, row.dist10, row.poise, row.braced, row.step].join(':');
}

function rowFor(state) {
  const id = playerId(state);
  if (id == null) return null;
  const map = state && typeof state === 'object' ? state.f : null;
  if (map && typeof map === 'object') return rowOf(state, map);
  if (UI.row && UI.row.id === String(id)) return UI.row;
  return null;
}

export function onSnapshot(state, f) {
  if (!feature.on) {
    UI.sig = '';
    UI.row = null;
    return;
  }
  const row = rowOf(state, f);
  const sig = rowSig(row);
  if (sig === UI.sig) return;
  UI.sig = sig;
  UI.row = row;
}

function setProp(ctx, name, value) {
  try {
    ctx[name] = value;
  } catch {
    // read-only stub context: styles are best effort
  }
}

function invoke(ctx, name, ...args) {
  if (typeof ctx[name] !== 'function') return false;
  ctx[name](...args);
  return true;
}

function capText(value, cap) {
  const text = String(value == null ? '' : value);
  return text.length > cap ? text.slice(0, cap) : text;
}

function drawBar(ctx, row) {
  const x = HUD.x;
  const y = HUD.y;
  const w = HUD.w;
  const h = HUD.h;
  const frac = (row.dist10 % STEP_UNITS) / STEP_UNITS;
  setProp(ctx, 'fillStyle', token('track', 'ink'));
  invoke(ctx, 'fillRect', x, y, w, h);
  if (frac > 0) {
    setProp(ctx, 'fillStyle', token('green', 'gold'));
    invoke(ctx, 'fillRect', x, y, w * frac, h);
  }
  for (let i = 0; i < POISE_MAX; i++) {
    const filled = i < row.poise;
    setProp(ctx, 'fillStyle', token(filled ? 'gold' : 'track', filled ? 'trim' : 'ink'));
    invoke(ctx, 'beginPath');
    invoke(ctx, 'arc', x + HUD.pipR + i * HUD.pipGap, HUD.pipY, HUD.pipR, 0, Math.PI * 2);
    invoke(ctx, 'fill');
  }
  const label = capText(`Braced ${row.braced}`, HUD.textCap);
  setProp(ctx, 'font', 'bold 9px sans-serif');
  setProp(ctx, 'textAlign', 'left');
  setProp(ctx, 'textBaseline', 'middle');
  setProp(ctx, 'fillStyle', token('onDark', 'paper'));
  invoke(ctx, 'fillText', label, x, HUD.textY);
}

export function drawHud(ctx, state) {
  if (!feature.on) return;
  if (typeof ctx?.save !== 'function') return;
  const row = rowFor(state);
  if (!row) return;
  ctx.save();
  try {
    drawBar(ctx, row);
  } finally {
    if (typeof ctx.restore === 'function') ctx.restore();
  }
}

function panelStyle() {
  const ink = token('ink', 'trim');
  const paper = token('paper', 'surface');
  const trim = token('trim', 'gold');
  return `color: ${ink}; background: ${paper}; border: 2px solid ${trim}; ` + 'padding: 4px 8px; font: 11px sans-serif; border-radius: 4px; white-space: pre-line; ' + 'pointer-events: none;';
}

function ensurePanel(doc) {
  let el = null;
  if (typeof doc.getElementById === 'function') el = doc.getElementById(PANEL_ID);
  if (!el && typeof doc.createElement === 'function') el = doc.createElement('div');
  if (!el) return null;
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('data-feat-overlay', '1');
    el.setAttribute('aria-live', 'polite');
  }
  if (el.style && !el.style.cssText) el.style.cssText = panelStyle();
  if (!el.parentNode) {
    const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    if (!hud || typeof hud.appendChild !== 'function') return null;
    hud.appendChild(el);
  }
  if (UI.el !== el) {
    UI.el = el;
    UI.rows = null;
    UI.panelEl = null;
    UI.panelSig = '';
  }
  return el;
}

function panelLines(row) {
  return [`Stride ${(row.dist10 / 10).toFixed(1)} px`, `Poise ${row.poise}/${POISE_MAX}`, `Braced ${row.braced}`, `Ticks ${row.step}`];
}

function paintPanel(el, doc, row) {
  const sig = rowSig(row);
  if (UI.panelEl === el && UI.panelSig === sig) return el;
  if (el.style && el.style.display === 'none') el.style.display = '';
  const lines = panelLines(row);
  let rows = UI.panelEl === el ? UI.rows : null;
  if (!rows || rows.length !== lines.length) {
    rows = [];
    if (typeof doc.createElement === 'function') {
      for (let i = 0; i < lines.length; i++) {
        const child = doc.createElement('div');
        if (child) {
          if (typeof child.setAttribute === 'function') {
            child.setAttribute('data-row', ROW_LABELS[i].toLowerCase());
          }
          if (typeof el.appendChild === 'function') el.appendChild(child);
        }
        rows.push(child);
      }
    }
    UI.rows = rows;
  }
  const haveRows = rows.length === lines.length && rows.every(r => r && typeof r === 'object');
  if (haveRows) {
    for (let i = 0; i < lines.length; i++) {
      if (rows[i].textContent !== lines[i]) rows[i].textContent = lines[i];
    }
  } else {
    const text = lines.join('\n');
    if (el.textContent !== text) el.textContent = text;
  }
  UI.panelEl = el;
  UI.panelSig = sig;
  return el;
}

function hidePanel() {
  UI.panelSig = '';
  const el = UI.el;
  if (el && el.style) el.style.display = 'none';
}

export function panel(state) {
  if (!feature.on) {
    hidePanel();
    return null;
  }
  if (typeof document === 'undefined' || !document) return null;
  const row = rowFor(state);
  if (!row) {
    hidePanel();
    return null;
  }
  const el = ensurePanel(document);
  if (!el) return null;
  return paintPanel(el, document, row);
}

const feature = {
  id: ID,
  on: true,
  onSnapshot,
  drawHud,
  panel,
};

export default feature;
