// WorldStory: regional relics and lore mixed into World (BR-STORY, item 21).
// Relic placement is a pure seed hash (shared/story.js); discovery, rewards and lore lines draw no main-RNG values.
import { REGIONS } from './util.js';
import { RELIC, RELIC_FEED, hash32 } from '../story.js';

export function WorldStory(Base) {
  return class extends Base {
    /** Discover any regional relic within range of a living human player; returns the newly found list. */
    stepRelics(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.over || this.mode === 'br') return null;
      if (!Array.isArray(this.relics) || !this.relics.length) return null;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
      if (!Array.isArray(p.relics)) p.relics = [];
      const found = [];
      for (const r of this.relics) {
        if (!r || p.relics.includes(r.id)) continue;
        if (Math.hypot(p.x - r.x, p.y - r.y) > r.radius) continue;
        p.relics.push(r.id);
        const refLvl = Math.min(RELIC.expCapLvl, Math.max(1, p.lvl || 5));
        if (typeof this.gain === 'function') this.gain(p, this.lvlChunk({ lvl: refLvl }) * RELIC.expMul);
        if (p.relics.length % RELIC.candyEvery === 0) this.spawnOrb('rare-candy', p.x + 30, p.y);
        const rn = REGIONS[r.region]?.n || '';
        const line = RELIC_FEED.found(p.name || 'A trainer', r.n, rn);
        this.fx.push({ k: 'txt', id: p.id, s: line });
        // Share the relic's lore line once in the feed alongside the personal found line.
        this.fx.push({ k: 'feed', s: RELIC_FEED.lore(r.lore) });
        if (p.relics.length >= this.relics.length) this.fx.push({ k: 'feed', s: RELIC_FEED.complete(p.name || 'A trainer') });
        found.push(r);
      }
      return found.length ? found : null;
    }
    /** Search for the nearest undiscovered relic to (x, y) within maxDist; returns { relic, distance } or null. */
    nearestRelic(p, maxDist = Infinity) {
      if (!Array.isArray(this.relics)) return null;
      const have = new Set(Array.isArray(p?.relics) ? p.relics : []);
      let best = null,
        bd = maxDist;
      for (const r of this.relics) {
        if (!r || have.has(r.id)) continue;
        const d = Math.hypot(r.x - (p?.x ?? 0), r.y - (p?.y ?? 0));
        if (d < bd) {
          bd = d;
          best = r;
        }
      }
      return best ? { relic: best, distance: bd } : null;
    }
  };
}
// Keep hash32 re-exported for consumers that import the mixin module directly.
export { hash32 };
