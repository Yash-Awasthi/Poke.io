// The endless world: an unlimited grid of lands, each a full WorldMap with its own seed. A land answers for tiles
// beyond its own edge by asking its neighbour, so the ground is already right on both sides when a player walks over.
import { B, CH, MAP, T, WorldMap } from './map.js';
import { hash32 } from './chunkgen.js';

export const FRONTIER = 2;

/** Seed of the land at (sx, sy). The starting land keeps the run's own seed. */
export const landSeed = (base, sx, sy) => (sx || sy ? hash32(base, 'land', sx, sy) : base);

export class EndlessMap extends WorldMap {
  constructor(base, sx = 0, sy = 0, opts = {}) {
    super(landSeed(base, sx, sy), opts);
    this.baseSeed = base;
    this.sx = sx;
    this.sy = sy;
    this.endless = true;
    this.near = new Map();
  }

  neighbour(dx, dy) {
    const k = dx + ',' + dy;
    let m = this.near.get(k);
    if (!m) this.near.set(k, (m = new EndlessMap(this.baseSeed, this.sx + dx, this.sy + dy, { features: this.features })));
    return m;
  }

  // A walkable road runs along every border, so terrain can never wall a land off.
  _baseAt(x, y) {
    if (x < FRONTIER || y < FRONTIER || x >= MAP - FRONTIER || y >= MAP - FRONTIER) return T.PATH | (B.ROUTE << 8);
    if (x >= 3 && y >= 3 && x < MAP - 3 && y < MAP - 3) return super._baseAt(x, y);
    return T.GRASS | (B.ROUTE << 8);
  }

  _at(tx, ty, layer) {
    const dx = Math.floor(tx / MAP),
      dy = Math.floor(ty / MAP);
    if (dx || dy) return this.neighbour(dx, dy)._at(tx - dx * MAP, ty - dy * MAP, layer);
    return this.chunk((tx / CH) | 0, (ty / CH) | 0)[layer + (ty % CH) * CH + (tx % CH)];
  }
  tile(tx, ty) {
    return this._at(tx, ty, 0);
  }
  biome(tx, ty) {
    return this._at(tx, ty, CH * CH);
  }
}
