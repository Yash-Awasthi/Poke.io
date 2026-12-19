import { TILE, T } from '/shared/sim.js';
import { TREES, MAP } from '/shared/map.js';
import { chunkProps, PROP_CHUNK } from '/shared/chunkgen.js';
import { FX_TOKENS } from './fx-theme.js';
import { BASE_OF_BIOME, EDGE } from './terrain-palette.js';
import { bakeChunkCanvas, edgeRects, drawEdges, chunkKey, coordHash, CHUNK_TILES, CHUNK_PX } from './terrain-tiles.js';

// BR-MAP-S2: chunk-local ambient ground props drawn over wild ground only; colours come from FX_TOKENS.
const PROP_GROUND = new Set([T.GRASS, T.TALL, T.FLOWER, T.SAND, T.SNOW, T.HILL, T.ASH, T.MUD, T.DEADGRASS, T.SWAMP, T.CAVE, T.ICE]);
const PROP_COLORS = Object.freeze({
  pebble: FX_TOKENS.resist,
  tuft: FX_TOKENS.heal,
  bloom: FX_TOKENS.capture,
  mushroom: FX_TOKENS.super,
  shell: FX_TOKENS.paper,
  ember: FX_TOKENS.level,
});
const PROP_DRAW_MAX = 96;
const PROP_CACHE_MAX = 256;

