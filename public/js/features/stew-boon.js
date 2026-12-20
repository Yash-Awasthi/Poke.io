// Stew boon HUD: shows an active Hearty/Lucky boon, cups held, eaten count and the eat prompt.
// Reads the shared `stew-boon` fragment (id 47-2a) and sends `{ f: 'stew-boon', op: 'eat' }` on NumpadDecimal.
import { COLORS } from '../tokens.js';

const ID = 'stew-boon';
const TITLE = 'Stew Boons';
const PANEL_TITLE = 'Stew Boons — eat at camp, share warmth';
const RULE =
  'Press NumpadDecimal inside your camp with a stew cup: +35% HP, +5 bond and a 30 s boon — Hearty regens 2% HP/s, Lucky drops an EXP orb on your next wild KO or catch; trainers within 130 px share +15% HP and +1 bond.';
const BOON_NAMES = Object.freeze(['', 'Hearty', 'Lucky']);
const KEY_LABEL = 'NumpadDecimal';
const ROW_CAP = 4;
const BAR_W = 212;
const BAR_H = 30;
const BOON_MAX = 30;
const PAD = 8;
const CARD_X = 12;
const CARD_DY = 140;
const MIN_W = 260;
const MAX_COUNT = 1000000;
const STYLE_TEXT =
  'color: ' +
  COLORS.ink +
  '; background: ' +
  COLORS.paper +
  '; border: 2px solid ' +
  COLORS.trim +
  '; padding: 6px 8px; font: 12px sans-serif' +
  '; border-radius: 4px; max-width: 320px; white-space: pre-line';

const UI = { t: -1, id: null, row: null, html: '', el: null };

/**
 * Clear cached fragment state after a reconnect or snapshot time rollback.
 * The DOM element reference is kept so the panel is reused, not recreated.
 */
function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.html = '';
}

/**
 * Coerce a value to an integer clamped into [lo, hi].
 * Non-finite values fall back to the low bound.
 */
function finiteInt(value, lo, hi) {
  if (!Number.isFinite(value)) return lo;
  const n = Math.floor(value);
  if (n < lo) return lo;
  if (n > hi) return hi;
  return n;
}

/**
 * Validate the boon index: 0 none, 1 hearty, 2 lucky. Anything else becomes 0.
 */
function boonIndexAt(value) {
  if (!Number.isFinite(value)) return 0;
  const n = Math.floor(value);
  return n >= 0 && n <= 2 ? n : 0;
}

/**
 * Pull the local player's stew-boon row from the fragment, scanning at most ROW_CAP rows.
 * Returns `{ cups, boonIdx, boonLeft, eaten }` or null when absent or malformed.
 */
function rowFrom(f, id) {
  if (!f || typeof f !== 'object' || id == null) return null;
  const frag = f[ID];
  if (!frag || !Array.isArray(frag.r)) return null;
  const list = frag.r;
  const cap = list.length < ROW_CAP ? list.length : ROW_CAP;
  for (let i = 0; i < cap; i++) {
    const row = list[i];
    if (!Array.isArray(row) || row[0] !== id) continue;
    return {
      cups: finiteInt(row[1], 0, 3),
      boonIdx: boonIndexAt(row[2]),
      boonLeft: finiteInt(row[3], 0, BOON_MAX),
      eaten: finiteInt(row[4], 0, MAX_COUNT),
    };
  }
  return null;
}

/**
 * Optional pantry row from the sibling `camp-stew` fragment (47-1a), capped at ROW_CAP.
 * Absence or malformed data yields null so the panel simply omits the hint.
 */
function pantryFrom(f, id) {
  if (!f || typeof f !== 'object' || id == null) return null;
  const frag = f['camp-stew'];
  if (!frag || !Array.isArray(frag.p)) return null;
  const list = frag.p;
  const cap = list.length < ROW_CAP ? list.length : ROW_CAP;
  for (let i = 0; i < cap; i++) {
    const row = list[i];
    if (!Array.isArray(row) || row[0] !== id) continue;
    return {
      oran: finiteInt(row[1], 0, MAX_COUNT),
      sitrus: finiteInt(row[2], 0, MAX_COUNT),
      lum: finiteInt(row[3], 0, MAX_COUNT),
    };
  }
  return null;
}

/**
 * Refresh the cached local row from each snapshot.
 * Resets on a backwards snapshot clock or a player id change; never sends input.
 */
function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  const snapT = state.snap && Number.isFinite(state.snap.t) ? state.snap.t : null;
  const id = state.id == null ? null : state.id;
  if (UI.id !== id) resetUI();
  else if (snapT !== null && UI.t >= 0 && snapT < UI.t) resetUI();
  UI.id = id;
  if (snapT !== null) UI.t = snapT;
  const frag = f === undefined ? state.f : f;
  UI.row = rowFrom(frag, id);
}

/**
 * Resolve the canvas size from the client state, falling back to the backing canvas.
 */
function canvasSize(ctx, state) {
  const W = state.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = state.H || (ctx.canvas && ctx.canvas.height) || 0;
  return { W, H };
}

/**
 * Clamp a fraction into [0, 1], defaulting to 0 for non-finite values.
 */
function clampRatio(v) {
  if (!Number.isFinite(v)) return 0;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

/**
 * Colour for the active boon: hearty green, lucky gold.
 */
function boonColorFor(idx) {
  return idx === 1 ? COLORS.green : COLORS.gold;
}

/**
 * Draw the translucent card background at its fixed HUD slot.
 */
function drawCardBg(ctx, x, y) {
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, BAR_W, BAR_H);
}

