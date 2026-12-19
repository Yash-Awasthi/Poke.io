// Hunt board client: top-left bounty card, key binding and side panel.
import { COLORS } from '../tokens.js';

const ID = 'hunt-board';
const TITLE = 'Hunt Board';
const RULE = 'Press ] in a town to accept a seeded species bounty; credited wild KOs and catches count. Shift+] drops it. Rewards: EXP orb, Rare Candy every third bounty.';
const KEY_LABEL = ']';
const ROW_CAP = 4;
const CARD_W = 230;
const CARD_H = 38;
const CARD_X = 12;
const CARD_Y = 12;
const CARD_MIN_W = 260;
const BAR_H = 4;
const PAD = 7;
const TEXT_MAX = 14;
const FONT_BODY = '10px sans-serif';
const FONT_BOLD = 'bold 10px sans-serif';
const FONT_SMALL = '9px sans-serif';
const PANEL_ID = 'feat-hunt-board';
const PANEL_STYLE = [
  `color: ${COLORS.ink}`,
  `background: ${COLORS.paper}`,
  `border: 2px solid ${COLORS.trim}`,
  'padding: 6px 8px',
  'font: 12px sans-serif',
  'border-radius: 4px',
  'max-width: 340px',
  'white-space: pre-line',
].join('; ');
const IDLE_HINT = `${KEY_LABEL} accept`;
const DROP_HINT = `Shift+${KEY_LABEL} drop`;
const PROMPT = `BOUNTY — press ${KEY_LABEL} in a town`;
const SPECTATING = `${TITLE}: spectating`;
const PANEL_HEAD = `${TITLE} — town species bounties`;

const UI = { t: -1, id: null, row: null, html: '', el: null };

/** Clear snapshot caches; the lazily created DOM node stays reusable. */
function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.html = '';
}

