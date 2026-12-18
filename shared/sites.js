// Exploration discovery sites (BR-EXPLORE, user_requirement.md item 18).
// Hidden caves, ancient ruins, underwater grottoes and secret islands are placed deterministically per world seed:
// two sites per region (50 total). Pure lookup/placement: no imports, no DOM, no Node builtins, no randomness or
// clocks, and the map object passed in is only read. Tile codes follow shared/map.js T: 0 GRASS, 1 TALL, 2 TREE,
// 3 WATER, 4 SAND, 5 FLOWER, 6 PATH, 7 ASH, 8 LAVA, 9 ROCK, 10 SNOW, 11 SNOWTREE.

export const SITE_COUNT_PER_REGION = 2;
export const DISCOVER_RADIUS = 70;

export const SITE_TYPES = Object.freeze({
  cave: Object.freeze({ n: 'Hidden Cave', reward: 'rare-candy', hazard: 'rockfall', dmg: 0.08, d: 'A collapsed cave mouth; treasure glints under falling stones.' }),
  ruin: Object.freeze({ n: 'Ancient Ruin', reward: 'held-item', hazard: 'sleep', sleep: 1.2, d: 'A sealed ruin whose ward lulls intruders to sleep.' }),
  underwater: Object.freeze({
    n: 'Underwater Grotto',
    reward: 'exp',
    expMul: 1.5,
    hazard: 'current',
    wet: 4,
    push: 120,
    d: 'A tidal grotto; the current sweeps intruders back, but experience waits inside.',
  }),
  island: Object.freeze({ n: 'Secret Island', reward: 'island-cache', hazard: 'ambush', wilds: 2, d: 'A hidden isle with a cache guarded by an ambush.' }),
});

const TYPE_ORDER = ['cave', 'ruin', 'underwater', 'island'];
// TREE, LAVA, ROCK, SNOWTREE, CACTUS, BUILD, HOUSE, GRAVE, DEADTREE, PALM: map SOLID plus lava.
const BLOCKED = new Set([2, 8, 9, 11, 14, 16, 20, 21, 23, 24]);
const TILE = 32;
const MAP = 6000;
const RS = 1200;
const GRID = 5;
const TILE_PX = TILE;

