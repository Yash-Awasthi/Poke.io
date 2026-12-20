// Client view for ground-surfaces: draws elemental patches under entities from the snapshot fragment.
import { COLORS } from '../tokens.js';

const TINTS = [COLORS.blue, COLORS.amber, COLORS.info, COLORS.gold];
const NAMES = ['water', 'fire', 'ice', 'electric'];

function rowsOf(state) {
  const s = state && state.f ? state.f['ground-surfaces'] : null;
  const rows = s && Array.isArray(s.s) ? s.s : null;
  if (!rows) return [];
  const out = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const [x, y, ty, t10, r] = row;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (!Number.isFinite(ty) || ty < 0 || ty > 3 || ty !== Math.floor(ty)) continue;
    if (!Number.isFinite(t10) || !Number.isFinite(r)) continue;
    out.push([x, y, ty, t10, r]);
  }
  return out;
}

export function onSnapshot() {}

export function drawUnderWorld(ctx, cam, state) {
  if (!ctx || typeof ctx !== 'object') return;
  const rows = rowsOf(state);
  if (!rows.length) return;
  const cx = cam && Number.isFinite(cam.x) ? cam.x : 0;
  const cy = cam && Number.isFinite(cam.y) ? cam.y : 0;
  const z = cam && Number.isFinite(cam.z) ? cam.z : 1;
  const has = fn => typeof ctx[fn] === 'function';
  if (has('save')) ctx.save();
  for (const [x, y, ty, t10, r] of rows) {
    const sx = (x - cx) * z;
    const sy = (y - cy) * z;
    const rr = Math.max(4, r * z);
    const life = Math.max(0, Math.min(1, t10 / 10));
    const tint = TINTS[ty] || COLORS.info;
    if (has('beginPath') && has('arc')) {
      ctx.beginPath();
      ctx.arc(sx, sy, rr, 0, Math.PI * 2);
    }
    ctx.globalAlpha = 0.16 + 0.22 * life;
    ctx.fillStyle = tint;
    if (has('fill')) ctx.fill();
    ctx.globalAlpha = 0.45 + 0.4 * life;
    ctx.strokeStyle = tint;
    ctx.lineWidth = 2;
    if (has('stroke')) ctx.stroke();
  }
  if (has('restore')) ctx.restore();
}

export function drawWorld(ctx, cam, state) {
  drawUnderWorld(ctx, cam, state);
}

export function panel(state) {
  const rows = rowsOf(state);
  if (!rows.length) return '';
  const counts = [0, 0, 0, 0];
  for (const row of rows) counts[row[2]]++;
  const bits = [];
  for (let i = 0; i < 4; i++) if (counts[i]) bits.push(`${NAMES[i]} ${counts[i]}`);
  return `<div id="feat-ground-surfaces" data-feat-overlay>Surfaces: ${bits.join(', ')}</div>`;
}

export default {
  id: 'ground-surfaces',
  on: true,
  onSnapshot,
  drawWorld,
  panel,
};
