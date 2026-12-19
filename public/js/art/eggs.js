// Procedural egg sprites per rarity tier (BR-EGGS-S3, user_requirement.md item 16).
// Pure ES module: no DOM at import, no clocks, no randomness; colours come from EGG_ART in env-theme.js.
// Common draws a spotted cream shell, uncommon a banded blue shell with a gem, rare a violet star shell.
import { EGG_ART } from '../env-theme.js';

export const EGG_SPRITE = Object.freeze({ w: 32, h: 38, r: 11 });
const TWO_PI = Math.PI * 2;

/** Frozen palette/pattern row for a tier id; unknown tiers fall back to common. */
export function eggArtFor(tier) {
  return typeof tier === 'string' && Object.hasOwn(EGG_ART, tier) ? EGG_ART[tier] : EGG_ART.common;
}

function disc(g, x, y, r, fill) {
  g.fillStyle = fill;
  if (typeof g.arc === 'function') {
    g.beginPath();
    g.arc(x, y, r, 0, TWO_PI);
    g.fill();
  } else {
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function eggPath(g, x, y, r) {
  const top = y - r * 1.32,
    bot = y + r * 1.12,
    mid = y + r * 0.12;
  g.beginPath();
  g.moveTo(x, top);
  g.bezierCurveTo(x + r * 0.72, top, x + r * 1.04, y - r * 0.42, x + r, mid);
  g.bezierCurveTo(x + r * 0.96, y + r * 0.82, x + r * 0.52, bot, x, bot);
  g.bezierCurveTo(x - r * 0.52, bot, x - r * 0.96, y + r * 0.82, x - r, mid);
  g.bezierCurveTo(x - r * 1.04, y - r * 0.42, x - r * 0.72, top, x, top);
  g.closePath();
}

function poly(g, pts) {
  g.beginPath();
  g.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
  g.closePath();
  g.fill();
}

function starPath(g, cx, cy, outer, inner, n, rot) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const rr = i % 2 ? inner : outer,
      a = rot + (i * Math.PI) / n,
      px = cx + Math.cos(a) * rr,
      py = cy + Math.sin(a) * rr;
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  }
  g.closePath();
  g.fill();
}

function drawPattern(g, A, X, Y, R) {
  if (A.pattern === 'bands') {
    g.fillStyle = A.spot;
    g.fillRect(X - R * 1.1, Y - R * 0.46, R * 2.2, R * 0.24);
    g.fillRect(X - R * 1.1, Y + R * 0.36, R * 2.2, R * 0.2);
    g.fillStyle = A.accent;
    poly(g, [X, Y - R * 0.22, X + R * 0.26, Y - R * 0.02, X, Y + R * 0.18, X - R * 0.26, Y - R * 0.02]);
    return;
  }
  if (A.pattern === 'stars') {
    g.fillStyle = A.accent;
    starPath(g, X, Y - R * 0.06, R * 0.44, R * 0.18, 5, -Math.PI / 2);
    g.fillStyle = A.spot;
    poly(g, [X + R * 0.5, Y - R * 0.76, X + R * 0.6, Y - R * 0.62, X + R * 0.5, Y - R * 0.48, X + R * 0.4, Y - R * 0.62]);
    poly(g, [X - R * 0.5, Y + R * 0.58, X - R * 0.38, Y + R * 0.7, X - R * 0.5, Y + R * 0.82, X - R * 0.62, Y + R * 0.7]);
    disc(g, X - R * 0.48, Y - R * 0.62, R * 0.09, A.accent);
    disc(g, X + R * 0.52, Y + R * 0.5, R * 0.08, A.accent);
    return;
  }
  // Common: three round spots with small accent highlights.
  disc(g, X - R * 0.38, Y - R * 0.22, R * 0.24, A.spot);
  disc(g, X + R * 0.4, Y + R * 0.12, R * 0.2, A.spot);
  disc(g, X - R * 0.08, Y + R * 0.6, R * 0.24, A.spot);
  disc(g, X - R * 0.44, Y - R * 0.3, R * 0.09, A.accent);
  disc(g, X + R * 0.34, Y + R * 0.06, R * 0.07, A.accent);
}

