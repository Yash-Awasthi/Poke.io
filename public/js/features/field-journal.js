// Field journal client: sketch-target markers for nearby wilds, a region-stamp star above the
// player and a HUD/panel readout of the shared `field-journal` feature fragment (card 8-1a).
// Pure DOM/canvas module; no direct network access, state updates only flow through hooks.
import { REGIONS } from '/shared/regions.js';
import { COLORS } from '../tokens.js';

const SKETCH_R = 220;
const STAMP_NEED = 5;
const MAX_WILDS = 40;
const MAX_MARKS = 24;

// Module cache shared between hooks. `el` and `html` back the lazily created DOM panel;
// `t`/`id` detect a new world or local-player change so stale counts never leak across matches.
const UI = {
  t: -1,
  id: null,
  total: 0,
  stamps: 0,
  region: 0,
  have: 0,
  html: '',
  el: null,
};

let panelStyled = false;

/**
 * Reset derived journal counts for a new world or local player.
 * The panel element itself stays mounted; `html` is cleared so the next panel call rewrites it.
 */
function resetUI() {
  UI.t = -1;
  UI.total = 0;
  UI.stamps = 0;
  UI.region = 0;
  UI.have = 0;
  UI.html = '';
}

/**
 * Whether bit `i` is set in a 25-bit region stamp mask.
 * @param {number} mask stamp bitmask
 * @param {number} i region index (0..24)
 * @returns {boolean} true when the region is stamped
 */
export function bit(mask, i) {
  return ((Number(mask) | 0) & (1 << (Number(i) | 0))) !== 0;
}

/**
 * Count the set bits in a stamp mask (0..25 for valid masks).
 * @param {number} mask stamp bitmask
 * @returns {number} number of stamped regions
 */
export function countBits(mask) {
  let m = (Number(mask) | 0) >>> 0;
  let n = 0;
  while (m) {
    n += m & 1;
    m >>>= 1;
  }
  return n;
}

/**
 * Find living, non-boss wild creatures within SKETCH_R px of the local player's snapshot row.
 * Rows without finite positions are ignored; results are sorted nearest-first and capped.
 * @param {object} state client state (`state.snap.p`, `state.id`)
 * @param {object} ownRow local player's snapshot row
 * @returns {Array<{row: object, dist: number}>} up to MAX_WILDS sketch targets
 */
export function wildsWithin(state, ownRow) {
  const rows = state?.snap?.p;
  if (!Array.isArray(rows) || !ownRow) return [];
  if (!Number.isFinite(ownRow.x) || !Number.isFinite(ownRow.y)) return [];
  const ox = ownRow.x;
  const oy = ownRow.y;
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row === ownRow || row.id === state.id || row.id === ownRow.id) continue;
    if (row.w !== 1 || row.b === 1 || row.d === 1) continue;
    if (!Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
    const dist = Math.hypot(row.x - ox, row.y - oy);
    if (dist <= SKETCH_R) out.push({ row, dist });
  }
  out.sort((a, b) => a.dist - b.dist);
  return out.slice(0, MAX_WILDS);
}

/**
 * Read the local player's row from the shared `field-journal` fragment into the UI cache.
 * Called once per frame by the client feature registry; never sends input.
 * @param {object} state client state
 * @param {object} f shared feature fragments (`state.f`)
 */
export function onSnapshot(state, f) {
  const id = state?.id ?? null;
  const snap = state?.snap ?? null;
  const snapT = Number.isFinite(snap?.t) ? snap.t : -1;
  const newWorld = snapT >= 0 && snapT < UI.t;
  if (newWorld || id !== UI.id) {
    resetUI();
    UI.id = id;
  }
  if (snapT >= 0) UI.t = snapT;

  const frag = f?.['field-journal'] ?? state?.f?.['field-journal'];
  const list = Array.isArray(frag?.r) ? frag.r : null;
  let row = null;
  if (list && id != null) {
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      if (Array.isArray(r) && r[0] === id) {
        row = r;
        break;
      }
    }
  }
  const meRegion = Number.isFinite(state?.me?.region) ? state.me.region : 0;
  const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);
  UI.total = Math.max(0, Math.floor(num(row?.[1], 0)));
  UI.stamps = Math.max(0, Math.floor(num(row?.[2], 0)));
  UI.region = Math.max(0, Math.floor(num(row?.[3], meRegion)));
  UI.have = Math.max(0, Math.min(STAMP_NEED, Math.floor(num(row?.[4], 0))));
}

