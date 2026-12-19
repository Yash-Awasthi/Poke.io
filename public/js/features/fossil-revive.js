// Fossil revival client feature: HUD strip, PageDown binding, and status panel.

import { COLORS } from '../tokens.js';

const ID = 'fossil-revive';
const DIG_ID = 'fossil-dig';
const PANEL_ID = 'feat-fossil-revive';

const TITLE = 'Fossil Revival';
const RULE = 'Stand in a town and press PageDown to revive your oldest fossil into a level 10 partner (party first, then PC).';
const KEY_LABEL = 'PageDown';
const ROW_CAP = 4;
const PANEL_W = 232;
const PANEL_H = 22;
const NAME_MAX = 14;
const CD_SEC = 10;
const HUD_Y = 58;
const HUD_GAP = 12;
const MIN_W = 260;
const BAR_H = 2;
const SPEC_LINE = 'Fossil Revival: spectating';
const EMPTY_LINE = 'No fossils yet — dig with Home first.';
const PROMPT_LINE = 'Press PageDown in a town to revive.';
const DOWN_LINE = 'Down — revive later';

const UI = { t: -1, id: null, row: null, last: '', html: '', el: null };

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.last = '';
  UI.html = '';
}

function isObject(value) {
  return !!value && typeof value === 'object';
}

function sameId(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  return String(a) === String(b);
}

function finiteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function nonNegativeInt(value) {
  const n = finiteNumber(value);
  return n > 0 ? Math.floor(n) : 0;
}

function nonNegative(value) {
  const n = finiteNumber(value);
  return n > 0 ? n : 0;
}

function rowsFrom(f, featureId) {
  if (!isObject(f)) return null;
  const fragment = f[featureId];
  if (!isObject(fragment)) return null;
  return Array.isArray(fragment.r) ? fragment.r : null;
}

function scanRows(rows, id, visit) {
  if (!Array.isArray(rows) || id == null) return false;
  const cap = Math.min(rows.length, ROW_CAP);
  for (let i = 0; i < cap; i += 1) {
    const row = rows[i];
    if (!Array.isArray(row) || row.length < 1) continue;
    if (!sameId(row[0], id)) continue;
    if (visit(row) === true) return true;
  }
  return false;
}

function rowFrom(f, id) {
  let result = null;
  const rows = rowsFrom(f, ID);
  scanRows(rows, id, row => {
    result = {
      revived: nonNegativeInt(row[1]),
      count: nonNegativeInt(row[2]),
      cd: nonNegative(row[3]),
    };
    return true;
  });
  return result;
}

function cleanLast(value) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, NAME_MAX);
}

function lastFrom(f, id) {
  let result = '';
  const rows = rowsFrom(f, DIG_ID);
  scanRows(rows, id, row => {
    result = cleanLast(row[5]);
    return true;
  });
  return result;
}

function onSnapshot(state, f) {
  if (!isObject(state)) return;
  const t = isObject(state.snap) && Number.isFinite(state.snap.t) ? state.snap.t : -1;
  const id = state.id ?? null;
  if (t < UI.t || id !== UI.id) resetUI();
  UI.t = t;
  UI.id = id;
  const fragments = isObject(f) ? f : (isObject(state.f) ? state.f : null);
  UI.row = rowFrom(fragments, state.id);
  UI.last = UI.row ? lastFrom(fragments, state.id) : '';
}

function canvasWidth(ctx, state) {
  if (isObject(state) && typeof state.W === 'number' && Number.isFinite(state.W) && state.W > 0) return state.W;
  const canvas = ctx ? ctx.canvas : null;
  const width = canvas && typeof canvas.width === 'number' ? canvas.width : 0;
  return Number.isFinite(width) && width > 0 ? width : 0;
}

function hasCanvasMethods(ctx) {
  return !!ctx && typeof ctx.save === 'function' && typeof ctx.restore === 'function'
    && typeof ctx.fillRect === 'function' && typeof ctx.fillText === 'function';
}

function canClip(ctx) {
  return typeof ctx.beginPath === 'function' && typeof ctx.rect === 'function' && typeof ctx.clip === 'function';
}

function statusLine(row, dead) {
  if (row.cd > 0) return { text: `Cooling ${row.cd}s`, color: COLORS.muted };
  if (dead) return { text: DOWN_LINE, color: COLORS.red };
  return { text: `REVIVE [${KEY_LABEL}]`, color: COLORS.gold };
}

function lastSuffix(row) {
  if (!UI.last || !row || !(row.count > 0)) return '';
  return ` · ${UI.last}`;
}

