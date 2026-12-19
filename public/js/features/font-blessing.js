// Font Blessing client feature: resonance badge, summary panel and Numpad7 inspect key.
import { COLORS } from '../tokens.js';

export const TITLE = 'Font Blessing';
export const RULE = 'Credited wild KOs and catches whose species type matches a font you attuned (Numpad6) add resonance. Every 4 hits drops an EXP orb, every 12 a Rare Candy.';
export const NEED = 4;
export const KEY_LABEL = 'Numpad7';
export const ROW_CAP = 4;
export const BADGE_W = 200;
export const BADGE_H = 30;
export const FLASH_MS = 700;

const ID = 'font-blessing';
const PANEL_ID = 'feat-font-blessing';
const LAST_MAX = 8;
const BADGE_X = 12;
const BADGE_TOP = 178;
const PAD = 6;
const LINE1_Y = 2;
const LINE2_Y = 12;
const BAR_Y = 23;
const BAR_H = 4;
const BORDER = 2;
const RARE_EVERY = 12;
const STYLE_TEXT = `color: ${COLORS.ink}; background: ${COLORS.paper}; border: 2px solid ${COLORS.trim}; padding: 6px 8px; font: 12px sans-serif; border-radius: 4px; max-width: 320px; white-space: pre-line`;

export const UI = {
  t: -1,
  id: null,
  row: null,
  prevCount: 0,
  flashAt: -1e9,
  html: '',
  el: null,
};

/**
 * Reset per-player counters while keeping the cached panel node and timestamp.
 */
export function resetUI() {
  UI.prevCount = 0;
  UI.row = null;
  UI.flashAt = -1e9;
}

/**
 * Read a safe finite timestamp from the client state.
 * @param {object} state client state
 * @returns {number} timestamp in ms or 0
 */
function nowOf(state) {
  const v = Number(state && state.now);
  return Number.isFinite(v) ? v : 0;
}

/**
 * Coerce a value to a finite integer, clamped from below at zero.
 * @param {*} raw raw value
 * @returns {number} non-negative integer
 */
function nonNegInt(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.floor(n));
}

/**
 * Clamp a next-hit counter into the valid 1..NEED range.
 * @param {*} raw raw value
 * @returns {number} hits remaining until the next orb
 */
function nextHits(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return NEED;
  return Math.max(1, Math.min(NEED, Math.floor(n)));
}

/**
 * Trim a matched type name to the snapshot width.
 * @param {*} raw raw value
 * @returns {string} trimmed label
 */
function typeLabel(raw) {
  return typeof raw === 'string' ? raw.trim().slice(0, LAST_MAX) : '';
}

/**
 * Find this player's resonance row in the font-blessing fragment.
 * @param {object} f feature fragment map
 * @param {*} id player id
 * @returns {{ count: number, nextIn: number, last: string } | null} parsed row
 */
export function rowFrom(f, id) {
  if (id == null || !f || typeof f !== 'object') return null;
  const src = f[ID];
  const list = src && Array.isArray(src.r) ? src.r : null;
  if (!list) return null;
  const want = Number(id);
  const len = Math.min(list.length, ROW_CAP);
  for (let i = 0; i < len; i++) {
    const row = list[i];
    if (!Array.isArray(row) || row.length < 2) continue;
    const pid = Number(row[0]);
    const same = row[0] === id || (Number.isFinite(want) && Number.isFinite(pid) && pid === want);
    if (!same) continue;
    return {
      count: nonNegInt(row[1]),
      nextIn: nextHits(row[2]),
      last: typeLabel(row[3]),
    };
  }
  return null;
}

/**
 * Update the cached row, flash timer and count tracker from a server snapshot.
 * @param {object} state client state
 * @param {object} f feature fragment map
 */
export function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const id = state.id == null ? null : state.id;
  const snap = state.snap;
  const rawT = snap && snap.t != null ? Number(snap.t) : NaN;
  const t = Number.isFinite(rawT) ? rawT : null;
  if (t !== null && UI.t >= 0 && t < UI.t) resetUI();
  if (id !== UI.id) resetUI();
  if (t !== null) UI.t = t;
  UI.id = id;
  const next = rowFrom(f || state.f, id);
  if (next && next.count > UI.prevCount) UI.flashAt = nowOf(state);
  UI.prevCount = next ? next.count : 0;
  UI.row = next;
}

/**
 * Stroke a frame around the badge, falling back to four filled strips.
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {number} x left
 * @param {number} y top
 * @param {number} w width
 * @param {number} h height
 * @param {string} color border colour
 */
function drawFrame(ctx, x, y, w, h, color) {
  if (typeof ctx.strokeRect === 'function') {
    if ('lineWidth' in ctx) ctx.lineWidth = BORDER;
    if ('strokeStyle' in ctx) ctx.strokeStyle = color;
    ctx.strokeRect(x + BORDER / 2, y + BORDER / 2, w - BORDER, h - BORDER);
    return;
  }
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, BORDER);
  ctx.fillRect(x, y + h - BORDER, w, BORDER);
  ctx.fillRect(x, y, BORDER, h);
  ctx.fillRect(x + w - BORDER, y, BORDER, h);
}

