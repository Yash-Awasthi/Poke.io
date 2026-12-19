// Fossil Digs client: top-right excavation badge, Home key binding and panel for the
// shared fossil-dig feature (card 46-1a). Reads state.f['fossil-dig'].r rows.
import { COLORS } from '../tokens.js';

const ID = 'fossil-dig';
const TITLE = 'Fossil Digs';
const RULE = 'Stand on rock, cave, sand or ash and press Home to dig; every third dry dig is a guaranteed find.';
const KEY_LABEL = 'Home';
const ROW_CAP = 4;
const BAR_W = 220;
const BAR_H = 22;
const FLASH_MS = 1200;

const PAD = 6;
const POUCH_MAX = 6;
const CD_SEC = 5;
const NAME_MAX = 14;
const PANEL_ID = 'feat-fossil-dig';
const HUD_TITLE = 'FOSSIL DIGS';
const PANEL_TITLE = `${TITLE} — rock, cave, sand and ash excavation`;
const SPECTATING = `${TITLE}: spectating`;
const NO_ROW = 'No digs yet — stand on rock/cave/sand/ash and press Home.';
const DIG_PROMPT = `DIG [${KEY_LABEL}]`;
const FLASH_TEXT = 'Fossil!';

// Module cache for the last snapshot row, flash timestamp and panel text node.
const UI = { t: -1, id: null, row: null, flashAt: -1e9, html: '', el: null };

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.flashAt = -1e9;
  UI.html = '';
}

function nowOf(state) {
  return state && Number.isFinite(state.now) ? state.now : 0;
}

function nonNegInt(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

function cleanText(v, max = NAME_MAX) {
  if (v == null) return '';
  const text = String(v).trim();
  return text.length > max ? text.slice(0, max) : text;
}

function samePid(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const x = Number(a);
  const y = Number(b);
  return Number.isFinite(x) && Number.isFinite(y) && x === y;
}

/**
 * Find the snapshot row for `id` in the fossil-dig fragment.
 * Rows are [pid, digs, count, dry, cdLeftSec, last]; scan is capped at ROW_CAP entries.
 * @param {object|null|undefined} f fragment map
 * @param {number|null|undefined} id local player id
 * @returns {{digs:number,count:number,dry:number,cd:number,last:string}|null}
 */
function rowFrom(f, id) {
  if (!f || id == null) return null;
  const frag = f[ID];
  const list = frag && Array.isArray(frag.r) ? frag.r : null;
  if (!list) return null;
  const cap = Math.min(list.length, ROW_CAP);
  for (let i = 0; i < cap; i++) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object' || !samePid(raw[0], id)) continue;
    return {
      digs: nonNegInt(raw[1]),
      count: nonNegInt(raw[2]),
      dry: nonNegInt(raw[3]),
      cd: nonNegInt(raw[4]),
      last: cleanText(raw[5]),
    };
  }
  return null;
}

/**
 * Snapshot hook: refresh the cached row, resetting on time rollback or id change.
 * Sets the flash timestamp when the pouch count increases. Never sends input.
 */
function onSnapshot(state, f) {
  if (!state) return;
  const snapT = state.snap && state.snap.t;
  if (state.snap && Number.isFinite(snapT) && (snapT < UI.t || state.id !== UI.id)) resetUI();
  UI.t = state.snap?.t ?? -1;
  UI.id = state.id ?? null;
  const prev = UI.row;
  const next = rowFrom(f || state.f, state.id);
  UI.row = next;
  if (prev && next && next.count > prev.count) UI.flashAt = nowOf(state);
}

function promptAlpha(now) {
  return 0.65 + 0.35 * (0.5 + 0.5 * Math.sin(now / 200));
}

function barFill(row) {
  return Math.max(0, 1 - Math.min(1, row.cd / CD_SEC));
}

function drawTitleLine(ctx, left, right, baseY, row, me, now) {
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(HUD_TITLE, left, baseY);
  if (row.cd <= 0 && !me.dead) {
    ctx.globalAlpha = promptAlpha(now);
    ctx.textAlign = 'right';
    ctx.fillStyle = COLORS.gold;
    ctx.fillText(DIG_PROMPT, right, baseY);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }
  if (now - UI.flashAt < FLASH_MS) {
    ctx.textAlign = 'right';
    ctx.font = 'bold 10px sans-serif';
    ctx.fillStyle = COLORS.green;
    ctx.fillText(FLASH_TEXT, right, baseY);
    ctx.textAlign = 'left';
  }
}

