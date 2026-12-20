// Move tag annotation chips and panel for the active player's four move slots.
import { COLORS } from '../tokens.js';

const ID = 'move-tags';
const PANEL_ID = 'feat-move-tags';
const SLOTS = 4;
const TYPE_MAX = 10;
const HUD_MIN_W = 300;
const HUD_STRIP_W = 264;
const HUD_STRIP_GAP = 32;
const HUD_Y_OFFSET = 78;
const HUD_H = 22;
const CHIP_GAP = 4;
const CHIP_PAD = 4;
const CHIP_TYPE_CHARS = 6;
const PILL_W = 24;
const PILL_H = 14;
const PILL_RIGHT = 28;
const PILL_TOP = 4;
const DOT_R = 4;
const DOT_RIGHT = 8;
const DOT_TOP = 6;
const OWN_LABEL = 'OWN';
const OFF_LABEL = 'OFF';
const TUTOR_LABEL = 'T';
const TITLE = 'Move Tags — own-type and tutor annotations';
const RULE = `OWN marks moves matching your Pokémon's types; ${TUTOR_LABEL} marks own-type tutor moves (TYPE_TUTOR).`;
const SPECTATE_TEXT = 'Move Tags: spectating';
const WAITING_TEXT = 'Waiting for move tags...';
const PANEL_FONT = '12px sans-serif';
const PANEL_STYLE =
  [
    `color: ${COLORS.ink}`,
    `background: ${COLORS.paper}`,
    `border: 2px solid ${COLORS.trim}`,
    'padding: 6px 8px',
    `font: ${PANEL_FONT}`,
    'border-radius: 4px',
    'max-width: 320px',
    'white-space: pre-line',
  ].join('; ') + ';';

const UI = { t: -1, id: null, rows: [], html: '', el: null };

function asState(state) {
  return state && typeof state === 'object' ? state : {};
}

function snapTime(state) {
  const snap = state.snap;
  const t = snap && typeof snap === 'object' ? snap.t : undefined;
  return typeof t === 'number' && Number.isFinite(t) ? t : UI.t;
}

function stateId(state) {
  return state.id === undefined ? null : state.id;
}

function resetUI(state) {
  const st = asState(state);
  UI.t = snapTime(st);
  UI.id = stateId(st);
  UI.rows = [];
  UI.html = '';
}

function syncUI(state) {
  const st = asState(state);
  const id = stateId(st);
  const t = snapTime(st);
  if (t < UI.t || id !== UI.id) {
    resetUI(st);
  } else if (t !== UI.t) {
    UI.t = t;
  }
  UI.id = id;
  return st;
}

function toFlag(value) {
  return value === 1 || value === true || value === '1' ? 1 : 0;
}

function emptyRow() {
  return { own: 0, tutor: 0, type: '' };
}

function normalizeRow(raw) {
  if (!Array.isArray(raw)) return emptyRow();
  const own = toFlag(raw[0]);
  const tutor = toFlag(raw[1]);
  const text = typeof raw[2] === 'string' ? raw[2].trim().slice(0, TYPE_MAX) : '';
  return { own, tutor, type: text };
}

function normalizeRows(raw) {
  if (!Array.isArray(raw)) return [];
  const rows = [];
  for (let i = 0; i < SLOTS; i += 1) {
    rows.push(normalizeRow(raw[i]));
  }
  return rows;
}

function onSnapshot(state, f) {
  const st = syncUI(state);
  const src = f ? f[ID] : null;
  const raw = src?.p?.[st.id];
  UI.rows = normalizeRows(raw);
}

function counts() {
  const own = UI.rows.filter(row => row.own).length;
  const tutor = UI.rows.filter(row => row.tutor).length;
  const off = UI.rows.filter(row => row.type && !row.own).length;
  return { own, tutor, off };
}

function chipText(index, row) {
  const type = row.type ? row.type.toUpperCase().slice(0, CHIP_TYPE_CHARS) : '-';
  return `${index + 1} ${type}`;
}

function drawOwnPill(ctx, x, y, cw) {
  const px = x + cw - PILL_RIGHT;
  const py = y + PILL_TOP;
  ctx.fillStyle = COLORS.green;
  ctx.fillRect(px, py, PILL_W, PILL_H);
  ctx.fillStyle = COLORS.ink;
  ctx.font = '8px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(OWN_LABEL, px + PILL_W / 2, py + PILL_H / 2);
}

function drawOffTag(ctx, x, y, cw) {
  ctx.fillStyle = COLORS.muted;
  ctx.font = '8px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText(OFF_LABEL, x + cw - CHIP_PAD, y + HUD_H / 2);
}

