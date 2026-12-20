// Camp stew client feature: draws a small stew pot card in the bottom-right HUD from the
// server fragment `state.f['camp-stew'] = { p: [[pid, oran, sitrus, lum, cups, cookLeftSec], ...] }`,
// lists the pantry/cups/simmer state in the panel and sends the cook op on NumpadAdd.
import { COLORS } from '../tokens.js';

export const ID = 'camp-stew';
const TITLE = 'Camp Stew';
export const RULE = 'Pick berry orbs (oran/sitrus/lum), then press NumpadAdd inside your camp to simmer 3 berries for 8 s into one stew cup (max 3).';
export const KEY_LABEL = 'NumpadAdd';
const ROW_CAP = 4;
const CARD_W = 212;
const CARD_H = 34;
const COOK_MAX = 8;
const CUPS_MAX = 3;
const NEED = 3;

// Module cache shared by the snapshot, HUD and panel hooks.
const UI = { t: -1, id: null, row: null, html: '', el: null };

function resetUI() {
  UI.t = -1;
  UI.id = null;
  UI.row = null;
  UI.html = '';
}

function finiteNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function clampInt(v, lo, hi) {
  const n = finiteNum(v);
  if (n == null) return lo;
  const f = Math.floor(n);
  if (f < lo) return lo;
  if (f > hi) return hi;
  return f;
}

function count(v) {
  const n = finiteNum(v);
  if (n == null || n <= 0) return 0;
  return Math.floor(n);
}

function sameId(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const na = finiteNum(a);
  const nb = finiteNum(b);
  return na != null && nb != null && na === nb;
}

function fragmentOf(f) {
  if (!f || typeof f !== 'object') return null;
  const frag = f[ID];
  if (!frag || typeof frag !== 'object') return null;
  return Array.isArray(frag.p) ? frag : null;
}

/**
 * Find the snapshot row for one player id.
 * Scans at most ROW_CAP rows of `f['camp-stew'].p`; malformed entries are skipped.
 * @param {object|null} f feature fragment map (state.f)
 * @param {number|null} id player id
 * @returns {{ oran: number, sitrus: number, lum: number, cups: number, cook: number } | null}
 */
export function rowFrom(f, id) {
  if (id == null) return null;
  const frag = fragmentOf(f);
  if (!frag) return null;
  const rows = frag.p;
  const limit = Math.min(rows.length, ROW_CAP);
  for (let i = 0; i < limit; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || !sameId(r[0], id)) continue;
    return {
      oran: count(r[1]),
      sitrus: count(r[2]),
      lum: count(r[3]),
      cups: clampInt(r[4], 0, CUPS_MAX),
      cook: clampInt(r[5], 0, COOK_MAX),
    };
  }
  return null;
}

/**
 * Cache the player's stew row from a fresh snapshot. Never sends.
 * @param {object|null} state client state
 * @param {object|null} f feature fragment map
 */
export function onSnapshot(state, f) {
  const s = state && typeof state === 'object' ? state : {};
  const id = s.id == null ? null : s.id;
  const snapT = s.snap && typeof s.snap === 'object' ? finiteNum(s.snap.t) : null;
  const wentBack = snapT != null && UI.t >= 0 && snapT < UI.t;
  if (UI.id !== id || wentBack) resetUI();
  UI.id = id;
  if (snapT != null) UI.t = snapT;
  const map = f && typeof f === 'object' ? f : s.f && typeof s.f === 'object' ? s.f : null;
  UI.row = rowFrom(map, id);
}

function canvasSize(ctx, s) {
  const canvas = ctx && ctx.canvas ? ctx.canvas : null;
  const cw = canvas && Number.isFinite(Number(canvas.width)) ? Number(canvas.width) : 0;
  const ch = canvas && Number.isFinite(Number(canvas.height)) ? Number(canvas.height) : 0;
  const sw = finiteNum(s.W);
  const sh = finiteNum(s.H);
  const W = sw != null && sw > 0 ? sw : cw;
  const H = sh != null && sh > 0 ? sh : ch;
  return { W, H };
}

