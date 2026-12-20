// Biome native HUD strip drawing: panel, biome label, type chips and dial.
// Pure canvas helpers; no parent import and no state mutation.

import {
  BIOME_NAMES,
  TYPE_COLORS,
  TYPE_FALLBACK,
  STRIP_W,
  STRIP_H,
  STRIP_GAP,
  CHIP_W,
  CHIP_H,
  CHIP_GAP,
  DIAL_R,
  COOLDOWN,
  READY_COLOR,
  COOL_COLOR,
  TRACK_COLOR,
  PANEL_COLOR,
  TEXT_COLOR,
  CHIP_TEXT,
  FONT,
  clamp01,
} from './state.js';

function screenSize(ctx, state) {
  if (Number.isFinite(state?.W) && Number.isFinite(state?.H)) return [state.W, state.H];
  const canvas = ctx?.canvas;
  const cw = Number(canvas?.width) || 0;
  const ch = Number(canvas?.height) || 0;
  let sx = 1;
  let sy = 1;
  if (typeof ctx?.getTransform === 'function') {
    try {
      const m = ctx.getTransform();
      if (m && Number.isFinite(m.a) && m.a > 0) sx = m.a;
      if (m && Number.isFinite(m.d) && m.d > 0) sy = m.d;
    } catch {
      /* keep 1:1 */
    }
  }
  return [cw / sx, ch / sy];
}

function roundedPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, rr);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function biomeName(state, v) {
  if (Number.isInteger(v?.b) && BIOME_NAMES[v.b]) return BIOME_NAMES[v.b];
  const meBiome = state?.me?.biome;
  if (typeof meBiome === 'number' && BIOME_NAMES[meBiome]) return BIOME_NAMES[meBiome];
  if (typeof meBiome === 'string' && meBiome) return meBiome;
  return 'Wilds';
}

function typeColor(type) {
  return TYPE_COLORS[type] || TYPE_FALLBACK;
}

export function drawStrip(ctx, state, v) {
  const [W, H] = screenSize(ctx, state);
  if (!(W > 0) || !(H > 0)) return;
  const x = Math.max(0, W - STRIP_W - 10);
  const y = Math.max(0, H - STRIP_GAP - STRIP_H);

  ctx.save();

  roundedPath(ctx, x, y, STRIP_W, STRIP_H, 8);
  ctx.fillStyle = PANEL_COLOR;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.stroke();

  const dialCx = x + STRIP_W - DIAL_R - 6;
  const dialCy = y + STRIP_H / 2;
  const textW = dialCx - DIAL_R - (x + 8) - 4;

  // Line 1: biome name + sighting counter.
  const name = biomeName(state, v);
  const sightings = Number.isFinite(v?.n) ? Math.max(0, Math.round(v.n)) : 0;
  const label = name + ' \u00b7 Sightings ' + sightings;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 8, y + 4, Math.max(0, textW), 16);
  ctx.clip();
  ctx.font = 'bold 12px ' + FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = TEXT_COLOR;
  ctx.fillText(label, x + 8, y + 12);
  ctx.restore();

  // Line 2: native type chips.
  const types = Array.isArray(v?.t) ? v.t.slice(0, 3) : [];
  const chipY = y + 25;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 10px ' + FONT;
  for (let i = 0; i < types.length; i++) {
    const type = String(types[i] || '');
    if (!type) continue;
    const chipX = x + 8 + i * (CHIP_W + CHIP_GAP);
    if (chipX + CHIP_W > dialCx - DIAL_R - 2) break;
    roundedPath(ctx, chipX, chipY, CHIP_W, CHIP_H, 3);
    ctx.fillStyle = typeColor(type);
    ctx.fill();
    ctx.fillStyle = CHIP_TEXT;
    ctx.fillText(type, chipX + CHIP_W / 2, chipY + CHIP_H / 2 + 0.5);
  }

  // Right side: cooldown dial.
  const c = Number.isFinite(v?.c) ? v.c : 0;
  ctx.lineWidth = 3;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(dialCx, dialCy, DIAL_R, 0, Math.PI * 2);
  ctx.strokeStyle = TRACK_COLOR;
  ctx.stroke();

  if (c > 0) {
    const frac = clamp01(c / COOLDOWN);
    if (frac > 0) {
      ctx.beginPath();
      ctx.arc(dialCx, dialCy, DIAL_R, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      ctx.strokeStyle = COOL_COLOR;
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.arc(dialCx, dialCy, DIAL_R, 0, Math.PI * 2);
    ctx.strokeStyle = READY_COLOR;
    ctx.stroke();
    ctx.font = 'bold 9px ' + FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = TEXT_COLOR;
    ctx.fillText('F2', dialCx, dialCy + 0.5);
  }

  ctx.restore();
}
