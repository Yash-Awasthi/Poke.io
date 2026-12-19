// Radar sonar client: right-edge sonar card, Numpad5 ping key and HUD panel for the
// shared radar-sonar feature fragment `{ r: [[pid, pings, cdLeftSec, [[name, distPx, deg]]]] }`.
import { COLORS } from '../tokens.js';

const ID = 'radar-sonar';
const TITLE = 'Radar Sonar';
const RULE =
  'Press Numpad5 to ping: lists up to 3 nearest living non-boss wilds within 650 px ' +
  'with distance and bearing (0° east, 90° south, 180° west, 270° north); 10 s cooldown.';
const KEY_LABEL = 'Numpad5';
const ROW_CAP = 4;
const BLIP_CAP = 3;
const CARD_W = 226;
const CARD_H = 64;
const SWEEP_MS = 900;

const NAME_MAX = 14;
const DIST_MAX = 650;
const CD_MAX = 10;
const CARD_X_PAD = 12;
const CARD_Y = 116;
const SWEEP_GROW = 16;

const UI = { t: -1, id: null, row: null, prevPings: 0, pingAt: -1e9, html: '', el: null };

/**
 * Reset snapshot-derived cache while keeping the lazily created panel element.
 */
function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.prevPings = 0;
  UI.pingAt = -1e9;
}

