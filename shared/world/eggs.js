// WorldEggs: eggs, incubator, walking progress, Day-Care, tree/quest/raid egg sources and hatching.
// Mixed into World by sim.js. Egg state is server-authoritative per player; only non-bot humans receive and hatch eggs.
import { BIOMES } from './util.js';
import { climateById } from '../climates.js';
import { EGG, EGG_FEED, eggPool, eggTierFor, eggTierInfo, EGG_TIER_BY_ID } from '../eggs.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldEggs(Base) {
  return class extends Base {
    // Walk-tracker baseline helper; called on fly and respawn so teleports never count as walking.
    resetEggTrack(p) {
      if (p && typeof p === 'object') p.eggTrack = { x: p.x, y: p.y };
    }
    // Egg capacity: one active incubator plus up to EGG.max waiting eggs.
    eggFull(p) {
      return !!p?.incubator && (Array.isArray(p.eggs) ? p.eggs.length : 0) >= EGG.max;
    }
    // Egg species pool for the player's current region, biome and climate (pure, no RNG draw).
    eggPoolFor(p) {
      const region = this.regionOf(p.x, p.y),
        biome = BIOMES[this.biomeAt(p.x, p.y)],
        climate = climateById(this.climateAt(p.x, p.y)),
        native = sp => this.inGen(sp, region) || (typeof this.hasRegional === 'function' ? this.hasRegional(sp, region) : false),
        candidates = this.starters.map(sp => ({
          sp,
          types: this.d.pokemon[this.d.species[sp]?.base]?.t || [],
        }));
      return eggPool(candidates, {
        biomeTypes: biome?.types || [],
        climateTypes: climate?.types || [],
        native,
      });
    }
    /**
     * Give a deterministic environment-pooled egg to a human player. No RNG is drawn here.
     * The first egg starts incubating immediately; later eggs wait in p.eggs up to EGG.max.
     * Refused (null) for bots/NPCs/wilds/dead players, in Battle Royale, when full, or for an empty pool.
     */
    giveEgg(p, src = 'wild') {
      if (!p || p.wild || p.npc || p.bot || p.dead || this.mode === 'br' || this.over > 0) return null;
      if (!Array.isArray(p.eggs)) p.eggs = [];
      if (this.eggFull(p)) return null;
      const pool = this.eggPoolFor(p);
      if (!pool.length) return null;
      const safeSrc = String(src || 'wild').slice(0, 16);
      const egg = { pool, need: EGG.need, walked: 0, src: safeSrc, tier: eggTierFor(safeSrc) };
      if (!p.incubator) p.incubator = egg;
      else p.eggs.push(egg);
      this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.got(egg.src) });
      return egg;
    }
    /**
     * Hatch the active incubator egg: pick a pool base species, build a level-5 mon via makeMon, store it in the
     * party or PC via giveMon, start the next waiting egg, and emit exactly one hatch fx. Returns null if absent/BR.
     */
    hatchEgg(p) {
      if (!p || p.wild || p.npc || p.bot || this.mode === 'br') return null;
      const inc = p.incubator;
      if (!inc || !Array.isArray(inc.pool) || !inc.pool.length) return null;
      const base = this.pick(inc.pool);
      const tier = typeof inc.tier === 'string' && Object.hasOwn(EGG_TIER_BY_ID, inc.tier) ? EGG_TIER_BY_ID[inc.tier] : eggTierInfo(inc.src),
        mon = this.makeMon(base, tier.hatchLvl);
      if (!mon) return null;
      const store = this.giveMon(p, mon);
      if (!store) return null;
      p.hatched = (p.hatched ?? 0) + 1;
      p.incubator = null;
      if (Array.isArray(p.eggs) && p.eggs.length) {
        const next = p.eggs.shift(),
          nsrc = typeof next.src === 'string' ? next.src : 'wild';
        p.incubator = {
          pool: Array.isArray(next.pool) ? next.pool.slice() : [],
          need: Number.isFinite(next.need) && next.need > 0 ? next.need : EGG.need,
          walked: 0,
          src: nsrc,
          tier: typeof next.tier === 'string' && Object.hasOwn(EGG_TIER_BY_ID, next.tier) ? next.tier : eggTierFor(nsrc),
        };
      }
      const name = this.d.species[mon.sp]?.n || base;
      this.fx.push({
        k: 'hatch',
        id: p.id,
        sp: mon.sp,
        to: store.to,
        tier: tier.id,
        x: Math.round(p.x),
        y: Math.round(p.y),
        s: EGG_FEED.hatch(name),
      });
      return { base, to: store.to, box: store.box };
    }
    // Per-tick incubator and Day-Care step for one player. Called from core.tick after step(p, dt).
    stepEggs(p, dt) {
      if (!p || p.wild || p.npc || p.bot) return;
      if ((p.eggCd ?? 0) > 0) p.eggCd = Math.max(0, p.eggCd - dt);
      if (this.mode === 'br' || p.dead) {
        p.eggT = 0;
        p.eggTrack = { x: p.x, y: p.y };
        return;
      }
      // Server-authoritative walking distance from displacement between ticks. Jumps above EGG.jumpMax are
      // ignored and reset the baseline; fly() calls resetEggTrack() so teleports never advance eggs.
      const tr = p.eggTrack;
      if (tr && Number.isFinite(tr.x) && Number.isFinite(tr.y) && Number.isFinite(p.x) && Number.isFinite(p.y)) {
        const d = Math.hypot(p.x - tr.x, p.y - tr.y);
        if (d <= EGG.jumpMax) {
          if (p.incubator && d > 0) {
            const inc = p.incubator;
            const need = Number.isFinite(inc.need) && inc.need > 0 ? inc.need : EGG.need;
            const before = Number.isFinite(inc.walked) ? Math.max(0, inc.walked) : 0;
            inc.walked = Math.min(need, before + d);
            if (inc.walked >= need) this.hatchEgg(p);
          }
        }
        p.eggTrack = { x: p.x, y: p.y };
      } else {
        p.eggTrack = { x: p.x, y: p.y };
      }
      // Poke Center Day-Care: 20 s standing in a town (not Battle Royale), then a 60 s cooldown before the next.
      if (p.town && !this.zone && (p.eggCd ?? 0) <= 0 && !this.eggFull(p)) {
        p.eggT = (Number.isFinite(p.eggT) ? p.eggT : 0) + dt;
        if (p.eggT >= EGG.daycareTime) {
          p.eggT = 0;
          if (this.giveEgg(p, 'daycare')) p.eggCd = EGG.daycareCooldown;
        }
      } else {
        p.eggT = 0;
      }
    }
    // Compact egg fields for mine(p): waiting egg count, active incubator state, hatched count.
    eggMine(p) {
      const inc = p?.incubator,
        eggRow = e => {
          const src = typeof e?.src === 'string' ? e.src : 'wild';
          return {
            pool: Array.isArray(e?.pool) ? e.pool.slice() : [],
            need: Number.isFinite(e?.need) && e.need > 0 ? e.need : EGG.need,
            walked: Math.round((Number.isFinite(e?.walked) ? Math.max(0, e.walked) : 0) * 10) / 10,
            src,
            tier: typeof e?.tier === 'string' && ['common', 'uncommon', 'rare'].includes(e.tier) ? e.tier : eggTierFor(src),
          };
        };
      return {
        eggs: Array.isArray(p?.eggs) ? p.eggs.length : 0,
        incubator: inc ? eggRow(inc) : null,
        waiting: Array.isArray(p?.eggs) ? p.eggs.map(eggRow) : [],
        hatched: (p?.hatched ?? 0) | 0,
      };
    }
  };
}
