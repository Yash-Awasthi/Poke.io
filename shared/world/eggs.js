// WorldEggs: eggs, incubator, walking progress, Day-Care, tree/quest/raid egg sources, hatching, boosts and gifting.
// Mixed into World by sim.js. Egg state is server-authoritative per player; only non-bot humans receive and hatch eggs.
import { BIOMES } from './util.js';
import { climateById } from '../climates.js';
import { EGG, EGG_FEED, EGG_GIFT, EGG_BOOST_BY_ID, EGG_BOOSTS, EGG_BOOST_MAX, eggPool, eggTierFor, eggTierInfo, EGG_TIER_BY_ID, eggPouchDefaults, eggBoostReward, eggBoostActive } from '../eggs.js';

const round1 = v => Math.round(v * 10) / 10;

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
    // Egg species pool for the player's current region, biome and climate (pure, no RNG draw) using the tier ladder.
    eggPoolFor(p, tier = 'common') {
      const region = this.regionOf(p.x, p.y),
        biome = BIOMES[this.biomeAt(p.x, p.y)],
        climate = climateById(this.climateAt(p.x, p.y)),
        native = sp => this.inGen(sp, region) || (typeof this.hasRegional === 'function' ? this.hasRegional(sp, region) : false),
        candidates = this.starters.map(sp => ({
          sp,
          types: this.d.pokemon[this.d.species[sp]?.base]?.t || [],
        }));
      return eggPool(
        candidates,
        {
          biomeTypes: biome?.types || [],
          climateTypes: climate?.types || [],
          native,
        },
        tier,
      );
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
      const safeSrc = String(src || 'wild').slice(0, 16),
        tier = eggTierFor(safeSrc),
        pool = this.eggPoolFor(p, tier);
      if (!pool.length) return null;
      if (!p.eggBoosts || typeof p.eggBoosts !== 'object') p.eggBoosts = {};
      const egg = { pool, need: EGG.need, walked: 0, src: safeSrc, tier };
      if (!p.incubator) p.incubator = egg;
      else p.eggs.push(egg);
      this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.got(egg.src) });
      return egg;
    }
    /**
     * BR-EGGS-S3: restore a persisted profile egg pouch at join/respawn time. The client only supplies the saved
     * snapshot; the server sanitizes it, keeps pool species to its own starter table and then stays authoritative for
     * all walking, hatching, boosts and gifts. Draws zero RNG and emits one welcome-back text when eggs return.
     */
    restoreEggs(p, raw) {
      if (!p || p.wild || p.npc || p.bot || this.mode === 'br') return false;
      const pouch = eggPouchDefaults(raw);
      if (!p.eggBoosts || typeof p.eggBoosts !== 'object') p.eggBoosts = {};
      for (const [id, n] of Object.entries(pouch.boosts)) {
        if (!Object.hasOwn(EGG_BOOST_BY_ID, id)) continue;
        p.eggBoosts[id] = Math.max(0, Math.min(EGG_BOOST_MAX, (p.eggBoosts[id] | 0) + n));
      }
      p.hatched = Math.max((p.hatched ?? 0) | 0, pouch.hatched);
      const valid = row => {
        const pool = row.pool.filter(sp => this.starters.includes(sp));
        if (!pool.length) return null;
        const tier = typeof row.tier === 'string' && Object.hasOwn(EGG_TIER_BY_ID, row.tier) ? row.tier : eggTierFor(row.src);
        return { pool, need: EGG.need, walked: Math.max(0, Math.min(EGG.need, row.walked)), src: row.src, tier };
      };
      const rows = [pouch.incubator, ...pouch.waiting].filter(Boolean).map(valid).filter(Boolean);
      if (!rows.length) return false;
      p.incubator = rows[0];
      p.eggs = rows.slice(1, 1 + EGG.max);
      this.resetEggTrack(p);
      this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.restored });
      return true;
    }
    // Add boost items to a player's server-side inventory (clamped to EGG_BOOST_MAX); returns the new count.
    grantEggBoost(p, id, n = 1) {
      const B = typeof id === 'string' && Object.hasOwn(EGG_BOOST_BY_ID, id) ? EGG_BOOST_BY_ID[id] : null;
      if (!p || !B || !Number.isFinite(n) || n <= 0) return 0;
      if (!p.eggBoosts || typeof p.eggBoosts !== 'object') p.eggBoosts = {};
      const next = Math.max(0, Math.min(EGG_BOOST_MAX, (p.eggBoosts[id] | 0) + Math.floor(n)));
      p.eggBoosts[id] = next;
      return next;
    }
    /**
     * BR-EGGS-S3: consume one boost item from p.eggBoosts and activate it on the player until its px budget is spent.
     * Refused for bots/wilds/NPCs/dead/BR, without an incubator egg, with no stock, or while a boost is active.
     */
    useEggBoost(p, id) {
      if (!p || p.wild || p.npc || p.bot || p.dead || this.mode === 'br' || this.over > 0) return false;
      const B = typeof id === 'string' && Object.hasOwn(EGG_BOOST_BY_ID, id) ? EGG_BOOST_BY_ID[id] : null;
      if (!B) return false;
      if (!p.incubator) {
        this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.noEggForBoost });
        return false;
      }
      if (eggBoostActive(p.eggBoost)) {
        const cur = EGG_BOOST_BY_ID[p.eggBoost.id];
        this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.boostBusy(cur?.n || 'Incubator boost', p.eggBoost.left) });
        return false;
      }
      if (!p.eggBoosts || typeof p.eggBoosts !== 'object') p.eggBoosts = {};
      const have = Number.isFinite(p.eggBoosts[id]) ? p.eggBoosts[id] : 0;
      if (have <= 0) {
        this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.noBoost(B.n) });
        return false;
      }
      p.eggBoosts[id] = have - 1;
      p.eggBoost = { id: B.id, mult: B.mult, left: B.budget };
      this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.boostUse(B.n, B.mult, B.budget) });
      return true;
    }
    /**
     * BR-EGGS-S3: gift an egg to a nearby trainer through the social flow. Sends the first waiting egg, or the active
     * incubator egg when nothing waits; the recipient's incubator (or waiting list) receives it with tier, source,
     * pool and walking progress intact. Both trainers share the EGG_GIFT.cd cooldown. Zero RNG draws.
     */
    giftEgg(p, id) {
      if (!p || p.wild || p.npc || p.bot) return false;
      const ready = x => (typeof this.socialReady === 'function' ? this.socialReady(x) : !!x && !x.dead && !this.over && this.mode !== 'br');
      if (!ready(p)) return false;
      if ((p.giftCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.giftCool(p.giftCd) });
        return false;
      }
      const q = typeof this.socialTarget === 'function' ? this.socialTarget(p, id, EGG_GIFT.range) : null;
      if (!q || !ready(q)) {
        this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.noTrainer });
        return false;
      }
      if ((q.giftCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.giftCool(q.giftCd) });
        return false;
      }
      if (!Array.isArray(p.eggs)) p.eggs = [];
      if (!Array.isArray(q.eggs)) q.eggs = [];
      if (!p.incubator && !p.eggs.length) {
        this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.noEgg });
        return false;
      }
      if (this.eggFull(q)) {
        this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.giftFull(q.name || 'Trainer') });
        return false;
      }
      let egg;
      if (p.eggs.length) egg = p.eggs.shift();
      else {
        egg = p.incubator;
        p.incubator = null;
      }
      const nsrc = typeof egg.src === 'string' ? egg.src : 'wild',
        ntier = typeof egg.tier === 'string' && Object.hasOwn(EGG_TIER_BY_ID, egg.tier) ? egg.tier : eggTierFor(nsrc),
        nneed = Number.isFinite(egg.need) && egg.need > 0 ? egg.need : EGG.need,
        nwalked = Number.isFinite(egg.walked) ? Math.max(0, Math.min(nneed, round1(egg.walked))) : 0,
        row = { pool: Array.isArray(egg.pool) ? egg.pool.slice() : [], need: nneed, walked: nwalked, src: nsrc, tier: ntier };
      if (!q.incubator) {
        q.incubator = row;
        this.resetEggTrack(q);
      } else q.eggs.push(row);
      p.giftCd = EGG_GIFT.cd;
      q.giftCd = EGG_GIFT.cd;
      const tierName = EGG_TIER_BY_ID[ntier]?.n || 'Common',
        pn = p.name || 'Trainer',
        qn = q.name || 'Trainer';
      this.fx.push({ k: 'txt', id: p.id, x: Math.round(p.x), y: Math.round(p.y), s: EGG_FEED.gifted(qn, tierName) });
      this.fx.push({ k: 'txt', id: q.id, x: Math.round(q.x), y: Math.round(q.y), s: EGG_FEED.received(pn, tierName) });
      this.fx.push({ k: 'feed', s: EGG_FEED.gift(pn, qn, tierName), x: Math.round((p.x + q.x) / 2), y: Math.round((p.y + q.y) / 2) });
      return true;
    }
    /**
     * Hatch the active incubator egg: pick a pool base species, build a tier-level mon via makeMon, store it in the
     * party or PC via giveMon, start the next waiting egg, grant a deterministic boost reward on every 2nd/5th hatch,
     * and emit exactly one hatch fx. Returns null if absent/BR.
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
      const reward = eggBoostReward(p.hatched);
      if (reward) this.grantEggBoost(p, reward, 1);
      p.incubator = null;
      if (Array.isArray(p.eggs) && p.eggs.length) {
        const next = p.eggs.shift(),
          nsrc = typeof next.src === 'string' ? next.src : 'wild',
          nneed = Number.isFinite(next.need) && next.need > 0 ? next.need : EGG.need;
        p.incubator = {
          pool: Array.isArray(next.pool) ? next.pool.slice() : [],
          need: nneed,
          walked: Number.isFinite(next.walked) ? Math.max(0, Math.min(nneed, round1(next.walked))) : 0,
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
        ...(reward ? { boost: reward } : {}),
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
      if ((p.giftCd ?? 0) > 0) p.giftCd = Math.max(0, p.giftCd - dt);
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
            // BR-EGGS-S3: an active incubator boost multiplies walked distance until its px budget runs out.
            let gain = d;
            const b = p.eggBoost;
            if (eggBoostActive(b)) {
              const use = Math.min(d, b.left);
              gain = d + use * (b.mult - 1);
              b.left = Math.round((b.left - use) * 100) / 100;
              if (b.left <= 0) {
                p.eggBoost = null;
                this.fx.push({ k: 'txt', id: p.id, s: EGG_FEED.boostDone(EGG_BOOST_BY_ID[b.id]?.n || 'Incubator boost') });
              }
            }
            inc.walked = Math.min(need, before + gain);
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
    // Compact egg fields for mine(p): waiting egg count, active incubator state, hatched count, boost state and stock.
    eggMine(p) {
      const inc = p?.incubator,
        eggRow = e => {
          const src = typeof e?.src === 'string' ? e.src : 'wild';
          return {
            pool: Array.isArray(e?.pool) ? e.pool.slice() : [],
            need: Number.isFinite(e?.need) && e.need > 0 ? e.need : EGG.need,
            walked: round1(Number.isFinite(e?.walked) ? Math.max(0, e.walked) : 0),
            src,
            tier: typeof e?.tier === 'string' && ['common', 'uncommon', 'rare'].includes(e.tier) ? e.tier : eggTierFor(src),
          };
        },
        b = eggBoostActive(p?.eggBoost) ? p.eggBoost : null,
        binfo = b ? EGG_BOOST_BY_ID[b.id] : null,
        boosts = {};
      for (const row of EGG_BOOSTS) {
        const n = p?.eggBoosts && typeof p.eggBoosts === 'object' && Number.isFinite(p.eggBoosts[row.id]) ? Math.max(0, Math.min(EGG_BOOST_MAX, Math.floor(p.eggBoosts[row.id]))) : 0;
        if (n > 0) boosts[row.id] = n;
      }
      return {
        eggs: Array.isArray(p?.eggs) ? p.eggs.length : 0,
        incubator: inc ? eggRow(inc) : null,
        waiting: Array.isArray(p?.eggs) ? p.eggs.map(eggRow) : [],
        hatched: (p?.hatched ?? 0) | 0,
        boost: b && binfo ? { id: binfo.id, n: binfo.n, mult: binfo.mult, left: round1(b.left) } : null,
        boosts,
      };
    }
  };
}
