import { COLORS } from '../../../tokens.js';
import { UI, CARD_W, CARD_H, SWEEP_MS, CD_MAX, CARD_X_PAD, CARD_Y, SWEEP_GROW, KEY_LABEL, BLIP_CAP, finite, nowOf, clamp } from './model.js';

// Draw a small gold chevron pointing along the bearing, when transforms exist.
export function drawChevron(ctx, cx, cy, deg) {
  if (typeof ctx.translate !== 'function' || typeof ctx.rotate !== 'function') return;
  if (typeof ctx.beginPath !== 'function' || typeof ctx.moveTo !== 'function') return;
  if (typeof ctx.lineTo !== 'function' || typeof ctx.fill !== 'function') return;
  ctx.save();
  try {
    ctx.translate(cx, cy);
    ctx.rotate((deg * Math.PI) / 180);
    ctx.fillStyle = COLORS.gold;
    ctx.beginPath();
    ctx.moveTo(4, 0);
    ctx.lineTo(-3, -3);
    ctx.lineTo(-3, 3);
    if (typeof ctx.closePath === 'function') ctx.closePath();
    ctx.fill();
  } finally {
    ctx.restore();
  }
}

// Draw the sweeping label and cooldown bar along the card width.
export function drawCooldownBar(ctx, x, y, cd) {
  const bw = CARD_W - 16;
  const frac = clamp(1 - cd / CD_MAX, 0, 1);
  ctx.font = '9px sans-serif';
  ctx.fillStyle = COLORS.amber;
  ctx.fillText(`Sweeping… ${cd}s`, x + 8, y + 18);
  ctx.fillStyle = COLORS.trim;
  ctx.fillRect(x + 8, y + 28, bw, 3);
  ctx.fillStyle = COLORS.info;
  ctx.fillRect(x + 8, y + 28, bw * frac, 3);
}

// Draw the blip lines or the quiet placeholder inside the sweeping card.
export function drawBlips(ctx, x, y, row) {
  ctx.font = '10px sans-serif';
  ctx.textAlign = 'left';
  if (row.blips.length === 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.fillText('No contacts', x + 8, y + 34);
    return;
  }
  for (let i = 0; i < row.blips.length && i < BLIP_CAP; i++) {
    const blip = row.blips[i];
    const ty = y + 34 + i * 10;
    ctx.fillStyle = COLORS.paper;
    drawChevron(ctx, x + 13, ty + 5, blip[2]);
    ctx.font = '10px sans-serif';
    ctx.fillStyle = COLORS.paper;
    ctx.textAlign = 'left';
    ctx.fillText(`${i + 1}. ${blip[0]} ${blip[1]}px ${blip[2]}°`, x + 20, ty);
  }
}

/**
 * Draw the ready prompt (or down marker) centered on the lower card body.
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {number} x card x
 * @param {number} y card y
 * @param {boolean} dead whether the local player is dead
 */
export function drawReadyLine(ctx, x, y, dead) {
  ctx.font = 'bold 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (dead) {
    ctx.fillStyle = COLORS.red;
    ctx.fillText('DOWN', x + CARD_W / 2, y + 38);
  } else {
    ctx.fillStyle = COLORS.gold;
    ctx.fillText(`PING [${KEY_LABEL}]`, x + CARD_W / 2, y + 38);
  }
}

/**
 * Draw the expanding sweep ring around the card while a ping is fresh.
 * @param {CanvasRenderingContext2D} ctx canvas context
 * @param {number} x card x
 * @param {number} y card y
 * @param {number} now current time in ms
 */
export function drawSweepRing(ctx, x, y, now) {
  const age = (now - UI.pingAt) / SWEEP_MS;
  if (!(age >= 0 && age < 1)) return;
  if (typeof ctx.strokeRect !== 'function') return;
  const grow = 2 + age * SWEEP_GROW;
  const prevAlpha = typeof ctx.globalAlpha === 'number' ? ctx.globalAlpha : 1;
  ctx.globalAlpha = prevAlpha * (1 - age);
  ctx.strokeStyle = COLORS.info;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x - grow, y - grow, CARD_W + grow * 2, CARD_H + grow * 2);
  ctx.globalAlpha = prevAlpha;
}

/**
 * Render the right-edge sonar card.
 * @param {CanvasRenderingContext2D | null | undefined} ctx canvas context
 * @param {object} state client state
 */
export function drawHud(ctx, state) {
  try {
    if (!state || state.id == null || !state.me || !UI.row) return;
    if (!ctx || typeof ctx.fillRect !== 'function' || typeof ctx.fillText !== 'function') return;
    const W = finite(state.W) || finite(ctx.canvas && ctx.canvas.width);
    if (W < 260) return;
    const row = UI.row;
    const x = W - CARD_W - CARD_X_PAD;
    const y = CARD_Y;
    const now = nowOf(state);
    ctx.save();
    try {
      ctx.fillStyle = COLORS.scrim;
      ctx.fillRect(x, y, CARD_W, CARD_H);
      if (typeof ctx.strokeRect === 'function') {
        ctx.strokeStyle = COLORS.trim;
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 0.5, y + 0.5, CARD_W - 1, CARD_H - 1);
      }
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.font = 'bold 10px sans-serif';
      ctx.fillStyle = COLORS.info;
      ctx.fillText('RADAR SONAR', x + 8, y + 5);
      ctx.font = '9px sans-serif';
      ctx.fillStyle = COLORS.muted;
      ctx.textAlign = 'right';
      ctx.fillText(`Pings ${row.pings}`, x + CARD_W - 8, y + 6);
      ctx.textAlign = 'left';
      if (row.cd > 0) {
        drawCooldownBar(ctx, x, y, row.cd);
        drawBlips(ctx, x, y, row);
      } else {
        drawReadyLine(ctx, x, y, !!state.me.dead);
      }
      drawSweepRing(ctx, x, y, now);
    } finally {
      ctx.restore();
    }
  } catch {
    // HUD drawing must never break the frame.
  }
}
