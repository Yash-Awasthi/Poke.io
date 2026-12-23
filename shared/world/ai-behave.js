// WorldAiBehave: wild/bot thinking, combat decisions, orb seeking and steering, mixed into World by sim.js.
import { BOT_FEEL, BOT_TIERS, MELEE, sameTeam } from '../rules.js';
import { HERD } from '../herds.js';
import { KIND, typeMul } from './util.js';
import { BOT_FOE_RANGE, BOSS_AGGRO_RANGE, WILD_TELLS, noticeMul, traitOf } from './ai-util.js';
import { profileFor, pickDoctrine, doctrineFor } from '../aiProfiles.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldAiBehave(Base) {
  return class extends Base {
    think(p, dt) {
      // BR-FUN-R3: trained bots (not NPC leaders or wilds) watch incoming shots every tick and roll sideways.
      if (!p.npc && p.tier != null) this.reactShot(p);
      else p.wantDodge = false;
      if (p.npc && p.npc.kind === 'wanderer') return this.thinkWanderer(p, dt);
      if ((p.think -= dt) > 0) return;
      const tier = profileFor(p.tier);
      const doc = this.opts?.foeDoctrine === false ? null : doctrineFor(pickDoctrine(this.seed, p.id));
      p.think = tier.react[0] * (doc ? doc.commit : 1) + this.roll('ai', 'ai', 'ai-behave') * tier.react[1];
      if (p.npc) return this.thinkLeader(p);
      if (p.duel && !p.wild && !p.npc) return;
      if (p.wander > 0) return;
      const trait = traitOf(p);
      const moved = Math.hypot(p.x - (p.lx ?? 0), p.y - (p.ly ?? 0));
      p.lx = p.x;
      p.ly = p.y;
      if (moved < 3 && (p.ix || p.iy) && !p.wild) {
        const rx = this.roll('ai', 'ai', 'ai-behave') - 0.5,
          ry = this.roll('ai', 'ai', 'ai-behave') - 0.5;
        const orb = trait === 'curious' ? this.nearOrb(p, 400, this.zone) : null;
        // BR-FUN-FS: in a two-trainer bout a stuck bot sidesteps around the obstacle instead of wandering off the map.
        if (this.boutPressure() && !orb && p.boutFoe && Number.isFinite(p.boutFx) && Number.isFinite(p.boutFy)) {
          const fx = p.boutFx - p.x,
            fy = p.boutFy - p.y,
            side = p.id % 2 ? 1 : -1;
          this.steer(p, -fy * side, fx * side);
          p.wander = 0.4;
          return;
        }
        if (orb) this.steer(p, orb.x - p.x, orb.y - p.y);
        else this.steer(p, rx, ry);
        p.wander = 1;
        return;
      }
      if (p.wild) return this.thinkWild(p);
      const z = this.zone;
      if (z && Math.hypot(p.x - z.x, p.y - z.y) > z.r * 0.85) return this.steer(p, z.x - p.x, z.y - p.y);

      // BR-FUN-FS: in a two-trainer bout with no living wilds the opponent is always the foe, however far apart they drifted.
      const bout = this.boutPressure();
      const baseReach = BOT_FOE_RANGE * noticeMul(trait);
      const reach = bout ? Infinity : doc ? baseReach * doc.engage + doc.hold : baseReach;
      const pressured = bout && this.staleN > 0;
      let foe = null,
        fd = reach,
        fr = Infinity;
      for (const q of this.players.values()) {
        if (q === p || q.dead || q.prot > 0 || q.duel) continue;
        if (bout && (q.wild || q.npc)) continue;
        const provoked = p.lastHit === q.id || q.aggro === p.id;
        // Bots leave much weaker trainers alone unless provoked, so fresh spawns get room to grow.
        if (!provoked && !bout && typeof this.leavesAlone === 'function' && this.leavesAlone(p, q)) continue;
        if (!provoked && !bout && (q.lvl < p.lvl - 8 || (q.wild && q.lvl > p.lvl + 3))) continue;
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d >= reach) continue;
        if (trait === 'aggressive') {
          const r = q.mh > 0 ? q.hp / q.mh : 1;
          if (r < fr || (r === fr && d < fd)) {
            foe = q;
            fd = d;
            fr = r;
          }
        } else if (d < fd) {
          foe = q;
          fd = d;
        }
      }
      if (foe) {
        p.boutFoe = true;
        p.boutFx = foe.x;
        p.boutFy = foe.y;
      } else p.boutFoe = false;
      const hpR = p.hp / p.mh;
      // Under stalemate pressure bots stop kiting away and fight to the finish.
      if (foe && !pressured && trait === 'timid' && hpR < 0.35) return this.flee(p, foe);
      if (foe && !pressured && hpR < (doc && doc.retreatHp > 0 ? doc.retreatHp : 0.3) && foe.lvl >= p.lvl - 5) return this.steer(p, p.x - foe.x, p.y - foe.y);
      if (foe && (bout || foe.lvl <= p.lvl + 4 || p.lastHit === foe.id)) return this.fight(p, foe, fd);
      let best = null,
        bd = Infinity;
      for (const o of this.orbsNear(p.x, p.y, 1200)) {
        if (z && !this.inZone(o.x, o.y, 40)) continue;
        let d = (o.x - p.x) ** 2 + (o.y - p.y) ** 2;
        if (o.k !== 'e') d *= hpR < 0.6 && o.k.endsWith('berry') ? 0.1 : 0.5;
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      if (best) this.steer(p, best.x - p.x, best.y - p.y);
    }
    thinkWild(p) {
      if (p.duel) {
        if (this.quiet) return;
        const d = this.players.get(p.duel.id);
        if (d && !d.dead) this.fight(p, d, Math.hypot(d.x - p.x, d.y - p.y));
        return;
      }
      const trait = traitOf(p);
      const f = p.aggro && this.players.get(p.aggro);
      const foe = f && !f.dead && !(f.duel && f.duel.id !== p.id) ? f : null;
      // In quiet mode a wild only fights back: it never picks a trainer as a target on its own.
      if (foe && p.aggroT > 0 && !(this.quiet && !foe.wild)) {
        // BR-FUN-FS: legendary bosses fight with the telegraphed slam kit rather than normal wild casts.
        if (p.boss) return this.bossFight(p, foe);
        if (trait === 'timid' && p.hp < p.mh * 0.35) return this.flee(p, foe);
        return this.fight(p, foe, Math.hypot(foe.x - p.x, foe.y - p.y));
      }
      p.aggro = 0;
      if (p.boss && !this.quiet) {
        const reach = BOSS_AGGRO_RANGE * noticeMul(trait);
        let pick = null;
        if (trait === 'aggressive') {
          let pd = reach,
            pr = Infinity;
          for (const q of this.players.values()) {
            const eligible = !q.wild && !q.dead && q.prot <= 0 && !q.duel;
            if (!eligible) continue;
            const d = Math.hypot(q.x - p.x, q.y - p.y);
            if (d >= reach) continue;
            const r = q.mh > 0 ? q.hp / q.mh : 1;
            if (r < pr || (r === pr && d < pd)) {
              pick = q;
              pd = d;
              pr = r;
            }
          }
        } else {
          // Non-aggressive bosses keep the original first-qualifying trainer in map order inside the notice radius.
          for (const q of this.players.values()) {
            if (!q.wild && !q.dead && q.prot <= 0 && !q.duel && Math.hypot(q.x - p.x, q.y - p.y) < reach) {
              pick = q;
              break;
            }
          }
        }
        if (pick) {
          p.aggro = pick.id;
          p.aggroT = 8;
          return;
        }
      }
      // BR-HERDS: pack mates answer a fighting mate's call, the alpha stakes its ground, and the rest follow the alpha's migration.
      if (p.herd && this.herds?.has(p.herd)) {
        const herd = this.herds.get(p.herd);
        const mateFoe = this.herdFoe(p, herd);
        if (mateFoe && Math.hypot(mateFoe.x - p.x, mateFoe.y - p.y) <= HERD.joinRange) {
          if (trait === 'timid' && p.hp < p.mh * 0.35) return this.flee(p, mateFoe);
          p.aggro = mateFoe.id;
          p.aggroT = Math.max(p.aggroT || 0, 6);
          return this.fight(p, mateFoe, Math.hypot(mateFoe.x - p.x, mateFoe.y - p.y));
        }
        if (p.alpha) {
          if (!this.quiet) {
            const pick = this.herdAlphaPick(p);
            if (pick) {
              p.aggro = pick.id;
              p.aggroT = 8;
              return;
            }
          }
        } else {
          const a = this.players.get(herd.alphaId);
          if (a && !a.dead) {
            const idx = Math.max(0, herd.members.indexOf(p.id)),
              ang = idx * 2.399963,
              rad = HERD.slot0 + (idx % 3) * HERD.slotStep,
              tx = a.x + Math.cos(ang) * rad,
              ty = a.y + Math.sin(ang) * rad;
            if (Math.hypot(tx - p.x, ty - p.y) <= HERD.followSlack) {
              p.ix = p.iy = 0;
              return;
            }
            return this.steer(p, tx - p.x, ty - p.y);
          }
        }
      }
      if (Math.hypot(p.x - p.hx, p.y - p.hy) > 220) return this.steer(p, p.hx - p.x, p.hy - p.y);
      if (this.roll('ai', 'ai', 'ai-behave') < 0.15) {
        if (this.roll('ai', 'ai', 'ai-behave') < 0.4) {
          p.ix = p.iy = 0;
        } else {
          const rx = this.roll('ai', 'ai', 'ai-behave') - 0.5,
            ry = this.roll('ai', 'ai', 'ai-behave') - 0.5; // same two draws as the random wander; discarded when a curious wild heads for an orb
          const orb = trait === 'curious' && !p.aggro ? this.nearOrb(p, 400) : null;
          if (orb) this.steer(p, orb.x - p.x, orb.y - p.y);
          else this.steer(p, rx, ry);
        }
      }
    }
    // BR-FUN-R3: predicted-shot dodge for trained bots and leaders; roll sideways off an incoming shot line.
    reactShot(p) {
      p.wantDodge = false;
      if (p.dead || p.dodgeCd > 0 || p.stun > 0 || p.status === 'sleep' || p.status === 'freeze') return;
      const r = Number.isFinite(p.r) ? p.r : 14;
      for (const b of this.proj) {
        if (!b || b.o === p.id) continue;
        const owner = b.o != null ? this.players.get(b.o) : null;
        if (owner && (owner.dead || (this.teamsOn && sameTeam(owner, p)) || !this.duelOkay(owner, p))) continue;
        const v2 = b.vx * b.vx + b.vy * b.vy;
        if (!(v2 > 0)) continue;
        const dx = p.x - b.x,
          dy = p.y - b.y;
        const t = (dx * b.vx + dy * b.vy) / v2;
        if (t < 0 || t > BOT_FEEL.look) continue;
        const cx = b.x + b.vx * t,
          cy = b.y + b.vy * t;
        if (Math.hypot(p.x - cx, p.y - cy) > r + (b.r || 7) + BOT_FEEL.pad) continue;
        const spd = Math.sqrt(v2);
        const ux = b.vx / spd,
          uy = b.vy / spd;
        const side = (p.x - b.x) * -uy + (p.y - b.y) * ux >= 0 ? 1 : -1;
        p.wantDodge = true;
        p.dodgeDir = { ix: -uy * side, iy: ux * side };
        return;
      }
    }
    // BR-FUN-R3: deterministic value of a status/heal/guard move for trained bots and leaders (no RNG).
    statusScore(p, f, m, d) {
      const k = m.k;
      if (k === 'heal' || (m.hl > 0 && m.c === 'status')) {
        const r = p.mh > 0 ? p.hp / p.mh : 1;
        return r < BOT_FEEL.healBelow && !(p.hots && p.hots.length) ? 85 : 0;
      }
      if (k === 'shield') {
        if (d > 200 || p.shield > 0) return 0;
        const last = Number.isFinite(p.botShieldT) ? p.botShieldT : -Infinity;
        return this.time - last >= BOT_FEEL.shieldGap ? 80 : 0;
      }
      if (k === 'weather') return this.fieldKind() ? 0 : 55;
      if (k === 'self') return 55;
      if (m.ail && m.ail !== 'none') return !f.status && d <= 380 ? 60 : 0;
      if (k === 'zone') return d <= 360 ? 35 : 0;
      return 0;
    }
    fight(p, f, d) {
      const tier = BOT_TIERS[p.tier] || BOT_TIERS.normal;
      const doc = this.opts?.foeDoctrine === false ? null : doctrineFor(pickDoctrine(this.seed, p.id));
      const smart = p.tier != null || !!p.npc;
      let aim = Math.atan2(f.y - p.y, f.x - p.x);
      // BR-FUN-R3: trained bots and leaders lead moving targets; wilds keep the old aim and draw order.
      if (smart && (f.vx || f.vy)) {
        const lt = Math.min(BOT_FEEL.lead, d / 520);
        aim = Math.atan2(f.y + (f.vy || 0) * lt - p.y, f.x + (f.vx || 0) * lt - p.x);
      }
      // Aim error is the only aiming change: normal has none, so it does not consume a random draw.
      const aimErr = Math.max(0, tier.aim + (doc ? doc.aim : 0));
      if (aimErr) aim += (this.roll('ai', 'ai', 'ai-behave') - 0.5) * 2 * aimErr;
      p.aim = aim;
      p.ad = d;
      let best = -1,
        score = 0;
      p.moves.forEach((mv, i) => {
        const m = this.d.moves[mv],
          k = m.k,
          range = k === 'melee' ? p.r + 85 + f.r + MELEE.lunge : k === 'aoe' || k === 'quake' ? 130 + p.r * 1.5 + f.r : KIND[k].range;
        if (p.cd[i] > 0 || d > range) return;
        if (k === 'shield') {
          if (smart) {
            const last = Number.isFinite(p.botShieldT) ? p.botShieldT : -Infinity;
            if (d > 200 || p.shield > 0 || this.time - last < BOT_FEEL.shieldGap) return;
          } else if (d > 200 || this.roll('ai', 'ai', 'ai-behave') < 0.7) return;
        }
        const s =
          m.c === 'status' ? (smart ? this.statusScore(p, f, m, d) : this.roll('ai', 'ai', 'ai-behave') * 30) : (m.p || 50) * typeMul(this.d.types, m.t, f.types) * (p.types.includes(m.t) ? 1.5 : 1);
        if (s > score) {
          score = s;
          best = i;
        }
      });
      if (best >= 0 && smart && this.d.moves[p.moves[best]].k === 'shield') p.botShieldT = this.time;
      p.use = best;
      const melee = p.moves.some(mv => this.d.moves[mv].p && this.d.moves[mv].k === 'melee');
      if (melee || d > 320) this.steer(p, f.x - p.x, f.y - p.y);
      else this.steer(p, -(f.y - p.y) + (d < 200 ? p.x - f.x : 0), f.x - p.x);
    }
    // Trait movement: run directly away from the foe; a full overlap backs up along the facing. No RNG.
    flee(p, foe) {
      let dx = p.x - foe.x,
        dy = p.y - foe.y;
      if (dx * dx + dy * dy < 1e-6) {
        dx = -Math.cos(p.face || 0);
        dy = -Math.sin(p.face || 0);
      }
      this.steer(p, dx, dy);
    }
    // Nearest orb strictly within rad px; a truthy z keeps only orbs inside the BR zone margin used by bot foraging. No RNG.
    // orbsNear yields whole grid cells (CELL = 512), so the squared-distance bound is what enforces rad exactly.
    nearOrb(p, rad, z = null) {
      let best = null,
        bd = rad * rad;
      for (const o of this.orbsNear(p.x, p.y, rad)) {
        if (z && !this.inZone(o.x, o.y, 40)) continue;
        const d = (o.x - p.x) ** 2 + (o.y - p.y) ** 2;
        if (d < bd) {
          bd = d;
          best = o;
        }
      }
      return best;
    }
    steer(p, dx, dy) {
      const L = Math.hypot(dx, dy) || 1;
      p.ix = dx / L;
      p.iy = dy / L;
    }
  };
}
