// WorldCombatMath: combat multiplier methods, mixed into World by sim.js.
import { BIOMES, SKY_BOOST, clamp } from './util.js';
import { SIGNATURE, STALEMATE, WATER } from '../rules.js';
import { weatherTakenMul } from '../fieldWeather.js';
import { BOND, clampBond } from '../friendship.js';
import { CLIMATE_BOOST } from '../climates.js';
import { TRAIT_LIST } from './combat-util.js';

// P2-A-1a: damage trace rows are appended only when a caller passes an array (never on the hot path otherwise).
const TRACE_MAX = 12;
const round4 = v => Math.round(v * 1e4) / 1e4;

/** @param {new (...args: any[]) => any} Base */
export function WorldCombatMath(Base) {
  return class extends Base {
    atkMul(a, phys) {
      const A = a.A,
        I = this.held(a);
      if (!phys) return (A.spa || 1) * (I.spa || 1) * (A.solar && this.weatherTypeAt(a) === 'fire' ? 1.5 : 1);
      return (A.atk || 1) * (I.atk || 1) * (A.guts && a.status ? 1.5 : 1);
    }
    defMul(q, phys) {
      const A = q.A,
        I = this.held(q),
        evio = I.evio && this.d.species[q.sp].evo?.length ? 1.5 : 1;
      return (A.def || 1) * evio * (phys ? (A.furCoat ? 2 : 1) * (A.marvel && q.status ? 1.5 : 1) : (A.iceScales ? 2 : 1) * (I.spd || 1));
    }
    // BR-PERSONALITY: returns p's trait when it is a known TRAITS id, else null. Pure read, no RNG.
    // Fails closed on missing entities, non-string/unknown traits and Object.prototype names (toString, __proto__, constructor).
    persona(p) {
      const t = p?.tr;
      return typeof t === 'string' && TRAIT_LIST.includes(t) ? t : null;
    }
    powMul(a, m, type, o, eff, tr = null) {
      const A = a.A,
        I = this.held(a),
        pw = o.pw || m.p || 50,
        low = a.hp / a.mh;
      // BR-6: field weather boosts or weakens move types for every attacker on the field (no personal aura).
      let k = (A.power || 1) * (I.power || 1) * this.fieldMul(type);
      if (BIOMES[this.biomeAt(a.x, a.y)].types.includes(type)) k *= 1.3;
      k *= SKY_BOOST[this.skyAt(a.x, a.y)]?.[type] || 1;
      k *= CLIMATE_BOOST[this.climateAt(a.x, a.y)]?.[type] || 1;
      if ((type === 'ghost' || type === 'dark') && this.isNight()) k *= 1.2;
      // BR-WORLDEVENTS: meteor shower boosts rock/dragon attackers inside the event region (exactly 1 while idle).
      k *= this.eventBoost(a, type);
      if (I.expert && eff > 1) k *= I.expert;
      if (A.pinch === type && low < 1 / 3) k *= 1.5;
      if (A.pinchAll && low < 0.5) k *= 1.3;
      if (A.defeatist && low < 0.5) k *= 0.6;
      if (A.boost?.[0] === type) k *= A.boost[1];
      if (A.technician && pw <= 60) k *= 1.5;
      if (A.sheerForce && (m.ail !== 'none' || m.sc.length || m.fl)) k *= 1.3;
      if (A.ironFist && m.st === 'punch' && m.k === 'melee') k *= 1.2;
      if (A.strongJaw && m.st === 'bite' && m.k === 'melee') k *= 1.5;
      if (A.sharpness && m.st === 'claw' && m.k === 'melee') k *= 1.5;
      if (A.toughClaws && o.contact) k *= 1.3;
      if (o.contact && o.q) k *= clamp((a.kg / o.q.kg) ** 0.08, 0.85, 1.25);
      if (A.megaLauncher && m.k === 'beam') k *= 1.5;
      if (A.reckless && m.dr < 0) k *= 1.2;
      if (A.ate && m.t === 'normal' && !o.stabTypes) k *= 1.2;
      if (A.tintedLens && eff < 1) k *= 2;
      if (a.ffire && type === 'fire') k *= 1.5;
      if (this.isSignature(a, m)) k *= SIGNATURE.power;
      // BR-PERSONALITY: aggressive boosts own outgoing damage; partner assist shots carry o.stabTypes, so the owner's trait skips them.
      if (this.persona(a) === 'aggressive' && !o.stabTypes) k *= 1.08;
      // BR-FRIENDSHIP: a friendly-or-better attacker deals bonus damage on own attacks; partner assist shots (o.stabTypes) skip it.
      if (!o.stabTypes && clampBond(a.bd ?? 0) >= BOND.friendly) k *= BOND.dmgBonus;
      // BR-FUN-FS: a drenched target shrugs off later water moves until it dries; stalemate pressure sharpens every attack.
      if (type === 'water' && o.q?.wet > 0) k *= WATER.logged;
      if (this.staleN > 0) k *= 1 + STALEMATE.ramp * Math.min(STALEMATE.maxStacks, this.staleN);
      if (Array.isArray(tr) && tr.length < TRACE_MAX && Number.isFinite(k)) tr.push(['pow', round4(k)]);
      return k;
    }
    takeMul(q, a, type, eff, o, tr = null) {
      const A = a.A.moldBreaker ? {} : q.A;
      let k = 1;
      if (A.resist?.includes(type)) k *= 0.5;
      if (A.multiscale && q.hp >= q.mh) k *= 0.5;
      if (A.filter && eff > 1) k *= 0.75;
      if (A.fluffy) k *= (o.contact ? 0.5 : 1) * (type === 'fire' ? 2 : 1);
      if ((q.A?.drySkin || q.ab === 'dry-skin') && type === 'fire') k *= 1.25;
      // BR-6: Misty Terrain shields grounded defenders from Dragon moves.
      if (this.grounded(q)) k *= weatherTakenMul(this.fieldKind(), type);
      // BR-PERSONALITY: protective cuts incoming damage; it is a personality trait, not an ability, so a.A.moldBreaker does not suppress it.
      if (this.persona(q) === 'protective') k *= 0.92;
      if (Array.isArray(tr) && tr.length < TRACE_MAX && Number.isFinite(k)) tr.push(['take', round4(k)]);
      return k;
    }
    // Combos reward setting up: soak then shock, exploit a disabled target, keep hitting the same foe.
    combo(a, q, type) {
      let k = 1,
        s = null;
      if (q.wet > 0 && type === 'electric') {
        k *= 1.5;
        s = 'Conducted!';
        q.wet = 0;
      } else if (q.wet > 0 && type === 'fire') {
        k *= 0.7;
        s = 'Steam!';
        q.wet = 0;
      } else if (q.status === 'leech-seed' && type === 'fire') {
        k *= 1.5;
        s = 'Ignite!';
      } else if (q.status === 'sleep' || q.status === 'freeze' || q.status === 'paralysis') {
        k *= 1.25;
        s = 'Exploit!';
      }
      const c = a.chain;
      if (c.id === q.id && this.time - c.t < 1.5) c.n++;
      else {
        c.id = q.id;
        c.n = 1;
      }
      c.t = this.time;
      k *= 1 + 0.05 * Math.min(c.n - 1, 5);
      if (s) this.fx.push({ k: 'txt', id: q.id, s });
      return k;
    }
  };
}
