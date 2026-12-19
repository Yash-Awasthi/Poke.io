// Seeded, huge world: 25 regions on a shuffled 5×5 grid, generated lazily in 64×64 chunks.
// Terrain is a pure function of (seed, x, y); towns are a compact registry and town/road overlays are stamped per chunk on demand.
// BR-MAP-S2: on-demand hash noise + Voronoi biome cells, lazy per-chunk town/road overlays, per-biome landmark tables.
import { B, BIOMES } from './biomes.js';
import { REGIONS } from './regions.js';
import { chunkFeature as featureFor, inFeature, hash01, hash32, hashNoise2, mix32 } from './chunkgen.js';
export { B, BIOMES, REGIONS };

export const TILE = 32,
  RS = 1200,
  GRID = 5,
  MAP = RS * GRID,
  WORLD = TILE * MAP,
  CH = 64,
  SG = 140;
export const T = {
  GRASS: 0,
  TALL: 1,
  TREE: 2,
  WATER: 3,
  SAND: 4,
  FLOWER: 5,
  PATH: 6,
  ASH: 7,
  LAVA: 8,
  ROCK: 9,
  SNOW: 10,
  SNOWTREE: 11,
  SWAMP: 12,
  CAVE: 13,
  CACTUS: 14,
  MUD: 15,
  BUILD: 16,
  HILL: 17,
  ICE: 18,
  PAVE: 19,
  HOUSE: 20,
  GRAVE: 21,
  DEADGRASS: 22,
  DEADTREE: 23,
  PALM: 24,
};
export const SOLID = new Set([T.TREE, T.ROCK, T.SNOWTREE, T.CACTUS, T.BUILD, T.HOUSE, T.GRAVE, T.DEADTREE, T.PALM]);
// BR-MAP: soft terrain tiles a chunk landmark feature may replace; roads, buildings, water, lava and solid tiles are never touched.
const FEATURE_SOFT = new Set([T.GRASS, T.TALL, T.FLOWER, T.SAND, T.SNOW, T.HILL, T.ASH, T.MUD, T.DEADGRASS]);
// BR-MAP-S2: landmark ponds never replace a soft tile touching a road, bridge or town tile (4-neighbour connectivity guard).
const POND_BLOCK = new Set([T.PATH, T.PAVE, T.BUILD, T.HOUSE]);
const MAX_CHUNKS = 512;
const MAX_OVERLAYS = 512;
// Noise field cell sizes (lattice spacing in tiles) matching the original fields: 22, 8, 12 and 20 tiles.
const ELEV_S = MAP / ((MAP / 22) | 0),
  DET_S = MAP / ((MAP / 8) | 0),
  VEG_S = MAP / ((MAP / 12) | 0),
  WARP_S = MAP / ((MAP / 20) | 0);

export const TREES = new Set([T.TREE, T.SNOWTREE, T.DEADTREE, T.PALM]);
const { ROUTE: R, FOREST: F, VOLCANO: V, SNOW: S, SWAMP: W, CAVE: C, DESERT: D, SEA: O, HILLS: H, CITY: Y, HAUNTED: G, BEACH: E } = B;

// BR-MAP-S2: per-biome landmark tile tables. Grove trees follow the biome; meadow flower odds vary by biome.
export const BIOME_GROVE = Object.freeze({
  [R]: T.TREE,
  [F]: T.TREE,
  [V]: T.DEADTREE,
  [S]: T.SNOWTREE,
  [W]: T.TREE,
  [C]: T.TREE,
  [D]: T.PALM,
  [O]: T.PALM,
  [H]: T.TREE,
  [Y]: T.TREE,
  [G]: T.DEADTREE,
  [E]: T.PALM,
});
export const BIOME_MEADOW = Object.freeze({
  [R]: 0.45,
  [F]: 0.5,
  [V]: 0.25,
  [S]: 0.35,
  [W]: 0.35,
  [C]: 0.25,
  [D]: 0.3,
  [O]: 0.5,
  [H]: 0.5,
  [Y]: 0.55,
  [G]: 0.3,
  [E]: 0.6,
});

