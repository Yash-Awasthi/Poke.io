import { COLORS } from '../tokens.js';

const ID = 'radar-chain';
const PANEL_ID = 'feat-radar-chain';
const CFG = Object.freeze({
  TITLE: 'Radar Chain',
  RULE: 'KO or catch the same species in a row to build a chain; every 5 links drops an orb beside you and every 15 drops a Rare Candy. Dying resets the live chain but keeps your best.',
  KEY_LABEL: 'Numpad8',
  STEP: 5,
  RARE: 15,
  ROW_CAP: 4,
  PILL_W: 210,
  PILL_H: 24,
  FLASH_MS: 700,
  PILL_Y: 12,
  MIN_W: 260,
  NAME_CAP: 14,
  BAR_H: 3,
  BAR_PAD: 2,
  TEXT_PAD: 8,
  TEXT_Y: 10,
  NOTCH_W: 5,
});
const {
  TITLE,
  RULE,
  KEY_LABEL,
  STEP,
  RARE,
  ROW_CAP,
  PILL_W,
  PILL_H,
  FLASH_MS,
  PILL_Y,
  MIN_W,
  NAME_CAP,
  BAR_H,
  BAR_PAD,
  TEXT_PAD,
  TEXT_Y,
  NOTCH_W,
} = CFG;

const UI = {
  t: -1,
  id: null,
  row: null,
  prevN: 0,
  flashAt: -1e9,
  html: '',
  el: null,
};

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.prevN = 0;
  UI.flashAt = -1e9;
  UI.html = '';
  UI.el = null;
}

function finiteNumber(value, fallback = 0) {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function count(value) {
  const num = finiteNumber(value, 0);
  return Math.max(0, Math.floor(num));
}

function text(value, cap) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, cap);
}

function objectOf(value) {
  return value && typeof value === 'object' ? value : null;
}

function nowOf(state) {
  const src = objectOf(state);
  return src ? finiteNumber(src.now, 0) : 0;
}

function snapTime(state) {
  const src = objectOf(state);
  const snap = src ? objectOf(src.snap) : null;
  return snap ? finiteNumber(snap.t, 0) : 0;
}

function stateId(state) {
  const src = objectOf(state);
  return src && src.id != null ? src.id : null;
}

function sameId(a, b) {
  if (a == null || b == null) return a == null && b == null;
  return String(a) === String(b);
}

function normalizeRow(raw) {
  const src = objectOf(raw);
  return {
    sp: text(src ? src[1] : '', NAME_CAP),
    n: count(src ? src[2] : 0),
    best: count(src ? src[3] : 0),
  };
}

function findRow(rows, id) {
  if (!Array.isArray(rows)) return null;
  const limit = Math.min(rows.length, ROW_CAP);
  for (let i = 0; i < limit; i += 1) {
    const raw = rows[i];
    if (!Array.isArray(raw) || raw[0] == null) continue;
    if (!sameId(raw[0], id)) continue;
    return normalizeRow(raw);
  }
  return null;
}

function fragmentOf(state, f) {
  if (f != null) return objectOf(f);
  const src = objectOf(state);
  return src ? objectOf(src.f) : null;
}

export function rowFrom(f, id) {
  if (id == null) return null;
  const fragment = objectOf(f);
  if (!fragment) return null;
  const part = objectOf(fragment[ID]);
  if (!part) return null;
  return findRow(part.r, id);
}

export function onSnapshot(state, f) {
  const id = stateId(state);
  const t = snapTime(state);
  if (t < UI.t || !sameId(id, UI.id)) resetUI();
  UI.t = t;
  UI.id = id;
  const next = rowFrom(fragmentOf(state, f), id);
  if (next && next.n > UI.prevN) UI.flashAt = nowOf(state);
  UI.prevN = next ? next.n : 0;
  UI.row = next;
}

function canvasReady(ctx) {
  if (!ctx || typeof ctx !== 'object') return false;
  return (
    typeof ctx.fillRect === 'function' &&
    typeof ctx.strokeRect === 'function' &&
    typeof ctx.fillText === 'function' &&
    typeof ctx.save === 'function' &&
    typeof ctx.restore === 'function'
  );
}

function canvasWidth(ctx, state) {
  const src = objectOf(state);
  const own = src ? finiteNumber(src.W, 0) : 0;
  if (own > 0) return own;
  const canvas = ctx ? objectOf(ctx.canvas) : null;
  const width = canvas ? finiteNumber(canvas.width, 0) : 0;
  return width > 0 ? width : 0;
}

function flashActive(state) {
  const now = nowOf(state);
  return now >= UI.flashAt && now - UI.flashAt < FLASH_MS;
}

function chainLabel(row) {
  const name = row.sp ? row.sp.toUpperCase() : '';
  return `CHAIN x${row.n} ${name}`;
}

function bestLabel(row) {
  return `Best x${row.best}`;
}