function drawCountLine(ctx, left, baseY, row) {
  ctx.textAlign = 'left';
  ctx.font = '10px sans-serif';
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(`Pouch ${row.count}/${POUCH_MAX} · Digs ${row.digs} · Dry ${row.dry}`, left, baseY);
}

function drawLastLine(ctx, y, left, row) {
  if (!row.last) return;
  ctx.textAlign = 'left';
  ctx.font = '9px sans-serif';
  ctx.fillStyle = COLORS.muted;
  const label = `Last: ${row.last}`;
  const baseY = y + 31;
  const canClip = typeof ctx.beginPath === 'function'
    && typeof ctx.rect === 'function'
    && typeof ctx.clip === 'function';
  if (!canClip) {
    ctx.fillText(label, left, baseY);
    return;
  }
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(left, y + 23, BAR_W - PAD * 2, 10);
    ctx.clip();
    ctx.fillText(label, left, baseY);
  } finally {
    ctx.restore();
  }
}

function drawBar(ctx, x, barY, row) {
  ctx.fillStyle = COLORS.trim;
  ctx.fillRect(x, barY, BAR_W, 3);
  const fill = barFill(row);
  if (fill > 0) {
    ctx.fillStyle = COLORS.green;
    ctx.fillRect(x, barY, BAR_W * fill, 3);
  }
}

/**
 * Draw the compact top-right excavation badge while the player is alive and seated.
 */
function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (!state || state.id == null || !state.me || !UI.row) return;
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  if (!(W >= 260)) return;
  const row = UI.row;
  const me = state.me;
  const now = nowOf(state);
  const x = W - BAR_W - 12;
  const y = 12;
  const h = BAR_H + 14;
  const left = x + PAD;
  const right = x + BAR_W - PAD;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, BAR_W, h);
    drawTitleLine(ctx, left, right, y + 11, row, me, now);
    drawCountLine(ctx, left, y + 21, row);
    drawLastLine(ctx, y, left, row);
    drawBar(ctx, x, y + h - 3, row);
  } finally {
    ctx.restore();
  }
}

const keys = {
  Home(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: ID, op: 'dig' });
    return true;
  },
};

function stylePanel(el) {
  const s = el && el.style;
  if (!s) return;
  s.color = COLORS.ink;
  s.background = COLORS.paper;
  s.border = `2px solid ${COLORS.trim}`;
  s.padding = '6px 8px';
  s.font = '12px sans-serif';
  s.borderRadius = '4px';
  s.maxWidth = '320px';
  s.whiteSpace = 'pre-line';
}

function lookup(id) {
  if (typeof document === 'undefined' || !document) return null;
  try {
    return typeof document.getElementById === 'function' ? document.getElementById(id) : null;
  } catch {
    return null;
  }
}

function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  let el = UI.el;
  if (!el) {
    el = lookup(PANEL_ID);
    if (!el) {
      if (typeof document.createElement !== 'function') return null;
      el = document.createElement('div');
      if (!el) return null;
      el.id = PANEL_ID;
      if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
      const host = lookup('hud') || document.body || null;
      if (!host || typeof host.appendChild !== 'function') return null;
      host.appendChild(el);
    }
    UI.el = el;
  }
  stylePanel(el);
  return el;
}

function panelLines(state) {
  const lines = [PANEL_TITLE, RULE];
  const me = state && state.me;
  if (!me) {
    lines.push(SPECTATING);
    return lines;
  }
  const row = UI.row;
  if (!row) {
    lines.push(NO_ROW);
    return lines;
  }
  lines.push(`Digs ${row.digs} · Pouch ${row.count}/${POUCH_MAX} · Dry ${row.dry}`);
  lines.push(`Cooldown: ${row.cd}s`);
  lines.push(`Last find: ${row.last || '-'}`);
  return lines;
}

function panel(state) {
  const text = panelLines(state).join('\n');
  const el = ensurePanel();
  if (!el) return text;
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
  return text;
}

export { onSnapshot, drawHud, keys, panel };
export default { id: ID, on: true, onSnapshot, drawHud, keys, panel };
