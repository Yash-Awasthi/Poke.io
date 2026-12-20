import { isOwnType, tutorAtLevel } from '../typedMoves.js';
import { BOND, bondTier, clampBond } from '../friendship.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldProgGrow(Base) {
  return class extends Base {
    gain(p, amt) {
      if (p.dead || p.wild || !(amt > 0)) return;
      p.exp += amt;
      while (p.lvl < 100 && p.exp >= this.expAt(p.sp, p.lvl + 1)) {
        p.lvl++;
        this.levelUp(p);
      }
    }
    /**
     * Add (or subtract) bond on a player or mon snapshot, clamped to [0, 255] by clampBond; non-finite amounts count as 0.
     * Draws no main RNG. A tier change recalculates a living, initialised Pokemon (to apply the friendly max-HP bonus),
     * and a tier-up on a human pushes one `{ k: 'txt', id, s }` fx announcement.
     * @param {any} p Player or mon object; falsy or non-object values are ignored.
     * @param {number} amt Bond delta; negative values are allowed.
     * @returns {number} New clamped integer bond value (0 when p is ignored).
     */
    gainBond(p, amt) {
      if (!p || typeof p !== 'object') return 0;
      const before = clampBond(p.bd ?? 0);
      const add = Number.isFinite(amt) ? amt : 0;
      const after = clampBond(before + add);
      const was = bondTier(before);
      const tier = bondTier(after);
      p.bd = after;
      if (tier.min !== was.min) {
        if (!p.dead && p.form && Array.isArray(p.iv) && Array.isArray(p.up) && typeof this.recalc === 'function') this.recalc(p);
        if (tier.min > was.min && !p.bot && !p.wild && Array.isArray(this.fx)) {
          let who = p.name || 'Partner';
          if (typeof this.spName === 'function') {
            try {
              who = this.spName(p) || who;
            } catch {
              who = p.name || 'Partner';
            }
          }
          this.fx.push({ k: 'txt', id: p.id, s: `${who} became ${tier.n}!` });
        }
      }
      return after;
    }
    levelUp(p) {
      this.gainBond(p, BOND.lvlGain);
      p.pts++;
      if (p.bot) this.autoUpgrade(p);
      this.learn(p, p.lvl);
      const evo = !p.temp && this.d.species[p.sp].evo?.find(e => e.lvl && p.lvl >= e.lvl);
      let held = false;
      if (evo && typeof this.featureHoldEvo === 'function') {
        try {
          held = this.featureHoldEvo(p, evo) === true;
        } catch {
          held = false;
        }
      }
      if (evo && !held) this.evolve(p, evo.to);
      else this.recalc(p);
      this.fx.push({ k: 'lvl', id: p.id });
    }
    evolve(p, to) {
      const from = this.label(p);
      if (p.temp) p.temp = null;
      p.sp = to;
      p.form = this.formFor(to, p.rf);
      this.recalc(p);
      this.enforceTypes(p);
      this.learn(p, p.lvl);
      this.recalc(p);
      p.exp = Math.max(p.exp, this.expAt(to, p.lvl));
      this.fx.push({ k: 'evo', id: p.id, sp: to, s: `${from} evolved into ${this.d.species[to].n}!` });
    }
    // A new move only gets in if the whole set gets stronger, so movesets never get worse as you level.
    learn(p, lvl) {
      const pk = this.d.pokemon[p.form];
      if (!pk) return;
      const moves = this.d.moves || {};
      const cands = [];
      const seen = new Set();
      const add = mv => {
        const m = moves[mv];
        if (seen.has(mv) || !m || !isOwnType(pk.t, m.t)) return;
        seen.add(mv);
        cands.push(mv);
      };
      for (const entry of Array.isArray(pk.m) ? pk.m : []) {
        if (!Array.isArray(entry)) continue;
        const [l, mv] = entry;
        if (l === lvl) add(mv);
      }
      for (const [, mv] of tutorAtLevel(pk.t, lvl)) add(mv);
      // Same-level chains (e.g. stockpile then swallow at L20) may swap the same slot twice; remember the
      // slot's original move so the learn fx names what the PokÃ©mon actually forgot, not the interim move.
      const startLen = p.moves.length;
      const replaced = new Map();
      for (const mv of cands) {
        if (p.moves.includes(mv)) continue;
        if (p.moves.length < 4) {
          if (this.setScore(pk, [...p.moves, mv]) > this.setScore(pk, p.moves)) {
            p.moves.push(mv);
            if (Array.isArray(p.cd)) p.cd[p.moves.length - 1] = 0;
            if (p.temp) (p.temp.learned ||= []).push(mv);
            this.learned(p, mv, null);
          }
          continue;
        }
        let best = -1,
          bs = this.setScore(pk, p.moves);
        p.moves.forEach((_, i) => {
          const s = this.setScore(
            pk,
            p.moves.map((x, j) => (j === i ? mv : x)),
          );
          if (s > bs) {
            bs = s;
            best = i;
          }
        });
        if (best < 0) continue;
        if (!replaced.has(best)) replaced.set(best, best < startLen ? p.moves[best] : null);
        p.moves[best] = mv;
        if (p.temp) (p.temp.learned ||= []).push(mv);
        p.cd[best] = 0;
      }
      for (const [slot, old] of replaced) {
        if (p.moves[slot] !== old) this.learned(p, p.moves[slot], old);
      }
    }
    // Strip moves that do not match the current form's types, fill empty slots from the own-type pool,
    // and keep cooldowns aligned with the moves that stayed. Deterministic, no RNG or pending prompt.
    enforceTypes(p) {
      const pk = this.d.pokemon[p.form] || this.d.pokemon[this.d.species[p.sp]?.base];
      if (!pk) return Array.isArray(p.moves) ? p.moves : [];
      const lvl = Number.isFinite(p.lvl) ? p.lvl : 1;
      const moves = this.d.moves || {};
      const oldMoves = Array.isArray(p.moves) ? p.moves : [];
      const oldCd = Array.isArray(p.cd) ? p.cd : [];
      const kept = [];
      const keptCd = [];
      const removed = [];
      for (let i = 0; i < oldMoves.length; i++) {
        const mv = oldMoves[i];
        const m = moves[mv];
        if (!m || !isOwnType(pk.t, m.t) || kept.includes(mv)) {
          removed.push(mv);
          continue;
        }
        kept.push(mv);
        keptCd.push(Number.isFinite(oldCd[i]) ? oldCd[i] : 0);
      }
      const keptSet = new Set(kept);
      const used = new Set(keptSet);
      let next = kept.slice();
      let nextCd = keptCd.slice();
      if (next.length < 4) {
        const fill = this.bestSet(pk, this.typePool(pk, lvl));
        for (const mv of fill) {
          if (next.length >= 4) break;
          if (used.has(mv)) continue;
          next.push(mv);
          nextCd.push(0);
          used.add(mv);
        }
      }
      const hasDamage = set => set.some(mv => moves[mv] && moves[mv].c !== 'status');
      if (!next.length || !hasDamage(next)) {
        const fb = this.startMoves(p.form, lvl);
        if (fb.length && (hasDamage(fb) || !next.length)) {
          next = fb.slice(0, 4);
          nextCd = [0, 0, 0, 0];
        }
      }
      if (next.length > 4) next = next.slice(0, 4);
      while (nextCd.length < 4) nextCd.push(0);
      nextCd = nextCd.slice(0, 4);
      const added = next.filter(mv => !keptSet.has(mv));
      const removedExisting = removed.filter(mv => moves[mv]);
      p.moves = next;
      p.cd = nextCd;
      for (let k = 0; k < added.length; k++) this.learned(p, added[k], removedExisting[k] ?? null);
      return next;
    }
    // Keep moves learned while a temporary form was active when they are legal for the restored form and improve its set.
    mergeLearned(p, prev, cur) {
      if (!Array.isArray(prev) || !Array.isArray(cur)) return;
      const pk = this.d.pokemon[p.form];
      if (!pk) return;
      for (const mv of cur) {
        if (prev.includes(mv) || p.moves.includes(mv)) continue;
        const m = this.d.moves[mv];
        if (!m || !isOwnType(pk.t, m.t)) continue;
        if (p.moves.length < 4) {
          if (this.setScore(pk, [...p.moves, mv]) > this.setScore(pk, p.moves)) {
            p.moves.push(mv);
            if (Array.isArray(p.cd)) p.cd[p.moves.length - 1] = 0;
            this.learned(p, mv, null);
          }
          continue;
        }
        let best = -1,
          bs = this.setScore(pk, p.moves);
        for (let i = 0; i < p.moves.length; i++) {
          const s = this.setScore(pk, [...p.moves.slice(0, i), mv, ...p.moves.slice(i + 1)]);
          if (s > bs) {
            bs = s;
            best = i;
          }
        }
        if (best >= 0) {
          const old = p.moves[best];
          p.moves[best] = mv;
          p.cd[best] = 0;
          this.learned(p, mv, old);
        }
      }
    }
    learned(p, mv, old) {
      if (p.bot) return;
      const n = this.d.moves[mv].n;
      this.fx.push({ k: 'learn', id: p.id, s: old ? `${this.spName(p)} forgot ${this.d.moves[old].n} and learned ${n}!` : `${this.spName(p)} learned ${n}!` });
    }
  };
}
