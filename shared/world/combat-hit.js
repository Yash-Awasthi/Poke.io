// WorldCombatHit: hit resolution, contact reactions, stages, statuses and damage.
import { ABSORB_STAT, AILMENT_TIME, CRIT, STAT_KEY, T, calcDamage, clamp, stageMul, typeMul } from './util.js';
import { SIGNATURE, WATER, sameTeam } from '../rules.js';
import { weatherBlocks } from '../fieldWeather.js';
import { ENV } from '../terrainCombat.js';
import { BOND, clampBond } from '../friendship.js';
import { hitCap } from './combat-util.js';
import { busEmit } from '../event-bus.js';
import { arenaSoftMul } from '../rules-arena.js';

export const ADDON_MAX = 1.25;

/** @param {new (...args: any[]) => any} Base */
export function WorldCombatHit(Base) {
  return class extends Base {
    hit(a, q, m, o = {}) {
      if (!this.duelOkay(a, q)) return; // duel isolation: only mutual partners (or self) interact; no fx, no RNG draw
      if (q.dead) return;
      if (this.quiet && !q.wild && !q.npc) return this.fx.push({ k: 'txt', id: q.id, s: 'Explored!' });
      if (this.teamsOn && sameTeam(a, q)) return this.fx.push({ k: 'txt', id: q.id, s: 'Team!' });
      if (q.prot > 0) return;
      // BR-FUN-FS: under stalemate pressure a roll no longer negates incoming hits, so kiting loops cannot run out the clock.
      if (q.roll > 0 && !(this.staleN > 0)) return this.fx.push({ k: 'txt', id: q.id, by: a.id, s: 'Dodged!' });
      if (q.shield > 0 && !a.A.infiltrator) return this.fx.push({ k: 'txt', id: q.id, by: a.id, s: 'Protected!' });
      if (q.wild) {
        q.aggro = a.id;
        q.aggroT = 12;
      }
      q.lastHit = a.id;
      q.calm = 0;
      // Partner shots keep their own move type (o.stabTypes means the partner is the attacker, so the owner's ate ability does not apply).
      const type = o.stabTypes ? m.t : this.moveType(a, m),
        qA = a.A.moldBreaker ? {} : q.A,
        I = this.held(a),
        rt = typeof this.runTrait === 'function' ? this.runTrait : null,
        dCtx = rt ? { attacker: a, defender: q, owner: q, kind: 'ability', move: m, type, contact: !!o.contact, moldBreaker: !!a.A.moldBreaker, world: this } : null,
        hDef = rt ? rt.call(this, 'onBeforeHit', dCtx, null) : null,
        defH = hDef !== null && hDef !== dCtx,
        immune = defH && hDef.immune !== undefined ? hDef.immune : qA.immune,
        wonderGuard = defH && hDef.wonderGuard !== undefined ? hDef.wonderGuard : qA.wonderGuard;
      if (immune?.includes(type)) return this.absorb(q, type, a);
      const aimed = !o.zone && m.k !== 'aoe' && m.k !== 'quake';
      if (this.roll('accuracy', 'combat', 'combat-hit') < (qA.dodge || 0) + (aimed ? this.sizeEvade(q) : 0)) return this.fx.push({ k: 'txt', id: q.id, by: a.id, s: 'Missed!' });
      if (m.c !== 'status' || o.pw) {
        const phys = m.c === 'physical',
          wasWet = q.wet > 0;
        // BR-ENVCOMBAT: an Electric hit on a target standing in water is boosted unless it is a chain hit (o.conduct).
        const conduct = type === 'electric' && !o.conduct && this.tile(q.x, q.y) === T.WATER;
        // Unaware (BR-SIGNATURE slice): attacker Unaware ignores the target's defensive stages; defender Unaware (already Mold-Breaker-suppressed in qA) ignores the attacker's offensive stages.
        const ai = phys ? 0 : 2,
          di = phys ? 1 : 3;
        let atk = a.stat[ai] * stageMul(qA.unaware ? 0 : a.st[ai]) * this.atkMul(a, phys);
        const def = q.stat[di] * stageMul(a.A.unaware ? 0 : q.st[di]) * this.defMul(q, phys);
        if (phys && a.status === 'burn' && !a.A.guts) atk /= 2;
        let eff = typeMul(this.d.types, type, q.types);
        if (eff === 0 && a.A.scrappy && (type === 'normal' || type === 'fighting')) eff = 1;
        if (wonderGuard && eff <= 1) return this.fx.push({ k: 'dmg', id: q.id, x: Math.round(q.x), y: Math.round(q.y - q.r), v: 0, e: 0 });
        // BR-SIGNATURE: a species-line signature move adds one crit stage; same single crit draw as before.
        // BR-PERSONALITY: a bold attacker adds one crit stage while at or above half HP (capped at 3 with the other stages).
        // BR-FRIENDSHIP: a bonded-or-better attacker adds one crit stage, stacked with the other terms and capped at 3 by the same single crit draw.
        const sig = this.isSignature(a, m);
        const aCtx = rt ? { attacker: a, defender: q, owner: a, kind: 'ability', move: m, type, contact: !!o.contact, world: this } : null,
          hAb = rt ? rt.call(this, 'onBeforeHit', aCtx, null) : null,
          abH = hAb !== null && hAb !== aCtx,
          iCtx = rt ? { attacker: a, defender: q, owner: a, kind: 'item', move: m, type, contact: !!o.contact, world: this } : null,
          hIt = rt ? rt.call(this, 'onBeforeHit', iCtx, null) : null,
          itH = hIt !== null && hIt !== iCtx,
          noCrit = defH && hDef.noCrit !== undefined ? hDef.noCrit : qA.noCrit,
          superLuck = abH && hAb.superLuck !== undefined ? hAb.superLuck : a.A.superLuck,
          critItem = itH && hIt.crit !== undefined ? hIt.crit : I.crit;
        const crit =
          !noCrit &&
          this.roll('crit', 'combat', 'combat-hit') <
            CRIT[
              Math.min(
                3,
                (m.cr || 0) +
                  (sig ? SIGNATURE.crit : 0) +
                  (superLuck ? 1 : 0) +
                  (critItem || 0) +
                  (this.persona(a) === 'bold' && a.hp >= a.mh * 0.5 ? 1 : 0) +
                  (clampBond(a.bd ?? 0) >= BOND.bonded ? BOND.critBonus : 0),
              )
            ];
        const prevN = a.chain && a.chain.id === q.id && this.time - a.chain.t < 1.5 ? a.chain.n : 0;
        const cap = o.cap || Math.max(0.35, hitCap(prevN, crit ? 1 : 0, this.staleN > 0));
        // Partner shots use the partner's own types for STAB and ignore the owner's Protean/Adaptability.
        const stCtx = rt ? { attacker: a, defender: q, owner: a, kind: 'ability', move: m, type, basePower: o.pw || m.p || 50, eff, crit, world: this } : null,
          hStab = rt ? rt.call(this, 'onBasePower', stCtx, null) : null,
          stH = hStab !== null && hStab !== stCtx,
          protean = stH && hStab.protean !== undefined ? hStab.protean : a.A.protean,
          adaptability = stH && hStab.adaptability !== undefined ? hStab.adaptability : a.A.adaptability,
          sniper = stH && hStab.sniper !== undefined ? hStab.sniper : a.A.sniper;
        const stabTypes = o.stabTypes || a.types,
          stab = stabTypes.includes(type) || (!o.stabTypes && protean) ? (!o.stabTypes && adaptability ? 2 : 1.5) : 1;
        // P2-A-1a: arena-soft seam and damage trace rows; flag off keeps stab * eff arithmetic identical.
        const tr = [],
          trPush = (label, factor) => {
            if (tr.length < 12 && Number.isFinite(factor)) tr.push([label, Math.round(factor * 1e4) / 1e4]);
          };
        trPush('stab', stab);
        trPush('eff', eff);
        const soft = this.opts?.arenaSoft === true,
          effMul = soft ? arenaSoftMul(eff, stab) : stab * eff;
        const critMul = crit ? (sniper ? 2.25 : 1.5) : 1,
          rollMul = 0.85 + this.roll('damage-roll', 'combat', 'combat-hit') * 0.15;
        if (crit) trPush('crit', critMul);
        trPush('roll', rollMul);
        const comboMul = this.combo(a, q, type);
        const mul =
          effMul *
          critMul *
          rollMul *
          (a.temp?.k === 'gmax' ? 1.3 : 1) *
          this.powMul(a, m, type, { ...o, q }, eff, tr) *
          this.takeMul(q, a, type, eff, o, tr) *
          comboMul *
          (conduct ? ENV.conduct.bonus : 1);
        trPush('combo', comboMul);
        if (soft) trPush('soft', effMul);
        // Per-hit cap keeps big level gaps from one-shotting: every fight lasts at least three hits.
        let dmg = eff === 0 ? 0 : Math.min(calcDamage(a.lvl, o.pw || m.p || 50, atk, def, mul), Math.ceil(q.mh * cap));
        if (dmg >= q.hp && q.hp >= q.mh) {
          const sturdy = defH && hDef.sturdy !== undefined ? hDef.sturdy : qA.sturdy,
            sCtx = rt ? { attacker: a, defender: q, owner: q, kind: 'item', move: m, type, damage: dmg, mul: 1, world: this } : null,
            hSash = rt ? rt.call(this, 'onDamagingHit', sCtx, null) : null,
            sash = hSash !== null && hSash !== sCtx && hSash.sash !== undefined ? hSash.sash : q.item === 'focus-sash';
          if (sturdy) {
            dmg = q.hp - 1;
            this.fx.push({ k: 'txt', id: q.id, s: `${this.abName(q)}!` });
          } else if (sash) {
            dmg = q.hp - 1;
            q.item = null;
            this.fx.push({ k: 'txt', id: q.id, s: 'Focus Sash!' });
          }
        }
        const res = busEmit(this, 'dmg', { a: a.id, q: q.id, v: dmg, e: eff, c: crit ? 1 : 0, tr });
        if (res.vetoed) return;
        // Listeners may lower a hit freely, but together may raise it by at most ADDON_MAX and never past the
        // per-hit cap, so stacked bonuses cannot break the three-hit minimum.
        if (typeof res.payload?.v === 'number' && Number.isFinite(res.payload.v) && res.payload.v >= 0)
          dmg = Math.min(res.payload.v, Math.max(dmg, Math.min(Math.round(dmg * ADDON_MAX), Math.ceil(q.mh * cap))));
        this.fx.push({ k: 'dmg', id: q.id, by: a.id, x: Math.round(q.x), y: Math.round(q.y - q.r), v: dmg, e: eff, c: crit ? 1 : 0, cb: a.chain.n });
        q.flash = 0.15;
        // Final blow on the wild duel partner: winning the duel catches it instead of knocking it out. Nothing below runs.
        if (dmg >= q.hp && q.wild && q.duel?.id === a.id && a.duel?.id === q.id) {
          this.winDuel(a, q);
          return;
        }
        if (!o.zone && !q.A.anchor && dmg > 0) {
          const ang = Math.atan2(q.y - a.y, q.x - a.x),
            kb = (120 + (o.pw || m.p || 40) * 2) * clamp(4 / Math.sqrt(q.kg), 0.15, 1.5) * (phys ? 1.3 : 1);
          q.kx += Math.cos(ang) * kb;
          q.ky += Math.sin(ang) * kb;
        }
        if (type === 'water' && dmg > 0) q.wet = WATER.wet;
        if (conduct && dmg > 0) {
          q.wet = ENV.conduct.wet;
          // combo() already announced 'Conducted!' when the target was wet before this hit; don't repeat it.
          if (!(wasWet && type === 'electric')) this.fx.push({ k: 'txt', id: q.id, s: 'Conducted!' });
        }
        // BR-COOP-S2: damage dealt to an expedition foe counts toward contribution during this wave.
        if (q.expedition && dmg > 0 && !a.wild && typeof this.noteExpeditionDamage === 'function') this.noteExpeditionDamage(q, a, dmg);
        if (q.boss && !a.wild) (q.raid ??= {})[a.id] = (q.raid[a.id] || 0) + dmg;
        if (q.wild && q.duel && a.duel && String(q.duel.id) === String(a.id) && String(a.duel.id) === String(q.id)) {
          q.hp -= dmg;
          if (q.hp <= 0) {
            this.winDuel(a, q);
            return;
          }
        } else this.damage(q, dmg, a.id);
        if (wasWet && type === 'ice' && !q.dead && this.roll('status', 'combat', 'combat-hit') < 0.35 && this.applyStatus(q, 'freeze', a)) this.fx.push({ k: 'txt', id: q.id, s: 'Frozen solid!' });
        if (m.dr > 0) a.hp = Math.min(a.mh, a.hp + (dmg * m.dr) / 100);
        if (I.bell) a.hp = Math.min(a.mh, a.hp + dmg * I.bell);
        if (m.dr < 0 && !a.A.rockHead && !a.A.magicGuard) this.damage(a, (-dmg * m.dr) / 100, q.id);
        if (I.recoil && !a.A.magicGuard && dmg > 0) this.damage(a, dmg * I.recoil, q.id);
        if (o.contact && !q.dead) this.contact(a, q);
        if (!q.dead && dmg > 0) this.reactHit(q, type, phys, a);
        if (rt) {
          const stCtx = { attacker: a, defender: q, owner: a, kind: 'ability', move: m, type, contact: !!o.contact, damage: dmg, world: this },
            hSt = rt.call(this, 'onDamagingHit', stCtx, null),
            stench = hSt !== stCtx && hSt.stench !== undefined ? hSt.stench : a.A.stench;
          if (stench && this.roll('secondary', 'combat', 'combat-hit') < 0.1 && !q.A.noFlinch) q.stun = Math.max(q.stun, 0.4);
        } else if (a.A.stench && this.roll('secondary', 'combat', 'combat-hit') < 0.1 && !q.A.noFlinch) q.stun = Math.max(q.stun, 0.4);
      }
      if (!q.dead && !a.dead && !o.zone) {
        if (m.c === 'status' && q.A.magicBounce && q !== a) {
          this.fx.push({ k: 'txt', id: q.id, s: 'Magic Bounce!' });
          this.effects(q, a, m);
        } else this.effects(a, q, m);
      }
    }
    absorb(q, type, by = null) {
      const rt = typeof this.runTrait === 'function' ? this.runTrait : null,
        aCtx = rt ? { attacker: by, defender: q, owner: q, kind: 'ability', type, world: this } : null,
        hAbs = rt ? rt.call(this, 'onBeforeHit', aCtx, null) : null,
        how = hAbs !== null && hAbs !== aCtx && hAbs.absorb !== undefined ? hAbs.absorb : q.A.absorb;
      if (how === 'heal') {
        const res = busEmit(this, 'heal', { id: q.id, v: q.mh / 4, by: by?.id ?? 0, kind: 'absorb' });
        if (!res.vetoed) {
          let v = q.mh / 4;
          if (typeof res.payload?.v === 'number' && Number.isFinite(res.payload.v) && res.payload.v >= 0) v = res.payload.v;
          q.hp = Math.min(q.mh, q.hp + v);
        }
      } else if (how === 'fire') q.ffire = true;
      else if (ABSORB_STAT[how]) this.stage(q, ...ABSORB_STAT[how], false, by);
      this.fx.push({ k: 'txt', id: q.id, s: `${this.abName(q)}!` });
    }
    contact(a, q) {
      const A = q.A,
        I = this.held(q),
        rt = typeof this.runTrait === 'function' ? this.runTrait : null,
        base = rt ? { attacker: a, defender: q, move: null, type: null, damage: 0, world: this } : null,
        qaCtx = rt ? { ...base, owner: q, kind: 'ability' } : null,
        qiCtx = rt ? { ...base, owner: q, kind: 'item' } : null,
        aaCtx = rt ? { ...base, owner: a, kind: 'ability' } : null,
        hqA = rt ? rt.call(this, 'onDamagingHit', qaCtx, null) : null,
        hqI = rt ? rt.call(this, 'onDamagingHit', qiCtx, null) : null,
        haA = rt ? rt.call(this, 'onDamagingHit', aaCtx, null) : null,
        qAH = hqA !== null && hqA !== qaCtx,
        qIH = hqI !== null && hqI !== qiCtx,
        aAH = haA !== null && haA !== aaCtx,
        hitA = qAH && hqA.contact !== undefined ? hqA.contact : A.contact,
        spiky = qAH && hqA.spiky !== undefined ? hqA.spiky : A.spiky,
        helmet = qIH && hqI.helmet !== undefined ? hqI.helmet : I.helmet,
        gooey = qAH && hqA.gooey !== undefined ? hqA.gooey : A.gooey,
        poisonTouch = aAH && haA.poisonTouch !== undefined ? haA.poisonTouch : a.A.poisonTouch;
      if (hitA && this.roll('secondary', 'combat', 'combat-hit') * 100 < hitA[1]) {
        const ail = hitA[0] === 'spore' ? this.pick(['sleep', 'paralysis', 'poison']) : hitA[0];
        if (this.applyStatus(a, ail, q)) this.fx.push({ k: 'txt', id: q.id, s: `${this.abName(q)}!` });
      }
      if (spiky && !a.A.magicGuard) this.damage(a, a.mh / 8, q.id);
      if (helmet && !a.A.magicGuard) this.damage(a, a.mh * helmet, q.id);
      if (gooey) this.stage(a, 4, -1, true, q);
      if (poisonTouch && this.roll('status', 'combat', 'combat-hit') < 0.3) this.applyStatus(q, 'poison', a);
    }
    reactHit(q, type, phys, by = null) {
      const A = q.A;
      if (A.justified && type === 'dark') this.stage(q, 0, 1, false, by);
      if (A.rattled && ['bug', 'ghost', 'dark'].includes(type)) this.stage(q, 4, 1, false, by);
      if (A.stamina && q.st[1] < 4) this.stage(q, 1, 1, false, by);
      if (A.weakArmor && phys) {
        this.stage(q, 1, -1, false, by);
        this.stage(q, 4, 2, false, by);
      }
    }
    stage(p, i, ch, byOther = false, by = null) {
      // Duel isolation: a duelist's stages change only by itself or its partner, and a duelist changes no bystander.
      if (p.duel) {
        const partner = !!by && p.duel.id === by.id && by.duel?.id === p.id;
        if (by !== p && !partner) {
          if (by != null) return; // third party or stale ref
          if (byOther && ch < 0) return; // null actor: self-boost (Speed Boost/Defiant) allowed, external Intimidate blocked
        }
      } else if (by?.duel) return;
      if (byOther && ch < 0 && p.A.clearBody) return;
      if (p.A.simple) ch *= 2;
      if (p.A.contrary) ch = -ch;
      p.st[i] = clamp(p.st[i] + ch, -6, 6);
      p.stT = 0;
      this.fx.push({ k: 'stat', id: p.id, up: ch > 0 ? 1 : 0 });
      if (byOther && ch < 0 && !p.A.contrary) {
        if (p.A.defiant) this.stage(p, 0, 2, false, by);
        if (p.A.competitive) this.stage(p, 2, 2, false, by);
      }
    }
    applyStatus(q, ail, by) {
      const res = busEmit(this, 'status', { id: q.id, ail, by: by?.id ?? 0 });
      if (res.vetoed) return false;
      const next = res.payload?.ail;
      if (typeof next === 'string' && next && Object.prototype.hasOwnProperty.call(AILMENT_TIME, next)) ail = next;
      // Duel isolation: a duelist only receives status from itself or its mutual partner, and a duelist cannot status bystanders.
      if ((q.duel || by?.duel) && !this.duelOkay(by, q)) return false;
      // BR-6: field terrain blocks statuses on grounded targets (Electric: sleep, Psychic: confusion, Misty: major statuses).
      if (this.grounded(q) && weatherBlocks(this.fieldKind(), ail)) return false;
      if (q.status || !AILMENT_TIME[ail] || q.A.noStatus?.includes(ail)) return false;
      q.status = ail;
      q.statusT = AILMENT_TIME[ail] * (q.A.shortStatus ? 0.5 : 1);
      q.statusBy = by?.id;
      if (q.A.synchronize && by && by !== q && ['burn', 'poison', 'paralysis'].includes(ail)) this.applyStatus(by, ail, q);
      if (typeof this.runTrait === 'function') this.runTrait('onStart', { owner: q, defender: q, attacker: by ?? null, status: ail, world: this }, { id: ail });
      return true;
    }
    effects(a, q, m) {
      if (!this.duelOkay(a, q)) return; // duel isolation: self and partner effects only, no RNG draw otherwise
      const rt = typeof this.runTrait === 'function' ? this.runTrait : null,
        eCtx = rt ? { attacker: a, defender: q, owner: a, kind: 'ability', move: m, world: this } : null,
        hEff = rt ? rt.call(this, 'onDamagingHit', eCtx, null) : null,
        serene = (hEff !== null && hEff !== eCtx && hEff.serene !== undefined ? hEff.serene : a.A.serene) ? 2 : 1,
        guarded = m.c !== 'status' && q.A.shieldDust;
      const roll = (c, label = 'secondary') => this.roll(label, 'combat', 'combat-hit') * 100 < c * serene;
      if (m.sc.length && roll(m.sp || 100)) {
        // PokeAPI doesn't say who a damaging move's drop hits; guaranteed drops on 100+ power (Close Combat, Overheat) hit the user.
        const selfDrop = (m.sp || 100) >= 100 && (m.p || 0) >= 100;
        for (const [stat, ch] of m.sc) {
          const i = STAT_KEY[stat];
          if (i === undefined) continue;
          const tgt = m.c === 'status' ? q : ch > 0 || selfDrop ? a : q;
          if (tgt !== a && guarded) continue;
          this.stage(tgt, i, ch, tgt !== a, a);
        }
      }
      if (q !== a && !guarded && m.ail !== 'none' && roll(m.ac || (m.c === 'status' ? 100 : 0), 'status')) this.applyStatus(q, m.ail, a);
      if (q !== a && !guarded && m.fl && !q.A.noFlinch && roll(m.fl)) q.stun = Math.max(q.stun, 0.4);
    }
    damage(p, amt, byId) {
      if (p.dead) return;
      // A duelist takes damage only from its duel partner or itself; third-party hits, DoTs and hazards are ignored.
      if (p.duel && byId !== p.id && String(byId) !== String(p.duel.id)) return;
      if (this.quiet && !p.wild && !p.npc) return; // explore mode: trainers do not lose HP at all
      const src = byId == null ? null : this.players.get(byId);
      // Duel isolation: a duelist only takes damage from itself or its mutual partner; environment and third parties are blocked,
      // and a duelist cannot hurt a non-partner.
      if ((p.duel || src?.duel) && !this.duelOkay(src, p)) return;
      if (this.teamsOn && src && src.id !== p.id && sameTeam(src, p)) return; // friendly fire, from any source
      // A lethal partner-sourced blow on a wild duelist wins the duel (catch) instead of a knockout (covers DoT ticks).
      if (p.hp - amt <= 0 && p.wild && src && src !== p && p.duel?.id === src.id && src.duel?.id === p.id) return this.winDuel(src, p);
      p.hp -= amt;
      if (p.hp <= 0) this.ko(p, src);
    }
  };
}
