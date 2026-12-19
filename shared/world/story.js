// WorldStory: regional relics, lore, keeper hints, relic trading and regional mystery chains mixed into World
// (BR-STORY + BR-STORY-S2, item 21). Relic placement is a pure seed hash (shared/story.js); discovery, lore,
// hints, trades and mystery rewards draw no main-RNG values.
import { REGIONS } from './util.js';
import { RELIC, RELIC_FEED, RELICS, STORY, MYSTERY_STEPS, MYSTERIES, compassDir, hash32 } from '../story.js';
import { SITE_COUNT_PER_REGION } from '../sites.js';

const PACE = 32; // world pixels per pace used in keeper hint distances

export function WorldStory(Base) {
  return class extends Base {
    /** Living human player in an unfinished, non-BR world, not in a duel or race (hints and relic trades). */
    storyReady(p) {
      return !!p && !p.dead && !p.wild && !p.npc && !p.bot && !this.over && this.mode !== 'br' && !p.duel && !p.race;
    }
    /** Lazily created per-region mystery progress array (0..3 steps for each of the 25 regions). */
    storyMyst(p) {
      if (!Array.isArray(p.myst) || p.myst.length !== RELIC.count) {
        const prev = Array.isArray(p.myst) ? p.myst : [];
        p.myst = Array.from({ length: RELIC.count }, (_, i) => {
          const v = Number(prev[i]);
          return Number.isFinite(v) ? Math.max(0, Math.min(STORY.steps, Math.floor(v))) : 0;
        });
      }
      return p.myst;
    }
    /** Discover any regional relic within range of a living human player; returns the newly found list. */
    stepRelics(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.over || this.mode === 'br') return null;
      if (!Array.isArray(this.relics) || !this.relics.length) return null;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
      // Spawn protection or a catch duel pauses relic discovery, matching hidden sites.
      if (p.prot > 0 || p.duel) return null;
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
        // BR-STORY-S2: positioned LAN feed line so other trainers see who found which relic and where.
        this.fx.push({ k: 'feed', s: line, x: Math.round(p.x), y: Math.round(p.y) });
        // Share the relic's lore line once in the feed alongside the personal found line.
        this.fx.push({ k: 'feed', s: RELIC_FEED.lore(r.lore) });
        // Chapter 1 of the region's mystery chain starts the moment its relic is uncovered.
        const myst = this.storyMyst(p);
        if (myst[r.region] < 1) myst[r.region] = 1;
        if (p.relics.length >= this.relics.length) this.fx.push({ k: 'feed', s: RELIC_FEED.complete(p.name || 'A trainer') });
        found.push(r);
      }
      return found.length ? found : null;
    }
    /** Complete chapter 3 of any regional mystery whose relic clue was studied by a keeper and whose region site is discovered. */
    stepMysteries(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.over || this.mode === 'br') return null;
      if (!Array.isArray(this.relics) || !this.relics.length) return null;
      if (!Array.isArray(p.myst) || p.myst.length !== RELIC.count) return null;
      if (!Array.isArray(p.disc) || !p.disc.length) return null;
      const done = [];
      for (let r = 0; r < RELIC.count; r++) {
        if (p.myst[r] !== 2) continue;
        if (!p.disc.some(id => Number.isInteger(id) && id >= 0 && Math.floor(id / SITE_COUNT_PER_REGION) === r)) continue;
        p.myst[r] = 3;
        const refLvl = Math.min(RELIC.expCapLvl, Math.max(1, p.lvl || 5));
        if (typeof this.gain === 'function') this.gain(p, this.lvlChunk({ lvl: refLvl }) * STORY.mysteryExpMul);
        const rn = REGIONS[r]?.n || '';
        const epilogue = MYSTERIES[r]?.epilogue || '';
        this.fx.push({ k: 'relic', id: p.id, s: RELIC_FEED.mysteryDone(rn, epilogue) });
        this.fx.push({ k: 'feed', s: RELIC_FEED.mysteryAnnounce(p.name || 'A trainer', rn), x: Math.round(p.x), y: Math.round(p.y) });
        done.push(r);
      }
      return done.length ? done : null;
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
    /**
     * Ask a nearby town keeper (gym leader, league champion or wanderer) for a hint toward the nearest
     * undiscovered relic using nearestRelic. A keeper in the region of a relic you carry also advances that
     * region's mystery chain from chapter 1 to chapter 2. Returns the hint result or null when refused.
     */
    relicHint(p, npcId) {
      if (!this.storyReady(p)) return null;
      if (!Array.isArray(this.relics) || !this.relics.length) return null;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
      const q = this.players.get(npcId);
      if (!q || q === p || !q.npc || q.dead) return null;
      if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return null;
      if (Math.hypot(q.x - p.x, q.y - p.y) > STORY.hintRange) return null;
      const keeper = q.name || 'Keeper';
      const since = Number.isFinite(p.hintAt) ? this.time - p.hintAt : Infinity;
      if (since < STORY.hintCd) {
        this.fx.push({ k: 'relic', id: p.id, s: RELIC_FEED.hintCool(keeper, STORY.hintCd - since) });
        return null;
      }
      p.hintAt = this.time;
      const near = this.nearestRelic(p, Infinity);
      const region = Number.isInteger(q.npc.region) && q.npc.region >= 0 && q.npc.region < RELIC.count ? q.npc.region : this.regionOf(q.x, q.y);
      let advanced = 0;
      if (Array.isArray(p.relics) && p.relics.includes(region)) {
        const myst = this.storyMyst(p);
        if (myst[region] === 1) {
          myst[region] = 2;
          advanced = 2;
          this.fx.push({ k: 'relic', id: p.id, s: RELIC_FEED.mysteryStep(REGIONS[region]?.n || '', 2, STORY.steps, MYSTERY_STEPS[1].label) });
        }
      }
      if (!near) {
        this.fx.push({ k: 'relic', id: p.id, s: RELIC_FEED.hintNone(keeper) });
        this.stepMysteries(p);
        return { relic: null, distance: Infinity, dir: 'none', paces: 0, region, keeper, advanced };
      }
      const rel = near.relic;
      const dir = compassDir(rel.x - p.x, rel.y - p.y);
      const paces = Math.max(1, Math.round(near.distance / PACE));
      this.fx.push({ k: 'relic', id: p.id, s: RELIC_FEED.hint(keeper, REGIONS[rel.region]?.n || '', dir, paces) });
      this.stepMysteries(p);
      return { relic: rel, distance: near.distance, dir, paces, region: rel.region, keeper, advanced };
    }
    /**
     * Swap one regional relic with a nearby trainer: each side gives its lowest-id relic the other lacks and
     * receives the other's. Shares the 15 s trade cooldown with partner trading; pays no EXP and draws no RNG.
     */
    relicTrade(p, id) {
      if (!this.storyReady(p)) return false;
      if (!Array.isArray(this.relics) || !this.relics.length) return false;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
      if ((p.tradeCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: RELIC_FEED.tradeCool(p.tradeCd) });
        return false;
      }
      const q = this.players.get(id);
      if (!q || q === p || !this.storyReady(q) || !Number.isFinite(q.x) || !Number.isFinite(q.y) || Math.hypot(q.x - p.x, q.y - p.y) > STORY.tradeRange) {
        this.fx.push({ k: 'txt', id: p.id, s: RELIC_FEED.tradeFar() });
        return false;
      }
      if ((q.tradeCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: RELIC_FEED.tradeCool(q.tradeCd) });
        return false;
      }
      const mine = Array.isArray(p.relics) ? p.relics : [];
      const theirs = Array.isArray(q.relics) ? q.relics : [];
      const give = mine.find(r => Number.isInteger(r) && r >= 0 && r < RELIC.count && !theirs.includes(r));
      const take = theirs.find(r => Number.isInteger(r) && r >= 0 && r < RELIC.count && !mine.includes(r));
      if (give === undefined || take === undefined) {
        this.fx.push({ k: 'txt', id: p.id, s: RELIC_FEED.tradeNone() });
        return false;
      }
      p.relics = mine
        .filter(r => r !== give)
        .concat(take)
        .sort((a, b) => a - b);
      q.relics = theirs
        .filter(r => r !== take)
        .concat(give)
        .sort((a, b) => a - b);
      p.tradeCd = STORY.tradeCd;
      q.tradeCd = STORY.tradeCd;
      const nameGive = RELICS[give]?.n || `Relic ${give}`;
      const nameTake = RELICS[take]?.n || `Relic ${take}`;
      this.fx.push({ k: 'txt', id: p.id, x: Math.round(p.x), y: Math.round(p.y), s: RELIC_FEED.tradeDone(nameGive, nameTake) });
      this.fx.push({ k: 'txt', id: q.id, x: Math.round(q.x), y: Math.round(q.y), s: RELIC_FEED.tradeDone(nameTake, nameGive) });
      this.fx.push({
        k: 'feed',
        s: RELIC_FEED.relicTraded(p.name || 'Trainer', q.name || 'Trainer', nameGive, nameTake),
        x: Math.round((p.x + q.x) / 2),
        y: Math.round((p.y + q.y) / 2),
      });
      return true;
    }
  };
}
// Keep hash32 re-exported for consumers that import the mixin module directly.
export { hash32 };
