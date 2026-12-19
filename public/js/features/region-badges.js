// Region badges client: gold medal discs in world space, a top-left HUD tally with 25-dot strip
// and 4 s gain flash, and the #feat-region-badges 5x5 panel from the shared `region-badges`
// fragment (card 25-1a). Read-only UI: never sends; tolerates missing state, fragment, regions,
// canvas or DOM.
import { COLORS } from '../tokens.js';
import { REGIONS } from '/shared/regions.js';

const GRID = 5;
const REGION_COUNT = GRID * GRID;
const FLASH_MS = 4000;
const TILE_W = 58;
const TILE_H = 34;
const MAX_MASK = 1 << REGION_COUNT;
const MAX_ROWS = 8;
const MAX_WORLD_ROWS = 32;
const NAME_MAX = 10;
const DOT_R = 1.6;
const DOT_GAP = 5;

const TEXT = Object.freeze({
  title: 'Region Badges — F12 toggle',
  rule: 'Complete a region by discovering all its sites and finding its regional relic; each badge pays 2x EXP and a rare candy.',
  spectating: 'Region Badges: spectating',
  idle: '0/25 — complete a region by finding its sites and relic.',
  allDone: 'All regions complete!',
  flashPrefix: 'REGION BADGE: ',
  tallyPrefix: 'REGION BADGES ',
  yourPrefix: 'Your badges: ',
  nextPrefix: 'Next: ',
});

// Module cache shared between hooks. `t`/`id` detect a new world or local-player change,
// `masks` maps player id -> 25-bit badge mask, `ownMask` is the previous local mask used to
// detect newly gained region bits, and `el`/`html` back the lazily created DOM panel.
const UI = {
  t: -1,
  id: null,
  rows: [],
  masks: new Map(),
  mine: 0,
  mineCount: 0,
  ownMask: 0,
  prevCount: null,
  flashAt: -1e9,
  flashText: '',
  open: true,
  html: '',
  el: null,
  n: REGION_COUNT,
};

// Reset derived badge state when the snapshot goes backwards or the local player changes.
// Clears `prevCount` so a new match never flashes; panel element and open state persist.
function resetUI(state) {
  UI.t = -1;
  UI.id = state?.id ?? null;
  UI.rows = [];
  UI.masks = new Map();
  UI.mine = 0;
  UI.mineCount = 0;
  UI.ownMask = 0;
  UI.prevCount = null;
  UI.flashAt = -1e9;
  UI.flashText = '';
  UI.html = '';
  UI.n = REGION_COUNT;
}

// Display name for region index `r`, falling back when REGIONS is missing or unnamed.
function regionName(r) {
  if (Number.isInteger(r) && r >= 0 && Array.isArray(REGIONS) && r < REGIONS.length && REGIONS[r]?.n) {
    return String(REGIONS[r].n);
  }
  return 'Region ' + r;
}
// Lowest set bit index of a 25-bit mask, or -1 when none is set.
export function lowestBit(v) {
  const m = Number(v) >>> 0;
  for (let r = 0; r < REGION_COUNT; r++) {
    if (m & (1 << r)) return r;
  }
  return -1;
}

// Count set bits in a 25-bit badge mask.
export function popcount(mask) {
  const m = Number(mask) >>> 0;
  let n = 0;
  for (let r = 0; r < REGION_COUNT; r++) {
    if (m & (1 << r)) n++;
  }
  return n;
}

// Validate the shared fragment payload into rows of [pid, mask, count]; skip malformed rows, cap 8.
function readRows(src) {
  const rows = [];
  if (!src || !Array.isArray(src.p)) return rows;
  for (const row of src.p) {
    if (rows.length >= MAX_ROWS) break;
    if (!Array.isArray(row) || row.length < 3) continue;
    const pid = row[0];
    const mask = row[1];
    const count = row[2];
    if (!Number.isInteger(pid)) continue;
    if (!Number.isInteger(mask) || mask < 0 || mask >= MAX_MASK) continue;
    if (!Number.isInteger(count) || count < 0 || count > REGION_COUNT) continue;
    rows.push([pid, mask, count]);
  }
  return rows;
}

