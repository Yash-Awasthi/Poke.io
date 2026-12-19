// WorldCoreSites: hidden-site discovery, rewards and hazards, mixed into World by sim.js.
import { HELD_NAMES, SOLID, T, TILE, WORLD, clamp } from './util.js';
import { DISCOVER_RADIUS, SITE_TYPES, hash32 } from '../sites.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldCoreSites(Base) {
  return class extends Base {
    // Hidden sites: discovery, rewards and hazards run off pure hashes of the world seed, never the main RNG stream.
    stepSites(p) {
      // Only human trainers discover sites; wilds, NPCs and bots never trigger discovery rewards or hazards.
      if (!p || p.dead || p.wild || p.npc || p.bot || this.over || this.mode === 'br') return;
      if (!Array.isArray(this.sites) || !this.sites.length) return;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      if (!Array.isArray(p.disc)) p.disc = [];
      // Spawn protection or a duel pauses discovery: the site waits at full strength until the trainer is exposed again.
      if (p.prot > 0 || p.duel) return;
      for (const s of this.sites) {
        if (!s || p.disc.includes(s.id)) continue;
        if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        const rr = Number.isFinite(s.radius) && s.radius > 0 ? s.radius : DISCOVER_RADIUS || 70;
        if (Math.hypot(p.x - s.x, p.y - s.y) > rr) continue;
        // A site is discovered at most once per player, ever: p.disc survives respawn.
        p.disc.push(s.id);
        this.fx.push({ k: 'disc', id: p.id, site: s.id, ty: s.type, x: Math.round(s.x), y: Math.round(s.y), s: `Discovered ${s.n || s.type || 'site'}!` });
        this.siteReward(p, s);
        this.siteHazard(p, s);
      }
    }
    // Deterministic orb spot near a site; the seed and site id pick the angle and radius, resampling off blocked ground.
    siteSpot(s, k) {
      let fallback = null;
      for (let j = 0; j < 6; j++) {
        const raw = hash32(this.seed, 'rw', s.id, k, j);
        const h = Number.isFinite(raw) ? raw >>> 0 : 0;
        const a = ((h % 360) * Math.PI) / 180;
        const d = 40 + ((h >>> 9) % 24);
        const x = clamp(s.x + Math.cos(a) * d, TILE * 3, WORLD - TILE * 3);
        const y = clamp(s.y + Math.sin(a) * d, TILE * 3, WORLD - TILE * 3);
        if (!fallback) fallback = [x, y];
        const t = this.tile(x, y);
        // Water counts as open ground so underwater grotto caches land in the water around their site.
        if (!SOLID.has(t) && t !== T.LAVA) return [x, y];
      }
      return fallback || [s.x, s.y];
    }
    // Held item rolled for a ruin or island cache from a pure hash, or null when the item table is empty.
    siteHeld(s) {
      if (!Array.isArray(HELD_NAMES) || !HELD_NAMES.length) return null;
      const raw = hash32(this.seed, 'item', s.id);
      const h = Number.isFinite(raw) ? raw >>> 0 : 0;
      return HELD_NAMES[h % HELD_NAMES.length] || null;
    }
    // First non-solid spot around a site at angle a, trying 56, 70 then 42 px; null when every probe is blocked.
    siteEdge(s, a) {
      for (const d of [56, 70, 42]) {
        const x = clamp(s.x + Math.cos(a) * d, TILE * 3, WORLD - TILE * 3);
        const y = clamp(s.y + Math.sin(a) * d, TILE * 3, WORLD - TILE * 3);
        if (!this.solid(null, x, y) && this.tile(x, y) !== T.LAVA) return [x, y];
      }
      return null;
    }
    // Discovery rewards. Every orb gets a truthy kind so spawnOrb never draws the ambient rollItem branch.
    siteReward(p, s) {
      if (s.type === 'cave') {
        this.spawnOrb('rare-candy', ...this.siteSpot(s, 0));
        this.spawnOrb('e', ...this.siteSpot(s, 1));
        this.spawnOrb('e', ...this.siteSpot(s, 2));
      } else if (s.type === 'ruin') {
        this.spawnOrb(this.siteHeld(s) || 'rare-candy', ...this.siteSpot(s, 0));
        this.spawnOrb('e', ...this.siteSpot(s, 1));
        this.spawnOrb('e', ...this.siteSpot(s, 2));
      } else if (s.type === 'underwater') {
        const mul = Number.isFinite(SITE_TYPES?.underwater?.expMul) ? SITE_TYPES.underwater.expMul : 1.5;
        if (typeof this.gain === 'function') this.gain(p, this.lvlChunk(p) * mul);
        this.spawnOrb('e', ...this.siteSpot(s, 0));
      } else if (s.type === 'island') {
        this.spawnOrb('rare-candy', ...this.siteSpot(s, 0));
        this.spawnOrb(this.siteHeld(s) || 'rare-candy', ...this.siteSpot(s, 1));
        this.spawnOrb('e', ...this.siteSpot(s, 2));
        this.spawnOrb('e', ...this.siteSpot(s, 3));
      }
    }
    // Discovery hazards, only reached when spawn protection has expired. A duelist is isolated from world hazards.
    siteHazard(p, s) {
      if (p.duel) return;
      if (s.type === 'cave') {
        // Magic Guard shrugs off rockfall; explore mode ignores trainer damage, so skip the misleading fx too.
        if (p.A?.magicGuard || this.quiet) return;
        const dmg = Number.isFinite(SITE_TYPES?.cave?.dmg) ? SITE_TYPES.cave.dmg : 0.08;
        this.damage(p, p.mh * dmg, null);
        this.fx.push({ k: 'txt', id: p.id, s: 'Rockfall!' });
      } else if (s.type === 'ruin') {
        // applyStatus blocks on existing status, noStatus (insomnia, vital spirit, ...) and duel isolation.
        if (p.hp <= 0 || p.status) return;
        if (this.applyStatus(p, 'sleep', null)) this.fx.push({ k: 'txt', id: p.id, s: 'A trap seals your senses!' });
      } else if (s.type === 'underwater') {
        const push = Number.isFinite(SITE_TYPES?.underwater?.push) ? SITE_TYPES.underwater.push : 120;
        p.wet = 4;
        const a = p.x === s.x && p.y === s.y ? (((hash32(this.seed, 'rw', s.id, 9) >>> 0) % 360) * Math.PI) / 180 : Math.atan2(p.y - s.y, p.x - s.x);
        // Take the largest open stride from the pre-push position, so the current never shoves a trainer into walls
        // or lava and never moves them farther than push. Water is allowed: underwater grottoes mostly sit on water tiles.
        const x0 = p.x,
          y0 = p.y;
        for (const step of [push, push * 0.5, push * 0.25]) {
          const nx = clamp(x0 + Math.cos(a) * step, TILE * 3, WORLD - TILE * 3),
            ny = clamp(y0 + Math.sin(a) * step, TILE * 3, WORLD - TILE * 3);
          const t = this.tile(nx, ny);
          if (SOLID.has(t) || t === T.LAVA) continue;
          p.x = nx;
          p.y = ny;
          break;
        }
        this.fx.push({ k: 'txt', id: p.id, s: 'The current sweeps you back!' });
      } else if (s.type === 'island') {
        const n = clamp(Math.trunc(Number.isFinite(SITE_TYPES?.island?.wilds) ? SITE_TYPES.island.wilds : 2), 0, 4);
        const wildNow = [...this.players.values()].filter(q => q.wild).length;
        const roomCap = Math.max(0, (Number.isFinite(this.wildTarget) ? this.wildTarget : 0) + 20 - wildNow);
        const spawnN = Math.min(n, roomCap);
        if (!spawnN || !Array.isArray(this.starters) || !this.starters.length) return;
        const h = hash32(this.seed, 'amb', s.id) >>> 0;
        const sp = this.starters[h % this.starters.length];
        const lvl = clamp((p.lvl || 5) + 1, 2, 100);
        const base = ((h >>> 8) % 360) * (Math.PI / 180);
        let spawned = 0;
        for (let k = 0; k < n && spawned < spawnN; k++) {
          const spot = this.siteEdge(s, base + (spawned * Math.PI * 2) / n);
          if (!spot) continue;
          const [x, y] = spot;
          // addPlayer goes through reset, which draws exactly 8 values per wild (1 shiny, 6 iv, 1 nat).
          const w = this.addPlayer('', sp, { wild: true, lvl, at: [x, y] });
          w.aggro = p.id;
          w.aggroT = 10;
          spawned++;
        }
        if (spawned) this.fx.push({ k: 'txt', id: p.id, s: 'Ambush!' });
      }
    }
  };
}
