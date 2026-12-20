// World and HUD drawing for the trait field client feature.
import { COLORS } from '../../../tokens.js';
import {
  BAR_H,
  BAR_OFFSET_X,
  BAR_OFFSET_Y,
  BAR_RADIUS,
  BAR_W,
  DASH_OFF,
  DASH_ON,
  DEG,
  GAP_DEG,
  HALO_OFFSET,
  HUD_BOTTOM,
  HUD_H,
  HUD_PAD,
  HUD_RADIUS,
  HUD_W,
  HUD_X,
  KINDRED_CAP,
  KINDRED_GAP,
  KINDRED_RANGE,
  MAX_SPARK,
  RING_OFFSET,
  SEGMENTS,
  SEGMENT_SPARK,
  SEG_DEG,
  START_DEG,
  TAU,
  activeTrait,
  finite,
  masteredFor,
  sparkFor,
  traitInfo,
} from './state.js';

/** Trace a rounded rectangle path on the given 2D context. */
function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(finite(r, 0), w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

/** Draw the three 100-degree spark segments around a player, 20-degree gaps between them. */
function drawSparkRing(ctx, x, y, radius, spark) {
  for (let i = 0; i < SEGMENTS; i++) {
    const start = (START_DEG + i * (SEG_DEG + GAP_DEG) + GAP_DEG / 2) * DEG;
    const end = start + SEG_DEG * DEG;
    const lit = spark >= (i + 1) * SEGMENT_SPARK;
    ctx.beginPath();
    if (lit) {
      ctx.moveTo(x, y);
      ctx.arc(x, y, radius, start, end);
      ctx.closePath();
      ctx.fillStyle = COLORS.gold;
      ctx.fill();
    } else {
      ctx.arc(x, y, radius, start, end);
      ctx.strokeStyle = COLORS.muted;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }
}

/** Draw a thin dashed info ring around matching-trait wilds within 260 px of the local player. */
function drawKindred(ctx, rows, meRow, active) {
  if (!active) return;
  let drawn = 0;
  const mx = finite(meRow.x);
  const my = finite(meRow.y);
  ctx.setLineDash([DASH_ON, DASH_OFF]);
  ctx.lineWidth = 2;
  ctx.strokeStyle = COLORS.info;
  for (let i = 0; i < rows.length && drawn < KINDRED_CAP; i++) {
    const r = rows[i];
    if (!r || r === meRow) continue;
    if (r.w !== 1 || r.b === 1 || r.d === 1) continue;
    if (r.tr !== active) continue;
    const rx = finite(r.x);
    const ry = finite(r.y);
    if (Math.hypot(rx - mx, ry - my) > KINDRED_RANGE) continue;
    const rad = Math.max(4, finite(r.r, 10)) + KINDRED_GAP;
    ctx.beginPath();
    ctx.arc(rx, ry, rad, 0, TAU);
    ctx.stroke();
    drawn++;
  }
  ctx.setLineDash([]);
}

/** World hook: spark ring, mastery halo and kindred wild rings around the local player. */
export function drawWorld(ctx, cam, state) {
  if (!ctx) return;
  if (state?.id == null || !Array.isArray(state?.snap?.p)) return;
  const rows = state.snap.p;
  let meRow = null;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r && r.id === state.id) {
      meRow = r;
      break;
    }
  }
  if (!meRow || meRow.d === 1) return;
  const x = finite(meRow.x);
  const y = finite(meRow.y);
  const bodyR = Math.max(2, finite(meRow.r, 10));
  const active = activeTrait(state);
  const spark = sparkFor(state);
  const mastered = masteredFor(state);
  ctx.save();
  try {
    ctx.lineWidth = 3;
    ctx.globalAlpha = 0.9;
    drawSparkRing(ctx, x, y, bodyR + RING_OFFSET, spark);
    if (mastered) {
      ctx.beginPath();
      ctx.arc(x, y, bodyR + HALO_OFFSET, 0, TAU);
      ctx.strokeStyle = COLORS.gold;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    drawKindred(ctx, rows, meRow, active);
  } finally {
    ctx.restore();
  }
}

/** HUD hook: bottom-left trait badge, gold progress bar and mastered star. */
export function drawHud(ctx, state) {
  if (!ctx) return;
  if (state?.id == null || !state?.me) return;
  const W = finite(state.W, 0) || finite(ctx.canvas?.width, 0);
  const H = finite(state.H, 0) || finite(ctx.canvas?.height, 0);
  if (W < 200 || H <= 0) return;
  const spark = sparkFor(state);
  const mastered = masteredFor(state);
  const info = traitInfo(activeTrait(state));
  const x = HUD_X;
  const y = H - HUD_BOTTOM;
  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    roundRect(ctx, x, y, HUD_W, HUD_H, HUD_RADIUS);
    ctx.fill();
    ctx.font = '12px sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = COLORS.paper;
    ctx.fillText(`TRAIT ${info.n} ${spark}/${MAX_SPARK}`, x + HUD_PAD, y + HUD_H / 2);
    if (mastered) {
      ctx.fillStyle = COLORS.gold;
      ctx.textAlign = 'right';
      ctx.fillText('★', x + HUD_W - HUD_PAD, y + HUD_H / 2);
      ctx.textAlign = 'left';
    }
    const barX = x + BAR_OFFSET_X;
    const barY = y + HUD_H + BAR_OFFSET_Y;
    ctx.fillStyle = COLORS.scrim;
    roundRect(ctx, barX, barY, BAR_W, BAR_H, BAR_RADIUS);
    ctx.fill();
    const fillW = BAR_W * (spark / MAX_SPARK);
    if (fillW > 0) {
      ctx.fillStyle = COLORS.gold;
      roundRect(ctx, barX, barY, fillW, BAR_H, Math.min(BAR_RADIUS, fillW / 2));
      ctx.fill();
    }
  } finally {
    ctx.restore();
  }
}
