// WorldProgMoves: move-set scoring, type pools, starting moves, stat recalc, upgrades and learn-by-slot,
// as a self-contained mixin chunk for WorldProgMoves.
import { isOwnType, tutorAtLevel, tutorEntries } from '../typedMoves.js';
import { ABIL, UPGRADE_MAX, UPGRADE_STEP, WEATHER, bodySize, calcStat, clamp, cooldown, natureMul, pickAbility } from './util.js';
import { BOND, clampBond } from '../friendship.js';
import { FIELD_WEATHER, weatherKind } from '../fieldWeather.js';

const LEARNSET_SRC = 0,
  TUTOR_SRC = 1;

/**
 * Own-type candidates for a PokÃ©mon: its learnset entries up to `lvl` (or any level when `all` is set) plus
 * the typed tutor ladder. Keeps the lowest level per move id (learnset beats tutor on a tie), then sorts by
 * level, source and original index so every set built from the pool is deterministic.
 * @param {any} moves
 * @param {any} pk
 * @param {number} lvl
 * @param {boolean} [all]
 * @returns {string[]}
 */
function ownTypePool(moves, pk, lvl, all = false) {
  if (!moves || !pk || !Array.isArray(pk.t)) return [];
  /** @type {Map<string, { mv: string, level: number, src: number, idx: number }>} */
  const best = new Map();
  const add = (mv, level, src, idx) => {
    const m = moves[mv];
    if (!m || !isOwnType(pk.t, m.t)) return;
    const cur = best.get(mv);
    if (!cur || level < cur.level || (level === cur.level && (src < cur.src || (src === cur.src && idx < cur.idx)))) best.set(mv, { mv, level, src, idx });
  };
  (Array.isArray(pk.m) ? pk.m : []).forEach((entry, idx) => {
    if (!Array.isArray(entry)) return;
    const [level, mv] = entry;
    if (all || level <= lvl) add(mv, level, LEARNSET_SRC, idx);
  });
  const tutors = all ? tutorEntries(pk.t, 999) : tutorEntries(pk.t, lvl);
  tutors.forEach(([level, mv], idx) => add(mv, level, TUTOR_SRC, idx));
  return [...best.values()].sort((a, b) => a.level - b.level || a.src - b.src || a.idx - b.idx).map(e => e.mv);
}