// Snapshot hook: ingest `state.f['region-badges']`, rebuild the mask map, and arm the 4 s flash
// when the local badge count rises. Never sends.
export function onSnapshot(state, f) {
  if (!state) return;
  const frags = f || state.f || null;
  const snap = state.snap || null;
  const t = Number.isFinite(snap?.t) ? snap.t : -1;
  if (UI.id !== (state.id ?? null) || t < UI.t) resetUI(state);
  UI.t = t;
  UI.id = state.id ?? null;

  const src = frags ? frags['region-badges'] : null;
  const n = Number.isFinite(src?.n) ? Math.min(REGION_COUNT, Math.max(0, src.n | 0)) : REGION_COUNT;
  const rows = readRows(src);

  const masks = new Map();
  for (const row of rows) masks.set(row[0], row[1]);
  UI.masks = masks;

  const own = state.id != null ? rows.find(r => r[0] === state.id) : null;
  const mask = own ? own[1] : 0;
  const count = own ? own[2] : 0;

  if (UI.prevCount !== null && state.id != null && count > UI.prevCount) {
    const gained = mask & ~UI.ownMask & (MAX_MASK - 1);
    const r = gained ? lowestBit(gained) : -1;
    UI.flashText = TEXT.flashPrefix + regionName(r);
    UI.flashAt = Number.isFinite(state.now) ? state.now : 0;
  }

  UI.ownMask = mask;
  if (state.id != null) UI.prevCount = count;
  UI.rows = rows;
  UI.mine = mask;
  UI.mineCount = count;
  UI.n = n;
}

// Draw a gold medal disc with badge count and small ribbon beside each living player row that
// has at least one badge. World transform is active; saves and restores canvas state.
export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state.snap || !UI.masks.size) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.arc !== 'function' || typeof ctx.fill !== 'function') return;
  const list = Array.isArray(state.snap.p) ? state.snap.p : [];
  if (!list.length) return;
  const canSave = typeof ctx.save === 'function';
  const canRestore = typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    const cap = Math.min(list.length, MAX_WORLD_ROWS);
    for (let i = 0; i < cap; i++) {
      const row = list[i];
      if (!row || row.dead) continue;
      if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
      const mask = UI.masks.get(row.id);
      if (!mask) continue;
      const cnt = popcount(mask);
      const cx = row.x + 16;
      const cy = row.y - 34;

      // Medal disc: gold fill with dark ink outline.
      ctx.beginPath();
      ctx.arc(cx, cy, 7, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.gold;
      ctx.fill();
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 1.5;
      if (typeof ctx.stroke === 'function') ctx.stroke();

      // Badge count centred on the disc.
      if (typeof ctx.fillText === 'function') {
        ctx.fillStyle = COLORS.ink;
        ctx.font = 'bold 9px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(cnt), cx, cy + 0.5);
      }

      // Small ribbon triangle below the disc: two short 4 px strokes.
      if (typeof ctx.moveTo === 'function' && typeof ctx.lineTo === 'function' && typeof ctx.stroke === 'function') {
        ctx.beginPath();
        ctx.moveTo(cx - 4, cy + 7);
        ctx.lineTo(cx, cy + 11);
        ctx.lineTo(cx + 4, cy + 7);
        ctx.strokeStyle = COLORS.trim;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  } finally {
    if (canRestore) ctx.restore();
  }
}

// Measure text width when the context supports it, else estimate from character count.
function textWidth(ctx, text, size) {
  try {
    if (typeof ctx.measureText === 'function') {
      const w = ctx.measureText(text).width;
      if (Number.isFinite(w)) return w;
    }
  } catch {
    // fall through to estimate
  }
  return text.length * size * 0.6;
}

// Draw the top-left tally (`REGION BADGES x/25`) with its 25-dot strip, and the top-centre
// gain strip while within 4 s of the last badge flash.
export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state.me) return;
  if (typeof ctx.fillRect !== 'function' || typeof ctx.strokeRect !== 'function' || typeof ctx.fillText !== 'function') return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 240) return;
  const canSave = typeof ctx.save === 'function';
  const canRestore = typeof ctx.restore === 'function';
  if (canSave) ctx.save();
  try {
    // Tally box sits under the clock on narrow viewports.
    const x = 10;
    const y = W < 520 ? 54 : 10;
    const boxW = 160;
    const boxH = 24;

    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, boxW, boxH);
    ctx.strokeStyle = COLORS.trim;
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, boxW - 2, boxH - 2);

    const n = Number.isFinite(UI.n) ? UI.n : REGION_COUNT;
    ctx.font = 'bold 11px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(TEXT.tallyPrefix + UI.mineCount + '/' + n, x + 6, y + 10);

    // 25-dot strip below the text: one row, gold when earned, muted when pending.
    if (typeof ctx.beginPath === 'function' && typeof ctx.arc === 'function' && typeof ctx.fill === 'function') {
      const dx = x + 8;
      const dy = y + 18;
      for (let r = 0; r < REGION_COUNT; r++) {
        const got = ((UI.mine >>> 0) & (1 << r)) !== 0;
        ctx.beginPath();
        ctx.arc(dx + r * DOT_GAP, dy, DOT_R, 0, Math.PI * 2);
        if (got) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = COLORS.gold;
        } else {
          ctx.globalAlpha = 0.5;
          ctx.fillStyle = COLORS.muted;
        }
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    // Top-centre gain strip for 4 s after the local badge count rises.
    const now = Number.isFinite(state.now) ? state.now : 0;
    if (UI.flashText && now - UI.flashAt < FLASH_MS) {
      ctx.font = 'bold 12px sans-serif';
      const tw = textWidth(ctx, UI.flashText, 12);
      const sw = Math.min(W - 8, Math.max(80, tw + 24));
      const sx = Math.max(4, Math.round((W - sw) / 2));
      const sy = 10;
      const sh = 24;

      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(sx, sy, sw, sh);
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 2;
      ctx.strokeRect(sx + 1, sy + 1, sw - 2, sh - 2);
      ctx.fillStyle = COLORS.gold;
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(UI.flashText, sx + sw / 2, sy + sh / 2 + 0.5);
    }
  } finally {
    if (canRestore) ctx.restore();
  }
}