function drawProgressBar(ctx, x, barY, cd) {
  const progress = Math.max(0, 1 - Math.min(1, nonNegative(cd) / CD_SEC));
  ctx.fillStyle = COLORS.trim;
  ctx.fillRect(x, barY, PANEL_W, BAR_H);
  ctx.fillStyle = COLORS.green;
  ctx.fillRect(x, barY, PANEL_W * progress, BAR_H);
}

function fitText(ctx, text, maxWidth) {
  if (!text || typeof ctx.measureText !== 'function') return text;
  try {
    const whole = ctx.measureText(text);
    if (!whole || !Number.isFinite(whole.width) || whole.width <= maxWidth) return text;
    let low = 0;
    let high = text.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const part = ctx.measureText(text.slice(0, mid));
      const width = part && Number.isFinite(part.width) ? part.width : 0;
      if (width <= maxWidth) low = mid;
      else high = mid - 1;
    }
    return low > 0 ? text.slice(0, low) : '';
  } catch (e) {
    return text;
  }
}

function drawStripText(ctx, x, y, row, dead) {
  const clipped = canClip(ctx);
  const status = statusLine(row, dead);
  const suffix = lastSuffix(row);
  let second = suffix ? `${status.text}${suffix}` : status.text;
  if (!clipped) second = fitText(ctx, second, PANEL_W - 12);
  ctx.save();
  try {
    if (clipped) {
      ctx.beginPath();
      ctx.rect(x, y, PANEL_W, PANEL_H);
      ctx.clip();
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(`FOSSILS ${row.count} · REVIVED ${row.revived}`, x + 6, y + 10);
    ctx.font = '10px sans-serif';
    ctx.fillStyle = status.color;
    ctx.fillText(second, x + 6, y + 19);
  } finally {
    ctx.restore();
  }
}

function drawHud(ctx, state) {
  if (!hasCanvasMethods(ctx) || !isObject(state)) return;
  if (state.id == null || !state.me || !UI.row) return;
  const width = canvasWidth(ctx, state);
  if (!(width >= MIN_W)) return;
  const row = UI.row;
  const x = width - PANEL_W - HUD_GAP;
  const y = HUD_Y;
  const barY = y + PANEL_H - BAR_H;
  try {
    ctx.save();
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, PANEL_W, PANEL_H);
    drawProgressBar(ctx, x, barY, row.cd);
    drawStripText(ctx, x, y, row, !!state.me.dead);
  } finally {
    ctx.restore();
  }
}

function applyPanelStyle(el) {
  if (!el || !el.style) return;
  const style = el.style;
  style.color = COLORS.ink;
  style.background = COLORS.paper;
  style.border = `2px solid ${COLORS.trim}`;
  style.padding = '6px 8px';
  style.font = '12px sans-serif';
  style.borderRadius = '4px';
  style.maxWidth = '320px';
  style.whiteSpace = 'pre-line';
}

function configurePanelEl(el) {
  if (!el) return;
  if (el.id !== PANEL_ID) el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('id', PANEL_ID);
    el.setAttribute('aria-live', 'polite');
  }
  applyPanelStyle(el);
}

function ensurePanelEl(doc) {
  const previous = UI.el;
  let el = previous && previous.isConnected !== false ? previous : null;
  if (!el && typeof doc.getElementById === 'function') el = doc.getElementById(PANEL_ID);
  if (!el) {
    if (typeof doc.createElement !== 'function') return null;
    el = doc.createElement('div');
    if (!el) return null;
    configurePanelEl(el);
    const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    const host = hud || doc.body || null;
    if (!host || typeof host.appendChild !== 'function') return null;
    host.appendChild(el);
    UI.el = el;
    UI.html = '';
    return el;
  }
  if (el !== previous) {
    configurePanelEl(el);
    UI.html = '';
  }
  UI.el = el;
  return el;
}

function panelText(state) {
  const lines = [`${TITLE} — town service`, RULE];
  if (!isObject(state) || state.id == null || !state.me) {
    lines.push(SPEC_LINE);
    return lines.join('\n');
  }
  const row = UI.row;
  if (!row) {
    lines.push(EMPTY_LINE);
    return lines.join('\n');
  }
  lines.push(`Pouch ${row.count} · Revived ${row.revived}`);
  lines.push(`Cooldown: ${row.cd}s`);
  lines.push(`Oldest fossil: ${UI.last || '-'}`);
  if (row.count > 0 && row.cd <= 0) lines.push(PROMPT_LINE);
  return lines.join('\n');
}

const keys = {
  PageDown(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: 'fossil-revive', op: 'revive' });
    return true;
  },
};

function panel(state) {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) return;
  const el = ensurePanelEl(doc);
  if (!el) return;
  const text = panelText(state);
  if (text === UI.html) return;
  el.textContent = text;
  UI.html = text;
}

export default { id: 'fossil-revive', on: true, onSnapshot, drawHud, keys, panel };
