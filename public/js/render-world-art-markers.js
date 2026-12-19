// Render world-art part 2 (old render.js 2175-2490): relic ground/map/minimap markers, hidden-site marker,
// partner-assist ring and sparks, race gate rings. Pure named exports, no import-time side effects.
import { OUTLINE, rgba as rgbaCss } from './tokens.js';
import { FX_TOKENS } from './fx-theme.js';
import { ring as fxRing } from './art/fx.js';
import { TWO_PI, SITE_FADE_ALPHA, SITE_RING_DASH } from './render-world-art.js';

export function drawRelicMarker(g, x, y, r, { z = 1, now = 0, animate = false, seen = false } = {}) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r <= 0) return;
  const zz = Number.isFinite(z) && z > 0 ? z : 1;
  const ink = FX_TOKENS.ink;
  const gold = FX_TOKENS.level;
  const d = Math.max(10, Math.min(26, r * 0.34));
  g.save();
  g.globalAlpha = seen ? 0.5 : 0.95;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;
  g.fillStyle = rgbaCss(gold, seen ? 0.06 : 0.14);
  g.beginPath();
  g.arc(x, y, r, 0, TWO_PI);
  g.fill();
  if (seen) {
    fxRing(g, x, y, r, { ink, color: FX_TOKENS.heal, inkPx: 5, colorPx: 2, z: zz, alpha: 0.62 });
  } else {
    fxRing(g, x, y, r, { ink, color: gold, inkPx: 5, colorPx: 2, z: zz, alpha: 0.82, dash: [8, 8], dashOffset: 0 });
    if (animate) {
      const pulse = 0.5 + 0.5 * Math.sin((Number.isFinite(now) ? now : 0) * 2 + ((((x + y) % 7) + 7) % 7) * 0.3);
      fxRing(g, x, y, r * (0.92 + 0.1 * pulse), { ink, color: FX_TOKENS.paper, inkPx: 3, colorPx: 1.5, z: zz, alpha: 0.25 + 0.3 * pulse });
    }
  }
  g.beginPath();
  g.moveTo(x, y - d);
  g.lineTo(x + d, y);
  g.lineTo(x, y + d);
  g.lineTo(x - d, y);
  g.closePath();
  g.fillStyle = seen ? FX_TOKENS.heal : gold;
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 3 / zz;
  g.stroke();
  g.strokeStyle = rgbaCss(FX_TOKENS.paper, 0.85);
  g.lineWidth = 1.5 / zz;
  g.beginPath();
  g.moveTo(x - d * 0.45, y - d * 0.1);
  g.lineTo(x - d * 0.05, y - d * 0.5);
  g.stroke();
  if (seen) {
    const bx = x + d * 0.78;
    const by = y + d * 0.78;
    const br = Math.max(6, d * 0.5);
    g.beginPath();
    g.arc(bx, by, br, 0, TWO_PI);
    g.fillStyle = FX_TOKENS.heal;
    g.fill();
    g.strokeStyle = ink;
    g.lineWidth = 2.5 / zz;
    g.stroke();
    g.lineWidth = 2 / zz;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(bx - br * 0.46, by + br * 0.04);
    g.lineTo(bx - br * 0.1, by + br * 0.4);
    g.lineTo(bx + br * 0.5, by - br * 0.36);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.setLineDash([]);
  g.lineDashOffset = 0;
  g.restore();
}

// BR-STORY-S2: world-map relic diamond (gold hidden, heal green with ink check once found).
export function drawRelicMapMarker(g, x, y, seen, size = 4) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const d = Number.isFinite(size) && size > 0 ? size : 4;
  g.save();
  g.beginPath();
  g.moveTo(x, y - d);
  g.lineTo(x + d, y);
  g.lineTo(x, y + d);
  g.lineTo(x - d, y);
  g.closePath();
  g.fillStyle = seen ? FX_TOKENS.heal : FX_TOKENS.level;
  g.fill();
  g.strokeStyle = OUTLINE.color;
  g.lineWidth = 1.5;
  g.stroke();
  if (seen) {
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 1.5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x - d * 0.45, y + d * 0.05);
    g.lineTo(x - d * 0.1, y + d * 0.4);
    g.lineTo(x + d * 0.5, y - d * 0.35);
    g.stroke();
  }
  g.restore();
}

// BR-STORY-S2: local-minimap relic pip (gold diamond hidden, heal diamond once found).
export function drawRelicMiniMarker(g, x, y, seen) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const d = 3;
  g.save();
  g.beginPath();
  g.moveTo(x, y - d);
  g.lineTo(x + d, y);
  g.lineTo(x, y + d);
  g.lineTo(x - d, y);
  g.closePath();
  g.fillStyle = seen ? FX_TOKENS.heal : FX_TOKENS.level;
  g.fill();
  g.strokeStyle = FX_TOKENS.ink;
  g.lineWidth = 1;
  g.stroke();
  g.restore();
}