function drawCard(ctx, s, row, W, H) {
  const x = W - CARD_W - 12;
  const y = H - CARD_H - 120;
  const total = row.oran + row.sitrus + row.lum;
  const dead = !!(s.me && s.me.dead);
  const left = x + 8;
  const right = x + CARD_W - 8;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, CARD_W, CARD_H);
    ctx.textBaseline = 'top';

    // Line 1: pantry counts on the left, cups on the right.
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText('STEW O' + row.oran + ' S' + row.sitrus + ' L' + row.lum, left, y + 4);
    ctx.textAlign = 'right';
    ctx.fillStyle = row.cups ? COLORS.green : COLORS.muted;
    ctx.fillText('Cups ' + row.cups + '/' + CUPS_MAX, right, y + 4);

    // Line 2: simmer countdown with progress bar, or the cook hint.
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'left';
    if (row.cook > 0) {
      ctx.fillStyle = COLORS.amber;
      ctx.fillText('Simmering ' + row.cook + 's — stay in camp', left, y + 16);
      const trackX = left;
      const trackW = CARD_W - 16;
      const trackY = y + CARD_H - 5;
      ctx.fillStyle = COLORS.trim;
      ctx.fillRect(trackX, trackY, trackW, 3);
      const frac = Math.max(0, Math.min(1, 1 - row.cook / COOK_MAX));
      if (frac > 0) {
        ctx.fillStyle = COLORS.gold;
        ctx.fillRect(trackX, trackY, trackW * frac, 3);
      }
    } else {
      ctx.fillStyle = total < NEED || dead ? COLORS.muted : COLORS.gold;
      ctx.fillText(KEY_LABEL + ': cook 3 berries', left, y + 16);
    }
  } finally {
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
}

/**
 * Draw the bottom-right stew card when the fragment has a row for the local player.
 * @param {CanvasRenderingContext2D|null} ctx canvas context
 * @param {object|null} state client state
 */
export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
  if (typeof ctx.save !== 'function' || typeof ctx.restore !== 'function') return;
  if (!state || typeof state !== 'object') return;
  if (state.id == null || !state.me || !UI.row) return;
  const { W, H } = canvasSize(ctx, state);
  if (W < 260 || !(H > 0)) return;
  drawCard(ctx, state, UI.row, W, H);
}

export const keys = {
  NumpadAdd(state) {
    if (!state || typeof state.send !== 'function' || !state.me || state.me.dead) return false;
    state.send({ f: ID, op: 'cook' });
    return true;
  },
};

function ensureEl() {
  if (UI.el && UI.el.parentNode) return UI.el;
  if (typeof document === 'undefined' || !document) return null;
  if (typeof document.createElement !== 'function') return null;
  let el = typeof document.getElementById === 'function' ? document.getElementById('feat-camp-stew') : null;
  if (!el) {
    el = document.createElement('div');
    el.id = 'feat-camp-stew';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    else el['aria-live'] = 'polite';
    const style =
      'color: ' +
      COLORS.ink +
      '; ' +
      'background: ' +
      COLORS.paper +
      '; ' +
      'border: 2px solid ' +
      COLORS.trim +
      '; ' +
      'padding: 6px 8px; ' +
      'font: 12px sans-serif; ' +
      'border-radius: 4px; ' +
      'max-width: 320px; ' +
      'white-space: pre-line;';
    if (el.style) el.style.cssText = style;
    else if (typeof el.setAttribute === 'function') el.setAttribute('style', style);
    const hud = typeof document.getElementById === 'function' ? document.getElementById('hud') : null;
    const host = hud || document.body;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
    UI.html = '';
  }
  UI.el = el;
  return el;
}

function panelLines(s) {
  const lines = [TITLE + ' — simmer berries at camp', RULE];
  if (!s.me || s.id == null) {
    lines.push(TITLE + ': spectating');
    return lines;
  }
  const row = UI.row || rowFrom(s.f, s.id);
  if (!row) {
    lines.push('No pantry yet — pick berry orbs.');
    return lines;
  }
  const total = row.oran + row.sitrus + row.lum;
  lines.push('Pantry: oran ' + row.oran + ', sitrus ' + row.sitrus + ', lum ' + row.lum + ' (total ' + total + ')');
  lines.push('Cups: ' + row.cups + '/' + CUPS_MAX);
  lines.push('Simmer: ' + (row.cook ? row.cook + 's left' : 'idle'));
  if (total >= NEED && row.cook === 0) lines.push('Press ' + KEY_LABEL + ' inside your camp.');
  return lines;
}

/**
 * Maintain the `#feat-camp-stew` panel explaining the berry rule and current counts.
 * @param {object|null} state client state
 */
export function panel(state) {
  const s = state && typeof state === 'object' ? state : {};
  const el = ensureEl();
  if (!el) return;
  const text = panelLines(s).join('\n');
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

export default { id: ID, on: true, onSnapshot, drawHud, keys, panel };