function landmarkTile(feat, t, tx, ty, seed, biome) {
  if (!FEATURE_SOFT.has(t)) return t;
  switch (feat.kind) {
    case 'pond':
      return T.WATER;
    case 'grove': {
      if (biome != null && Object.hasOwn(BIOME_GROVE, biome)) return BIOME_GROVE[biome];
      return t === T.SNOW ? T.SNOWTREE : t === T.DEADGRASS ? T.DEADTREE : t === T.SAND ? T.PALM : T.TREE;
    }
    case 'meadow': {
      if (t !== T.GRASS) return t;
      const chance = biome != null && Object.hasOwn(BIOME_MEADOW, biome) ? BIOME_MEADOW[biome] : 0.45;
      return hash01(seed, 'meadow', tx, ty) < chance ? T.FLOWER : T.TALL;
    }
    case 'rocks':
      return T.ROCK;
    default:
      return t;
  }
}

function pondBlocked(c, ov, i, lx, ly) {
  if (lx > 0 && (ov.has(i - 1) || POND_BLOCK.has(c[i - 1]))) return true;
  if (lx < CH - 1 && (ov.has(i + 1) || POND_BLOCK.has(c[i + 1]))) return true;
  if (ly > 0 && (ov.has(i - CH) || POND_BLOCK.has(c[i - CH]))) return true;
  if (ly < CH - 1 && (ov.has(i + CH) || POND_BLOCK.has(c[i + CH]))) return true;
  return false;
}

