// Hunt rank client: ranger-rank strip under the hunt-board card plus an inspect summary panel.
// Reads the shared hunt-rank fragment { r: [[pid, rankIdx, done, nextNeed], ...] } and never sends
// from draw/panel hooks; Numpad9 asks the server for a summary line.
import { COLORS } from '../tokens.js';

const TITLE = 'Hunt Rank';
const RANKS = Object.freeze(['Novice', 'Scout', 'Ranger', 'Warden', 'Legend']);
const NEEDS = Object.freeze([0, 1, 3, 6, 10]);
const RULE = 'Rank rises with completed hunt-board bounties: Scout 1, Ranger 3, Warden 6, Legend 10; each rank-up pays bond and an orb.';
const KEY_LABEL = 'Numpad9';
const ROW_CAP = 4;
const CARD_W = 230;
const CARD_H = 28;
const CARD_X = 12;
const CARD_Y = 56;
const MIN_W = 260;
const PAD_X = 6;
const RANK_MAX = RANKS.length - 1;

const PANEL_STYLE = `color: ${COLORS.ink}; background: ${COLORS.paper}; border: 2px solid ${COLORS.trim}; padding: 6px 8px; font: 12px sans-serif; border-radius: 4px; max-width: 320px; white-space: pre-line;`;

/**
 * Module cache shared across snapshots: last snapshot time and player id, the local rank row
 * parsed from the fragment, the last rendered panel text and the panel DOM element.
 */
const UI = { t: -1, id: null, row: null, html: '', el: null };

/**
 * Clear the per-snapshot cache (time, player id, local rank row and cached panel text).
 * The panel element itself is kept so the DOM node is reused across snapshots.
 */
function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.html = '';
}

/**
 * Coerce a value to a finite number, falling back when the input is NaN or infinite.
 * @param {*} value value to coerce
 * @param {number} fallback value returned when coercion fails
 * @returns {number}
 */
function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/** Clamp a numeric value into the 0..1 range, treating malformed input as 0. */
function clamp01(value) {
  const n = finite(value, 0);
  return Math.max(0, Math.min(1, n));
}

/** Convert a rank index to an integer clamped to the five known ranks (0..4). */
function clampIdx(value) {
  const n = Math.floor(finite(value, 0));
  return Math.max(0, Math.min(RANK_MAX, n));
}

/** Compare player ids across number/string encodings without treating null as a match. */
function samePid(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  return String(a) === String(b);
}

/** Read the snapshot clock value as a finite number, or NaN when missing. */
function snapTimeOf(state) {
  const raw = state && state.snap ? state.snap.t : undefined;
  if (raw == null || raw === '') return NaN;
  const t = Number(raw);
  return Number.isFinite(t) ? t : NaN;
}

/** Return the raw row array from the hunt-rank fragment, or null when absent. */
function fragRows(f) {
  if (!f || typeof f !== 'object') return null;
  const frag = f['hunt-rank'];
  if (!frag || typeof frag !== 'object') return null;
  return Array.isArray(frag.r) ? frag.r : null;
}

/**
 * Find the local player's hunt-rank row in the fragment.
 * Scans at most ROW_CAP entries and coerces numbers; idx is clamped to 0..4.
 * @param {object|null|undefined} f fragment map
 * @param {*} id local player id
 * @returns {{ idx: number, done: number, next: number } | null}
 */
function rowFrom(f, id) {
  if (id == null) return null;
  const list = fragRows(f);
  if (!list) return null;
  const limit = Math.min(list.length, ROW_CAP);
  for (let i = 0; i < limit; i++) {
    const entry = list[i];
    if (!Array.isArray(entry) || entry.length < 4) continue;
    if (!samePid(entry[0], id)) continue;
    const idx = clampIdx(entry[1]);
    const done = Math.max(0, Math.floor(finite(entry[2], 0)));
    const next = Math.max(0, Math.floor(finite(entry[3], 0)));
    return { idx, done, next };
  }
  return null;
}

/** True when the snapshot clock moved backwards or the local player id changed. */
function shouldReset(state) {
  const id = state && state.id != null ? state.id : null;
  if (UI.id !== null && !samePid(UI.id, id)) return true;
  if (UI.id === null && id !== null) return true;
  const t = snapTimeOf(state);
  if (Number.isFinite(t) && UI.t >= 0 && t < UI.t) return true;
  return false;
}

/** Refresh the cached rank row from the fragment; never sends server messages. */
function onSnapshot(state, f) {
  if (!state || typeof state !== 'object') return;
  if (shouldReset(state)) resetUI();
  const t = snapTimeOf(state);
  if (Number.isFinite(t)) UI.t = t;
  UI.id = state.id != null ? state.id : null;
  const source = f && typeof f === 'object' ? f : state.f;
  UI.row = rowFrom(source, UI.id);
}

/** Display name of the current rank for a validated row. */
function rankLabel(row) {
  return RANKS[clampIdx(row.idx)];
}

/** Display name of the next rank, capped at Legend for max-rank rows. */
function nextRankName(row) {
  return RANKS[Math.min(RANK_MAX, clampIdx(row.idx) + 1)];
}

/** HUD line-3 text: progress toward the next threshold or the max-rank label. */
function nextText(row) {
  if (row.next > 0) return `Next ${nextRankName(row)} at ${row.next}`;
  return 'Max rank';
}