// Key handlers: F12 toggles the panel while a local player exists.
export const keys = {
  F12(state) {
    if (!state?.me) return false;
    UI.open = !UI.open;
    return true;
  },
};

// Apply the panel inline style once (tokens only).
function stylePanel(el) {
  if (!el?.style) return;
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = '2px solid ' + COLORS.trim;
  el.style.padding = '6px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.maxWidth = '340px';
  el.style.whiteSpace = 'pre-line';
}

// Lazily mount the `#feat-region-badges` panel under `#hud` (or body).
function mountPanel() {
  if (typeof document === 'undefined' || !document) return null;
  if (UI.el) {
    if (UI.el.isConnected === false) {
      const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
      if (host && typeof host.appendChild === 'function') host.appendChild(UI.el);
    }
    return UI.el;
  }
  if (typeof document.createElement !== 'function') return null;
  const el = document.createElement('div');
  el.id = 'feat-region-badges';
  if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
  stylePanel(el);
  const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
  if (host && typeof host.appendChild === 'function') host.appendChild(el);
  UI.el = el;
  return el;
}

// Build the panel text for the current badges and player state.
function panelText(state) {
  const lines = [TEXT.title, TEXT.rule];
  const mask = UI.mine >>> 0;
  if (!state?.me) {
    lines.push(TEXT.spectating);
  } else {
    lines.push(TEXT.yourPrefix + UI.mineCount + '/' + UI.n);
    if (UI.mineCount === 0) lines.push(TEXT.idle);
  }

  // 5x5 badge grid grouped as 5 rows of 5 tiles separated by a middle dot.
  for (let g = 0; g < GRID; g++) {
    const tiles = [];
    for (let c = 0; c < GRID; c++) {
      const r = g * GRID + c;
      const earned = (mask & (1 << r)) !== 0;
      const name = regionName(r).slice(0, NAME_MAX);
      tiles.push((earned ? '[x] ' : '[ ] ') + name);
    }
    lines.push(tiles.join(' · '));
  }

  // Next pending region hint (or completion line once all 25 bits are set).
  let next = -1;
  for (let r = 0; r < REGION_COUNT; r++) {
    if (!(mask & (1 << r))) {
      next = r;
      break;
    }
  }
  lines.push(next >= 0 ? TEXT.nextPrefix + regionName(next) : TEXT.allDone);
  return lines.join('\n');
}

// Per-frame panel hook: creates/updates `#feat-region-badges`, toggled by F12 while a local
// player exists. Displays none when closed and rewrites textContent only when it changed.
export function panel(state) {
  const el = mountPanel();
  if (!el) return;
  if (el.style) el.style.display = UI.open ? 'block' : 'none';
  if (!UI.open) return;

  const text = panelText(state);
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}
export default { id: 'region-badges', on: true, onSnapshot, drawWorld, drawHud, keys, panel };