function progressOf(n) {
  const base = n % STEP;
  return base === 0 ? 1 : base / STEP;
}

function drawTrack(ctx, x, y, row) {
  const barX = x + BAR_PAD;
  const barY = y + PILL_H - BAR_H;
  const barWidth = PILL_W - BAR_PAD * 2;
  const fill = progressOf(row.n);
  ctx.fillStyle = COLORS.trim;
  ctx.fillRect(barX, barY, barWidth, BAR_H);
  ctx.fillStyle = COLORS.info;
  ctx.fillRect(barX, barY, barWidth * fill, BAR_H);
  if (row.n >= RARE) {
    ctx.fillStyle = COLORS.gold;
    ctx.fillRect(barX + barWidth - NOTCH_W, barY, NOTCH_W, BAR_H);
  }
}

function drawPillFrame(ctx, x, y, border) {
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, PILL_W, PILL_H);
  ctx.lineWidth = 2;
  ctx.strokeStyle = border;
  ctx.strokeRect(x + 1, y + 1, PILL_W - 2, PILL_H - 2);
}

function drawPillText(ctx, x, y, row) {
  const chainColor = row.n >= 10 ? COLORS.green : COLORS.gold;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = 'bold 11px sans-serif';
  ctx.fillStyle = chainColor;
  ctx.fillText(chainLabel(row), x + TEXT_PAD, y + TEXT_Y);
  ctx.textAlign = 'right';
  ctx.font = '9px sans-serif';
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(bestLabel(row), x + PILL_W - TEXT_PAD, y + TEXT_Y);
}

function drawPill(ctx, state, row, W) {
  const x = (W - PILL_W) / 2;
  const border = flashActive(state) ? COLORS.gold : COLORS.trim;
  drawPillFrame(ctx, x, PILL_Y, border);
  drawPillText(ctx, x, PILL_Y, row);
  drawTrack(ctx, x, PILL_Y, row);
}

function activeRow(state) {
  const src = objectOf(state);
  if (!src || src.id == null || !src.me) return null;
  const row = UI.row;
  if (!row || row.n === 0) return null;
  return row;
}

export function drawHud(ctx, state) {
  const row = activeRow(state);
  if (!row || !canvasReady(ctx)) return;
  const W = canvasWidth(ctx, state);
  if (W < MIN_W) return;
  ctx.save();
  try {
    drawPill(ctx, state, row, W);
  } finally {
    ctx.restore();
  }
}

export const keys = {
  Numpad8(state) {
    const src = objectOf(state);
    if (!src || typeof src.send !== 'function' || !src.me) return false;
    if (src.me.dead) return false;
    if (UI.t >= 0 && !UI.row) return false;
    src.send({ f: ID, op: 'inspect' });
    return true;
  },
};

function panelStyle() {
  return (
    `color: ${COLORS.ink}; background: ${COLORS.paper}; border: 2px solid ${COLORS.trim}; ` +
    'padding: 6px 8px; font: 12px sans-serif; border-radius: 4px; max-width: 320px; white-space: pre-line'
  );
}

function mountPanel(doc, el) {
  if (!el.parentNode) {
    const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    const host = hud || doc.body || null;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
  }
}

function ensurePanel() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  const doc = document;
  let el = null;
  if (typeof doc.getElementById === 'function') el = doc.getElementById(PANEL_ID);
  if (!el && typeof doc.createElement === 'function') {
    el = doc.createElement('div');
  }
  if (!el) return null;
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  if (el.style) el.style.cssText = panelStyle();
  mountPanel(doc, el);
  UI.el = el;
  return el;
}

function panelLines(state) {
  const lines = [`${TITLE} — same-species streaks`, RULE];
  const src = objectOf(state);
  const me = src ? src.me : null;
  if (!me || stateId(src) == null) {
    lines.push(`${TITLE}: spectating`);
    return lines;
  }
  const row = UI.row;
  if (!row) {
    lines.push('No chain yet — KO or catch a wild with credit.');
    return lines;
  }
  const chain = row.n > 0 ? `x${row.n} ${row.sp || ''}` : 'broken';
  lines.push(`Chain: ${chain}`);
  lines.push(`Best: x${row.best}`);
  const next = row.n > 0 ? row.n + (STEP - (row.n % STEP)) : STEP;
  lines.push(`Next orb at x${next}`);
  lines.push(`${KEY_LABEL} asks the server for a summary line.`);
  return lines;
}

function writePanel(el, next) {
  if (UI.html === next && (!el || el.textContent === next)) return;
  UI.html = next;
  if (el && el.textContent !== next) el.textContent = next;
}

export function panel(state) {
  const el = ensurePanel();
  const next = panelLines(state).join('\n');
  writePanel(el, next);
}

const radarChain = {
  id: ID,
  on: true,
  onSnapshot,
  drawHud,
  keys,
  panel,
};

export default radarChain;