/**
 * Draw the top line: active boon title and shrinking bar, or the idle "No boon" label.
 */
function drawBoonLine(ctx, row, x, y, innerW) {
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  if (row.boonIdx > 0) {
    const color = boonColorFor(row.boonIdx);
    const name = BOON_NAMES[row.boonIdx] || '';
    ctx.fillStyle = color;
    ctx.font = 'bold 10px sans-serif';
    ctx.fillText(`${name.toUpperCase()} ${row.boonLeft}s`, x + PAD, y + 3);
    const barY = y + 15;
    ctx.fillStyle = COLORS.trim;
    ctx.fillRect(x + PAD, barY, innerW, 4);
    const ratio = clampRatio(row.boonLeft / BOON_MAX);
    if (ratio > 0) {
      ctx.fillStyle = color;
      ctx.fillRect(x + PAD, barY, innerW * ratio, 4);
    }
    return;
  }
  ctx.fillStyle = COLORS.muted;
  ctx.font = 'bold 10px sans-serif';
  ctx.fillText('No boon', x + PAD, y + 3);
}

/**
 * Draw the right-aligned action hint: eat prompt with a cup, or the cook hint with none.
 * A dead trainer sees neither prompt, and the key handler also refuses.
 */
function drawPrompt(ctx, row, x, y, rightX, dead) {
  const top = y + 4;
  ctx.textAlign = 'right';
  if (row.cups > 0 && !dead) {
    ctx.fillStyle = COLORS.gold;
    ctx.font = 'bold 9px sans-serif';
    ctx.fillText(`EAT [${KEY_LABEL}]`, rightX, top);
    return;
  }
  if (row.cups === 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = '9px sans-serif';
    ctx.fillText('Cook 3 berries (NumpadAdd)', rightX, top);
  }
}

/**
 * Draw the second line: cups held and total eaten.
 */
function drawCupsLine(ctx, row, x, y) {
  ctx.fillStyle = COLORS.paper;
  ctx.font = '10px sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`Cups ${row.cups} · Eaten ${row.eaten}`, x + PAD, y + 20);
}

/**
 * Draw the left-column boon card above the bottom HUD bars.
 * No-ops while spectating, without a known row, or on a narrow canvas.
 */
function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (!state || state.id == null || !state.me || !UI.row) return;
  const size = canvasSize(ctx, state);
  if (!(size.W >= MIN_W) || !(size.H > 0)) return;
  const row = UI.row;
  const x = CARD_X;
  const y = size.H - CARD_DY;
  const innerW = BAR_W - PAD * 2;
  const rightX = x + BAR_W - PAD;
  const dead = !!(state.me && state.me.dead);
  ctx.save();
  try {
    drawCardBg(ctx, x, y);
    drawBoonLine(ctx, row, x, y, innerW);
    drawPrompt(ctx, row, x, y, rightX, dead);
    drawCupsLine(ctx, row, x, y);
  } finally {
    ctx.restore();
  }
}

const keys = {
  NumpadDecimal(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: 'stew-boon', op: 'eat' });
    return true;
  },
};

/**
 * Lazily create the panel element under #hud (or body) with token-based inline styles.
 */
function ensurePanel() {
  if (UI.el && UI.el.parentNode) return UI.el;
  if (typeof document === 'undefined') return null;
  let el = document.getElementById('feat-stew-boon');
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-stew-boon';
    el.setAttribute('aria-live', 'polite');
    el.style.cssText = STYLE_TEXT;
    const host = document.getElementById('hud') || document.body;
    if (host) host.appendChild(el);
  }
  UI.el = el;
  return el;
}

/**
 * Panel lines describing the local player's cups, boon and eaten count.
 */
function rowPanelLines(row) {
  const lines = [];
  lines.push(`Cups: ${row.cups}`);
  const boon = row.boonIdx ? BOON_NAMES[row.boonIdx] + ' (' + row.boonLeft + 's)' : 'none';
  lines.push(`Boon: ${boon}`);
  lines.push(`Eaten: ${row.eaten}`);
  if (row.cups > 0) lines.push(`Press ${KEY_LABEL} inside your camp to eat.`);
  return lines;
}

/**
 * Optional pantry hint line derived from the camp-stew fragment, or null.
 */
function pantryHintLine(state) {
  const s = state && typeof state === 'object' ? state : {};
  const meId = s.me && s.me.id != null ? s.me.id : s.id;
  const pantry = pantryFrom(s.f, meId);
  if (!pantry) return null;
  return `Pantry: oran ${pantry.oran}, sitrus ${pantry.sitrus}, lum ${pantry.lum} — NumpadAdd cooks 3 berries.`;
}

/**
 * Compose the multi-line panel text from the current cached row and state.
 */
function panelText(state) {
  const s = state && typeof state === 'object' ? state : {};
  const lines = [PANEL_TITLE, RULE];
  if (!s.me) {
    lines.push('Stew Boons: spectating');
    return lines.join('\n');
  }
  if (!UI.row) {
    lines.push('No stew yet — cook at camp first.');
  } else {
    const rowLines = rowPanelLines(UI.row);
    for (let i = 0; i < rowLines.length; i++) lines.push(rowLines[i]);
  }
  const hint = pantryHintLine(s);
  if (hint) lines.push(hint);
  return lines.join('\n');
}

/**
 * Update the panel text only when it changed. Safe when document is absent.
 */
function panel(state) {
  if (typeof document === 'undefined') return;
  const text = panelText(state);
  const el = ensurePanel();
  if (!el) return;
  if (UI.html !== text || el.textContent !== text) {
    el.textContent = text;
    UI.html = text;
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