// BR-EXPLORE: world-space site marker: ground ring, token-fill disc with ink keyline and paper highlight, per-type glyph, check badge when discovered.
// animate is !opts.motion (true only when motion is allowed); when false the marker never reads `now`, so geometry and alpha stay static.
export function drawSiteMarker(g, x, y, r, st, { z = 1, now = 0, animate = false, seen = false, seed = 0 } = {}) {
  if (!g || !st || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r <= 0) return;
  const zz = Number.isFinite(z) && z > 0 ? z : 1;
  const t = animate && Number.isFinite(now) ? now : 0;
  const phase = ((((Number.isFinite(seed) ? seed : 0) % 31) + 31) % 31) * 0.2;
  const ink = FX_TOKENS.ink;
  const tr = Math.max(8, Math.min(64, r * 0.38));
  const gs = tr * 0.6;
  g.save();
  g.globalAlpha = seen ? SITE_FADE_ALPHA : 1;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;

  // Faint token-tinted ground wash inside the ring (alpha carried by rgbaCss, never a raw colour).
  g.fillStyle = rgbaCss(st.fill, seen ? 0.1 : 0.18);
  g.beginPath();
  g.arc(x, y, r, 0, TWO_PI);
  g.fill();

  if (seen) {
    fxRing(g, x, y, r, { ink, color: st.fill, inkPx: 6, colorPx: 3, z: zz, alpha: 0.86 });
  } else {
    // Undiscovered sites carry a dashed ground ring plus, only when animation is allowed, a gentle pulse ring.
    fxRing(g, x, y, r, { ink, color: st.fill, inkPx: 6, colorPx: 3, z: zz, alpha: 0.86, dash: SITE_RING_DASH, dashOffset: 0 });
    if (animate) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + phase);
      fxRing(g, x, y, r * (1.05 + 0.14 * pulse), { ink, color: FX_TOKENS.level, inkPx: 4, colorPx: 2, z: zz, alpha: 0.4 + 0.35 * pulse });
    }
  }

  // Centre token disc: type fill, ink keyline, paper highlight arc (top-left light).
  g.beginPath();
  g.arc(x, y, tr, 0, TWO_PI);
  g.fillStyle = st.fill;
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 4 / zz;
  g.stroke();
  g.strokeStyle = rgbaCss(FX_TOKENS.paper, 0.85);
  g.lineWidth = 2 / zz;
  g.beginPath();
  g.arc(x, y, tr * 0.72, Math.PI * 1.08, Math.PI * 1.42);
  g.stroke();

  // Per-type vector glyph in ink (shape cue, not colour-only).
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.lineWidth = 2.5 / zz;
  if (st.glyph === 'arch') {
    // Cave: stone arch with a paper doorway.
    g.beginPath();
    g.moveTo(x - gs * 0.85, y + gs * 0.7);
    g.quadraticCurveTo(x - gs * 0.85, y - gs * 0.4, x, y - gs * 0.9);
    g.quadraticCurveTo(x + gs * 0.85, y - gs * 0.4, x + gs * 0.85, y + gs * 0.7);
    g.closePath();
    g.fill();
    g.fillStyle = FX_TOKENS.paper;
    g.beginPath();
    g.moveTo(x - gs * 0.42, y + gs * 0.7);
    g.quadraticCurveTo(x - gs * 0.42, y - gs * 0.08, x, y - gs * 0.45);
    g.quadraticCurveTo(x + gs * 0.42, y - gs * 0.08, x + gs * 0.42, y + gs * 0.7);
    g.closePath();
    g.fill();
    g.fillStyle = ink;
  } else if (st.glyph === 'pillar') {
    // Ruin: broken columns on a base slab.
    g.fillRect(x - gs * 0.9, y + gs * 0.68, gs * 1.8, gs * 0.22);
    g.fillRect(x - gs * 0.82, y - gs * 0.12, gs * 0.38, gs * 0.8);
    g.beginPath();
    g.moveTo(x - gs * 0.26, y + gs * 0.68);
    g.lineTo(x - gs * 0.26, y - gs * 0.45);
    g.lineTo(x + gs * 0.02, y - gs * 0.92);
    g.lineTo(x + gs * 0.24, y + gs * 0.68);
    g.closePath();
    g.fill();
    g.fillRect(x + gs * 0.4, y + gs * 0.22, gs * 0.38, gs * 0.46);
  } else if (st.glyph === 'wave') {
    // Underwater: three wave lines.
    g.lineCap = 'round';
    for (let k = -1; k <= 1; k++) {
      const yy = y + k * gs * 0.42;
      g.beginPath();
      g.moveTo(x - gs * 0.82, yy);
      g.quadraticCurveTo(x - gs * 0.41, yy - gs * 0.36, x, yy);
      g.quadraticCurveTo(x + gs * 0.41, yy + gs * 0.36, x + gs * 0.82, yy);
      g.stroke();
    }
  } else if (st.glyph === 'palm') {
    // Island: mound with a palm trunk and fronds.
    g.beginPath();
    g.moveTo(x - gs * 0.9, y + gs * 0.72);
    g.quadraticCurveTo(x, y + gs * 0.2, x + gs * 0.9, y + gs * 0.72);
    g.closePath();
    g.fill();
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y + gs * 0.5);
    g.quadraticCurveTo(x - gs * 0.18, y - gs * 0.08, x + gs * 0.06, y - gs * 0.48);
    g.stroke();
    g.beginPath();
    g.moveTo(x + gs * 0.06, y - gs * 0.48);
    g.quadraticCurveTo(x - gs * 0.6, y - gs * 0.95, x - gs * 0.85, y - gs * 0.38);
    g.moveTo(x + gs * 0.06, y - gs * 0.48);
    g.quadraticCurveTo(x + gs * 0.62, y - gs * 0.95, x + gs * 0.88, y - gs * 0.34);
    g.moveTo(x + gs * 0.06, y - gs * 0.48);
    g.quadraticCurveTo(x + gs * 0.12, y - gs * 1.02, x + gs * 0.46, y - gs * 0.98);
    g.stroke();
  }

  // Discovered: check badge in heal green with an ink check (shape cue independent of colour).
  if (seen) {
    const bx = x + tr * 0.78;
    const by = y + tr * 0.78;
    const br = Math.max(7, tr * 0.46);
    g.beginPath();
    g.arc(bx, by, br, 0, TWO_PI);
    g.fillStyle = FX_TOKENS.heal;
    g.fill();
    g.strokeStyle = ink;
    g.lineWidth = 3 / zz;
    g.stroke();
    g.lineWidth = 2.5 / zz;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(bx - br * 0.46, by + br * 0.04);
    g.lineTo(bx - br * 0.1, by + br * 0.4);
    g.lineTo(bx + br * 0.5, by - br * 0.36);
    g.stroke();
  }

  g.globalAlpha = 1;
  g.setLineDash([]);
  g.lineDashOffset = 0;
  g.restore();
}

