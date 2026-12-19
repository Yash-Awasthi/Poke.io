// Chunk-by-chunk world map primitives and landmark features (user_requirement.md item 8 / BR-MAP).
// Pure module: no DOM, clocks, shared RNG or precomputed full-map arrays. Every value is a pure
// hash of its inputs, so any chunk can be generated alone and in any order.

export const CHUNK = 64;
export const FEATURE = Object.freeze({ chanceDen: 3, minR: 2, maxR: 5 });

export const FEATURE_KINDS = Object.freeze(['grove', 'pond', 'meadow', 'rocks']);

/** FNV-1a 32-bit hash over string parts joined by '|'. */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

/** Deterministic float in [0, 1) derived from the inputs. */
export function hash01(...parts) {
  return hash32(...parts) / 4294967296;
}

/** Bilinear smooth value noise in [0, 1] from pure lattice hashes (no stored grid). */
export function valueNoise2(seed, x, y, salt = 0) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 0.5;
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = x - ix,
    fy = y - iy;
  const u = fx * fx * (3 - 2 * fx),
    v = fy * fy * (3 - 2 * fy);
  const at = (i, j) => hash01(seed, salt, i, j);
  const a = at(ix, iy),
    b = at(ix + 1, iy),
    c = at(ix, iy + 1),
    d = at(ix + 1, iy + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Fractal value noise in [0, 1]: `octaves` halving-amplitude doublings, normalised to the amplitude sum. */
export function fbm2(seed, x, y, octaves = 3, salt = 0) {
  const n = Number.isInteger(octaves) && octaves > 0 ? octaves : 1;
  let amp = 0.5,
    freq = 1,
    sum = 0,
    norm = 0;
  for (let o = 0; o < n; o++) {
    sum += valueNoise2(seed, x * freq, y * freq, salt + o * 101) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

/**
 * The single optional landmark feature for chunk (cx, cy), derived purely from the seed and chunk coords:
 * roughly one chunk in three carries a `grove`, `pond`, `meadow` or `rocks` patch with a hashed centre
 * inside the chunk, radius 2-5 tiles and vertical aspect 0.6-1.2. Returns null for featureless chunks.
 */
export function chunkFeature(seed, cx, cy) {
  const h = hash32(seed, 'feature', cx, cy);
  if (h % FEATURE.chanceDen !== 0) return null;
  const kind = FEATURE_KINDS[(h >>> 3) % FEATURE_KINDS.length];
  const r = FEATURE.minR + ((h >>> 7) % (FEATURE.maxR - FEATURE.minR + 1));
  const span = Math.max(1, CHUNK - (r + 1) * 2);
  const lx = r + 1 + ((h >>> 13) % span);
  const ly = r + 1 + (hash32(seed, 'feature-y', cx, cy) % span);
  const aspect = Math.round((0.6 + (hash32(seed, 'feature-a', cx, cy) % 61) / 100) * 100) / 100;
  return Object.freeze({ kind, lx, ly, r, aspect });
}

/** True when local chunk coordinate (lx, ly) lies inside the feature ellipse. */
export function inFeature(feature, lx, ly) {
  if (!feature) return false;
  const dx = (lx - feature.lx) / feature.r,
    dy = (ly - feature.ly) / (feature.r * feature.aspect);
  return dx * dx + dy * dy <= 1;
}
