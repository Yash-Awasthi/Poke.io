import { COLORS } from '../../../tokens.js';
import { RING_R, PULSE_MS, FAR_PX, NEAR_PX, UI, resetUI, playerRow } from './state.js';

function drawRing(ctx, row, pulse, z) {
  const radius = (RING_R + 4 * pulse) / z;
  ctx.save();
  try {
    ctx.globalAlpha = row.ready ? 0.75 : 0.25;
    ctx.strokeStyle = row.ready ? COLORS.gold : COLORS.muted;
    ctx.lineWidth = 2 / z;
    ctx.beginPath();
    ctx.arc(row.x, row.y, radius, 0, Math.PI * 2);
    ctx.stroke();
  } finally {
    ctx.restore();
  }
}

function drawDiamond(ctx, row, z) {
  const d = 6 / z;
  const x = row.x;
  const y = row.y;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.goldTint;
    ctx.beginPath();
    ctx.moveTo(x, y - d);
    ctx.lineTo(x + d, y);
    ctx.lineTo(x, y + d);
    ctx.lineTo(x - d, y);
    ctx.closePath();
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

function drawTitle(ctx, row, z) {
  const x = row.x;
  const y = row.y - 40 / z;
  ctx.save();
  try {
    ctx.globalAlpha = 0.9;
    ctx.font = `bold ${10 / z}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.ink;
    if (typeof ctx.strokeText === 'function') ctx.strokeText(row.title, x, y);
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(row.title, x, y);
  } finally {
    ctx.restore();
  }
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || typeof ctx.save !== 'function') return;
  const st = state || {};
  resetUI(st);
  if (st.id == null || !st.snap || !UI.e.length) return;
  const z = Math.max(0.6, (cam && cam.z) || 1);
  const now = Number.isFinite(st.now) ? st.now : 0;
  const me = playerRow(st);
  ctx.save();
  try {
    for (let i = 0; i < UI.e.length; i++) {
      const row = UI.e[i];
      if (!row || !Number.isFinite(row.x) || !Number.isFinite(row.y)) continue;
      const dist = me ? Math.hypot(row.x - me.x, row.y - me.y) : Infinity;
      if (!row.ready && dist > FAR_PX) continue;
      const pulse = 0.5 + 0.5 * Math.sin(now / (PULSE_MS / (2 * Math.PI)) + row.r);
      drawRing(ctx, row, pulse, z);
      if (row.ready) drawDiamond(ctx, row, z);
      if (dist <= NEAR_PX) drawTitle(ctx, row, z);
    }
  } catch (err) {
    void err;
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || typeof ctx.save !== 'function') return;
  const st = state || {};
  resetUI(st);
  if (st.id == null || !st.me || !UI.e.length) return;
  const W = st.W || (ctx.canvas && ctx.canvas.width) || 0;
  const H = st.H || (ctx.canvas && ctx.canvas.height) || 0;
  if (!(W > 0) || !(H > 0)) return;
  const x = 12;
  const y = Math.min(H - 34, 96);
  const w = 150;
  const h = 22;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, w, h);
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.gold;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = COLORS.onDark;
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`ECHOES ${UI.done}/${UI.total}`, x + 8, y + h / 2);
  } catch (err) {
    void err;
  } finally {
    ctx.restore();
  }
}
