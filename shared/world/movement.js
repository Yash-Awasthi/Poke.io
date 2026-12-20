// WorldMovement: movement methods, mixed into World by sim.js.
import { DAY, DOT, FLY_COST, T, TILE, TREES, WORLD, angDiff, clamp, natureMul, stageMul, typeMul } from './util.js';
import { ASSIST, DUEL, HOT, sameTeam } from '../rules.js';
import { weatherHazardChip, weatherHeal, weatherSpeedMul } from '../fieldWeather.js';
import { TRAITS } from '../personality.js';
import { BOND, clampBond } from '../friendship.js';
import { RACE_FEED } from '../activities.js';

// Arena Trap (BR-SIGNATURE): a live opposing holder within TRAP_RANGE slows the victim and blocks Fly.
const TRAP_RANGE = 260;
const TRAP_SLOW = 0.45;

// BR-PERSONALITY: resolve an individual's trait id; unknown, non-string or hostile values yield null.
const TRAIT_LIST = /** @type {readonly string[]} */ (TRAITS);
function traitOf(p) {
  const t = p?.tr;
  return typeof t === 'string' && TRAIT_LIST.includes(t) ? t : null;
}

/** @param {new (...args: any[]) => any} Base */
export function WorldMovement(Base) {
  return class extends Base {
    place(p, base, sp, L, x, y) {
      this.reset(p, base, L, [x, y]);
      p.sp = sp;
      p.form = this.d.species[sp].base;
      p.exp = this.expAt(sp, L);
      p.moves = this.startMoves(p.form, L);
      p.mh = 0;
      this.recalc(p);
      p.pts = Math.max(0, L - 5);
      this.autoUpgrade(p);
      p.x = p.hx = x;
      p.y = p.hy = y;
      return p;
    }
    followerPos(p, i) {
      const t = p.trail,
        k = Math.min(t.length - 1, (i + 1) * 3);
      return k >= 0 ? t[t.length - 1 - k] : [p.x, p.y];
    }
    followers(p, dt) {
      const last = p.trail[p.trail.length - 1];
      if (!last || Math.hypot(last[0] - p.x, last[1] - p.y) > 14) {
        p.trail.push([p.x, p.y]);
        if (p.trail.length > 30) p.trail.shift();
      }
      if (p.duel) return;
      if (this.quiet) return;
      if (p.dead || p.stun > 0 || p.status === 'sleep' || p.status === 'freeze') return;
      if (!p.party.length) return;
      p.supCds ||= [];
      for (let i = 0; i < p.party.length; i++) p.supCds[i] = Math.max(0, (p.supCds[i] ?? 0) - dt);
      if ((p.supT = (p.supT ?? ASSIST.tick) - dt) > 0) return;
      p.supT = ASSIST.tick;
      for (let i = 0; i < p.party.length; i++) {
        const m = p.party[i];
        if (!m || m.fainted || (m.hp ?? m.mh) <= 0) continue;
        if ((p.supCds[i] ?? 0) > 0) continue;
        if (!Array.isArray(m.moves)) continue;
        const form = m.form || this.formFor(m.sp, m.rf),
          pk = this.d.pokemon[form];
        if (!pk || !Array.isArray(pk.t)) continue;
        const [fx, fy] = this.followerPos(p, i + 1);
        let foe = null,
          fd = Infinity;
        for (const q of this.players.values()) {
          if (q === p || q.dead || q.prot > 0 || q.duel || q.id === p.duel?.id) continue;
          if (this.teamsOn && sameTeam(p, q)) continue;
          const d = Math.hypot(q.x - fx, q.y - fy);
          if (d > ASSIST.range || d >= fd) continue;
          fd = d;
          foe = q;
        }
        if (!foe) continue;
        let name = null,
          mv = null,
          eff = 0,
          best = -Infinity;
        for (const n of m.moves) {
          const x = this.d.moves[n];
          if (!x || x.c === 'status' || !pk.t.includes(x.t)) continue;
          const e = typeMul(this.d.types, x.t, foe.types);
          if (e === 0) continue;
          const s = (x.p || 50) * e * (1 / (0.35 + 9 / (x.pp || 10) + (x.p || 0) / 110) ** 0.35);
          if (s > best) {
            best = s;
            name = n;
            mv = x;
            eff = e;
          }
        }
        if (!mv) continue;
        let slot = -1;
        for (let j = 0; j < (Array.isArray(p.moves) ? p.moves.length : 0); j++) {
          const am = this.d.moves[p.moves[j]];
          if (am && am.c !== 'status' && am.t === mv.t) {
            slot = j;
            break;
          }
        }
        if (!(eff >= ASSIST.supplement || slot < 0 || (p.cd?.[slot] ?? 0) > 0.2)) continue;
        if (this.roll('assist', 'world', 'movement') >= ASSIST.chance) continue;
        const lr = clamp((m.lvl || p.lvl) / Math.max(1, p.lvl), 0.5, 1.5),
          pw = Math.max(10, (mv.p || 50) * ASSIST.power * lr),
          ang = Math.atan2(foe.y - fy, foe.x - fx),
          stabTypes = pk.t.slice();
        const shot = this.shoot(p, name, mv.t, ang, 0.6, ASSIST.cap, fx, fy, { pw, stabTypes });
        if (!shot) continue;
        // BR-FRIENDSHIP: a friendly partner shortens its assist cooldown; prefer the bench partner's bond
        // (m.bd) when the snapshot carries one, otherwise fall back to the owner's active bond (p.bd).
        const bond = clampBond(m.bd ?? p.bd ?? 0);
        p.supCds[i] = ASSIST.cooldown * (bond >= BOND.friendly ? BOND.assistCdMul : 1);
        if (!p.bot)
          this.fx.push({ k: 'assist', id: p.id, sup: i, mv: name, ty: mv.t, x: Math.round(foe.x), y: Math.round(foe.y), s: `${this.d.species[m.sp]?.n || 'Partner'} assisted with ${mv.n || name}!` });
        break;
      }
    }
    // Low-level native that bursts out of grass, water or a shaken tree and goes for the trainer who disturbed it.
    fly(p, townId) {
      const t = this.towns[townId];
      if (p?.race) return this.fx.push({ k: 'txt', id: p.id, s: RACE_FEED.noFly() });
      if (!t || p.dead || p.wild || this.zone || p.calm < 4 || (p.flyCd ?? 0) > this.time) return this.fx.push({ k: 'txt', id: p.id, s: p.calm < 4 ? "Can't fly mid-battle!" : 'Fly is recharging' });
      if (this.arenaTrapped(p)) return this.fx.push({ k: 'txt', id: p.id, s: "Can't fly while trapped!" });
      if (!((p.pts ?? 0) >= FLY_COST)) return this.fx.push({ k: 'txt', id: p.id, s: `Fly costs ${FLY_COST} upgrade point${FLY_COST === 1 ? '' : 's'}` });
      p.pts -= FLY_COST;
      if (p.duel) this.endDuel(p, 'gone');
      p.x = t.x;
      p.y = t.y + TILE * 6;
      p.vx = p.vy = p.kx = p.ky = 0;
      p.prot = 2;
      p.flyCd = this.time + 30;
      p.trail = [];
      if (typeof this.resetEggTrack === 'function') this.resetEggTrack(p);
      this.fx.push({ k: 'fly', id: p.id, s: `Flew to ${t.n}!` });
    }
    // 0 = midnight, 1 = noon. A full day lasts DAY seconds.
    speedMul(p) {
      const A = p.A,
        t = this.tile(p.x, p.y);
      let k = p.status === 'paralysis' || p.status === 'trap' ? 0.5 : 1;
      // BR-6: weather speed abilities match the active field weather (or regional sky when no field weather is set).
      if (A.wSpeed && this.weatherTypeAt(p) === A.wSpeed) k *= 1.5;
      // BR-6: field weather slows unprotected types (sandstorm: rock/ground/steel exempt, snow: ice exempt).
      k *= weatherSpeedMul(this.fieldKind(), p.types);
      if (A.quickFeet && p.status) k *= 1.5 / (p.status === 'paralysis' ? 0.5 : 1);
      if (t === T.SWAMP && !p.A.hover && !['poison', 'water', 'flying'].some(x => p.types.includes(x))) k *= 0.65;
      if (t === T.SNOW && !p.types.includes('ice')) k *= 0.9;
      if (t === T.PAVE) k *= 1.15;
      if (t === T.ICE && !p.types.includes('ice')) k *= 1.25;
      // Environmental ice zones (BR-ENVCOMBAT): non-Ice types are slowed inside a zone.
      if (Array.isArray(this.zones) && !p.types?.includes('ice')) {
        for (const z of this.zones) {
          if (z?.env === 'ice' && Math.hypot(p.x - z.x, p.y - z.y) <= z.r + p.r * 0.5) {
            k *= z.envScale || 0.5;
            break;
          }
        }
      }
      if (this.arenaTrapped(p)) k *= TRAP_SLOW;
      // BR-PERSONALITY: a timid individual below half HP gets a 12% panic speed bonus.
      if (p.mh > 0 && p.hp < p.mh * 0.5 && traitOf(p) === 'timid') k *= 1.12;
      // BR-WORLDEVENTS: event-only weather slows non-adapted types inside the unusual weather region.
      const es = this.eventSkyAt(p.x, p.y);
      if (es === 'sand' && !['rock', 'ground', 'steel'].some(x => (p.types || []).includes(x))) k *= 0.9;
      else if (es === 'snow' && !(p.types || []).includes('ice')) k *= 0.95;
      return k * (A.speed || 1) * (this.held(p).speed || 1);
    }
    // C + attack aims a catch duel at the nearest eligible wild inside the aim cone.
    duelTarget(p) {
      let best = null,
        bd = /** @type {number} */ (DUEL.range);
      for (const q of this.players.values()) {
        if (q === p || !q.wild || q.boss || q.npc || q.dead || q.duel) continue;
        const dx = q.x - p.x,
          dy = q.y - p.y,
          d = Math.hypot(dx, dy);
        if (d > bd || (best && d >= bd) || angDiff(Math.atan2(dy, dx), p.aim) > DUEL.aimCone) continue;
        best = q;
        bd = d;
      }
      return best;
    }
    // Duel lifecycle: the trainer's clock is authoritative; a wild only mirrors its timer and cleans up an orphaned duel.
    stepDuel(p, dt) {
      const d = p.duel;
      if (!d) return;
      const q = this.players.get(d.id);
      if (p.wild) {
        if (!q || q.duel?.id !== p.id) return this.endDuel(p, 'gone');
        d.t = q.duel.t;
        return;
      }
      d.t += dt;
      if (!q || q.duel?.id !== p.id) return this.endDuel(p, 'gone');
      q.duel.t = d.t;
      if (p.dead || q.dead || p.flying || q.flying) return this.endDuel(p, 'gone');
      if (d.t > DUEL.time) return this.endDuel(p, 'timeout');
      if (Math.hypot(q.x - p.x, q.y - p.y) > DUEL.leash) return this.endDuel(p, 'leash');
    }
    step(p, dt) {
      // BR-SOCIAL: trade/friendly-duel cooldowns tick down every step.
      this.stepSocialTimers(p, dt);
      // BR-BASES: camp timers, shared-camp aura and S2 cooldowns tick before the dead early-return.
      this.stepBase(p, dt);
      // BR-ACTIVITIES: tick the race timer before the dead early-return, and cancel a race if its runner dies.
      if ((p.raceCd ?? 0) > 0) p.raceCd = Math.max(0, p.raceCd - dt);
      if (p.race) {
        if (p.dead) this.endRace(p, 'dead');
        else this.stepRace(p, dt);
      }
      // BR-ACTIVITIES-S2: shared activity cooldown and fishing/contest/bracket timers, also before the dead return.
      this.stepActivities(p, dt);
      if (p.dead) {
        p.deadT += dt;
        if (p.duel) this.endDuel(p, 'gone');
        if (p.wild) this.players.delete(p.id);
        else if (p.bot && p.deadT > 3 && this.mode !== 'br') this.spawnTiered(p);
        return;
      }
      if (p.npc) {
        if (p.npc.kind === 'wanderer') this.stepWanderer(p, dt);
        else if (this.stepLeader(p, dt)) return;
      }
      const A = p.A,
        I = this.held(p);
      for (let i = 0; i < 4; i++) p.cd[i] -= dt;
      p.stun -= dt;
      p.flash -= dt;
      p.dash -= dt;
      p.aggroT -= dt;
      p.wander -= dt;
      p.prot -= dt;
      p.shield -= dt;
      p.faceT -= dt;
      p.calm += dt;
      p.roll -= dt;
      p.dodgeCd -= dt;
      p.swapCd -= dt;
      p.wet -= dt;
      if (p.duel) this.stepDuel(p, dt);
      if ((p.stT += dt) > 8) {
        p.stT = 0;
        p.st = p.st.map(s => s - Math.sign(s));
      }
      if (A.speedBoost && (p.sbT += dt) > 6 && p.st[4] < 3) {
        p.sbT = 0;
        this.stage(p, 4, 1);
      }
      if (A.regen && p.calm > 3) p.hp = Math.min(p.mh, p.hp + p.mh * A.regen * dt);
      if (I.regen) p.hp = Math.min(p.mh, p.hp + p.mh * I.regen * dt);
      // Weather abilities (BR-6): Rain Dish, Ice Body and Dry Skin are gated on real weather only — the shared field
      // weather when one is active, otherwise the region sky. Clear weather heals nothing.
      if (A.rainDish || A.iceBody || A.drySkin) {
        const wx = this.weatherAt(p.x, p.y),
          rain = wx === 'rain',
          snow = wx === 'snow',
          sun = wx === 'sun';
        if (A.rainDish && rain) p.hp = Math.min(p.mh, p.hp + p.mh * 0.01 * dt);
        if (A.iceBody && snow) p.hp = Math.min(p.mh, p.hp + p.mh * 0.01 * dt);
        if (A.drySkin) {
          if (rain) p.hp = Math.min(p.mh, p.hp + p.mh * 0.125 * dt);
          else if (sun && !A.magicGuard) {
            this.damage(p, p.mh * 0.125 * dt, p.id);
            if (p.dead) return;
          }
        }
      }
      // Field weather hazards and healing (BR-6): sandstorm/snow chip unprotected types; Grassy Terrain heals grounded
      // entities. Uses pure tables, no RNG; hazard damage is self-sourced so duels and quiet mode keep their rules.
      const fk = this.fieldKind();
      if (fk) {
        const chip = weatherHazardChip(fk, p.types, !!A.magicGuard);
        if (chip > 0) {
          this.damage(p, p.mh * chip * dt, p.id);
          if (p.dead) return;
        }
        const heal = weatherHeal(fk);
        if (heal > 0 && this.grounded(p)) p.hp = Math.min(p.mh, p.hp + p.mh * heal * dt);
      }
      // Heal over Time (BR-HOT): one tick per HOT.tick for HOT.time seconds; expired casts are dropped in place.
      if (Array.isArray(p.hots) && p.hots.length) {
        for (const h of p.hots) {
          if (!h) continue;
          h.t -= dt;
          h.tickT -= dt;
          while (h.tickT <= 1e-9 && h.t > -1e-9) {
            if (!p.dead && p.hp > 0 && p.hp < p.mh) p.hp = Math.min(p.mh, p.hp + (h.heal || 0));
            h.tickT += HOT.tick;
          }
        }
        p.hots = p.hots.filter(h => h && h.t > 0);
      }
      for (const m of p.party) {
        if (m.hp <= 0) m.fainted = true;
        m.hp = Math.min(m.mh, m.hp + m.mh * 0.01 * dt);
        if (m.fainted && m.hp >= m.mh * 0.5) m.fainted = false;
        // Bench HoT: timers run and expire even while fainted, but a fainted partner is never healed or revived by HoT.
        if (Array.isArray(m.hots) && m.hots.length) {
          for (const h of m.hots) {
            if (!h) continue;
            h.t -= dt;
            h.tickT -= dt;
            while (h.tickT <= 1e-9 && h.t > -1e-9) {
              if (!m.fainted && m.hp > 0 && m.hp < m.mh) m.hp = Math.min(m.mh, m.hp + (h.heal || 0));
              h.tickT += HOT.tick;
            }
          }
          m.hots = m.hots.filter(h => h && h.t > 0);
        }
      }
      if (A.intimidate && !p.duel && (p.intT -= dt) <= 0) {
        p.intT = 12;
        let any = false;
        for (const q of this.players.values()) {
          if (q !== p && !q.dead && !q.wild && !q.duel && Math.hypot(q.x - p.x, q.y - p.y) < 260) {
            this.stage(q, 0, -1, true);
            any = true;
          }
        }
        if (any) this.fx.push({ k: 'txt', id: p.id, s: 'Intimidate!' });
      }
      if (p.status) {
        const sdt = typeof this.featurePass === 'function' ? this.featurePass('status-clock', 'statusDt', { p, dt }) : undefined;
        const statusDt = Number.isFinite(sdt) ? Math.max(0, Math.min(dt, sdt)) : dt;
        if ((p.statusT -= statusDt) <= 0) p.status = null;
        else if (DOT[p.status] && !A.magicGuard) {
          if (A.poisonHeal && p.status === 'poison') p.hp = Math.min(p.mh, p.hp + (p.mh / 10) * statusDt);
          else this.damage(p, p.mh * DOT[p.status] * statusDt, p.statusBy);
        }
        if (p.dead) return;
      }
      if (this.tile(p.x, p.y) === T.LAVA && !this.lavaSafe(p)) {
        this.damage(p, p.mh * 0.06 * dt, 0);
        if (this.roll('status', 'world', 'movement') < dt * 0.3) this.applyStatus(p, 'burn', null);
        if ((p.lavaT -= dt) <= 0) {
          p.lavaT = 1;
          this.fx.push({ k: 'txt', id: p.id, s: 'Hot!' });
        }
        if (p.dead) return;
      }
      if (p.temp && (p.temp.t -= dt) <= 0) {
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
      if (p.bot) this.think(p, dt);

      const busy = p.stun > 0 || p.status === 'sleep' || p.status === 'freeze';
      let ix = p.ix,
        iy = p.iy;
      if (p.status === 'confusion') {
        ix = -ix;
        iy = -iy;
      }
      let spd = (100 + p.base[5] * 0.55) * (1 + p.up[5] * 0.03) * natureMul(p.nat, 4) * stageMul(p.st[4]) * this.speedMul(p);
      if (p.wild && !p.aggro) spd *= 0.4;
      if (busy) spd = 0;
      // Velocity eases toward the input direction so analog input gives smooth 360° turns.
      // Heavy bodies take longer to get going and to turn; light ones are twitchy.
      // Ice is slippery: anyone but an Ice type keeps sliding and turns slowly.
      const slip = this.tile(p.x, p.y) === T.ICE && !p.types.includes('ice') ? 0.12 : 1;
      const acc = Math.min(1, dt * 12 * slip * clamp(Math.sqrt(30 / p.kg), 0.35, 1.3)),
        decay = Math.max(0, 1 - dt * 7);
      if (p.wantDodge && p.dodgeCd <= 0 && !busy) {
        const dd = p.dodgeDir;
        p.dodgeDir = null;
        this.dodge(p, dd ? dd.ix : ix, dd ? dd.iy : iy);
      }
      p.vx += (ix * spd - p.vx) * acc;
      p.vy += (iy * spd - p.vy) * acc;
      let mx = p.vx + p.kx,
        my = p.vy + p.ky;
      if (p.dash > 0) {
        const ds = p.roll > 0 ? p.rollSpd : 420;
        mx = p.dx * ds + p.kx;
        my = p.dy * ds + p.ky;
      }
      p.kx *= decay;
      p.ky *= decay;
      // BR-FRIENDSHIP: travelling on foot builds bond with the active Pokemon. Wilds, NPCs and the dead never
      // bank distance; Fly/teleports set p.x/p.y directly outside step(), so they add no displacement here.
      const ox = p.x,
        oy = p.y;
      this.moveBy(p, mx * dt, my * dt);
      if (!p.wild && !p.npc && !p.dead) {
        // Probe the bond cap through clampBond so the hook never depends on extra BOND field names.
        const cap = clampBond(Number.MAX_SAFE_INTEGER);
        const moved = Math.hypot(p.x - ox, p.y - oy);
        if (Number.isFinite(cap) && cap < Number.MAX_SAFE_INTEGER && clampBond(p.bd ?? 0) >= cap) p.bdDist = 0;
        else if (Number.isFinite(moved) && moved > 0) {
          p.bdDist = (p.bdDist || 0) + moved;
          while (p.bdDist >= BOND.walkDist) {
            p.bdDist -= BOND.walkDist;
            if (typeof this.gainBond === 'function') this.gainBond(p, BOND.walkGain);
          }
        }
      }
      if (p.faceT > 0) p.face = p.aim;
      else if (Math.hypot(p.vx, p.vy) > 25) p.face = Math.atan2(p.vy, p.vx);
      if (!busy && p.use >= 0) {
        const q = p.wantCatch && !p.duel && !p.wild && !p.npc && this.mode !== 'br' ? this.duelTarget(p) : null;
        if (q) {
          this.startDuel(p, q);
          if (p.bot) p.use = -1;
        } else {
          this.useMove(p, p.use);
          if (p.bot) p.use = -1;
        }
      }
      if (!p.bot) this.forage(p, dt);
      if (p.party.length) this.followers(p, dt);
      if (!p.wild && (p.townT -= dt) <= 0) {
        p.townT = 0.5;
        p.town = this.nearTown(p.x, p.y)?.n || null;
      }
      // Pokémon Centers: standing in town slowly heals the whole party (not in Battle Royale).
      if (p.town && !this.zone) {
        p.hp = Math.min(p.mh, p.hp + p.mh * 0.04 * dt);
        for (const m of p.party) m.hp = Math.min(m.mh, m.hp + m.mh * 0.04 * dt);
      }

      if (p.wild || p.npc) return;
      const rr = (p.r + 10) * (traitOf(p) === 'curious' ? 1.25 : 1);
      for (const o of [...this.orbsNear(p.x, p.y, rr)]) {
        const dx = o.x - p.x,
          dy = o.y - p.y;
        if (dx * dx + dy * dy < rr * rr) this.pickup(p, o);
        if (p.dead) return;
      }
    }
    moveBy(p, mx, my) {
      const stuck = this.solid(p, p.x, p.y),
        e = Math.min(p.r * 0.5, 20);
      const nx = p.x + mx + Math.sign(mx) * e,
        ny = p.y + my + Math.sign(my) * e;
      if (stuck || !this.solid(p, nx, p.y)) p.x = clamp(p.x + mx, TILE * 3, WORLD - TILE * 3);
      else if (mx && TREES.has(this.tile(nx, p.y))) p.bump = [(nx / TILE) | 0, (p.y / TILE) | 0];
      if (stuck || !this.solid(p, p.x, ny)) p.y = clamp(p.y + my, TILE * 3, WORLD - TILE * 3);
      else if (my && TREES.has(this.tile(p.x, ny))) p.bump = [(p.x / TILE) | 0, (ny / TILE) | 0];
      this.featurePass?.('arena-props', 'moved', { p, x: p.x, y: p.y });
      this.featurePass?.('field-permits', 'moved', { p, x: p.x, y: p.y });
    }
    // Dodge roll: brief invulnerability. Light, small, fast Pokémon roll farther and recharge sooner.
    dodge(p, ix, iy) {
      const L = Math.hypot(ix, iy),
        a = L > 0.1 ? Math.atan2(iy, ix) : p.face;
      p.dx = Math.cos(a);
      p.dy = Math.sin(a);
      p.dash = 0.22;
      p.roll = 0.3;
      p.prot = 0;
      p.wantDodge = false;
      p.dodgeDir = null;
      p.rollSpd = 380 + p.base[5] * 1.4;
      p.dodgeCd = clamp(1 + Math.sqrt(p.kg) / 8 + p.r / 60, 1.2, 4.5);
      this.fx.push({ k: 'roll', id: p.id, a: +a.toFixed(2) });
    }
    // Passive evasion vs aimed attacks: tiny bodies slip through, big ones never do.
    sizeEvade(q) {
      return clamp((24 - q.r) / 60, 0, 0.15);
    }
    pressured(p) {
      for (const q of this.players.values()) {
        if (q === p || q.dead || !q.A.pressure) continue;
        // A duelist feels only its partner's Pressure; bystanders never slow a duel down.
        if (p.duel ? q.id !== p.duel.id : q.duel) continue;
        if (Math.hypot(q.x - p.x, q.y - p.y) < 260) return true;
      }
      return false;
    }
    arenaTrapped(p) {
      if (!p || p.dead) return false;
      for (const q of this.players.values()) {
        if (q === p || q.dead || !(q.hp > 0) || !q.A?.arenaTrap) continue;
        // Duel isolation mirrors pressured(): a duelist feels only its partner's trap; bystanders never trap a duelist.
        if (p.duel ? q.id !== p.duel.id : q.duel) continue;
        if (this.teamsOn && sameTeam(p, q)) continue;
        if (Math.hypot(q.x - p.x, q.y - p.y) < TRAP_RANGE) return true;
      }
      return false;
    }
    // Snap a human's aim onto the closest target inside a narrow cone, so near-misses still connect.
  };
}
