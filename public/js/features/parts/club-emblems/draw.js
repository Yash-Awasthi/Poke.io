// Club emblems world/HUD drawing: map emblems, owner halo and HUD club badge.
import { CLUBS } from '/shared/clubs.js';
import { COLORS } from '../../../tokens.js';
import { UI, findClubRow } from './state.js';

function paintShape(ctx, color, filled) {
  if (filled) {
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
    return;
  }
  ctx.lineWidth = 2;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = COLORS.ink;
  ctx.stroke();
}

function drawEmblem(ctx, x, y, ci, size, filled) {
  const kind = ((ci % 4) + 4) % 4;
  const color = [COLORS.gold, COLORS.green, COLORS.red, COLORS.info][kind];
  ctx.save();
  ctx.translate(x, y);
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'butt';
  if (kind === 0) {
    ctx.save();
    ctx.rotate(Math.PI / 4);
    const half = size * 0.72;
    ctx.beginPath();
    ctx.rect(-half, -half, half * 2, half * 2);
    paintShape(ctx, color, filled);
    ctx.restore();
  } else if (kind === 1) {
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.78, 0, Math.PI * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.ink;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.66, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = color;
    ctx.stroke();
  } else if (kind === 2) {
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.92, size * 0.8);
    ctx.lineTo(-size * 0.92, size * 0.8);
    ctx.closePath();
    paintShape(ctx, color, filled);
  } else {
    ctx.beginPath();
    ctx.arc(0, size * 0.15, size * 0.82, Math.PI, 0);
    ctx.closePath();
    paintShape(ctx, color, filled);
  }
  ctx.restore();
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state.snap || !Array.isArray(state.snap.p)) return;
  const rows = state.snap.p;
  ctx.save();
  try {
    if (UI.m instanceof Map) {
      let seen = 0;
      for (const [pid, ci] of UI.m) {
        if (seen >= 24) break;
        seen++;
        const r = rows.find(p => p && p.id === pid);
        if (!r || r.d === 1) continue;
        if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || !Number.isFinite(r.r)) continue;
        drawEmblem(ctx, r.x + r.r + 12, r.y - r.r - 6, ci, 6, true);
      }
    }
    if (UI.own >= 0) {
      const meRow = rows.find(p => p && p.id === state.id);
      if (meRow && Number.isFinite(meRow.x) && Number.isFinite(meRow.y) && Number.isFinite(meRow.r)) {
        const ex = meRow.x;
        const ey = meRow.y - meRow.r - 24;
        const now = Number.isFinite(state.now) ? state.now : 0;
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.15 * Math.sin(now / 400);
        ctx.fillStyle = COLORS.gold;
        ctx.beginPath();
        ctx.arc(ex, ey, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        drawEmblem(ctx, ex, ey, UI.own, 9, true);
      }
    }
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 200) return;
  if (UI.own < 0) return;
  const row = findClubRow(UI.own);
  if (!row) return;
  const [ci, have, need, members, done] = row;
  const club = CLUBS[ci] || CLUBS[UI.own];
  if (!club) return;
  const bx = 12;
  const by = H - 228;
  const ratio = need > 0 ? Math.max(0, Math.min(1, have / need)) : have > 0 ? 1 : 0;
  const now = Number.isFinite(state.now) ? state.now : 0;
  ctx.save();
  try {
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(bx, by, 260, 22);
    ctx.fillStyle = COLORS.paper;
    ctx.font = '11px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(`CLUB ${club.n} ${have}/${need} · ${members} members`, bx + 6, by + 11);
    ctx.fillStyle = done ? COLORS.green : COLORS.gold;
    ctx.fillRect(bx + 6, by + 24, 248 * ratio, 4);
    if (done && (UI.mask & (1 << ci)) === 0) {
      const px = bx + 266;
      const py = by + 2;
      ctx.save();
      ctx.globalAlpha = 0.55 + 0.45 * Math.sin(now / 180);
      ctx.fillStyle = COLORS.green;
      ctx.fillRect(px, py, 64, 18);
      ctx.fillStyle = COLORS.ink;
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('CLAIM · =', px + 32, py + 9);
      ctx.restore();
    }
  } finally {
    ctx.restore();
  }
}
