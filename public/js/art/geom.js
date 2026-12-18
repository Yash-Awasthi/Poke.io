// Pure canvas geometry helpers shared by the renderer and art modules.
// No browser globals, no imports and no top-level side effects: safe to load from Node tests.

/**
 * Create a deterministic 32-bit linear congruential generator.
 * Each call advances the seed as `s = (s * 1664525 + 1013904223) >>> 0` and returns `s / 4294967296`.
 *
 * @param {number} s initial seed (coerced to an unsigned 32-bit integer by the generator step)
 * @returns {() => number} generator returning successive floats in the range [0, 1)
 */
export function rng(s) {
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}

/**
 * Trace a star polygon on a 2D drawing context.
 * Begins a path, emits `n * 2` vertices alternating outer radius `r1` and inner radius `r2`,
 * then closes the path. The first vertex is at angle `rot` on radius `r1`.
 *
 * @param {object} g 2D drawing context exposing beginPath, lineTo and closePath
 * @param {number} x centre x coordinate
 * @param {number} y centre y coordinate
 * @param {number} r1 outer radius
 * @param {number} r2 inner radius
 * @param {number} n number of star points
 * @param {number} [rot=0] rotation offset in radians
 * @returns {void}
 */
export function star(g, x, y, r1, r2, n, rot = 0) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? r2 : r1,
      a = rot + (i * Math.PI) / n;
    g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  g.closePath();
}

/**
 * Trace a jittered polyline on a 2D drawing context.
 * Begins a path at `(x1, y1)`, emits `segs - 1` intermediate vertices offset perpendicular to
 * the segment by `(Math.random() - 0.5) * jag * 2`, and ends at `(x2, y2)` with an open path.
 * A zero-length segment uses `L = 1` so the normal stays finite.
 *
 * @param {object} g 2D drawing context exposing beginPath, moveTo and lineTo
 * @param {number} x1 start x coordinate
 * @param {number} y1 start y coordinate
 * @param {number} x2 end x coordinate
 * @param {number} y2 end y coordinate
 * @param {number} jag maximum perpendicular jitter in pixels (offsets span [-jag, jag])
 * @param {number} [segs=7] number of segments; emits `segs - 1` intermediate vertices
 * @returns {void}
 */
export function zigzag(g, x1, y1, x2, y2, jag, segs = 7) {
  g.beginPath();
  g.moveTo(x1, y1);
  const dx = x2 - x1,
    dy = y2 - y1,
    L = Math.hypot(dx, dy) || 1,
    nx = -dy / L,
    ny = dx / L;
  for (let i = 1; i < segs; i++) {
    const k = i / segs,
      o = (Math.random() - 0.5) * jag * 2;
    g.lineTo(x1 + dx * k + nx * o, y1 + dy * k + ny * o);
  }
  g.lineTo(x2, y2);
}
