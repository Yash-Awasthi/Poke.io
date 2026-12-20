import { COLORS, HUD, LABEL_RANGE, PACE_PX, PIP, ROSTER_SIZE, UI, countBits, nearest, rowsOf, safeColor, syncUI, wandererAt } from './state.js';

function bodyRadius(row) {
  return Number.isFinite(row.r) ? row.r : 22;
}

function ringRadius(row) {
  return bodyRadius(row) + 10;
}

function drawOutlinedText(ctx, text, x, y) {
  ctx.lineWidth = 3;
  ctx.strokeStyle = COLORS.ink;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(text, x, y);
}

function drawRing(ctx, row) {
  const np = row.np;
  const info = wandererAt(Number(np[2]));
  const body = bodyRadius(row);
  const radius = ringRadius(row);
  ctx.strokeStyle = safeColor(info.type) || COLORS.info;
  ctx.globalAlpha = np[3] ? 0.35 : 0.85;
  ctx.lineWidth = 2;
  ctx.setLineDash(np[4] ? [4, 4] : []);
  ctx.beginPath();
  ctx.arc(row.x, row.y, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  const dotY = row.y - body - 16;
  if (np[5] === 1) {
    ctx.fillStyle = COLORS.green;
    ctx.beginPath();
    ctx.arc(row.x, dotY, 2.5, 0, Math.PI * 2);
    ctx.fill();
  } else if (np[4] === 0 && np[3] === 0) {
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(row.x, dotY, 2.5, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawNamePlate(ctx, row, dist) {
  const info = wandererAt(Number(row.np[2]));
  const radius = ringRadius(row);
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.font = '12px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawOutlinedText(ctx, `Wanderer ${info.n} · ${info.title}`, row.x, row.y - radius - 14);
  drawOutlinedText(ctx, `${Math.round(dist / PACE_PX)} paces`, row.x, row.y + radius + 14);
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !Array.isArray(state?.snap?.p)) return;
  syncUI(state);
  const rows = rowsOf(state);
  if (!rows.length) return;
  const near = nearest(state);
  for (const row of rows.slice(0, ROSTER_SIZE)) {
    if (row.d === 1) continue;
    if (!Number.isFinite(Number(row.x)) || !Number.isFinite(Number(row.y))) continue;
    try {
      ctx.save();
      try {
        drawRing(ctx, row);
        if (near && near.row === row && near.dist <= LABEL_RANGE && row.np[3] !== 1) {
          drawNamePlate(ctx, row, near.dist);
        }
      } finally {
        ctx.restore();
      }
    } catch {
      continue;
    }
  }
}

export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state?.me) return;
  syncUI(state);
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (W < 200) return;
  try {
    ctx.save();
    try {
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
      const x = HUD.x;
      const y = H - HUD.bottom;
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, HUD.w, HUD.h);
      ctx.fillStyle = COLORS.paper;
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`Wanderers bested ${countBits(UI.bested)}/12`, x + 8, y + HUD.h / 2);
      const py = y + HUD.h + HUD.gap;
      for (let i = 0; i < ROSTER_SIZE; i++) {
        const px = x + i * (PIP.w + PIP.gap);
        const bested = (UI.bested >>> i) & 1;
        const seen = (UI.seen >>> i) & 1;
        if (bested) {
          ctx.fillStyle = COLORS.green;
          ctx.fillRect(px, py, PIP.w, PIP.h);
        } else if (seen) {
          ctx.fillStyle = COLORS.muted;
          ctx.fillRect(px, py, PIP.w, PIP.h);
        } else {
          ctx.fillStyle = 'transparent';
          ctx.fillRect(px, py, PIP.w, PIP.h);
          ctx.strokeStyle = COLORS.muted;
          ctx.lineWidth = 1;
          ctx.strokeRect(px, py, PIP.w, PIP.h);
        }
      }
    } finally {
      ctx.restore();
    }
  } catch {
    return;
  }
}
