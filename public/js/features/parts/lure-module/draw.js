// Lure module draw: world ring, motes, coil, spawn flash and HUD burn bar.
import { COLORS } from '../../../tokens.js';
import { BURN_SECONDS, COIL_HEIGHT, HUD_BAR_W, HUD_H, HUD_W, KIND_NAMES, RING_FLASH_MS, RING_RADIUS, TAU, UI, clamp, kindColor, nowOf, num, ownRowInSnap, pips, rowCharges } from './state.js';

function drawRing(ctx, x, y, col, phase, tLeft) {
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  let alpha = 0.25 + 0.15 * Math.sin(phase * 2);
  if (tLeft <= 10) alpha *= Math.sin(phase * 10) > 0 ? 1 : 0.3;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(x, y, RING_RADIUS, 0, TAU);
  ctx.stroke();
}

function drawMotes(ctx, x, y, col, phase) {
  ctx.fillStyle = col;
  for (let i = 0; i < 7; i++) {
    const angle = i * (TAU / 7) + phase * 0.4;
    const radius = 60 + (40 * ((i * 37) % 5)) / 4;
    const mx = x + Math.cos(angle) * radius;
    const my = y + Math.sin(angle) * radius;
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(phase * 3 + i);
    ctx.beginPath();
    ctx.arc(mx, my, 3, 0, TAU);
    ctx.fill();
  }
}

function drawCoil(ctx, x, y, col, phase) {
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.75 + 0.2 * Math.sin(phase * 4);
  const top = y - COIL_HEIGHT;
  for (let i = 0; i < 3; i++) {
    const cy = top + i * 5;
    ctx.beginPath();
    ctx.arc(x, cy, 9, Math.PI * 0.12, Math.PI * 0.88);
    ctx.stroke();
  }
}

function drawSpawnFlash(ctx, x, y, col, stateNow) {
  const age = stateNow - UI.spawnFlashAt;
  if (age < 0 || age >= RING_FLASH_MS) return;
  const frac = age / RING_FLASH_MS;
  const radius = 24 + 16 * frac;
  ctx.strokeStyle = col;
  ctx.lineWidth = 2;
  ctx.globalAlpha = clamp(1 - frac * 0.6, 0.2, 1);
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.stroke();
}

function drawHudText(ctx, text, x, y, stateNow) {
  ctx.fillStyle = COLORS.paper;
  ctx.fillText(text, x, y);
  const age = stateNow - UI.spawnFlashAt;
  if (age < 0 || age >= RING_FLASH_MS) return;
  const w = typeof ctx.measureText === 'function' ? ctx.measureText(text).width : 0;
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(' · drawn!', x + w, y);
}

export function drawWorld(ctx, cam, state) {
  if (!ctx) return;
  if (state?.id == null || !state?.snap?.p) return;
  const meRow = ownRowInSnap(state);
  if (!meRow || meRow.d === 1) return;
  if (!UI.row || num(UI.row[1], -1) < 0) return;
  const k = num(UI.row[1], 0);
  const tLeft = num(UI.row[2], 0);
  const col = kindColor(k);
  const stateNow = nowOf(state);
  const phase = (((stateNow % 100000) + 100000) % 100000) / 1000;
  const x = num(meRow.x, NaN);
  const y = num(meRow.y, NaN);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;

  ctx.save();
  try {
    drawRing(ctx, x, y, col, phase, tLeft);
    drawMotes(ctx, x, y, col, phase);
    drawCoil(ctx, x, y, col, phase);
    drawSpawnFlash(ctx, x, y, col, stateNow);
  } finally {
    ctx.restore();
  }
}

export function drawHud(ctx, state) {
  if (!ctx) return;
  if (state?.id == null || !state?.me) return;
  if (!UI.row) return;
  const W = state.W || ctx.canvas?.width || 0;
  const H = state.H || ctx.canvas?.height || 0;
  if (!(W >= 200)) return;

  const k = num(UI.row[1], -1);
  const tLeft = Math.max(0, num(UI.row[2], 0));
  const charges = rowCharges(UI.row);
  const stateNow = nowOf(state);
  const x = 12;
  const y = H - 256;
  const selected = ((UI.selected % 4) + 4) % 4;

  ctx.save();
  try {
    ctx.globalAlpha = 1;
    ctx.fillStyle = COLORS.scrim;
    ctx.fillRect(x, y, HUD_W, HUD_H);
    ctx.font = '12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    if (k >= 0) {
      const secs = String(Math.max(0, Math.floor(tLeft))).padStart(2, '0');
      const text = `LURE ${KIND_NAMES[k & 3]} 0:${secs} · ${pips(charges)}`;
      drawHudText(ctx, text, x + 6, y + 11, stateNow);
      const frac = clamp((BURN_SECONDS - tLeft) / BURN_SECONDS, 0, 1);
      ctx.globalAlpha = 1;
      ctx.fillStyle = kindColor(k);
      ctx.fillRect(x + 6, y + 17, HUD_BAR_W * frac, 3);
    } else {
      ctx.globalAlpha = 1;
      ctx.fillStyle = kindColor(selected);
      ctx.fillRect(x + 6, y + 7, 8, 8);
      const text = `LURES ${pips(charges)} · \\ light ${KIND_NAMES[selected]}`;
      drawHudText(ctx, text, x + 18, y + 11, stateNow);
    }
  } finally {
    ctx.restore();
  }
}