// Coerce a value to a finite number or 0.
function finite(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

// Read a finite millisecond timestamp from client state.
function nowOf(state) {
  return finite(state && state.now);
}

// Clamp a number into the inclusive range.
function clamp(v, lo, hi) {
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

// Validate one fragment blip triple `[name, distPx, deg]`.
function readBlip(raw) {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  if (raw[0] == null) return null;
  const name = String(raw[0]).slice(0, NAME_MAX);
  if (!name) return null;
  const dist = clamp(Math.round(finite(raw[1])), 0, DIST_MAX);
  const deg = (((Math.round(finite(raw[2])) % 360) + 360) % 360);
  return [name, dist, deg];
}

/**
 * Locate and validate the local player's row in the radar-sonar fragment.
 * @param {object | null | undefined} f snapshot fragment map
 * @param {number | string | null | undefined} id local player id
 * @returns {{ pings: number, cd: number, blips: Array<[string, number, number]> } | null} row
 */
function rowFrom(f, id) {
  if (id == null || !f || typeof f !== 'object') return null;
  const frag = f[ID];
  const rows = frag && Array.isArray(frag.r) ? frag.r : null;
  if (!rows) return null;
  const cap = Math.min(rows.length, ROW_CAP);
  let raw = null;
  for (let i = 0; i < cap; i++) {
    const row = rows[i];
    if (Array.isArray(row) && row[0] === id) {
      raw = row;
      break;
    }
  }
  if (!raw) return null;
  const pings = Math.max(0, Math.floor(finite(raw[1])));
  const cd = clamp(Math.round(finite(raw[2])), 0, CD_MAX);
  const blips = [];
  const list = Array.isArray(raw[3]) ? raw[3] : [];
  for (let i = 0; i < list.length && blips.length < BLIP_CAP; i++) {
    const blip = readBlip(list[i]);
    if (blip) blips.push(blip);
  }
  return { pings, cd, blips };
}

/**
 * Track snapshot changes, ping bumps and cache resets. Never sends.
 * @param {object} state client state
 * @param {object | null | undefined} f snapshot fragment map
 */
function onSnapshot(state, f) {
  try {
    if (!state || typeof state !== 'object') return;
    const id = state.id == null ? null : state.id;
    const t = finite(state.snap && state.snap.t);
    if (UI.id !== id || t < UI.t) resetUI();
    UI.t = t;
    UI.id = id;
    const now = nowOf(state);
    const next = rowFrom(f, id);
    if (next && next.pings > UI.prevPings) UI.pingAt = now;
    UI.prevPings = next ? next.pings : 0;
    UI.row = next;
  } catch {
    // Snapshot hooks must never throw into the render loop.
  }
}

// Draw a small gold chevron pointing along the bearing, when transforms exist.
function drawChevron(ctx, cx, cy, deg) {
  if (typeof ctx.translate !== 'function' || typeof ctx.rotate !== 'function') return;
  if (typeof ctx.beginPath !== 'function' || typeof ctx.moveTo !== 'function') return;
  if (typeof ctx.lineTo !== 'function' || typeof ctx.fill !== 'function') return;
  ctx.save();
  try {
    ctx.translate(cx, cy);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.fillStyle = COLORS.gold;
    ctx.beginPath();
    ctx.moveTo(4, 0);
    ctx.lineTo(-3, -3);
    ctx.lineTo(-3, 3);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

// Draw the sweeping label and cooldown bar along the card width.
function drawCooldownBar(ctx, x, y, cd) {
  const bw = CARD_W - 16;
  const frac = clamp(1 - cd / CD_MAX, 0, 1);
  ctx.font = '9px sans-serif';
  ctx.fillStyle = COLORS.amber;
  ctx.fillText(`Sweeping… ${cd}s`, x + 8, y + 18);
  ctx.fillStyle = COLORS.trim;
  ctx.fillRect(x + 8, y + 28, bw, 3);
  ctx.fillStyle = COLORS.info;
  ctx.fillRect(x + 8, y + 28, bw * frac, 3);
}

// Draw the blip lines or the quiet placeholder inside the sweeping card.
function drawBlips(ctx, x, y, row) {
  ctx.font = '10px sans-serif';
  ctx.textAlign = 'left';
  if (row.blips.length === 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.fillText('No contacts', x + 8, y + 34);
    return;
  }
  for (let i = 0; i < row.blips.length && i < BLIP_CAP; i++) {
    const blip = row.blips[i];
    const ty = y + 34 + i * 10;
    ctx.fillStyle = COLORS.paper;
    drawChevron(ctx, x + 13, ty + 5, blip[2]);
    ctx.font = '10px sans-serif';
    ctx.fillStyle = COLORS.paper;
    ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}. ${blip[0]} ${blip[1]}px ${blip[2]}°`, x + 20, ty);
  }
}

/**
 * Draw the ready prompt (or down marker) centered on the lower card body.
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {number} x card x
 * @param {number} y card y
 * @param {boolean} dead whether the local player is dead
 */
function drawReadyLine(ctx, x, y, dead) {
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (dead) {
    ctx.fillStyle = COLORS.red;
    ctx.fillText('DOWN', x + CARD_W / 2, y + 38);
  } else {
    ctx.fillStyle = COLORS.gold;
    ctx.fillText(`PING [${KEY_LABEL}]`, x + CARD_W / 2, y + 38);
  }
}

/**
 * Draw the expanding sweep ring around the card while a ping is fresh.
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {number} x card x
 * @param {number} y card y
 * @param {number} now current time in ms
 */
function drawSweepRing(ctx, x, y, now) {
  const age = (now - UI.pingAt) / SWEEP_MS;
  if (!(age >= 0 && age < 1)) return;
  if (typeof ctx.strokeRect !== 'function') return;
  const grow = 2 + age * SWEEP_GROW;
  const prevAlpha = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
  ctx.globalAlpha = prevAlpha * (1 - age);
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x - grow, y - grow, CARD_W + grow * 2, CARD_H + grow * 2);
  ctx.globalAlpha = prevAlpha;
}

/**
 * Render the right-edge sonar card.
 * @param {CanvasRenderingContext2D | null | undefined} ctx canvas context
 * @param {object} state client state
 */
function drawHud(ctx, state) {
  try {
    if (!state || state.id == null || !state.me || !UI.row) return;
    if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
    const W = finite(state.W) || finite(ctx.canvas && ctx.canvas.width);
    if (W < 260) return;
    const row = UI.row;
    const x = W - CARD_W - CARD_X_PAD;
    const y = CARD_Y;
    const now = nowOf(state);
    ctx.save();
    try {
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, CARD_W, CARD_H);
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeStyle = COLORS.trim;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, CARD_W - 1, CARD_H - 1);
      }
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillStyle = COLORS.info;
      ctx.fillText('RADAR SONAR', x + 8, y + 5);
      ctx.font = '9px sans-serif';
      ctx.fillStyle = COLORS.muted;
      ctx.textAlign = 'right';
      ctx.fillText(`Pings ${row.pings}`, x + CARD_W - 8, y + 6);
      ctx.textAlign = 'left';
      if (row.cd > 0) {
        drawCooldownBar(ctx, x, y, row.cd);
        drawBlips(ctx, x, y, row);
      } else {
        drawReadyLine(ctx, x, y, !!state.me.dead);
      }
      drawSweepRing(ctx, x, y, now);
    } finally {
      ctx.restore();
    }
  } catch {
    // HUD drawing must never break the frame.
  }
}

const keys = {
  /**
   * Numpad5 sends a sonar ping request when the local player is alive.
   * @param {object} state client state
   * @returns {boolean} whether the key was consumed
   */
  Numpad5(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: ID, op: 'ping' });
    return true;
  },
};

/**
 * Lazily create and attach the shared panel element.
 * @returns {HTMLElement | null} panel element or null without a DOM
 */
function panelEl() {
  if (UI.el) return UI.el;
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') return null;
  const byId = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
  const host = byId || document.body;
  if (!host || typeof host.appendChild !== 'function') return null;
  const el = document.createElement('div');
  el.id = 'feat-radar-sonar';
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  if (el.style && typeof el.style === 'object') {
    el.style.cssText =
      `color: ${COLORS.ink}; background: ${COLORS.paper}; ` +
      `border: 2px solid ${COLORS.trim}; padding: 6px 8px; ` +
      'font: 12px sans-serif; border-radius: 4px; max-width: 330px; ' +
      'white-space: pre-line';
  }
  host.appendChild(el);
  UI.el = el;
  UI.html = '';
  return el;
}

/**
 * Build the panel text lines for the current state.
 * @param {object} state client state
 * @returns {string[]} panel lines
 */
function panelLines(state) {
  const lines = [`${TITLE} — 650 px wild ping`, RULE];
  if (!state || !state.me) {
    lines.push(`${TITLE}: spectating`);
    return lines;
  }
  const row = UI.row;
  if (!row) {
    lines.push('No sonar data yet.');
    return lines;
  }
  lines.push(`Pings: ${row.pings} · Cooldown: ${row.cd}s`);
  if (row.blips.length === 0) {
    lines.push('No contacts in current window.');
  } else {
    for (let i = 0; i < row.blips.length; i++) {
      const blip = row.blips[i];
      lines.push(`Contact ${i + 1}: ${blip[0]} at ${blip[1]}px bearing ${blip[2]}°`);
    }
  }
  return lines;
}

/**
 * Update the explanatory panel when its text actually changes.
 * @param {object} state client state
 */
function panel(state) {
  try {
    const el = panelEl();
    if (!el) return;
    const html = panelLines(state).join('\n');
    if (html === UI.html) return;
    UI.html = html;
    el.textContent = html;
  } catch {
    // Panel updates must never break the UI loop.
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, keys, panel };