export const ASSIST_DASH = Object.freeze([5, 4]);

// Thin keyed ring around a partner-assisted projectile; static under reduced motion.
export function drawAssistMark(g, b, now, z, motion) {
  if (!g || !b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return;
  const zz = Number.isFinite(z) && z > 0 ? z : 1;
  const r = Number.isFinite(b.r) && b.r > 0 ? b.r : 8;
  const t = Number.isFinite(now) ? now : 0;
  const id = Number.isFinite(b.id) ? b.id : 0;
  const wave = motion ? 0 : Math.sin(t * 6 + id);
  g.save();
  g.beginPath();
  g.arc(b.x, b.y, r * 1.95 + wave * 1.5, 0, TWO_PI);
  g.setLineDash(ASSIST_DASH);
  g.lineDashOffset = motion ? 0 : -t * 18;
  g.lineCap = 'round';
  g.strokeStyle = FX_TOKENS.ink;
  g.lineWidth = 4.5 / zz;
  g.stroke();
  g.strokeStyle = FX_TOKENS.level;
  g.lineWidth = 2 / zz;
  g.stroke();
  g.restore();
}

export function emitSparks(renderer, b) {
  renderer.emit(b.x, b.y, 1, [FX_TOKENS.super, FX_TOKENS.ballRed], { spd: 30, up: 40, life: 0.3, size: 3 });
}

// BR-ACTIVITIES: Town Circuit gate ring under the runner (active gate pulses slightly, passed gates dim).
// BR-ACTIVITIES-S2: Grand Circuit gates add a wider concentric ring so multi-town checkpoints read differently.
export function drawRaceGate(g, x, y, active, done, now, z = 1, circuit = false) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const s = z || 1;
  g.save();
  g.translate(x, y);
  const rad = (active ? 26 + Math.sin(now * 0.006) * 3 : 18) / s;
  g.lineWidth = (active ? 4 : 3) / s;
  g.strokeStyle = done ? FX_TOKENS.ink : active ? FX_TOKENS.level : FX_TOKENS.paper;
  g.globalAlpha = done ? 0.35 : 0.9;
  g.beginPath();
  g.ellipse(0, 0, rad, rad * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  if (circuit) {
    g.globalAlpha = done ? 0.25 : 0.55;
    g.strokeStyle = active ? FX_TOKENS.magic : FX_TOKENS.ink;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.ellipse(0, 0, rad * 1.7, rad * 0.95, 0, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = done ? 0.35 : 0.9;
  }
  if (active) {
    g.strokeStyle = FX_TOKENS.paper;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.ellipse(0, 0, rad * 0.55, rad * 0.3, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
}