/** @param {new (...args: any[]) => any} Base */
export function WorldProgMoves(Base) {
  return class extends Base {
    moveScore(pk, mv) {
      const m = this.d.moves[mv];
      if (!m) return 0;
      if (m.c === 'status') {
        if (m.hl > 0) return 55;
        if (m.k === 'shield') return 40;
        if (m.k === 'weather') return isOwnType(pk.t, WEATHER[mv]) ? 45 : 15;
        const selfBoost = m.k === 'self' && m.sc.some(([, ch]) => ch > 0);
        if (selfBoost) return 35 + 8 * m.sc.reduce((s, [, ch]) => s + Math.max(0, ch), 0);
        if (['sleep', 'paralysis'].includes(m.ail)) return 40;
        if (m.ail !== 'none' || m.k === 'zone') return 30;
        return 12;
      }
      const hits = m.mh[1] > 1 ? ((m.mh[0] + m.mh[1]) / 2) * 0.75 : 1,
        phys = m.c === 'physical';
      const fit = Math.sqrt(pk.s[phys ? 1 : 3] / Math.max(1, pk.s[phys ? 3 : 1]));
      let s = (m.p || 50) * hits * (isOwnType(pk.t, m.t) ? 1.5 : 1) * Math.min(1.4, Math.max(0.6, fit));
      if (m.dr < 0) s *= 0.9;
      if (m.dr > 0 || m.ail !== 'none' || m.fl) s *= 1.08;
      return s / cooldown(m.pp, m.p) ** 0.35;
    }
    // Score a whole moveset: needs real damage, rewards type coverage, allows at most one status move.
    setScore(pk, moves) {
      let total = 0,
        status = 0,
        dmg = 0;
      const seen = {};
      for (const mv of moves) {
        const m = this.d.moves[mv];
        if (!m) continue;
        let s = this.moveScore(pk, mv);
        if (m.c === 'status') {
          if (status++) s *= 0.3;
        } else {
          dmg++;
          s *= 0.85 ** (seen[m.t] || 0);
          seen[m.t] = (seen[m.t] || 0) + 1;
        }
        total += s;
      }
      return dmg ? total : total * 0.2;
    }
    bestSet(pk, pool) {
      const set = [];
      for (let k = 0; k < 4 && pool.length; k++) {
        let best = null,
          bs = -1;
        for (const mv of pool) {
          if (set.includes(mv)) continue;
          const s = this.setScore(pk, [...set, mv]);
          if (s > bs) {
            bs = s;
            best = mv;
          }
        }
        if (!best) break;
        set.push(best);
      }
      return set;
    }
    typePool(pk, lvl) {
      return ownTypePool(this.d.moves, pk, lvl);
    }
    startMoves(form, lvl) {
      const pk = this.d.pokemon[form];
      if (!pk) return [];
      const moves = this.d.moves || {};
      const hasDamage = set => set.some(mv => moves[mv] && moves[mv].c !== 'status');
      let ms = this.bestSet(pk, this.typePool(pk, lvl));
      if (ms.length && hasDamage(ms)) return ms;
      // Ladder 1: every own-type option the species can ever learn, ignoring level.
      ms = this.bestSet(pk, ownTypePool(moves, pk, lvl, true));
      if (ms.length && hasDamage(ms)) return ms;
      // Ladder 2: any damaging move in the learnset; off-type is allowed only after the own-type ladders failed.
      const seen = new Set();
      const poolDmg = [];
      for (const entry of Array.isArray(pk.m) ? pk.m : []) {
        if (!Array.isArray(entry)) continue;
        const mv = entry[1];
        if (seen.has(mv)) continue;
        const m = moves[mv];
        if (!m || m.c === 'status') continue;
        seen.add(mv);
        poolDmg.push(mv);
      }
      ms = this.bestSet(pk, poolDmg);
      if (ms.length) return ms;
      // Ladder 3: a single valid fallback id so every form always has something usable.
      if (moves.tackle) return ['tackle'];
      const ids = Object.keys(moves);
      const dmg = ids.find(id => moves[id] && moves[id].c !== 'status');
      if (dmg) return [dmg];
      return ids.length ? [ids[0]] : [];
    }
    recalc(p) {
      const pk = this.d.pokemon[p.form] || this.d.pokemon[this.d.species[p.sp]?.base],
        s = pk.s,
        old = p.mh,
        gmax = p.temp?.k === 'gmax';
      p.types = pk.t;
      p.base = s;
      p.kg = (pk.w || 100) / 10;
      p.ab = pickAbility(pk.ab);
      p.A = ABIL[p.ab] || {};
      p.kg *= p.A.heavy || 1;
      const upMul = i => 1 + p.up[i] * UPGRADE_STEP;
      p.mh = Math.round(calcStat(s[0], p.lvl, true, p.iv[0]) * upMul(0) * (p.npc ? 1.6 : 1)) * (gmax ? 2 : 1) * (p.boss ? 3 : 1);
      if (clampBond(p.bd ?? 0) >= BOND.friendly) p.mh = Math.round(p.mh * BOND.hpBonus);
      p.stat = [1, 2, 3, 4, 5].map(i => Math.round(calcStat(s[i], p.lvl, false, p.iv[i]) * natureMul(p.nat, i - 1) * upMul(i)));
      p.hp = old ? clamp(p.hp + p.mh - old, 1, p.mh) : p.mh;
      // Size follows the current form's actual PokeAPI height only (user_requirement.md items 1-3):
      // independent of level, normalized log-like bodySize scale, no gmax/boss size inflation.
      const bh = Number.isFinite(pk.h) && pk.h > 0 ? pk.h : this.d.pokemon[this.d.species[p.sp]?.base]?.h;
      const h = Number.isFinite(bh) && bh > 0 ? bh : 10;
      const r = bodySize(h);
      p.r = Number.isFinite(r) && r > 0 ? r : bodySize(10);
      p.swim = gmax || !!p.A.hover || p.types.includes('water') || p.types.includes('flying');
      // BR-6: weather abilities set the shared field weather when a trainer's Pokemon enters; no personal aura.
      // Wilds and NPCs do not rewrite the world field on every spawn.
      if (p.A.weather && !p.wild && !p.npc) {
        const k = weatherKind(p.A.weather);
        if (k && this.fieldKind() !== k) this.setWeather(k, FIELD_WEATHER.abilityTime, p);
      }
    }
    upgrade(p, i) {
      if (!(p.pts > 0) || !Number.isInteger(i) || i < 0 || i > 5 || p.up[i] >= UPGRADE_MAX) return;
      p.pts--;
      p.up[i]++;
      this.recalc(p);
      if (i === 0) p.hp = Math.min(p.mh, p.hp + p.mh * UPGRADE_STEP);
    }
    learnMove(p, slot) {
      if (!p.pending) return;
      if (Number.isInteger(slot) && slot >= 0 && slot < p.moves.length) {
        p.moves[slot] = p.pending;
        p.cd[slot] = 0;
      }
      p.pending = null;
    }
  };
}