/**
 * Draw the NEED-segment resonance bar: filled segments in gold over a trim track.
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {number} x left
 * @param {number} y top
 * @param {number} w total width
 * @param {number} h bar height
 * @param {number} filled number of filled segments
 */
function drawBar(ctx, x, y, w, h, filled) {
  const gap = 1;
  const pitch = (w + gap) / NEED;
  for (let i = 0; i < NEED; i++) {
    const sx = x + Math.round(i * pitch);
    const ex = x + Math.round((i + 1) * pitch) - gap;
    const sw = Math.max(1, ex - sx);
    ctx.fillStyle = COLORS.trim;
    ctx.fillRect(sx, y, sw, h);
    if (i < filled) {
      ctx.fillStyle = COLORS.gold;
      ctx.fillRect(sx, y, sw, h);
    }
  }
}

/**
 * Paint the resonance badge above the stew/boon column.
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {object} state client state
 */
export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (!state || state.id == null || !state.me) return;
  const row = UI.row;
  if (!row) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (W < 260) return;
  if (row.count <= 0 && !row.last) return;
  const now = nowOf(state);
  const flashing = now - UI.flashAt < FLASH_MS;
  const x = BADGE_X;
  const y = H - BADGE_TOP;
  const w = BADGE_W;
  const h = BADGE_H;
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    drawFrame(ctx, x, y, w, h, flashing ? COLORS.gold : COLORS.trim);
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(`FONT RESONANCE ${row.count}`, x + PAD, y + LINE1_Y);
    ctx.textAlign = 'right';
    ctx.font = '9px sans-serif';
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(`Next ${row.nextIn}`, x + w - PAD, y + LINE1_Y + 1);
    if (row.last) {
      ctx.textAlign = 'left';
      ctx.font = '10px sans-serif';
      ctx.fillStyle = COLORS.info;
      ctx.fillText(`${row.last.toUpperCase()} font`, x + PAD, y + LINE2_Y);
    }
    if (row.count >= RARE_EVERY) {
      ctx.textAlign = 'right';
      ctx.font = '9px sans-serif';
      ctx.fillStyle = COLORS.green;
      ctx.fillText(`x${Math.floor(row.count / RARE_EVERY)}`, x + w - PAD, y + LINE2_Y + 1);
    }
    const filled = Math.max(0, Math.min(NEED - 1, NEED - row.nextIn));
    drawBar(ctx, x + PAD, y + BAR_Y, w - PAD * 2, BAR_H, filled);
  } finally {
    ctx.restore();
  }
}

/**
 * Numpad7 asks the server for the resonance summary line.
 */
export const keys = {
  Numpad7(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    try {
      state.send({ f: ID, op: 'inspect' });
    } catch {
      return false;
    }
    return true;
  },
};

/**
 * Build the panel text lines for the current cache and state.
 * @param {object} state client state
 * @returns {string[]} text lines
 */
function panelLines(state) {
  const lines = [`${TITLE} — attuned type resonance`, RULE];
  if (!state || !state.me) {
    lines.push('Font Blessing: spectating');
    return lines;
  }
  const row = UI.row;
  if (!row) {
    lines.push('No resonance data yet.');
    return lines;
  }
  lines.push(`Resonance hits: ${row.count}`);
  lines.push(`Last matched type: ${row.last || '-'}`);
  lines.push(`Next orb in ${row.nextIn} hit(s)`);
  lines.push('Rare Candy at 12, 24, ...');
  lines.push(`Press ${KEY_LABEL} for the server summary.`);
  return lines;
}

/**
 * Lazily create or fetch the panel element under #hud.
 * @returns {HTMLElement | null} panel node
 */
function ensurePanel() {
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc) return null;
  if (UI.el && UI.el.parentNode) return UI.el;
  let el = typeof doc.getElementById === 'function' ? doc.getElementById(PANEL_ID) : null;
  if (!el) {
    if (typeof doc.createElement !== 'function') return null;
    el = doc.createElement('div');
    el.id = PANEL_ID;
    const host = (typeof doc.getElementById === 'function' && doc.getElementById('hud')) || doc.body;
    if (!host || typeof host.appendChild !== 'function') return null;
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    host.appendChild(el);
  }
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  if (el.style) el.style.cssText = STYLE_TEXT;
  UI.el = el;
  return el;
}

/**
 * Render the Font Blessing summary panel, updating text only when it changes.
 * @param {object} state client state
 */
export function panel(state) {
  try {
    const el = ensurePanel();
    if (!el) return;
    const text = panelLines(state).join('\n');
    if (UI.html !== text || el.textContent !== text) {
      el.textContent = text;
      UI.html = text;
    }
  } catch {
    UI.el = null;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, keys, panel };