/** Fraction of the current rank band completed, clamped to 0..1. */
function progressRatio(row) {
  const base = NEEDS[clampIdx(row.idx)];
  const span = Math.max(1, row.next - base);
  return clamp01((row.done - base) / span);
}

/** Resolve the bar fill fraction for a row; max-rank rows report a full purple bar. */
function barSpec(row) {
  if (row.next > 0) return { max: false, ratio: progressRatio(row) };
  return { max: true, ratio: 1 };
}

/** Draw the 3 px progress bar: green fill over a trim track, or full purple at max rank. */
function drawBar(ctx, row, x, y, w, h) {
  const spec = barSpec(row);
  if (!spec.max) {
    ctx.fillStyle = COLORS.trim;
    ctx.fillRect(x, y, w, h);
    if (spec.ratio > 0) {
      ctx.fillStyle = COLORS.green;
      ctx.fillRect(x, y, w * spec.ratio, h);
    }
    return;
  }
  ctx.fillStyle = COLORS.purple;
  ctx.fillRect(x, y, w, h);
}

/** Paint the rank strip card: scrim background, gold rank label, done count, bar and next line. */
function drawCard(ctx, row, x, y) {
  ctx.fillStyle = COLORS.scrim;
  ctx.fillRect(x, y, CARD_W, CARD_H);
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.font = 'bold 10px sans-serif';
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(`RANK ${rankLabel(row).toUpperCase()}`, x + PAD_X, y + 3);
  ctx.font = '10px sans-serif';
  ctx.fillStyle = COLORS.paper;
  ctx.textAlign = 'right';
  ctx.fillText(`Done ${row.done}`, x + CARD_W - PAD_X, y + 3);
  ctx.textAlign = 'left';
  drawBar(ctx, row, x + PAD_X, y + 15, CARD_W - PAD_X * 2, 3);
  ctx.font = '9px sans-serif';
  ctx.fillStyle = COLORS.muted;
  ctx.fillText(nextText(row), x + PAD_X, y + 19);
}

/** Draw the hunt-rank strip directly under the hunt-board card (12, 56). */
function drawHud(ctx, state) {
  if (!ctx || typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (!state || state.id == null || !state.me) return;
  const row = UI.row;
  if (!row) return;
  const canvas = ctx.canvas || null;
  const W = state.W || (canvas && canvas.width) || 0;
  if (!(W >= MIN_W)) return;
  ctx.save();
  try {
    drawCard(ctx, row, CARD_X, CARD_Y);
  } finally {
    ctx.restore();
  }
}

/** Numpad9 asks the server for a summary line; dead or spectating players fall through. */
const keys = {
  Numpad9(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: 'hunt-rank', op: 'inspect' });
    return true;
  },
};

/** Single line listing every rank threshold, e.g. "Tiers: Novice 0 · Scout 1 · ...". */
function tierLine() {
  return `Tiers: ${RANKS.map((name, i) => `${name} ${NEEDS[i]}`).join(' · ')}`;
}

/** Panel line describing the next rank requirement and remaining bounties. */
function nextPanelLine(row) {
  if (row.next > 0) {
    const left = Math.max(0, row.next - row.done);
    return `Next: ${nextRankName(row)} at ${row.next} (${left} to go)`;
  }
  return 'Next: max rank';
}

/** Build the panel text for the current state: spectating, no data, or rank summary. */
function panelText(state) {
  const lines = [`${TITLE} — bounty milestones`, RULE];
  const me = state && typeof state === 'object' ? state.me : null;
  if (!me) {
    lines.push(`${TITLE}: spectating`);
  } else if (!UI.row) {
    lines.push('No rank data yet.');
  } else {
    lines.push(`Rank: ${rankLabel(UI.row)} (${UI.row.done} bounties)`);
    lines.push(nextPanelLine(UI.row));
    lines.push(`${KEY_LABEL} asks the server for a summary line.`);
  }
  lines.push(tierLine());
  return lines.join('\n');
}

/** Apply the token-only inline style to the panel element. */
function stylePanel(el) {
  if (!el) return;
  if (el.style && typeof el.style === 'object') el.style.cssText = PANEL_STYLE;
}

/** Lazily find or create #feat-hunt-rank under #hud (or body) and return it. */
function ensurePanel() {
  if (typeof document === 'undefined' || !document) return null;
  let el = UI.el;
  if (el && typeof el.isConnected === 'boolean' && !el.isConnected) el = null;
  if (el) return el;
  el = typeof document.getElementById === 'function' ? document.getElementById('feat-hunt-rank') : null;
  if (!el) {
    if (typeof document.createElement !== 'function') return null;
    el = document.createElement('div');
    el.id = 'feat-hunt-rank';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    else el['aria-live'] = 'polite';
    stylePanel(el);
    const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
  } else {
    stylePanel(el);
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  }
  UI.el = el;
  return el;
}

/** Render the hunt-rank panel text, touching the DOM only when the content changes. */
function panel(state) {
  const el = ensurePanel();
  if (!el) return;
  const text = panelText(state);
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

// Named helpers stay exported for smoke tests; the registry consumes the default feature object.
export { resetUI, rowFrom };

/** Client feature module for the hunt-rank fragment. */
export default { id: 'hunt-rank', on: true, onSnapshot, drawHud, keys, panel };