/**
 * Trace a 4-vertex diamond centred at (cx, cy) with the given radius.
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {number} cx centre x
 * @param {number} cy centre y
 * @param {number} r vertex radius
 */
function diamondPath(ctx, cx, cy, r) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r, cy);
  ctx.closePath();
}

/**
 * Trace a 5-point star centred at (cx, cy).
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {number} cx centre x
 * @param {number} cy centre y
 * @param {number} outer outer radius
 * @param {number} inner inner radius
 */
function starPath(ctx, cx, cy, outer, inner) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? outer : inner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * Draw world-space field journal markers: sketch-target diamonds, the nearest target's label
 * and a gold star above the player when the current region is stamped.
 * @param {CanvasRenderingContext2D} ctx canvas context (world transform active)
 * @param {object} cam camera object (unused; world transform is already applied)
 * @param {object} state client state
 */
export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !Array.isArray(state?.snap?.p)) return;
  const ownRow = state.snap.p.find(row => row && row.id === state.id);
  if (!ownRow || ownRow.d === 1) return;
  if (!Number.isFinite(ownRow.x) || !Number.isFinite(ownRow.y)) return;
  const ownR = Number.isFinite(ownRow.r) ? ownRow.r : 0;
  const wilds = wildsWithin(state, ownRow);
  ctx.save();
  try {
    ctx.globalAlpha = 0.75;
    ctx.strokeStyle = COLORS.info;
    ctx.lineWidth = 1.5;
    const cap = Math.min(wilds.length, MAX_MARKS);
    for (let i = 0; i < cap; i++) {
      const row = wilds[i].row;
      if (!Number.isFinite(row.y) || !Number.isFinite(row.x)) continue;
      const rr = Number.isFinite(row.r) ? row.r : 0;
      diamondPath(ctx, row.x, row.y - rr - 10, 5);
      ctx.stroke();
    }

    if (wilds.length > 0) {
      const near = wilds[0].row;
      if (Number.isFinite(near.y) && Number.isFinite(near.x)) {
        const rr = Number.isFinite(near.r) ? near.r : 0;
        const label = `Sketch: ${near.n || 'wild'}`;
        const labelY = near.y - rr - 10 - 9;
        ctx.globalAlpha = 1;
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.lineWidth = 3;
        ctx.strokeStyle = COLORS.ink;
        ctx.strokeText(label, near.x, labelY);
        ctx.fillStyle = COLORS.paper;
        ctx.fillText(label, near.x, labelY);
      }
    }

    if (bit(UI.stamps, UI.region)) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = COLORS.gold;
      ctx.strokeStyle = COLORS.ink;
      ctx.lineWidth = 1.5;
      starPath(ctx, ownRow.x, ownRow.y - ownR - 26, 7, 7 * 0.45);
      ctx.fill();
      ctx.stroke();
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Draw the screen-space HUD badge (`Sketches n · Stamps s/25`) and the 5-pip region bar.
 * @param {CanvasRenderingContext2D} ctx canvas context (screen/dpr transform active)
 * @param {object} state client state (draw hooks include W, H, dpr)
 */
export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 200) return;

  const x = 12;
  const y = H - 150;
  const have = Math.max(0, Math.min(STAMP_NEED, Math.floor(UI.have) || 0));
  const regionName = REGIONS[UI.region]?.n || '';
  const label = `Sketches ${UI.total} · Stamps ${countBits(UI.stamps)}/${REGIONS.length}`;

  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, 230, 22);

    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(label, x + 6, y + 11);

    const py = y + 28;
    ctx.font = '11px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.gold;
    ctx.fillText(regionName, x, py + 3);
    let nameW = regionName.length * 7;
    try {
      if (typeof ctx.measureText === 'function') {
        const w = ctx.measureText(regionName).width;
        if (Number.isFinite(w)) nameW = w;
      }
    } catch {
      nameW = regionName.length * 7;
    }
    const pipX = x + nameW + (regionName ? 8 : 0);
    for (let i = 0; i < STAMP_NEED; i++) {
      const ix = pipX + i * (16 + 6);
      if (i < have) {
        ctx.fillStyle = COLORS.info;
        ctx.fillRect(ix, py, 16, 6);
      } else {
        ctx.strokeStyle = COLORS.muted;
        ctx.lineWidth = 1;
        ctx.strokeRect(ix, py, 16, 6);
      }
    }
  } finally {
    ctx.restore();
  }
}