/** @param {new (...args: any[]) => any} Base */
export function RendererTerrain(Base) {
  return class extends Base {
    // BR-MAP-S2: chunk-local ambient ground props (pure hashes from shared/chunkgen.js) drawn on wild ground under entities.
    drawChunkProps(g, x0, x1, y0, y1) {
      const world = this.world;
      if (!world || typeof world.tile !== 'function') return 0;
      const seed = world.seed ?? 0;
      const cx0 = Math.floor(x0 / PROP_CHUNK),
        cx1 = Math.floor(x1 / PROP_CHUNK),
        cy0 = Math.floor(y0 / PROP_CHUNK),
        cy1 = Math.floor(y1 / PROP_CHUNK);
      let drawn = 0;
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cx = cx0; cx <= cx1; cx++) {
          const key = cx * 4096 + cy;
          let list = this.chunkPropsCache.get(key);
          if (!list) {
            list = chunkProps(seed, cx, cy);
            this.chunkPropsCache.set(key, list);
            if (this.chunkPropsCache.size > PROP_CACHE_MAX) this.chunkPropsCache.clear();
          }
          for (const p of list) {
            if (drawn >= PROP_DRAW_MAX) {
              g.globalAlpha = 1;
              return drawn;
            }
            const tx = cx * PROP_CHUNK + p.lx,
              ty = cy * PROP_CHUNK + p.ly;
            if (tx < x0 || tx > x1 || ty < y0 || ty > y1) continue;
            if (!PROP_GROUND.has(world.tile(tx, ty))) continue;
            const ox = tx * TILE + 7 + p.variant * 4,
              oy = ty * TILE + 9 + ((p.variant * 5) & 7);
            g.fillStyle = PROP_COLORS[p.kind] || FX_TOKENS.paper;
            g.globalAlpha = 0.75;
            if (p.kind === 'bloom') {
              g.fillRect(ox, oy, 2, 2);
              g.fillRect(ox + 3, oy + 2, 2, 2);
            } else if (p.kind === 'tuft') {
              g.fillRect(ox, oy, 1, 4);
              g.fillRect(ox + 2, oy - 1, 1, 5);
              g.fillRect(ox + 4, oy, 1, 4);
            } else if (p.kind === 'pebble') {
              g.fillRect(ox, oy, 4, 2);
              g.fillRect(ox + 1, oy - 1, 2, 1);
            } else if (p.kind === 'mushroom') {
              g.fillRect(ox + 1, oy + 1, 2, 3);
              g.fillRect(ox, oy, 4, 2);
            } else if (p.kind === 'shell') {
              g.fillRect(ox, oy, 4, 2);
              g.fillRect(ox + 1, oy - 1, 2, 1);
            } else {
              g.fillRect(ox, oy, 2, 2);
              g.fillRect(ox + 1, oy - 1, 1, 1);
            }
            drawn++;
            this.stats.props = (this.stats.props || 0) + 1;
          }
        }
      }
      g.globalAlpha = 1;
      return drawn;
    }

    drawTerrainChunks(g, x0, x1, y0, y1, cx, cy) {
      const seed = this.world.seed ?? 0;
      const ccx0 = Math.floor(x0 / CHUNK_TILES),
        ccx1 = Math.floor(x1 / CHUNK_TILES),
        ccy0 = Math.floor(y0 / CHUNK_TILES),
        ccy1 = Math.floor(y1 / CHUNK_TILES);
      let bakeLeft = this.firstChunkFrame ? Infinity : 1;
      for (let ccy = ccy0; ccy <= ccy1; ccy++) {
        for (let ccx = ccx0; ccx <= ccx1; ccx++) {
          const key = chunkKey(seed, ccx, ccy);
          let ch = this.terrainChunks.get(key);
          if (!ch && bakeLeft > 0) {
            const t0 = performance.now();
            try {
              ch = bakeChunkCanvas(this.world, ccx, ccy, this.tiles);
            } catch {
              ch = null;
            }
            const ms = performance.now() - t0;
            if (ch) {
              this.terrainChunks.set(key, ch);
              this.stats.chunkBuilds++;
              this.stats.lastChunkBuildMs = Math.max(this.stats.lastChunkBuildMs, ms);
              bakeLeft--;
            }
          }
          if (ch) {
            g.drawImage(ch.canvas, ccx * CHUNK_PX, ccy * CHUNK_PX);
            this.stats.chunkBlits++;
          } else {
            const tx0 = Math.max(x0, ccx * CHUNK_TILES),
              tx1 = Math.min(x1, ccx * CHUNK_TILES + CHUNK_TILES - 1),
              ty0 = Math.max(y0, ccy * CHUNK_TILES),
              ty1 = Math.min(y1, ccy * CHUNK_TILES + CHUNK_TILES - 1);
            for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) this.drawTileInline(g, tx, ty);
          }
        }
      }
      // LRU cap 40: evict the chunk farthest from the camera chunk.
      while (this.terrainChunks.size > 40) {
        const ctx = cx / TILE / CHUNK_TILES,
          cty = cy / TILE / CHUNK_TILES;
        let farKey = null,
          farD = -1;
        for (const [key, ch] of this.terrainChunks) {
          const part = key.split(':').pop() || '0,0';
          const [qx, qy] = part.split(',').map(Number);
          const d = Math.hypot(qx + 0.5 - ctx, qy + 0.5 - cty);
          if (d > farD) {
            farD = d;
            farKey = key;
          }
          void ch;
        }
        if (farKey === null) break;
        this.terrainChunks.delete(farKey);
      }
    }

    drawTileInline(g, tx, ty) {
      const t = this.world.tile(tx, ty);
      const v = this.tiles[t] || this.tiles[T.GRASS];
      if (!v) return;
      const under = v.under;
      let base = null;
      if (under === 'biome') {
        const bi = typeof this.world.biome === 'function' ? this.world.biome(tx, ty) : 0;
        const idx = Math.max(0, Math.min(BASE_OF_BIOME.length - 1, bi | 0));
        base = this.tiles[BASE_OF_BIOME[idx]]?.frames?.[0] || null;
      } else if (typeof under === 'number') base = this.tiles[under]?.frames?.[0] || null;
      if (base) {
        g.drawImage(base, tx * TILE, ty * TILE, TILE, TILE);
        this.stats.tileBlits++;
      }
      const frames = v.frames;
      if (frames && frames.length) {
        g.drawImage(frames[coordHash(tx, ty) & (frames.length - 1)] || frames[0], tx * TILE, ty * TILE, TILE, TILE);
        this.stats.tileBlits++;
      }
      if (v.edge !== EDGE.NONE) {
        const n = this.world.tile(tx, ty - 1),
          e = this.world.tile(tx + 1, ty),
          s = this.world.tile(tx, ty + 1),
          w = this.world.tile(tx - 1, ty);
        drawEdges(g, tx * TILE, ty * TILE, edgeRects(t, n, e, s, w));
      }
    }

    drawTerrainInline(g, x0, x1, y0, y1) {
      for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) this.drawTileInline(g, tx, ty);
    }

    // Trees knocked by a shake effect wobble on top of the cached terrain for 0.5 s.
    drawTreeShakes(g, x0, x1, y0, y1, now) {
      if (!this.shakes.size) return;
      for (const [key, t0] of this.shakes) {
        const age = now - t0;
        if (!(age >= 0 && age < 0.5)) continue;
        const ty = Math.floor(key / MAP),
          tx = key - ty * MAP;
        if (tx < x0 || tx > x1 || ty < y0 || ty > y1) continue;
        const t = this.world.tile(tx, ty);
        if (!TREES.has(t)) continue;
        const v = this.tiles[t];
        if (!v || !v.frames || !v.frames.length) continue;
        const off = Math.sin(age * 50) * 3 * (1 - age * 2);
        if (!off) continue;
        const base = this.tiles[BASE_OF_BIOME[0]]?.frames?.[0];
        if (base) g.drawImage(base, tx * TILE, ty * TILE, TILE, TILE);
        g.drawImage(v.frames[0], tx * TILE + off, ty * TILE, TILE, TILE);
        this.stats.tileBlits += 2;
      }
    }
  };
}
