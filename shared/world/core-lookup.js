// WorldCoreLookup: terrain, biome, climate, anchor and orb lookups, mixed into World by sim.js.
import { CELL, HELD, MAP, NEAR, REGIONS, RS, SOLID, T, TILE, WORLD, clamp } from './util.js';
import { climateAt as climateForTile, seasonPhase } from '../climates.js';

/**
 * Map, biome, climate, anchor and orb lookups for the World chain.
 * @param {new (...args: any[]) => any} Base
 */
export function WorldCoreLookup(Base) {
  return class extends Base {
    tile(x, y) {
      return this.world.tile(Math.floor(x / TILE), Math.floor(y / TILE));
    }
    biomeAt(x, y) {
      return this.world.biome((x / TILE) | 0, (y / TILE) | 0);
    }
    // BR-CLIMATE: pure per-tile climate id from the seed, tile coordinates and local biome (no RNG, no stored grid).
    climateAt(x, y) {
      const tx = clamp((x / TILE) | 0, 0, MAP - 1),
        ty = clamp((y / TILE) | 0, 0, MAP - 1);
      // BR-CLIMATE-S2: seasonal drift is a pure function of world time (no RNG), so climate stays deterministic.
      return climateForTile(this.world.seed, tx, ty, this.world.biome(tx, ty), seasonPhase(this.time)).id;
    }
    regionOf(x, y) {
      return this.world.regionAt(clamp((x / TILE) | 0, 0, MAP - 1), clamp((y / TILE) | 0, 0, MAP - 1));
    }
    // Living things cluster around anchors (humans, or bots when nobody is playing) so the huge world stays lively where it matters.
    anchors() {
      const t = this.time;
      if (this.anchorT !== t) {
        this.anchorT = t;
        const humans = [...this.players.values()].filter(p => !p.bot && !p.dead);
        this.anchorList = humans.length ? humans : [...this.players.values()].filter(p => p.bot && !p.wild && !p.npc && !p.dead).slice(0, 3);
      }
      return this.anchorList;
    }
    nearAnchor(x, y, d) {
      return this.anchors().some(a => Math.abs(a.x - x) < d && Math.abs(a.y - y) < d);
    }
    nearSpot(p, x, y, r0, r1) {
      for (let i = 0; i < 60; i++) {
        const a = this.rand() * Math.PI * 2,
          d = r0 + this.rand() * (r1 - r0),
          sx = clamp(x + Math.cos(a) * d, TILE * 4, WORLD - TILE * 4),
          sy = clamp(y + Math.sin(a) * d, TILE * 4, WORLD - TILE * 4);
        if (!this.solid(p, sx, sy) && this.tile(sx, sy) !== T.LAVA && this.inZone(sx, sy, 60)) return [sx, sy];
      }
      return null;
    }
    spotNearAnchor(p, r0 = 900, r1 = NEAR) {
      const a = this.pick(this.anchors());
      return (a && this.nearSpot(p, a.x, a.y, r0, r1)) || this.freeSpot(p);
    }
    // Home region of a species = the region of the generation that introduced it.
    speciesRegion(sp) {
      const id = this.d.pokemon[this.d.species[sp].base].id;
      return Math.max(
        0,
        REGIONS.findIndex(r => r.gen.some(([lo, hi]) => id >= lo && id <= hi)),
      );
    }
    nearTown(x, y, d = 170) {
      return this.towns.find(t => Math.hypot(t.x - x, t.y - y) < d);
    }
    lavaSafe(p) {
      return p.types.includes('fire') || p.types.includes('flying') || !!p.A.hover;
    }
    solid(p, x, y) {
      if (typeof this.featurePass === 'function' && this.featurePass('arena-props', 'blocked', { p, x, y }) === true) return true;
      if (typeof this.featurePass === 'function' && this.featurePass('field-permits', 'cross', { p, x, y, t: this.tile(x, y) }) === true) return false;
      const t = this.tile(x, y);
      return SOLID.has(t) || (t === T.WATER && !p?.swim) || (t === T.LAVA && (!p || (p.bot && !this.lavaSafe(p))));
    }
    expAt(sp, lvl) {
      return this.d.growth[this.d.species[sp].g][lvl];
    }
    spName(p) {
      return this.d.species[p.sp].n;
    }
    label(p) {
      return p.boss ? `Legendary ${this.spName(p)}` : p.wild ? `Wild ${this.spName(p)}` : `${p.name}'s ${this.spName(p)}`;
    }
    abName(p) {
      return this.d.abilities?.[p.ab]?.n || p.ab;
    }
    held(p) {
      return HELD[p.item] || {};
    }
    trainers() {
      return [...this.players.values()].filter(p => !p.wild && !p.npc);
    }
    crowded(p, x, y, d) {
      for (const q of this.players.values()) if (q !== p && !q.dead && !q.wild && Math.hypot(q.x - x, q.y - y) < d) return true;
      return false;
    }
    inZone(x, y, margin = 0) {
      const z = this.zone;
      return !z || Math.hypot(x - z.x, y - z.y) < z.r - margin;
    }
    freeSpot(p, prefer, region) {
      if (this.zone) return this.nearSpot(p, this.zone.x, this.zone.y, 0, this.zone.r - 100) || [this.zone.x, this.zone.y];
      if (region === undefined) region = (this.rand() * REGIONS.length) | 0;
      const [ox, oy] = this.world.regionBox(region),
        span = RS;
      for (let i = 0; i < 200; i++) {
        const x = TILE * (ox + 8 + this.rand() * (span - 16)),
          y = TILE * (oy + 8 + this.rand() * (span - 16));
        if (this.solid(p, x, y) || this.tile(x, y) === T.LAVA) continue;
        if (i < 160 && !this.inZone(x, y, 60)) continue;
        if (prefer !== undefined && i < 80 && this.tile(x, y) !== prefer) continue;
        if (p && !p.wild && i < 120 && this.crowded(p, x, y, 700)) continue;
        return [x, y];
      }
      return this.zone ? [this.zone.x, this.zone.y] : [WORLD / 2, WORLD / 2];
    }
    spawnOrb(k, x, y, v = 1) {
      const o = { id: this.oid++, k, x, y, v };
      if (!k) {
        o.k = this.rollItem();
        [o.x, o.y] = this.spotNearAnchor(null, 150, NEAR);
        o.a = 1;
        this.ambient++;
      }
      o.x = Math.round(clamp(o.x, TILE * 3, WORLD - TILE * 3));
      o.y = Math.round(clamp(o.y, TILE * 3, WORLD - TILE * 3));
      o.ck = ((o.x / CELL) | 0) * 1000 + ((o.y / CELL) | 0);
      if (!this.og.has(o.ck)) this.og.set(o.ck, new Set());
      this.og.get(o.ck).add(o);
      this.orbs.set(o.id, o);
      this.added.push(o);
    }
    removeOrb(o) {
      this.orbs.delete(o.id);
      this.og.get(o.ck)?.delete(o);
      this.removed.push(o.id);
      if (o.a) this.ambient--;
    }
    // Orbs live in a coarse grid so pickups and bot foraging only look at nearby cells.
    *orbsNear(x, y, rad) {
      const x0 = ((x - rad) / CELL) | 0,
        x1 = ((x + rad) / CELL) | 0,
        y0 = ((y - rad) / CELL) | 0,
        y1 = ((y + rad) / CELL) | 0;
      for (let cx = Math.max(0, x0); cx <= x1; cx++)
        for (let cy = Math.max(0, y0); cy <= y1; cy++) {
          const b = this.og.get(cx * 1000 + cy);
          if (b) yield* b;
        }
    }
  };
}