/**
 * Draw a procedural egg of the given tier centred at (x, y) with half-width radius r.
 * Deterministic: the same arguments always emit the same canvas operations (no clock or RNG reads).
 * opts: { boost?: boolean (halo glow), progress?: 0..1 (cracks at 0.5/0.85), alpha?: 0..1 }.
 * Returns the tier id drawn (unknown tiers draw and return 'common').
 */
export function drawEgg(g, tier, x, y, r, opts = {}) {
  const A = eggArtFor(tier);
  if (!g || typeof g !== 'object' || typeof g.fill !== 'function') return A.tier;
  const R = Number.isFinite(r) && r > 0 ? r : EGG_SPRITE.r;
  const X = Number.isFinite(x) ? x : 0;
  const Y = Number.isFinite(y) ? y : 0;
  const o = opts && typeof opts === 'object' ? opts : {};
  const boost = !!o.boost;
  const prog = Number.isFinite(o.progress) ? Math.max(0, Math.min(1, o.progress)) : 0;
  const alpha = Number.isFinite(o.alpha) ? Math.max(0, Math.min(1, o.alpha)) : 1;
  const baseAlpha = Number.isFinite(g.globalAlpha) ? g.globalAlpha : 1;
  const full = typeof g.bezierCurveTo === 'function' && typeof g.closePath === 'function' && typeof g.moveTo === 'function' && typeof g.lineTo === 'function';
  g.globalAlpha = baseAlpha * alpha;
  // Boost halo behind the shell.
  if (boost) {
    g.globalAlpha = baseAlpha * alpha * 0.55;
    disc(g, X, Y + R * 0.05, R * 1.75, A.glow);
    g.globalAlpha = baseAlpha * alpha;
  }
  if (!full) {
    // Minimal context fallback: shell disc plus highlight (no outline, pattern or cracks).
    disc(g, X, Y, R, A.shell);
    disc(g, X - R * 0.32, Y - R * 0.36, R * 0.24, A.hi);
    g.globalAlpha = baseAlpha;
    return A.tier;
  }
  // Shell base, then shade and tier pattern clipped to the egg silhouette.
  eggPath(g, X, Y, R);
  g.fillStyle = A.shell;
  g.fill();
  const canClip = typeof g.save === 'function' && typeof g.restore === 'function' && typeof g.clip === 'function';
  if (canClip) {
    g.save();
    eggPath(g, X, Y, R);
    g.clip();
  }
  g.globalAlpha = baseAlpha * alpha * 0.5;
  disc(g, X + R * 0.5, Y + R * 0.95, R * 1.25, A.shade);
  g.globalAlpha = baseAlpha * alpha;
  drawPattern(g, A, X, Y, R);
  if (canClip) g.restore();
  // Ink outline and shell highlight.
  eggPath(g, X, Y, R);
  g.strokeStyle = A.ink;
  g.lineWidth = Math.max(1, R * 0.14);
  if (typeof g.stroke === 'function') g.stroke();
  disc(g, X - R * 0.4, Y - R * 0.45, R * 0.19, A.hi);
  // Hatch-progress cracks (deterministic, no clock).
  if (prog >= 0.5 && typeof g.stroke === 'function') {
    g.beginPath();
    g.moveTo(X - R * 0.15, Y - R * 0.92);
    g.lineTo(X + R * 0.14, Y - R * 0.56);
    g.lineTo(X - R * 0.12, Y - R * 0.3);
    g.strokeStyle = A.ink;
    g.lineWidth = Math.max(1, R * 0.09);
    g.stroke();
  }
  if (prog >= 0.85 && typeof g.stroke === 'function') {
    g.beginPath();
    g.moveTo(X + R * 0.48, Y + R * 0.08);
    g.lineTo(X + R * 0.14, Y + R * 0.38);
    g.lineTo(X + R * 0.36, Y + R * 0.62);
    g.stroke();
  }
  g.globalAlpha = baseAlpha;
  return A.tier;
}