function rng(s) {
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}
// Position hash in [0,1): lets any tile be generated alone, in any order.
const VILLAGE_A = [
  'Ash',
  'Birch',
  'Cedar',
  'Dune',
  'Elm',
  'Fern',
  'Glen',
  'Haze',
  'Iris',
  'Jade',
  'Kelp',
  'Lark',
  'Moss',
  'Nimbus',
  'Oak',
  'Pine',
  'Quartz',
  'Rose',
  'Sage',
  'Thorn',
  'Umber',
  'Vale',
  'Willow',
  'Yarrow',
  'Zephyr',
  'Coral',
  'Ember',
  'Frost',
  'Gale',
  'Honey',
  'Ivy',
  'Juniper',
  'Kindle',
  'Lumen',
  'Maple',
  'Nectar',
  'Opal',
  'Pebble',
];
const VILLAGE_B = ['Town', 'Village', 'Hollow', 'Outpost', 'Harbor', 'Crossing', 'Meadow', 'Ridge', 'Falls', 'Grove', 'Bay', 'Hamlet', 'Point', 'Springs'];
const hash = (x, y, s) => {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

function terrain(b, e, g, roll) {
  switch (b) {
    case F:
      return e < 0.3 ? T.WATER : e > 0.68 || g > 0.6 ? T.TREE : g > 0.42 ? T.TALL : roll < 0.02 ? T.FLOWER : T.GRASS;
    case V:
      return e < 0.34 ? T.LAVA : e > 0.64 || g > 0.76 ? T.ROCK : T.ASH;
    case S:
      return e < 0.24 ? T.WATER : e < 0.36 ? T.ICE : e > 0.66 || g > 0.72 ? T.SNOWTREE : T.SNOW;
    case H:
      return e < 0.28 ? T.WATER : e > 0.6 ? T.ROCK : g > 0.72 ? T.TREE : g > 0.6 ? T.TALL : T.HILL;
    case G:
      return e < 0.3 ? T.SWAMP : g > 0.68 ? T.DEADTREE : roll < 0.05 ? T.GRAVE : g > 0.55 ? T.TALL : T.DEADGRASS;
    case E:
      return e < 0.42 ? T.WATER : e < 0.58 ? (roll < 0.02 ? T.PALM : T.SAND) : g > 0.72 ? T.PALM : T.GRASS;
    case W:
      return e < 0.42 ? T.SWAMP : e > 0.7 || g > 0.78 ? T.TREE : g > 0.5 ? T.TALL : T.MUD;
    case C:
      return e < 0.3 ? T.WATER : e > 0.58 || g > 0.68 ? T.ROCK : T.CAVE;
    case D:
      return e < 0.27 ? T.WATER : e > 0.72 ? T.ROCK : roll < 0.025 ? T.CACTUS : T.SAND;
    case O:
      return e < 0.5 ? T.WATER : e < 0.54 ? T.SAND : g > 0.7 ? T.TREE : g > 0.55 ? T.TALL : T.GRASS;
    default:
      return e < 0.33 ? T.WATER : e < 0.37 ? T.SAND : e > 0.66 || g > 0.74 ? T.TREE : g > 0.56 ? T.TALL : roll < 0.03 ? T.FLOWER : T.GRASS;
  }
}
function cityTile(x, y, roll) {
  const bx = x % 12,
    by = y % 10;
  if (bx < 2 || by < 2) return T.PAVE;
  if (bx > 2 && bx < 11 && by > 2 && by < 8) return roll < 0.85 ? T.HOUSE : T.PAVE;
  return roll < 0.1 ? T.TREE : T.GRASS;
}

export function genMap(seed = 7, opts = {}) {
  return new WorldMap(seed, opts);
}

export class WorldMap {
  constructor(seed, { features = true } = {}) {
    this.seed = seed;
    // BR-MAP: decorative chunk landmark features default on; deterministic harnesses/tools opt out to keep fixed baselines.
    this.features = features !== false;
    // Shuffle which region sits in which grid cell, so every world is laid out differently.
    // BR-MAP-S2: only this short stream (shuffle + bridges) is drawn at construction; terrain noise,
    // Voronoi biome cells, town/road overlays and chunk cache entries are all computed on demand.
    const r = rng(seed);
    this.order = REGIONS.map((_, i) => i);
    for (let i = this.order.length - 1; i > 0; i--) {
      const j = (r() * (i + 1)) | 0;
      [this.order[i], this.order[j]] = [this.order[j], this.order[i]];
    }
    this.cellOf = [];
    this.order.forEach((reg, cell) => {
      this.cellOf[reg] = cell;
    });
    // Biome blobs = Voronoi cells of one jittered seed per SG×SG block; each cell seed is computed on demand from the seed.
    this.sgN = Math.ceil(MAP / SG);
    this._voronoi = new Array(this.sgN * this.sgN);
    this._allSeeds = null;
    this.bridgeV = Array.from({ length: GRID }, () => Array.from({ length: GRID }, () => ((0.25 + r() * 0.5) * RS) | 0));
    this.bridgeH = Array.from({ length: GRID }, () => Array.from({ length: GRID }, () => ((0.25 + r() * 0.5) * RS) | 0));
    this.chunks = new Map();
    this.maxChunks = MAX_CHUNKS;
    // BR-MAP-S2: lazy per-chunk town/road overlay cache (bounded), plus lazily built per-region road plans.
    this.overlay = new Map();
    this.maxOverlays = MAX_OVERLAYS;
    this._overlayReady = new Set();
    this._regionPlans = new Array(GRID * GRID);
    this._cellTowns = new Array(GRID * GRID);
    this.towns = [];
    this.layTowns();
  }

  /** All 1849 Voronoi biome seeds, materialised on first access; base() only asks for the cells it touches. */
  get seeds() {
    if (!this._allSeeds) {
      const out = new Array(this.sgN * this.sgN);
      for (let gy = 0, i = 0; gy < this.sgN; gy++) for (let gx = 0; gx < this.sgN; gx++, i++) out[i] = this.biomeSeed(gx, gy);
      this._allSeeds = out;
    }
    return this._allSeeds;
  }

  regionAt(tx, ty) {
    return this.order[Math.min(GRID - 1, Math.max(0, (ty / RS) | 0)) * GRID + Math.min(GRID - 1, Math.max(0, (tx / RS) | 0))];
  }
  regionCenter(i) {
    const c = this.cellOf[i];
    return [((c % GRID) + 0.5) * RS * TILE, (((c / GRID) | 0) + 0.5) * RS * TILE];
  }
  regionBox(i) {
    const c = this.cellOf[i];
    return [(c % GRID) * RS, ((c / GRID) | 0) * RS];
  }

  // BR-MAP-S2: on-demand noise fields (pure numeric hash-lattice bilinear noise, no stored Float32 grids).
  elev(x, y) {
    return hashNoise2(this.seed, 1, x / ELEV_S, y / ELEV_S);
  }
  det(x, y) {
    return hashNoise2(this.seed, 2, x / DET_S, y / DET_S);
  }
  veg(x, y) {
    return hashNoise2(this.seed, 3, x / VEG_S, y / VEG_S);
  }
  warp(x, y) {
    return hashNoise2(this.seed, 4, x / WARP_S, y / WARP_S);
  }

  /** On-demand Voronoi biome cell seed for block (gx, gy): pure hash of (seed, gx, gy), cached per cell. */
  biomeSeed(gx, gy) {
    const i = gy * this.sgN + gx;
    const hit = this._voronoi[i];
    if (hit) return hit;
    const inv = 1 / 4294967296;
    const x = (gx + 0.15 + mix32(this.seed ^ 0x1f123bb5, gx, gy) * inv * 0.7) * SG;
    const y = (gy + 0.15 + mix32(this.seed ^ 0x5f356495, gx, gy) * inv * 0.7) * SG;
    const rx = this.regionAt(x, y);
    const mix = REGIONS[rx].mix;
    const b = mix[(mix32(this.seed ^ 0x2c9277b5, gx, gy) * inv * mix.length) | 0];
    const s = { x, y, b, rx };
    this._voronoi[i] = s;
    return s;
  }

  _voronoiBiome(wx, wy, sx, sy, rx) {
    let b = R,
      bd = Infinity;
    const sgN = this.sgN;
    for (let gy = sy - 1; gy <= sy + 1; gy++)
      for (let gx = sx - 1; gx <= sx + 1; gx++) {
        if (gx < 0 || gy < 0 || gx >= sgN || gy >= sgN) continue;
        const s = this.biomeSeed(gx, gy);
        if (s.rx !== rx) continue;
        const dx = s.x - wx,
          dy = s.y - wy,
          d = dx * dx + dy * dy;
        if (d < bd) {
          bd = d;
          b = s.b;
        }
      }
    return b;
  }

  /** Biome at a tile without building its chunk: Voronoi biome cell, with the map-edge and sea-lane overrides base() uses. */
  biomeAt(x, y) {
    if (x < 3 || y < 3 || x >= MAP - 3 || y >= MAP - 3) return R;
    const lx = x % RS,
      ly = y % RS,
      col = (x / RS) | 0,
      row = (y / RS) | 0;
    if ((lx < 4 && col > 0) || (ly < 4 && row > 0)) return O;
    const wx = x + (this.warp(x, y) - 0.5) * 80,
      wy = y + (this.warp(y, x) - 0.5) * 80;
    return this._voronoiBiome(wx, wy, (wx / SG) | 0, (wy / SG) | 0, this.regionAt(x, y));
  }

  // Packed base tile: low byte = tile id, high byte = biome id (avoids a tuple allocation per tile in chunk()).
  _baseAt(x, y) {
    if (x < 3 || y < 3 || x >= MAP - 3 || y >= MAP - 3) return T.TREE | (R << 8);
    const lx = x % RS,
      ly = y % RS,
      col = (x / RS) | 0,
      row = (y / RS) | 0;
    const vCh = lx < 4 && col > 0,
      hCh = ly < 4 && row > 0;
    if ((vCh && Math.abs(ly - this.bridgeV[col][row]) < 3) || (hCh && Math.abs(lx - this.bridgeH[row][col]) < 3)) return T.PATH | (O << 8);
    if (vCh || hCh) return T.WATER | (O << 8);
    const wx = x + (this.warp(x, y) - 0.5) * 80,
      wy = y + (this.warp(y, x) - 0.5) * 80;
    const b = this._voronoiBiome(wx, wy, (wx / SG) | 0, (wy / SG) | 0, this.regionAt(x, y));
    const roll = hash(x, y, this.seed);
    const t = b === Y ? cityTile(x, y, roll) : terrain(b, this.elev(x, y) * 0.7 + this.det(x, y) * 0.3, this.veg(x, y), roll);
    return t | (b << 8);
  }

  // Base terrain without towns/roads: [tile, biome].
  base(x, y) {
    const p = this._baseAt(x, y);
    return [p & 255, p >> 8];
  }

  // Low-level overlay stamp into this.overlay (compatibility helper; world overlays are built lazily by overlayFor).
  stamp(x, y, t, force) {
    const k = ((x / CH) | 0) * 4096 + ((y / CH) | 0);
    let m = this.overlay.get(k);
    if (!m) {
      m = new Map();
      this.overlay.set(k, m);
    }
    const i = (y % CH) * CH + (x % CH);
    if (force || m.get(i) !== T.BUILD) m.set(i, t);
  }

  carve(x0, y0, x1, y1, r) {
    let x = x0,
      y = y0;
    for (let s = 0; s < 8000 && (Math.abs(x1 - x) > 1 || Math.abs(y1 - y) > 1); s++) {
      if (r() < 0.5 ? x !== x1 : y === y1) x += Math.sign(x1 - x);
      else y += Math.sign(y1 - y);
      if (x > 3 && y > 3 && x < MAP - 4 && y < MAP - 4) for (let d = 0; d < 4; d++) this.stamp(x + (d & 1), y + (d >> 1), T.PATH);
    }
  }

  // Towns are a compact registry built at construction (names/positions only); plazas, buildings and roads are stamped per chunk on demand.
  layTowns() {
    this.order.forEach((reg, cell) => {
      const R0 = REGIONS[reg],
        ox = (cell % GRID) * RS,
        oy = ((cell / GRID) | 0) * RS,
        mine = [];
      // BR-MAP-S2: each region draws from its own seed-mixed stream, so town placement is independent of region order.
      const r = rng(hash32(this.seed, 'towns', cell));
      // Real towns first, then procedural villages so the huge regions never feel empty.
      const names = [...R0.towns];
      for (let v = 0; v < 22; v++) names.push(`${VILLAGE_A[(r() * VILLAGE_A.length) | 0]} ${VILLAGE_B[(r() * VILLAGE_B.length) | 0]}`);
      for (const n of names) {
        let tx, ty;
        for (let tries = 0; tries < 80; tries++) {
          tx = ox + 30 + ((r() * (RS - 60)) | 0);
          ty = oy + 30 + ((r() * (RS - 60)) | 0);
          if (mine.every(t => Math.hypot(t.tx - tx, t.ty - ty) > 140)) break;
        }
        const gyms = (R0.gyms || []).map((g, gi) => (g[3] === n ? gi : -1)).filter(gi => gi >= 0);
        const t = { id: this.towns.length, n, region: reg, tx, ty, x: tx * TILE, y: ty * TILE, gyms, league: R0.league?.town === n, village: !R0.towns.includes(n) };
        mine.push(t);
        this.towns.push(t);
      }
      this._cellTowns[cell] = mine;
    });
  }

  // BR-MAP-S2: road endpoints for one region cell, built on demand (nearest-linked-neighbour tree plus bridge-end links).
  _regionPlan(cell) {
    let plan = this._regionPlans[cell];
    if (plan) return plan;
    const mine = this._cellTowns[cell] || [];
    const roads = [];
    let idx = 0;
    const add = (x0, y0, x1, y1) => roads.push({ idx: idx++, x0, y0, x1, y1, minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minY: Math.min(y0, y1), maxY: Math.max(y0, y1) });
    if (mine.length) {
      const col = cell % GRID,
        row = (cell / GRID) | 0,
        ox = col * RS,
        oy = row * RS;
      // Road network: each town links to its nearest already-connected neighbour (a spanning tree of short routes).
      const linked = [mine[0]];
      for (const t of mine.slice(1)) {
        const to = linked.reduce((a, u) => (Math.hypot(u.tx - t.tx, u.ty - t.ty) < Math.hypot(a.tx - t.tx, a.ty - t.ty) ? u : a));
        add(t.tx, t.ty + 3, to.tx, to.ty + 3);
        linked.push(t);
      }
      const near = (x, y) => mine.reduce((a, t) => (Math.hypot(t.tx - x, t.ty - y) < Math.hypot(a.tx - x, a.ty - y) ? t : a));
      const ends = [];
      if (col > 0) ends.push([ox + 4, oy + this.bridgeV[col][row]]);
      if (col < GRID - 1) ends.push([ox + RS - 1, oy + this.bridgeV[col + 1][row]]);
      if (row > 0) ends.push([ox + this.bridgeH[row][col], oy + 4]);
      if (row < GRID - 1) ends.push([ox + this.bridgeH[row + 1][col], oy + RS - 1]);
      for (const [bx, by] of ends) {
        const t = near(bx, by);
        add(bx, by, t.tx, t.ty + 3);
      }
    }
    plan = { cell, roads };
    this._regionPlans[cell] = plan;
    return plan;
  }

  // Walk one road with its own seed-mixed stream; the carved path is 2x2 PATH stamps (never over BUILD) clipped to the map interior.
  _roadRng(cell, idx) {
    return rng(hash32(this.seed, 'road', cell, idx));
  }

  _stampRegionOverlay(cell, m, x0, y0, x1, y1) {
    const mine = this._cellTowns[cell];
    if (!mine || !mine.length) return;
    for (const t of mine) {
      const px0 = Math.max(x0, t.tx - 6),
        px1 = Math.min(x1, t.tx + 6),
        py0 = Math.max(y0, t.ty - 5),
        py1 = Math.min(y1, t.ty + 5);
      for (let y = py0; y <= py1; y++) {
        const row = (y - y0) * CH - x0;
        for (let x = px0; x <= px1; x++) m.set(row + x, T.PATH);
      }
      const bx0 = Math.max(x0, t.tx - 2),
        bx1 = Math.min(x1, t.tx + 1),
        by0 = Math.max(y0, t.ty - 3),
        by1 = Math.min(y1, t.ty - 1);
      for (let y = by0; y <= by1; y++) {
        const row = (y - y0) * CH - x0;
        for (let x = bx0; x <= bx1; x++) m.set(row + x, T.BUILD);
      }
    }
    for (const rd of this._regionPlan(cell).roads) {
      if (rd.maxX + 1 < x0 || rd.minX > x1 || rd.maxY + 1 < y0 || rd.minY > y1) continue;
      const rr = this._roadRng(cell, rd.idx);
      let x = rd.x0,
        y = rd.y0;
      const tx1 = rd.x1,
        ty1 = rd.y1;
      for (let s = 0; s < 8000 && (Math.abs(tx1 - x) > 1 || Math.abs(ty1 - y) > 1); s++) {
        if (rr() < 0.5 ? x !== tx1 : y === ty1) x += Math.sign(tx1 - x);
        else y += Math.sign(ty1 - y);
        if (!(x > 3 && y > 3 && x < MAP - 4 && y < MAP - 4)) continue;
        if (x + 1 < x0 || x > x1 || y + 1 < y0 || y > y1) continue;
        for (let d = 0; d < 4; d++) {
          const dx = x + (d & 1),
            dy = y + (d >> 1);
          if (dx < x0 || dx > x1 || dy < y0 || dy > y1) continue;
          const i = (dy - y0) * CH + (dx - x0);
          if (m.get(i) !== T.BUILD) m.set(i, T.PATH);
        }
      }
    }
  }

  /**
   * BR-MAP-S2: the town/road overlay map for chunk (cx, cy) [local index -> tile], built on demand from the
   * town registry and lazily walked road plans, then cached bounded at maxOverlays. Chunk, region, stamp and
   * walk order never change the result; evicted overlays rebuild identically on the next access.
   */
  overlayFor(cx, cy) {
    const k = cx * 4096 + cy;
    let m = this.overlay.get(k);
    if (m && this._overlayReady.has(k)) return m;
    if (!m) {
      m = new Map();
      this.overlay.set(k, m);
    }
    const x0 = cx * CH,
      y0 = cy * CH,
      x1 = x0 + CH - 1,
      y1 = y0 + CH - 1;
    const c0 = Math.max(0, Math.min(GRID - 1, Math.floor(x0 / RS))),
      c1 = Math.max(0, Math.min(GRID - 1, Math.floor(x1 / RS)));
    const r0 = Math.max(0, Math.min(GRID - 1, Math.floor(y0 / RS))),
      r1 = Math.max(0, Math.min(GRID - 1, Math.floor(y1 / RS)));
    for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) this._stampRegionOverlay(row * GRID + col, m, x0, y0, x1, y1);
    this._overlayReady.add(k);
    if (this.overlay.size > this.maxOverlays) {
      const oldest = this.overlay.keys().next().value;
      if (oldest !== undefined) {
        this.overlay.delete(oldest);
        this._overlayReady.delete(oldest);
      }
    }
    return m;
  }

  /** Biome id at the centre of chunk (cx, cy)'s landmark feature (null when features are off or the chunk has none). */
  featureBiome(cx, cy) {
    if (!this.features) return null;
    const meta = featureFor(this.seed, cx, cy);
    if (!meta) return null;
    return this.biomeAt(cx * CH + meta.lx, cy * CH + meta.ly);
  }

  /** The hashed landmark feature for a chunk, or null (pure seed + chunk coords; kind table chosen by the chunk's biome). */
  chunkFeature(cx, cy) {
    const biome = this.featureBiome(cx, cy);
    return biome === null ? null : featureFor(this.seed, cx, cy, biome);
  }

  chunk(cx, cy) {
    const k = cx * 4096 + cy;
    let c = this.chunks.get(k);
    if (c) return c;
    c = new Uint8Array(CH * CH * 2);
    const CH2 = CH * CH;
    const ov = this.overlayFor(cx, cy);
    const feat = this.features ? this.chunkFeature(cx, cy) : null;
    for (let ly = 0; ly < CH; ly++) {
      const ty = cy * CH + ly;
      for (let lx = 0; lx < CH; lx++) {
        const i = ly * CH + lx,
          tx = cx * CH + lx;
        const p = this._baseAt(tx, ty);
        c[i] = p & 255;
        c[CH2 + i] = p >> 8;
      }
    }
    if (feat) {
      const rx = feat.r,
        ry = feat.r * feat.aspect;
      const lx0 = Math.max(0, Math.ceil(feat.lx - rx)),
        lx1 = Math.min(CH - 1, Math.floor(feat.lx + rx));
      const ly0 = Math.max(0, Math.ceil(feat.ly - ry)),
        ly1 = Math.min(CH - 1, Math.floor(feat.ly + ry));
      for (let ly = ly0; ly <= ly1; ly++) {
        const ty = cy * CH + ly;
        for (let lx = lx0; lx <= lx1; lx++) {
          if (!inFeature(feat, lx, ly)) continue;
          const i = ly * CH + lx;
          if (ov.has(i)) continue;
          const t = c[i];
          if (!FEATURE_SOFT.has(t)) continue;
          if (feat.kind === 'pond' && pondBlocked(c, ov, i, lx, ly)) continue;
          c[i] = landmarkTile(feat, t, cx * CH + lx, ty, this.seed, c[CH2 + i]);
        }
      }
    }
    // Stamped town/road tiles always win over base terrain and features.
    for (const [i, t] of ov) c[i] = t;
    this.chunks.set(k, c);
    // Bounded chunk cache: evict the oldest generated chunk once the LRU cap is exceeded.
    if (this.chunks.size > this.maxChunks) {
      const oldest = this.chunks.keys().next().value;
      if (oldest !== undefined) this.chunks.delete(oldest);
    }
    return c;
  }

  tile(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP) return T.TREE;
    return this.chunk((tx / CH) | 0, (ty / CH) | 0)[(ty % CH) * CH + (tx % CH)];
  }
  biome(tx, ty) {
    tx = Math.min(MAP - 1, Math.max(0, tx));
    ty = Math.min(MAP - 1, Math.max(0, ty));
    return this.chunk((tx / CH) | 0, (ty / CH) | 0)[CH * CH + (ty % CH) * CH + (tx % CH)];
  }

  // Low-res terrain for minimaps without generating every chunk: one sample per `step` tiles, roads included.
  // BR-MAP-S2: samples base terrain through the on-demand fields and marks only step-aligned town/road stamps,
  // so neither the chunk cache nor the per-chunk overlay cache is filled by an overview.
  overview(step = 16) {
    const n = (MAP / step) | 0,
      out = new Uint8Array(n * n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) out[y * n + x] = this._baseAt(x * step, y * step) & 255;
    const ov = new Uint8Array(n * n);
    const mark = (tx, ty, v) => {
      if (tx < 0 || ty < 0 || tx >= MAP || ty >= MAP || tx % step !== 0 || ty % step !== 0) return;
      const idx = (ty / step) * n + tx / step;
      if (v === 2 || ov[idx] !== 2) ov[idx] = v;
    };
    for (let cell = 0; cell < GRID * GRID; cell++) {
      const mine = this._cellTowns[cell];
      if (!mine) continue;
      for (const t of mine) {
        for (let dy = -5; dy <= 5; dy++) for (let dx = -6; dx <= 6; dx++) mark(t.tx + dx, t.ty + dy, 1);
        for (let dy = -3; dy <= -1; dy++) for (let dx = -2; dx <= 1; dx++) mark(t.tx + dx, t.ty + dy, 2);
      }
    }
    for (let cell = 0; cell < GRID * GRID; cell++) {
      for (const rd of this._regionPlan(cell).roads) {
        const rr = this._roadRng(cell, rd.idx);
        let x = rd.x0,
          y = rd.y0;
        const x1 = rd.x1,
          y1 = rd.y1;
        for (let s = 0; s < 8000 && (Math.abs(x1 - x) > 1 || Math.abs(y1 - y) > 1); s++) {
          if (rr() < 0.5 ? x !== x1 : y === y1) x += Math.sign(x1 - x);
          else y += Math.sign(y1 - y);
          if (!(x > 3 && y > 3 && x < MAP - 4 && y < MAP - 4)) continue;
          const xr = x % step,
            yr = y % step;
          if ((xr === 0 || xr === step - 1) && (yr === 0 || yr === step - 1)) {
            for (let j = 0; j < 2; j++)
              for (let i = 0; i < 2; i++) {
                const sx = x + i,
                  sy = y + j;
                if (sx % step || sy % step) continue;
                const idx = (sy / step) * n + sx / step;
                if (ov[idx] !== 2) ov[idx] = 1;
              }
          }
        }
      }
    }
    for (let i = 0; i < out.length; i++) if (ov[i]) out[i] = ov[i] === 2 ? T.BUILD : T.PATH;
    return { n, step, tiles: out };
  }
}
