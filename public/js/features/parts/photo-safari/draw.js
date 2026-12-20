// Field Safari world/HUD drawing: viewfinder ring, shot pips, HUD strip and snap flash.
import { COLORS } from '../../../tokens.js';
import { FLASH_MS, RING_R, SHOTS, TIME, UI, isFn, isNum, myActive, ptsOf, rivalOf, rowOf, secondsLeft, shotsOf } from './state.js';

function drawPips(ctx, cx, cy, shots) {
  if (!isFn(ctx.beginPath) || !isFn(ctx.arc) || !isFn(ctx.fill)) return;
  const gap = 11;
  const start = cx - ((SHOTS - 1) * gap) / 2;
  for (let i = 0; i < SHOTS; i++) {
    const spent = i < shots;
    ctx.globalAlpha = spent ? 0.35 : 1;
    ctx.beginPath();
    ctx.arc(start + i * gap, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = spent ? COLORS.muted : COLORS.gold;
    ctx.fill();
    if (isFn(ctx.stroke)) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = COLORS.ink;
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}

function drawStyledText(ctx, text, x, y, fill, stroke, lineWidth) {
  if (isFn(ctx.strokeText) && stroke) {
    ctx.lineWidth = lineWidth || 3;
    ctx.strokeStyle = stroke;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

export function drawWorld(ctx, cam, state) {
  if (!ctx || state?.id == null || !state?.snap?.p) return;
  if (!isFn(ctx.save) || !isFn(ctx.restore)) return;
  ctx.save();
  try {
    const now = isNum(state.now) ? state.now : 0;
    const row = rowOf(state, state.id);
    const active = myActive();

    if (active) {
      const tx = UI.my[9];
      const ty = UI.my[10];
      const ringOk = isNum(tx) && isNum(ty) && isFn(ctx.beginPath) && isFn(ctx.arc) && isFn(ctx.stroke);
      if (ringOk) {
        const r = RING_R + Math.sin(now / 180) * 4;
        const tk = typeof UI.my[11] === 'string' ? UI.my[11] : '';
        const outer = tk.charAt(0) === 'w' ? COLORS.red : COLORS.info;
        if (isFn(ctx.setLineDash)) ctx.setLineDash([]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = outer;
        ctx.beginPath();
        ctx.arc(tx, ty, r + 7, 0, Math.PI * 2);
        ctx.stroke();
        if (isFn(ctx.setLineDash)) ctx.setLineDash([10, 6]);
        ctx.lineWidth = 3;
        ctx.strokeStyle = COLORS.gold;
        ctx.beginPath();
        ctx.arc(tx, ty, r, 0, Math.PI * 2);
        ctx.stroke();
        if (isFn(ctx.setLineDash)) ctx.setLineDash([]);
        if (isFn(ctx.moveTo) && isFn(ctx.lineTo)) {
          ctx.lineWidth = 2;
          ctx.strokeStyle = COLORS.paper;
          ctx.beginPath();
          ctx.moveTo(tx - 7, ty);
          ctx.lineTo(tx + 7, ty);
          ctx.moveTo(tx, ty - 7);
          ctx.lineTo(tx, ty + 7);
          ctx.stroke();
        }
      }

      if (row) {
        const rx = isNum(row.x) ? row.x : 0;
        const ry = isNum(row.y) ? row.y : 0;
        const rr = isNum(row.r) ? row.r : 12;
        drawPips(ctx, rx, ry - rr - 14, shotsOf());
        if (isFn(ctx.fillText)) {
          ctx.font = 'bold 12px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'alphabetic';
          drawStyledText(ctx, `SHOTS ${shotsOf()}/${SHOTS}`, rx, ry - rr - 26, COLORS.paper, COLORS.ink, 3);
        }
      }
    }

    const age = now - UI.flashAt;
    if (row && UI.last && age >= 0 && age < FLASH_MS && isFn(ctx.fillText)) {
      const rx = isNum(row.x) ? row.x : 0;
      const ry = isNum(row.y) ? row.y : 0;
      const rr = isNum(row.r) ? row.r : 12;
      const alpha = Math.max(0, Math.min(1, 1 - age / FLASH_MS));
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      drawStyledText(ctx, `${UI.last} +${UI.lastPts}`, rx, ry - rr - 46, COLORS.gold, COLORS.ink, 3);
      ctx.globalAlpha = 1;
    }
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx || state?.id == null || !state?.me) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (!(W >= 240)) return;
  if (!isFn(ctx.save) || !isFn(ctx.restore)) return;
  ctx.save();
  try {
    if (myActive()) {
      const w = Math.min(360, W - 24);
      const x = Math.round((W - w) / 2);
      const y = 10;
      const bar = 24;
      const lim = isNum(UI.my[2]) && UI.my[2] > 0 ? UI.my[2] : TIME;
      const t = isNum(UI.my[1]) ? UI.my[1] : 0;
      const txt = `SAFARI ${shotsOf()}/${SHOTS} · ${ptsOf()}-${rivalOf()} · ${secondsLeft()}s`;
      const frac = Math.max(0, Math.min(1, (lim - t) / lim));

      if (isFn(ctx.fillRect)) {
        ctx.fillStyle = COLORS.scrim;
        ctx.fillRect(x, y, w, bar);
        ctx.fillStyle = COLORS.green;
        ctx.fillRect(x + 2, y + bar - 5, Math.max(0, (w - 4) * frac), 3);
      }
      if (isFn(ctx.strokeRect)) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = COLORS.gold;
        ctx.strokeRect(x + 1, y + 1, w - 2, bar - 2);
      }
      if (isFn(ctx.fillText)) {
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = COLORS.paper;
        ctx.fillText(txt, x + w / 2, y + (bar - 3) / 2 + 0.5);
      }
    } else if (isNum(state.me.actCd) && state.me.actCd > 0) {
      const txt = `Safari cooldown ${Math.ceil(state.me.actCd)}s`;
      if (isFn(ctx.fillText)) {
        ctx.font = '11px sans-serif';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        const tw = isFn(ctx.measureText) ? ctx.measureText(txt).width || 0 : txt.length * 7;
        const right = W - 12;
        if (isFn(ctx.fillRect)) {
          ctx.fillStyle = COLORS.scrim;
          ctx.fillRect(right - tw - 12, 10, tw + 20, 20);
        }
        if (isFn(ctx.strokeRect)) {
          ctx.lineWidth = 1;
          ctx.strokeStyle = COLORS.muted;
          ctx.strokeRect(right - tw - 11, 11, tw + 18, 18);
        }
        ctx.fillStyle = COLORS.paper;
        ctx.fillText(txt, right - 2, 20.5);
      }
    }
  } finally {
    ctx.restore();
  }
}