/** FNV-1a 32-bit hash over string parts; deterministic and prototype-safe. @param {...any} parts @returns {number} */
export function hash32(...parts) {
  const s = parts.map(v => String(v)).join('|');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

// Terrain fit for the deterministic all-four-types fallback pass (higher is a better donor for that type).
function fitFor(type, s) {
  if (type === 'underwater') return s.tile === 3 ? 4 : s.biome === 7 || s.biome === 11 || s.biome === 4 ? 3 : 0;
  if (s.tile === 3) return -1;
  if (type === 'island') return s.tile === 4 ? 3 : 0;
  if (type === 'cave') return s.tile === 9 || s.tile === 13 || s.tile === 8 || s.biome === 5 || s.biome === 8 || s.biome === 2 ? 3 : 0;
  return s.biome === 6 || s.biome === 1 || s.biome === 10 || s.biome === 9 ? 3 : 0;
}

/**
 * Build the 50 deterministic exploration sites for a world seed.
 * `map` must expose: tile(tx, ty), biome(tx, ty), regionAt(tx, ty), regionCenter(regionIndex).
 * Worlds always have 25 regions on the 5x5 grid; when a helper is missing, placement falls back to that grid.
 * @param {number} seed
 * @param {{ tile?: (tx: number, ty: number) => number, biome?: (tx: number, ty: number) => number, biomeAt?: (tx: number, ty: number) => number, regionAt?: (tx: number, ty: number) => number, regionOf?: (tx: number, ty: number) => number, regionCenter?: (i: number) => Array<number>, regions?: Array<any>, isSolid?: (tx: number, ty: number) => boolean }} map
 * @returns {Array<{ id: number, type: string, n: string, x: number, y: number, tile: number, biome: number, region: number, radius: number, reward: string, hazard: string, d: string }>}
 */
export function buildSites(seed, map) {
  const sites = [];
  const regions = GRID * GRID;
  let tileFailed = false;
  const tileAt = (tx, ty) => {
    if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) return 2;
    try {
      return typeof map?.tile === 'function' ? map.tile(tx, ty) : 0;
    } catch {
      tileFailed = true;
      return 2;
    }
  };
  const biomeAt = (tx, ty) => {
    try {
      if (typeof map?.biome === 'function') return map.biome(tx, ty);
      if (typeof map?.biomeAt === 'function') return map.biomeAt(tx, ty);
    } catch {
      /* fall through */
    }
    return 0;
  };
  const regionAt = (tx, ty) => {
    try {
      if (typeof map?.regionAt === 'function') return map.regionAt(tx, ty);
      if (typeof map?.regionOf === 'function') return map.regionOf(tx, ty);
    } catch {
      /* fall through */
    }
    return clamp((ty / RS) | 0, 0, GRID - 1) * GRID + clamp((tx / RS) | 0, 0, GRID - 1);
  };
  const blockedAt = (tx, ty, tile) => {
    if (BLOCKED.has(tile)) return true;
    if (typeof map?.isSolid !== 'function') return false;
    try {
      return !!map.isSolid(tx, ty);
    } catch {
      return false;
    }
  };
  const centerOf = i => {
    try {
      if (typeof map?.regionCenter === 'function') return map.regionCenter(i);
    } catch {
      /* fall through */
    }
    const reg = Array.isArray(map?.regions) ? map.regions[i] : null;
    if (reg) {
      if (Array.isArray(reg) && Number.isFinite(reg[0]) && Number.isFinite(reg[1])) return [reg[0], reg[1]];
      if (Array.isArray(reg.center) && Number.isFinite(reg.center[0]) && Number.isFinite(reg.center[1])) return [reg.center[0], reg.center[1]];
      if (Number.isFinite(reg.x) && Number.isFinite(reg.y)) return [reg.x, reg.y];
      if (Number.isFinite(reg.cx) && Number.isFinite(reg.cy)) return [reg.cx, reg.cy];
    }
    const r = i % (GRID * GRID);
    return [((r % GRID) + 0.5) * RS * TILE, (((r / GRID) | 0) + 0.5) * RS * TILE];
  };
  for (let r = 0; r < regions; r++) {
    const [cx, cy] = centerOf(r);
    for (let j = 0; j < SITE_COUNT_PER_REGION; j++) {
      const id = r * SITE_COUNT_PER_REGION + j;
      let x = cx,
        y = cy,
        tx = clamp((x / TILE) | 0, 0, MAP - 1),
        ty = clamp((y / TILE) | 0, 0, MAP - 1),
        tile = tileAt(tx, ty),
        biome = biomeAt(tx, ty);
      let found = false;
      for (let k = 0; k < 16; k++) {
        const h1 = hash32(seed, 'site', r, j, k, 'x'),
          h2 = hash32(seed, 'site', r, j, k, 'y');
        x = clamp(cx + ((h1 % 3201) - 1600), TILE_PX * 4, MAP * TILE_PX - TILE_PX * 4);
        y = clamp(cy + ((h2 % 3201) - 1600), TILE_PX * 4, MAP * TILE_PX - TILE_PX * 4);
        tx = clamp((x / TILE) | 0, 0, MAP - 1);
        ty = clamp((y / TILE) | 0, 0, MAP - 1);
        tile = tileAt(tx, ty);
        biome = biomeAt(tx, ty);
        if (!blockedAt(tx, ty, tile)) {
          found = true;
          break;
        }
      }
      if (!found && !tileFailed) {
        // All 16 hash offsets were blocked: check nearby square rings, then a deterministic 24-tile lattice over the map.
        const pick = (ttx, tty) => {
          if (ttx < 0 || tty < 0 || ttx >= MAP || tty >= MAP) return false;
          const px = clamp(ttx * TILE + TILE / 2, TILE, MAP * TILE - TILE),
            py = clamp(tty * TILE + TILE / 2, TILE, MAP * TILE - TILE);
          const ptx = clamp((px / TILE) | 0, 0, MAP - 1),
            pty = clamp((py / TILE) | 0, 0, MAP - 1);
          const t = tileAt(ptx, pty);
          if (blockedAt(ptx, pty, t)) return false;
          x = px;
          y = py;
          tx = ptx;
          ty = pty;
          tile = t;
          biome = biomeAt(ptx, pty);
          found = true;
          return true;
        };
        const cTx = clamp((cx / TILE) | 0, 0, MAP - 1),
          cTy = clamp((cy / TILE) | 0, 0, MAP - 1);
        pick(cTx, cTy);
        for (let rad = 1; rad <= 24 && !found; rad++) {
          for (let d = -rad; d <= rad && !found; d++) if (pick(cTx + d, cTy - rad) || pick(cTx + d, cTy + rad)) break;
          for (let d = -rad + 1; d <= rad - 1 && !found; d++) if (pick(cTx - rad, cTy + d) || pick(cTx + rad, cTy + d)) break;
        }
        const offX = hash32(seed, 'fallback', id, 'x') % 24,
          offY = hash32(seed, 'fallback', id, 'y') % 24;
        for (let gty = offY; gty < MAP && !found; gty += 24) for (let gtx = offX; gtx < MAP && !found; gtx += 24) pick(gtx, gty);
      }
      const region = regionAt(tx, ty);
      // Type follows terrain: water -> underwater, cave/rock/hills/volcano -> cave, sand -> island, else ruin.
      let type;
      if (tile === 3) type = 'underwater';
      else if (biome === 6 || biome === 4) type = 'ruin';
      else if (tile === 4 || biome === 7 || biome === 11) type = 'island';
      else if (tile === 9 || tile === 8 || tile === 13 || biome === 5 || biome === 8 || biome === 2) type = 'cave';
      else if (biome === 1 || biome === 10 || biome === 9) type = 'ruin';
      else type = 'ruin';
      const spec = SITE_TYPES[type];
      sites.push(Object.freeze({ id, type, n: spec.n, x: Math.round(x), y: Math.round(y), tile, biome, region, radius: DISCOVER_RADIUS, reward: spec.reward, hazard: spec.hazard, d: spec.d }));
    }
  }
  // Guarantee all four site types exist even when a seed's terrain lacks one: deterministic, terrain-ranked reassignment.
  for (const want of TYPE_ORDER) {
    if (sites.some(s => s.type === want)) continue;
    const counts = new Map();
    for (const s of sites) counts.set(s.type, (counts.get(s.type) || 0) + 1);
    let best = -1,
      bestFit = -Infinity,
      bestHash = Infinity;
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      if (s.type === want || (counts.get(s.type) || 0) < 2) continue;
      const fit = fitFor(want, s),
        h = hash32(seed, 'fallback', want, s.id);
      if (fit > bestFit || (fit === bestFit && (h < bestHash || (h === bestHash && (best < 0 || i < best))))) {
        best = i;
        bestFit = fit;
        bestHash = h;
      }
    }
    if (best < 0) continue;
    const old = sites[best],
      spec = SITE_TYPES[want];
    sites[best] = Object.freeze({
      id: old.id,
      type: want,
      n: spec.n,
      x: old.x,
      y: old.y,
      tile: old.tile,
      biome: old.biome,
      region: old.region,
      radius: DISCOVER_RADIUS,
      reward: spec.reward,
      hazard: spec.hazard,
      d: spec.d,
    });
  }
  return sites;
}