/** Coerce finite numbers, including numeric strings, with a safe fallback. */
function toFinite(value, fallback = 0) {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Whole non-negative count from snapshot or malformed fragment values. */
function clampCount(value) {
  return Math.max(0, Math.floor(toFinite(value)));
}

/** Whole non-negative cooldown in seconds, rounding up partial seconds. */
function clampCooldown(value) {
  return Math.max(0, Math.ceil(toFinite(value)));
}

/** Trim a display string and cap it at the shared 14-character limit. */
function cleanText(value) {
  if (value == null) return '';
  return String(value).trim().slice(0, TEXT_MAX);
}

/** Match a row player id against the current client id. */
function sameId(a, b) {
  if (a == null || b == null) return false;
  if (a === b) return true;
  return String(a) === String(b);
}

/** Normalise absent ids to null so spectating ids stay stable in the cache. */
function normalizeId(value) {
  return value == null ? null : value;
}

/** Snapshot time in milliseconds, defaulting safely for missing snapshots. */
function snapshotTime(state) {
  const snap = state && state.snap;
  if (!snap || typeof snap !== 'object') return 0;
  return toFinite(snap.t, 0);
}

/** Return the raw hunt-board row array from a snapshot fragment map. */
function fragmentRows(f) {
  const fragment = f && typeof f === 'object' ? f[ID] : null;
  if (!fragment || typeof fragment !== 'object') return null;
  return Array.isArray(fragment.r) ? fragment.r : null;
}

/** Convert one raw row tuple into the display shape used by HUD and panel. */
function parseRow(raw) {
  if (!Array.isArray(raw)) return null;
  return {
    id: raw[0],
    have: clampCount(raw[1]),
    need: clampCount(raw[2]),
    sp: cleanText(raw[3]),
    tn: cleanText(raw[4]),
    cd: clampCooldown(raw[5]),
    done: clampCount(raw[6]),
  };
}

/** Pull one player row out of the hunt-board fragment, capped at ROW_CAP. */
function rowFrom(f, id) {
  const target = normalizeId(id);
  if (target == null) return null;
  const rows = fragmentRows(f);
  if (!rows) return null;
  const limit = Math.min(rows.length, ROW_CAP);
  for (let i = 0; i < limit; i++) {
    const parsed = parseRow(rows[i]);
    if (!parsed) continue;
    if (!sameId(parsed.id, target)) continue;
    return {
      have: parsed.have,
      need: parsed.need,
      sp: parsed.sp,
      tn: parsed.tn,
      cd: parsed.cd,
      done: parsed.done,
    };
  }
  return null;
}

/** Cache the current player's bounty row whenever a snapshot arrives. */
function onSnapshot(state, f) {
  const s = state && typeof state === 'object' ? state : {};
  const t = snapshotTime(s);
  const id = normalizeId(s.id);
  if (t < UI.t || id !== UI.id) resetUI();
  UI.t = t;
  UI.id = id;
  UI.row = rowFrom(f == null ? s.f : f, id);
}

/** Shared layout positions for the compact top-left card. */
function cardMetrics(x, y, w) {
  return {
    left: x + PAD,
    right: x + w - PAD,
    titleY: y + 11,
    lineY: y + 21,
    idlePromptY: y + 13,
    idleDoneY: y + 25,
    barY: y + 24,
    hintY: y + 35,
    barW: w - PAD * 2,
  };
}

/** Completed fraction for the progress bar; guard zero and bad needs. */
function progressRatio(row) {
  if (!(row.need > 0)) return 0;
  const ratio = row.have / row.need;
  if (!Number.isFinite(ratio)) return 0;
  return Math.max(0, Math.min(1, ratio));
}

/** Set all text state explicitly so restored canvas state cannot leak in. */
function drawText(ctx, text, x, y, font, color, align = 'left') {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(String(text), x, y);
}

/** Right-align text to the supplied edge coordinate. */
function drawRight(ctx, text, right, y, font, color) {
  drawText(ctx, text, right, y, font, color, 'right');
}

/** Draw the 4 px track and green fill for an active bounty. */
function drawBar(ctx, x, y, width, row) {
  ctx.fillStyle = COLORS.trim;
  ctx.fillRect(x, y, width, BAR_H);
  const fillW = Math.max(0, Math.min(width, width * progressRatio(row)));
  ctx.fillStyle = COLORS.green;
  ctx.fillRect(x, y, fillW, BAR_H);
}

/** Active bounty: species title, progress line, bar, done count and drop hint. */
function drawActiveCard(ctx, row, x, y, w) {
  const m = cardMetrics(x, y, w);
  const title = `BOUNTY ${row.sp.toUpperCase()}`;
  const progress = ` ${row.have}/${row.need} in ${row.tn || 'town'}`;
  drawText(ctx, title, m.left, m.titleY, FONT_BOLD, COLORS.gold);
  drawRight(ctx, `Done ${row.done}`, m.right, m.titleY, FONT_SMALL, COLORS.muted);
  drawText(ctx, progress, m.left, m.lineY, FONT_BODY, COLORS.paper);
  drawBar(ctx, m.left, m.barY, m.barW, row);
  drawRight(ctx, DROP_HINT, m.right, m.hintY, FONT_SMALL, COLORS.muted);
}

/** Idle bounty row: town prompt, completed count and ready/key hint. */
function drawIdleCard(ctx, row, x, y, w) {
  const m = cardMetrics(x, y, w);
  const hint = row.cd > 0 ? `Board ready in ${row.cd}s` : IDLE_HINT;
  const hintColor = row.cd > 0 ? COLORS.amber : COLORS.muted;
  drawText(ctx, PROMPT, m.left, m.idlePromptY, FONT_BODY, COLORS.gold);
  drawText(ctx, `Done ${row.done}`, m.left, m.idleDoneY, FONT_BODY, COLORS.paper);
  drawRight(ctx, hint, m.right, m.hintY, FONT_SMALL, hintColor);
}

/** True when the canvas exposes the calls needed by the HUD card. */
function hasCanvas(ctx) {
  if (!ctx) return false;
  if (typeof ctx.fillRect !== 'function') return false;
  return typeof ctx.fillText === 'function';
}

/** Viewport width from state first, then the backing canvas if needed. */
function viewWidth(ctx, state) {
  const fromState = toFinite(state?.W, 0);
  if (fromState > 0) return fromState;
  return toFinite(ctx?.canvas?.width, 0);
}

/** Paint the cached card using saved canvas state. */
function paintCard(ctx, row) {
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(CARD_X, CARD_Y, CARD_W, CARD_H);
  if (row.sp) {
    drawActiveCard(ctx, row, CARD_X, CARD_Y, CARD_W);
  } else {
    drawIdleCard(ctx, row, CARD_X, CARD_Y, CARD_W);
  }
}

function drawHud(ctx, state) {
  if (!hasCanvas(ctx)) return;
  if (!state || state.id == null || !state.me || !UI.row) return;
  if (viewWidth(ctx, state) < CARD_MIN_W) return;
  const row = UI.row;
  const reversible = typeof ctx.save === 'function' && typeof ctx.restore === 'function';
  try {
    if (reversible) ctx.save();
    try {
      paintCard(ctx, row);
    } finally {
      if (reversible) ctx.restore();
    }
  } catch {
    // HUD drawing must never break the frame.
  }
}

/** BracketRight accepts, Shift+BracketRight drops; dead players fall through. */
function canSendKey(state) {
  if (!state || typeof state.send !== 'function') return false;
  if (!state.me || state.me.dead) return false;
  return true;
}

const keys = {
  BracketRight(state, ev) {
    if (!canSendKey(state)) return false;
    const op = ev && ev.shiftKey ? 'drop' : 'accept';
    state.send({ f: ID, op });
    return true;
  },
};

/** Next multiple of three completed bounties that pays a Rare Candy. */
function nextCandyAt(done) {
  return (Math.floor(done / 3) + 1) * 3;
}

/** Build the side-panel lines from the cached row and current player state. */
function panelLines(state) {
  const s = state && typeof state === 'object' ? state : {};
  const lines = [PANEL_HEAD, RULE];
  if (!s.me) lines.push(SPECTATING);
  const row = UI.row;
  if (!row) {
    lines.push('No board data yet.');
    return lines;
  }
  if (row.sp) {
    lines.push(`Bounty: ${row.sp} ${row.have}/${row.need} — ${row.tn}`);
    lines.push(`Shown on your HUD; drops on Shift+${KEY_LABEL}`);
  } else {
    lines.push(`No active bounty — press ${KEY_LABEL} near a town.`);
  }
  lines.push(`Board cooldown: ${row.cd}s`);
  lines.push(`Completed bounties: ${row.done} (next Rare Candy at #${nextCandyAt(row.done)})`);
  return lines;
}

/** Apply id, live-region semantics and token inline styles to a panel node. */
function decoratePanel(el) {
  el.id = PANEL_ID;
  if (typeof el.setAttribute === 'function') {
    el.setAttribute('aria-live', 'polite');
  } else {
    el.ariaLive = 'polite';
  }
  if (el.style && typeof el.style === 'object') {
    el.style.cssText = PANEL_STYLE;
  } else if (typeof el.setAttribute === 'function') {
    el.setAttribute('style', PANEL_STYLE);
  }
}

/** Lazily create #feat-hunt-board under #hud (or body) and reuse it. */
function ensurePanel() {
  if (UI.el && UI.el.isConnected !== false) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  try {
    const doc = document;
    const found = typeof doc.getElementById === 'function' ? doc.getElementById(PANEL_ID) : null;
    if (found) {
      UI.el = found;
      UI.html = '';
      return found;
    }
    if (typeof doc.createElement !== 'function') return null;
    const hud = typeof doc.getElementById === 'function' ? doc.getElementById('hud') : null;
    const host = hud || doc.body;
    if (!host || typeof host.appendChild !== 'function') return null;
    const el = doc.createElement('div');
    decoratePanel(el);
    host.appendChild(el);
    UI.el = el;
    UI.html = '';
    return el;
  } catch {
    return null;
  }
}

/** Render the side panel, touching textContent only when the text changed. */
function panel(state) {
  const text = panelLines(state).join('\n');
  const el = ensurePanel();
  if (!el) return;
  if (text === UI.html) return;
  try {
    el.textContent = text;
    UI.html = text;
  } catch {
    // Ignore a missing or readonly target node.
  }
}

export default {
  id: ID,
  on: true,
  onSnapshot,
  drawHud,
  keys,
  panel,
};