function drawTutorDot(ctx, x, y, cw) {
  const cx = x + cw - DOT_RIGHT;
  const cy = y + DOT_TOP;
  ctx.beginPath();
  ctx.arc(cx, cy, DOT_R, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.gold;
  ctx.fill();
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = COLORS.ink;
  ctx.font = '8px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(TUTOR_LABEL, cx, cy);
}

function drawChip(ctx, index, row, x, y, cw) {
  ctx.fillStyle = row.type ? COLORS.surface : COLORS.scrim;
  ctx.fillRect(x, y, cw, HUD_H);
  ctx.strokeStyle = row.own ? COLORS.green : COLORS.trim;
  ctx.lineWidth = 1;
  ctx.strokeRect(x, y, cw, HUD_H);
  ctx.fillStyle = row.own ? COLORS.green : COLORS.muted;
  ctx.font = 'bold 10px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(chipText(index, row), x + CHIP_PAD, y + HUD_H / 2);
  if (row.own) {
    drawOwnPill(ctx, x, y, cw);
  } else if (row.type) {
    drawOffTag(ctx, x, y, cw);
  }
  if (row.tutor) drawTutorDot(ctx, x, y, cw);
}

function drawHud(ctx, state) {
  const st = syncUI(state);
  if (st.id == null || !st.me || !UI.rows.length) return;
  if (!ctx) return;
  try {
    const W = Number(st.W) || Number(ctx.canvas?.width) || 0;
    const H = Number(st.H) || Number(ctx.canvas?.height) || 0;
    if (W < HUD_MIN_W) return;
    const y = H - HUD_Y_OFFSET;
    const sw = Math.min(HUD_STRIP_W, W - HUD_STRIP_GAP);
    const cw = (sw - (SLOTS - 1) * CHIP_GAP) / SLOTS;
    const x0 = (W - sw) / 2;
    if (typeof ctx.save !== 'function') return;
    ctx.save();
    try {
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x0, y, sw, HUD_H);
      for (let i = 0; i < SLOTS; i += 1) {
        const row = UI.rows[i];
        if (!row) continue;
        const x = x0 + i * (cw + CHIP_GAP);
        drawChip(ctx, i, row, x, y, cw);
      }
    } finally {
      ctx.restore();
    }
  } catch (_) {
    // An incomplete canvas context must not disable the feature.
  }
}

function applyPanelStyle(el) {
  if (!el) return;
  if (el.style) {
    el.style.cssText = PANEL_STYLE;
    el.style.color = COLORS.ink;
    el.style.background = COLORS.paper;
    el.style.border = `2px solid ${COLORS.trim}`;
    el.style.padding = '6px 8px';
    el.style.font = PANEL_FONT;
    el.style.borderRadius = '4px';
    el.style.maxWidth = '320px';
    el.style.whiteSpace = 'pre-line';
  }
  if (typeof el.setAttribute === 'function') el.setAttribute('style', PANEL_STYLE);
}

function findHost(doc) {
  let host = null;
  if (typeof doc.getElementById === 'function') {
    try {
      host = doc.getElementById('hud');
    } catch (_) {
      host = null;
    }
  }
  return host || doc.body || null;
}

function createPanelEl(doc) {
  if (typeof doc.createElement !== 'function') return null;
  const el = doc.createElement('div');
  if (!el) return null;
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('id', PANEL_ID);
    el.setAttribute('aria-live', 'polite');
  } else {
    el['aria-live'] = 'polite';
  }
  const host = findHost(doc);
  if (!host || typeof host.appendChild !== 'function') return null;
  host.appendChild(el);
  applyPanelStyle(el);
  return el;
}

function ensurePanelEl() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  const doc = document;
  let el = null;
  if (typeof doc.getElementById === 'function') {
    try {
      el = doc.getElementById(PANEL_ID);
    } catch (_) {
      el = null;
    }
  }
  if (el) {
    applyPanelStyle(el);
  } else {
    el = createPanelEl(doc);
  }
  if (!el) return null;
  UI.el = el;
  return el;
}

function slotLine(index, row) {
  const type = row.type || '-';
  const own = row.own ? OWN_LABEL : OFF_LABEL;
  const tutor = row.tutor ? ' · TUTOR' : '';
  return `Slot ${index + 1}: ${type} · ${own}${tutor}`;
}

function panelText(st) {
  const lines = [TITLE, RULE];
  if (!st.me) {
    lines.push(SPECTATE_TEXT);
  } else if (!UI.rows.length) {
    lines.push(WAITING_TEXT);
  } else {
    for (let i = 0; i < SLOTS; i += 1) {
      const row = UI.rows[i] || emptyRow();
      lines.push(slotLine(i, row));
    }
    const c = counts();
    lines.push(`Own-type slots: ${c.own}`);
    lines.push(`Tutor slots: ${c.tutor}`);
    lines.push(`Off-type slots: ${c.off}`);
  }
  return lines.join('\n');
}

function panel(state) {
  try {
    const st = syncUI(state);
    const el = ensurePanelEl();
    if (!el) return;
    const text = panelText(st);
    if (text === UI.html) return;
    UI.html = text;
    el.textContent = text;
  } catch (_) {
    // Missing or incomplete DOM implementations are ignored.
  }
}

const mod = {
  id: ID,
  on: true,
  onSnapshot,
  drawHud,
  panel,
};

export default mod;
