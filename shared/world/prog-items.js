// WorldProgItems: rewards, respawn, titles, party pack/load, swaps, pickups, level chunk and auto-upgrade, mixed into World by sim.js.
import { TRAITS, traitFor } from '../personality.js';
import { HELD, HELD_NAMES, MON_KEYS, UPGRADE_MAX, clamp } from './util.js';
import { BOND, clampBond } from '../friendship.js';
import { achievementPublicTitle } from '../achievements.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldProgItems(Base) {
  return class extends Base {
    reward(p, kind) {
      if (p.dead || p.wild) return;
      // Ball rewards were converted to bonus EXP because catching no longer consumes balls.
      if (kind === 'balls') this.gain(p, this.lvlChunk(p) * 6);
      else if (kind === 'candy') this.spawnOrb('rare-candy', p.x + 30, p.y);
      else if (kind === 'item') this.spawnOrb(this.pick(HELD_NAMES), p.x - 30, p.y);
      else if (kind === 'exp') this.gain(p, this.lvlChunk(p) * 12);
      else if (kind === 'egg') {
        if (typeof this.giveEgg !== 'function' || !this.giveEgg(p, 'quest')) return;
      } else return;
      this.fx.push({ k: 'txt', id: p.id, s: 'Quest reward!' });
    }
    respawn(p, sp, opts) {
      if (!p.dead || p.deadT <= 1.5 || (this.mode === 'br' && !this.over)) return;
      p.pref = sp;
      if (opts) p.opts = opts;
      this.reset(p, sp);
    }
    /** Set or clear a human player's cosmetic LAN title; accepts a title id or display name, draws no RNG. */
    setAchievementTitle(p, value) {
      if (!p || p.wild || p.npc || p.bot) return false;
      if (value === '' || value === null || value === undefined) {
        p.title = '';
        p.opts = { ...(p.opts && typeof p.opts === 'object' ? p.opts : {}), title: '' };
        return true;
      }
      const title = achievementPublicTitle(value);
      if (!title) return false;
      p.title = title;
      p.opts = { ...(p.opts && typeof p.opts === 'object' ? p.opts : {}), title };
      return true;
    }
    // Party: the active PokÃ©mon lives on the player object; benched ones are plain snapshots of MON_KEYS.
    pack(p) {
      if (p.temp) {
        const t = p.temp;
        const snap = Array.isArray(t.moves);
        const cur = Array.isArray(p.moves) ? p.moves.slice() : [];
        p.moves = snap ? t.moves.slice() : p.moves;
        p.cd = Array.isArray(t.cd) ? t.cd.slice() : Array.isArray(p.cd) ? p.cd.map(() => 0) : [0, 0, 0, 0];
        p.temp = null;
        p.form = this.formFor(p.sp, p.rf);
        this.recalc(p);
        // Snapshotted sets are already own-type and must restore exactly; only legacy temp forms need sanitising.
        if (snap) this.mergeLearned(p, t.moves, Array.isArray(t.learned) ? t.learned : []);
        else this.enforceTypes(p);
      }
      const m = {};
      for (const k of MON_KEYS) m[k] = p[k];
      m.fainted = p.hp <= 0;
      m.hots = Array.isArray(p.hots) ? p.hots.map(h => ({ ...h })) : [];
      // tr is not in MON_KEYS (shared util list), so carry it explicitly so bench snapshots keep their trait.
      m.tr = p.tr;
      m.bd = clampBond(p.bd ?? BOND.start);
      m.bdDist = p.bdDist ?? 0;
      return m;
    }
    load(p, m) {
      for (const k of MON_KEYS) p[k] = m[k];
      p.hots = Array.isArray(m.hots) ? m.hots.map(h => ({ ...h })) : [];
      // Keep a valid stored trait; legacy snapshots without one (or with an unknown value) recompute it by pure hash.
      p.tr = typeof m.tr === 'string' && TRAITS.includes(m.tr) ? m.tr : traitFor(this.seed, p.sp || m.sp, p.iv || m.iv, p.id, p.rf || m.rf);
      p.bd = clampBond(m.bd ?? BOND.start);
      p.bdDist = m.bdDist ?? 0;
      p.temp = null;
      p.wet = 0;
      p.chain = { id: 0, n: 0, t: 0 };
      p.supCds = [];
      p.supT = 0;
      const hp = m.hp;
      p.mh = 0;
      this.recalc(p);
      p.hp = clamp(hp, 1, p.mh);
      this.enforceTypes(p);
    }
    swapTo(p, i) {
      const m = p.party[i];
      if (p.dead || p.swapCd > 0 || !m || m.fainted || p.catching > 0 || p.duel) return false;
      const cur = this.pack(p);
      this.load(p, m);
      p.party[i] = cur;
      p.supCds = [];
      p.swapCd = 1.5;
      this.fx.push({ k: 'swap', id: p.id, s: `Go! ${this.spName(p)}!` });
      return true;
    }
    pickup(p, o) {
      const k = o.k,
        S = this.d.species[p.sp],
        chunk = this.lvlChunk(p),
        I = this.held(p);
      if (HELD[k] && p.bot && p.item) return;
      this.removeOrb(o);
      if (!p.bot) this.fx.push({ k: 'pick', id: p.id, it: k });
      const boost = (p.A.pickup ? 1.2 : 1) * (I.exp || 1) * (1 + 0.1 * Math.min(p.streak, 10));
      if (k === 'e') return this.gain(p, chunk * o.v * boost);
      if (k === 'x') return this.gain(p, o.v * (I.exp || 1) * (1 + 0.1 * Math.min(p.streak, 10)));
      // Ball orbs now count as minor food; catching no longer consumes balls.
      if (k === 'poke-ball') return p.bot ? undefined : this.gain(p, chunk * 0.5 * (o.v || 1) * boost);
      if (HELD[k]) {
        if (p.item) {
          const a = p.face + Math.PI;
          this.spawnOrb(p.item, p.x + Math.cos(a) * (p.r + 50), p.y + Math.sin(a) * (p.r + 50));
        }
        p.item = k;
        return this.fx.push({ k: 'txt', id: p.id, s: HELD[k].n });
      }
      if (k === 'oran-berry' || k === 'sitrus-berry') {
        p.hp = Math.min(p.mh, p.hp + p.mh * (k === 'oran-berry' ? 0.25 : 0.5));
        return;
      }
      if (k === 'lum-berry') {
        p.status = null;
        p.st = p.st.map(s => Math.max(0, s));
        return;
      }
      if (k === 'rare-candy') return p.lvl < 100 && this.gain(p, this.expAt(p.sp, p.lvl + 1) - p.exp);
      if (k === 'mega' || k === 'dmax') {
        const forms = k === 'mega' ? S.mega : [S.gmax || p.form];
        if (!p.temp && forms.length) {
          p.temp = { k: k === 'mega' ? 'mega' : 'gmax', t: k === 'mega' ? 30 : 20 };
          p.temp.moves = p.moves.slice();
          p.temp.cd = p.cd.slice();
          p.form = this.pick(forms);
          this.recalc(p);
          this.enforceTypes(p);
          this.fx.push({ k: 'form', id: p.id, s: `${this.label(p)} ${k === 'mega' ? 'Mega Evolved' : 'Dynamaxed'}!` });
          return;
        }
        return this.gain(p, chunk * 3);
      }
      const evo = !p.temp && S.evo?.find(e => e.item === k);
      if (evo) return this.evolve(p, evo.to);
      this.gain(p, chunk * 2);
    }
    // Orbs are worth a fixed slice of the Medium Fast curve, so Fast growers out-level Slow ones on the same food.
    lvlChunk(p) {
      const ref = this.d.growth.medium;
      return p.lvl >= 100 ? 0 : (ref[p.lvl + 1] - ref[p.lvl]) / 8;
    }
    autoUpgrade(p) {
      while (p.pts > 0) {
        const open = [0, 1, 2, 3, 4, 5].filter(i => p.up[i] < UPGRADE_MAX);
        if (!open.length) return;
        const w = open.map(i => p.base[i] ** 2),
          r = this.roll('loot', 'award', 'prog-items') * w.reduce((a, b) => a + b, 0);
        let acc = 0;
        this.upgrade(p, open.find((i, k) => (acc += w[k]) >= r) ?? open[0]);
      }
    }
  };
}
