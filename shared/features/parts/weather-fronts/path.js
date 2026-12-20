// Pure weather-front geometry shared by hooks and tests.

import { hash01, hash32 } from '../../../chunkgen.js';
import { WORLD, TILE, clamp } from '../../../world/util.js';

export const FRONT = Object.freeze({
  count: 3,
  speed: 22,
  radiusMin: 720,
  radiusMax: 1080,
  fieldTime: 6,
  cooldown: 24,
  forecastRange: 2600,
});

const KINDS = Object.freeze(['rain', 'sun', 'sand', 'snow']);

// Margin kept clear of the world border when a front wraps around the map.
const EDGE = TILE * 4;
const SPAN = WORLD - EDGE * 2;

// Compass rose for screen-space coordinates (x east, y south): index 0 is east, stepping clockwise.
const COMPASS = Object.freeze(['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE']);
export const MAX_SNAPSHOT_PLAYERS = 6;

/** Wrap a world coordinate along the drift axis into the playable interior, modulo the map span. */
function wrap(v) {
  if (!Number.isFinite(v) || SPAN <= 0) return clamp(Number.isFinite(v) ? v : EDGE, EDGE, WORLD - EDGE);
  const m = (((v - EDGE) % SPAN) + SPAN) % SPAN;
  return clamp(EDGE + m, EDGE, WORLD - EDGE);
}

/** 8-way compass name for an atan2(dy, dx) angle in screen space (north is -y). */
export function compass(angle) {
  const step = Math.PI / 4;
  const idx = ((Math.round(angle / step) % 8) + 8) % 8;
  return COMPASS[idx];
}

/**
 * Pure front geometry at a given seed and world time. Each front has a fixed kind, heading, speed,
 * radius and origin derived from the seed; its position is the origin advanced along the heading by
 * speed * time and wrapped into the map. Returns a frozen array of frozen { i, k, x, y, r } records.
 */
export function frontsAt(seed, time) {
  const t = Number.isFinite(time) ? time : 0;
  const out = [];
  for (let i = 0; i < FRONT.count; i++) {
    const kind = KINDS[hash32(seed, 'front-k', i) % KINDS.length];
    const heading = hash01(seed, 'front-h', i) * Math.PI * 2;
    const spd = FRONT.speed * (0.8 + 0.4 * hash01(seed, 'front-s', i));
    const r = FRONT.radiusMin + (FRONT.radiusMax - FRONT.radiusMin) * hash01(seed, 'front-r', i);
    const x0 = hash01(seed, 'front-x', i) * WORLD;
    const y0 = hash01(seed, 'front-y', i) * WORLD;
    const x = wrap(x0 + Math.cos(heading) * spd * t);
    const y = wrap(y0 + Math.sin(heading) * spd * t);
    out.push(
      Object.freeze({
        i,
        k: kind,
        x: Math.round(x),
        y: Math.round(y),
        r: Math.round(r),
      }),
    );
  }
  return Object.freeze(out);
}

/** The front containing a point, or null. Overlapping fronts resolve to the nearest centre. */
export function frontAt(fronts, x, y) {
  let hit = null;
  let best = Infinity;
  for (const f of fronts) {
    const d = Math.hypot(x - f.x, y - f.y);
    if (d <= f.r && d < best) {
      best = d;
      hit = f;
    }
  }
  return hit;
}
