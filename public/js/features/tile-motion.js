// Procedural water ripples, grass sway and biome edge tint over baked terrain.
import { TILE } from '/shared/map.js';
import { COLORS, rgba } from '../tokens.js';

const ID = 'tile-motion';
const MAX_STROKES = 64;

const UI = { frag: null, entry: null, seenT: 0, reduced: false };

// Biome index 0..24 -> soft edge tint role + alpha; unknown biome draws nothing.
const BIOME_TINT = Object.freeze(
  [
    ['green', 0.05], // 0 Route
    ['green', 0.09], // 1 Forest
    ['red', 0.08], // 2 Volcano
    ['info', 0.07], // 3 Snowfield
    ['purple', 0.07], // 4 Marsh
    ['inkSoft', 0.1], // 5 Cave
    ['amber', 0.08], // 6 Desert
    ['info', 0.07], // 7 Islands
    ['amber', 0.05], // 8 Hills
    ['inkSoft', 0.05], // 9 City
    ['purple', 0.08], // 10 Haunted Grounds
    ['info', 0.05], // 11 Beach
    ['green', 0.06], // 12
    ['info', 0.06], // 13
    ['green', 0.08], // 14
    ['inkSoft', 0.07], // 15
    ['amber', 0.07], // 16
    ['info', 0.07], // 17
    ['purple', 0.07], // 18
    ['green', 0.07], // 19
    ['red', 0.07], // 20
    ['purple', 0.06], // 21
    ['info', 0.06], // 22
    ['amber', 0.06], // 23
    ['green', 0.08], // 24
  ].map(([role, alpha]) => Object.freeze({ role, alpha })),
);

function reducedMotion() {
  try {
    if (typeof document !== 'undefined' && document.documentElement?.dataset?.motion === 'reduce') {
      return true;
    }
  } catch {
    /* no document */
  }
  try {
    if (typeof matchMedia === 'function') {
      return !!matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch {
    /* no matchMedia */
  }
  return false;
}

function hasTiles(row) {
  if (!Array.isArray(row)) return false;
  return (Array.isArray(row[2]) && row[2].length > 0) || (Array.isArray(row[3]) && row[3].length > 0);
}

export function onSnapshot(state, f) {
  const frag = f && f[ID] && Array.isArray(f[ID].p) ? f[ID] : null;
  UI.frag = frag;
  UI.reduced = reducedMotion();

  const t = state?.snap?.t;
  if (typeof t === 'number') {
    if (t < UI.seenT) UI.entry = null;
    UI.seenT = t;
  }

  let row = null;
  if (frag) {
    if (state?.id != null) {
      for (const r of frag.p) {
        if (Array.isArray(r) && r[0] === state.id) {
          row = r;
          break;
        }
      }
    }
    if (!row) {
      for (const r of frag.p) {
        if (hasTiles(r)) {
          row = r;
          break;
        }
      }
    }
  }
  UI.entry = row
    ? {
        b: row[1],
        w: Array.isArray(row[2]) ? row[2] : [],
        g: Array.isArray(row[3]) ? row[3] : [],
      }
    : null;
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || !UI.entry || !state?.snap) return;
  const z = cam?.z > 0 ? cam.z : 1;
  const cx = cam?.x || 0;
  const cy = cam?.y || 0;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (!(W > 0 && H > 0)) return;

  const left = cx - W / 2 / z - 24;
  const right = cx + W / 2 / z + 24;
  const top = cy - H / 2 / z - 24;
  const bottom = cy + H / 2 / z + 24;
  const now = (state.now || 0) / 1000;
  const reduced = UI.reduced;
  const entry = UI.entry;
  const water = entry.w || [];
  const grass = entry.g || [];
  let strokes = 0;

  ctx.save();
  try {
    ctx.lineCap = 'round';
    if (water.length) {
      ctx.strokeStyle = COLORS.info;
      ctx.lineWidth = 1.2 / z;
      for (let i = 0; i + 1 < water.length && strokes < MAX_STROKES; i += 2) {
        const tx = water[i];
        const ty = water[i + 1];
        const x0 = tx * TILE;
        const y0 = ty * TILE;
        const mx = x0 + TILE / 2;
        const my = y0 + TILE / 2;
        if (mx < left || mx > right || my < top || my > bottom) continue;
        const ph = reduced ? 0 : now * 1.6 + (tx * 0.7 + ty * 1.3);
        ctx.save();
        try {
          ctx.beginPath();
          ctx.rect(x0 + 2, y0 + 2, 28, 28);
          ctx.clip();
          for (let k = 0; k < 3 && strokes < MAX_STROKES; k++) {
            const ox = ((ph * 8 + k * 11) % 22) - 11;
            const yy = y0 + 9 + k * 7;
            ctx.globalAlpha = 0.18 + k * 0.08;
            ctx.beginPath();
            ctx.moveTo(x0 + 8 + ox, yy);
            ctx.lineTo(x0 + 20 + ox, yy);
            ctx.stroke();
            strokes++;
          }
        } finally {
          ctx.restore();
        }
      }
    }

    if (grass.length) {
      ctx.strokeStyle = COLORS.green;
      ctx.lineWidth = 1.1 / z;
      for (let i = 0; i + 1 < grass.length && strokes < MAX_STROKES; i += 2) {
        const tx = grass[i];
        const ty = grass[i + 1];
        const x0 = tx * TILE;
        const y0 = ty * TILE;
        const mx = x0 + TILE / 2;
        const my = y0 + TILE / 2;
        if (mx < left || mx > right || my < top || my > bottom) continue;
        const ph = reduced ? 0 : now * 1.4 + (tx * 0.9 + ty * 1.1);
        ctx.save();
        try {
          ctx.beginPath();
          ctx.rect(x0 + 2, y0 + 2, 28, 28);
          ctx.clip();
          for (let k = 0; k < 3 && strokes < MAX_STROKES; k++) {
            const sway = Math.sin(ph + k) * (reduced ? 0 : 1.8);
            const bx = x0 + 16 + (k - 1) * 6;
            const tipX = bx + sway + (k - 1) * 2;
            const tipY = y0 + 13 + Math.abs(k - 1) * 2;
            ctx.globalAlpha = 0.22 + k * 0.06;
            ctx.beginPath();
            ctx.moveTo(bx, y0 + 27);
            ctx.lineTo(tipX, tipY);
            ctx.stroke();
            strokes++;
          }
        } finally {
          ctx.restore();
        }
      }
    }
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx) return;
  const W = state?.W || ctx.canvas?.width || 0;
  const H = state?.H || ctx.canvas?.height || 0;
  if (!(W >= 200 && H >= 120)) return;
  if (!state?.snap) return;
  if (!state.me && !UI.entry) return;

  const b = state?.me?.biome ?? UI.entry?.b;
  const tint = typeof b === 'number' ? BIOME_TINT[b] : null;
  if (!tint) return;
  const col = COLORS[tint.role];
  if (!col || typeof ctx.createRadialGradient !== 'function') return;

  const cx = W / 2;
  const cy = H / 2;
  const inner = Math.min(W, H) * 0.34;
  const outer = Math.hypot(W, H) * 0.5;
  const grd = ctx.createRadialGradient(cx, cy, inner, cx, cy, outer);
  if (!grd || typeof grd.addColorStop !== 'function') return;
  grd.addColorStop(0, rgba(col, 0));
  grd.addColorStop(1, rgba(col, tint.alpha));

  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);
  } finally {
    ctx.restore();
  }
}

export default { id: ID, on: true, onSnapshot, drawWorld, drawHud };