/**
 * Key handlers: Comma inspects the journal, Shift+Comma asks the server to stamp the region.
 * @type {{Comma: (state: object, ev: object) => boolean}}
 */
export const keys = {
  Comma(state, ev) {
    if (!state?.send || !state?.me) return false;
    if (ev?.shiftKey) state.send({ f: 'field-journal', op: 'stamp' });
    else state.send({ f: 'field-journal', op: 'inspect' });
    return true;
  },
};

/**
 * Apply the panel's inline style once (tokens only, no raw hex literals).
 * @param {HTMLElement} el panel element
 */
function stylePanel(el) {
  el.style.color = COLORS.ink;
  el.style.background = COLORS.paper;
  el.style.border = `2px solid ${COLORS.trim}`;
  el.style.padding = '4px 8px';
  el.style.font = '12px sans-serif';
  el.style.borderRadius = '4px';
  el.style.pointerEvents = 'none';
  el.style.maxWidth = '320px';
  el.style.whiteSpace = 'pre-line';
}

/**
 * Lazily mount (and once per change update) the `#feat-field-journal` DOM panel listing all
 * regions with their stamp mark, the current region's progress and how stamps are earned.
 * @param {object} state client state
 */
export function panel(state) {
  if (typeof document === 'undefined' || !document) return;
  let el = UI.el;
  if (!el) {
    if (typeof document.createElement !== 'function') return;
    el = document.createElement('div');
    el.id = 'feat-field-journal';
    if (typeof el.setAttribute === 'function') el.setAttribute('aria-live', 'polite');
    if (!panelStyled) {
      stylePanel(el);
      panelStyled = true;
    }
    const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
    UI.el = el;
  } else if (el.isConnected === false) {
    const host = (typeof document.getElementById === 'function' && document.getElementById('hud')) || document.body;
    if (host && typeof host.appendChild === 'function') host.appendChild(el);
  }

  let text;
  if (!state?.me) {
    text = 'Field journal: spectating';
  } else {
    const mask = UI.stamps;
    const lines = [];
    lines.push(`Field journal — ${UI.total} sketches, ${countBits(mask)}/${REGIONS.length} stamps`);
    lines.push(`Now: ${REGIONS[UI.region]?.n || '?'} ${UI.have}/${STAMP_NEED} — 5 distinct wild forms earn the stamp`);
    for (let i = 0; i < REGIONS.length; i++) {
      const name = REGIONS[i]?.n || '?';
      lines.push(`${bit(mask, i) ? '[★]' : '[ ]'} ${name}`);
    }
    text = lines.join('\n');
  }
  if (text !== UI.html) {
    UI.html = text;
    el.textContent = text;
  }
}

export default {
  id: 'field-journal',
  on: true,
  onSnapshot,
  drawWorld,
  drawHud,
  keys,
  panel,
};
