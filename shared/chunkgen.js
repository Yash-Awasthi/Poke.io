// Chunk-by-chunk world map primitives and landmark features (user_requirement.md item 8 / BR-MAP, BR-MAP-S2).
// Pure module: no DOM, clocks, shared RNG or precomputed full-map arrays. Every value is a pure
// hash of its inputs, so any chunk can be generated alone and in any order.
import { B } from './biomes.js';

export const CHUNK = 64;
export const FEATURE = Object.freeze({ chanceDen: 3, minR: 2, maxR: 5 });

export const FEATURE_KINDS = Object.freeze(['grove', 'pond', 'meadow', 'rocks']);

/**
 * BR-MAP-S2: per-biome landmark kind tables (weighted by repetition). A chunk landmark falling inside a
 * biome's Voronoi cell picks its kind from that biome's weighted list; biomes without an entry use FEATURE_KINDS.
 */
export const BIOME_LANDMARKS = Object.freeze({
  [B.ROUTE]: Object.freeze(['meadow', 'grove', 'rocks', 'pond', 'meadow']),
  [B.FOREST]: Object.freeze(['grove', 'grove', 'grove', 'pond', 'meadow', 'rocks']),
  [B.VOLCANO]: Object.freeze(['rocks', 'rocks', 'rocks', 'pond']),
  [B.SNOW]: Object.freeze(['grove', 'grove', 'rocks', 'pond', 'meadow']),
  [B.SWAMP]: Object.freeze(['pond', 'pond', 'grove', 'meadow', 'rocks']),
  [B.CAVE]: Object.freeze(['rocks', 'rocks', 'pond', 'grove']),
  [B.DESERT]: Object.freeze(['rocks', 'rocks', 'meadow', 'grove', 'pond']),
  [B.SEA]: Object.freeze(['pond', 'pond', 'grove', 'meadow', 'rocks']),
  [B.HILLS]: Object.freeze(['rocks', 'grove', 'meadow', 'pond']),
  [B.CITY]: Object.freeze(['meadow', 'meadow', 'grove', 'rocks']),
  [B.HAUNTED]: Object.freeze(['grove', 'grove', 'rocks', 'pond', 'meadow']),
  [B.BEACH]: Object.freeze(['grove', 'grove', 'pond', 'meadow', 'rocks']),
});

/** Weighted landmark kind table for a biome id, or the global FEATURE_KINDS list when unknown. */
export function landmarkTable(biome) {
  return biome != null && Object.hasOwn(BIOME_LANDMARKS, biome) ? BIOME_LANDMARKS[biome] : FEATURE_KINDS;
}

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

/** Integer avalanche hash of (seed, a, b): deterministic uint32 used by on-demand lattice noise and Voronoi cells. */
export function mix32(seed, a, b) {
  let h = (seed | 0) ^ 0x9e3779b9;
  h = Math.imul(h ^ (a | 0), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h ^ (b | 0), 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Bilinear smooth value noise in [0, 1] from numeric lattice hashes; no stored grid.
 * Coordinates are in lattice space (callers divide tile coordinates by their field scale).
 */
export function hashNoise2(seed, salt, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return 0.5;
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = x - ix,
    fy = y - iy;
  const u = fx * fx * (3 - 2 * fx),
    v = fy * fy * (3 - 2 * fy);
  const s = (seed | 0) ^ Math.imul(salt | 0, 0x9e3779b1);
  const inv = 1 / 4294967296;
  const a = mix32(s, ix, iy) * inv,
    b = mix32(s, ix + 1, iy) * inv,
    c = mix32(s, ix, iy + 1) * inv,
    d = mix32(s, ix + 1, iy + 1) * inv;
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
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
 * BR-MAP-S2: an optional biome id selects the kind from BIOME_LANDMARKS[biome]; geometry stays a pure
 * function of (seed, cx, cy), so only the kind varies with the biome.
 */
export function chunkFeature(seed, cx, cy, biome = null) {
  const h = hash32(seed, 'feature', cx, cy);
  if (h % FEATURE.chanceDen !== 0) return null;
  const table = landmarkTable(biome);
  const kind = table[(h >>> 3) % table.length];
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

// BR-MAP-S2: renderer chunk props. One ambient prop set per 16x16-tile renderer chunk (matches terrain CHUNK_TILES).
export const PROP_CHUNK = 16;
export const PROPS = Object.freeze({ max: 2 });
export const PROP_KINDS = Object.freeze(['pebble', 'tuft', 'bloom', 'mushroom', 'shell', 'ember']);

/**
 * Deterministic ambient ground props for renderer chunk (cx, cy): a frozen array of 0..PROPS.max frozen
 * { kind, lx, ly, variant } entries with lx/ly inside [0, PROP_CHUNK). Pure hash of (seed, cx, cy); no RNG.
 */
export function chunkProps(seed, cx, cy) {
  const h = hash32(seed, 'props', cx, cy);
  const n = h % (PROPS.max + 1);
  const out = [];
  for (let i = 0; i < n; i++) {
    const hi = hash32(seed, 'prop', cx, cy, i);
    out.push(
      Object.freeze({
        kind: PROP_KINDS[(hi >>> 12) % PROP_KINDS.length],
        lx: hi & (PROP_CHUNK - 1),
        ly: (hi >>> 4) & (PROP_CHUNK - 1),
        variant: (hi >>> 8) & 3,
      }),
    );
  }
  return Object.freeze(out);
}
