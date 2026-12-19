// WorldAi: ai methods, mixed into World by sim.js.
import { BOSS, BOT_FEEL, BOT_TIERS, MELEE, STALEMATE, sameTeam } from '../rules.js';
import { TRAITS, TRAIT_INFO } from '../personality.js';
import { BIOMES, BOSS_EVERY, HELD_NAMES, KIND, NEAR, REGIONS, T, TILE, WORLD, clamp, typeMul } from './util.js';
import { climateById, climateLevelShift, climateAggroBonus, climateTreat } from '../climates.js';
import { EGG } from '../eggs.js';
import { HERD, HERD_FEED, herdFor, herdSpecies } from '../herds.js';

const BOT_FOE_RANGE = 480;
const BOSS_AGGRO_RANGE = 380;
// Individual trait id for a creature, or null when absent/unknown. Prototype-safe, never throws, no RNG.
const TRAIT_LIST = /** @type {readonly string[]} */ (TRAITS);
function traitOf(p) {
  const t = p?.tr;
  return typeof t === 'string' && TRAIT_LIST.includes(t) ? t : null;
}
// Per-trait notice radius multiplier: aggressive spots foes sooner, calm later.
function noticeMul(trait) {
  if (trait === 'aggressive') return 1.15;
  if (trait === 'calm') return 0.75;
  return 1;
}
// Short field tell for a wild's trait, read by world.traitTell(p) on a kindred-spirit encounter.
const WILD_TELLS = Object.freeze({
  timid: 'It eyes the exits.',
  aggressive: 'It bares its teeth at anything that moves.',
  curious: 'It tilts its head toward every glint.',
  protective: 'It plants itself between you and the tall grass.',
  bold: 'It meets your gaze without flinching.',
  calm: 'It breathes slow and even.',
});

/** @param {new (...args: any[]) => any} Base */
export function WorldAi(Base) {
  return class extends Base {
    depthOf(sp) {
      let d = 0;
      for (let s = this.d.species[sp]; s.from && this.d.species[s.from]; s = this.d.species[s.from]) d++;
      return d;
    }
    maxDepth(sp) {
      this.depths ??= new Map();
      if (!this.depths.has(sp)) {
        const e = this.d.species[sp].evo;
        this.depths.set(sp, e?.length ? 1 + Math.max(...e.map(x => this.maxDepth(x.to))) : 0);
      }
      return this.depths.get(sp);
    }
    // Level and evolution stage of a random living human: same stage, or one off 1 time in 25, never further.
    tier() {
      const ref = this.pick([...this.players.values()].filter(p => !p.bot && !p.dead));
      if (!ref) return { lvl: 5 + ((this.rand() * 6) | 0), stage: 0, region: (this.rand() * REGIONS.length) | 0 };
      let stage = this.depthOf(ref.sp);
      if (this.rand() < 1 / 25) stage = Math.max(0, stage + (this.rand() < 0.5 ? -1 : 1));
      return { lvl: clamp(ref.lvl + Math.round((this.rand() * 2 - 1) * 3), 3, 100), stage, region: this.regionOf(ref.x, ref.y) };
    }
    // Walk one random evolution branch from a stage-1 species whose line is long enough; `ok` narrows the base (e.g. biome type).
    lineAt(stage, ...filters) {
      for (let s = stage; s >= 0; s--) {
        for (const f of [...filters, () => true]) {
          const pool = this.starters.filter(b => f(b) && this.maxDepth(b) >= s);
          if (!pool.length) continue;
          let sp = this.pick(pool);
          const base = sp;
          for (let i = 0; i < s; i++) sp = this.pick(this.d.species[sp].evo.filter(e => this.maxDepth(e.to) >= s - i - 1)).to;
          return { base, sp };
        }
      }
    }
    inGen(base, region) {
      const id = this.d.pokemon[this.d.species[base].base].id;
      return REGIONS[region].gen.some(([lo, hi]) => id >= lo && id <= hi);
    }
    // Regional variants (Alolan Vulpix, Galarian Meowth, Hisuian Growlithe, Paldean Wooper) for wilds born in those regions.
    regionalSuffix(sp, region) {
      const ok = (REGIONS[region].forms || []).filter(x => this.d.pokemon[`${this.d.species[sp].base}-${x}`]);
      return ok.length ? this.pick(ok) : null;
    }
    formFor(sp, rf) {
      const f = rf && `${this.d.species[sp].base}-${rf}`;
      return f && this.d.pokemon[f] ? f : this.d.species[sp].base;
    }
    // Elemental typing of a species line: base form, plus regional variants when a region is given (no RNG).
    typed(base, types, region) {
      const sp = this.d.species[base];
      if (!sp || !Array.isArray(types)) return false;
      const mon = this.d.pokemon[sp.base];
      if (mon?.t?.some(t => types.includes(t))) return true;
      if (region != null) {
        const forms = REGIONS[region]?.forms || [];
        return forms.some(f => this.d.pokemon[`${sp.base}-${f}`]?.t?.some(t => types.includes(t)));
      }
      return false;
    }
    // Whether a species line has any regional form in a region; pure lookup, never draws RNG.
    hasRegional(base, region) {
      const sp = this.d.species[base];
      if (!sp || region == null) return false;
      const forms = REGIONS[region]?.forms || [];
      return forms.some(f => !!this.d.pokemon[`${sp.base}-${f}`]);
    }
    spawnTiered(p, lvlShift = 0) {
      const { lvl, stage } = this.tier();
      const [x, y] = this.spotNearAnchor(p.wild ? null : p, p.wild ? 900 : 1600, p.wild ? NEAR : 4200),
        here = this.regionOf(x, y),
        cid = this.climateAt(x, y),
        types = BIOMES[this.biomeAt(x, y)]?.types || [],
        ctypes = climateById(cid)?.types || [],
        // BR-CLIMATE-S2: wilds in harsh climates spawn one level higher; bots and trainers are unchanged.
        L = clamp(lvl + lvlShift + (p.wild ? climateLevelShift(cid) : 0), 3, 100);
      // BR-CLIMATE spawn ladder for wilds: region gen + biome + climate -> biome -> climate -> region gen -> any.
      const biomeOk = b => !types.length || this.typed(b, types, here),
        climateOk = b => !ctypes.length || this.typed(b, ctypes, here),
        nativeOk = b => this.inGen(b, here) || this.hasRegional(b, here);
      const night = p.wild && this.isNight() && this.rand() < 0.4;
      const filters = night
        ? [b => this.typed(b, ['ghost', 'dark'], here) && this.inGen(b, here), b => this.typed(b, ['ghost', 'dark'], here)]
        : p.wild
          ? [b => this.inGen(b, here) && biomeOk(b) && climateOk(b), ...(types.length ? [b => biomeOk(b)] : []), ...(ctypes.length ? [b => climateOk(b)] : []), b => nativeOk(b)]
          : [];
      const { base, sp } = this.lineAt(stage, ...filters);
      this.place(p, base, sp, L, x, y);
      if (p.wild) {
        const rf = this.regionalSuffix(base, here) || this.regionalSuffix(sp, here);
        if (rf) {
          p.rf = rf;
          p.form = this.formFor(sp, rf);
          p.moves = this.startMoves(p.form, L);
          p.mh = 0;
          this.recalc(p);
        }
      }
      return p;
    }
    ambush(p, types, how, x, y) {
      if (p.duel) return;
      if ([...this.players.values()].filter(q => q.wild).length > this.wildTarget + 20) return;
      const region = this.regionOf(p.x, p.y),
        cid = this.climateAt(x, y),
        list = Array.isArray(types) ? types : [],
        ctypes = climateById(cid)?.types || [],
        typeOk = list.length ? b => this.typed(b, list, region) : null,
        climateOk = ctypes.length ? b => this.typed(b, ctypes, region) : null,
        filters = [],
        L = clamp(p.lvl - 2 - ((this.rand() * 4) | 0) + climateLevelShift(cid), 2, 100);
      // BR-CLIMATE-S3: ambushers prefer a species matching both the trigger types and the local climate, then type, then climate.
      if (typeOk && climateOk)
        filters.push(
          b => this.inGen(b, region) && typeOk(b) && climateOk(b),
          b => typeOk(b) && climateOk(b),
        );
      if (typeOk) filters.push(b => this.inGen(b, region) && typeOk(b), typeOk);
      if (climateOk) filters.push(b => this.inGen(b, region) && climateOk(b), climateOk);
      const { base, sp } = this.lineAt(0, ...filters);
      const w = this.place(this.addPlayer('', base, { wild: true }), base, sp, L, x, y);
      w.aggro = p.id;
      w.aggroT = 6 + climateAggroBonus(cid);
      this.fx.push({ k: 'txt', id: w.id, s: `A wild ${this.spName(w)} ${how}!` });
      return w;
    }
    dropTreat(p, x, y) {
      // BR-CLIMATE-S2: the treat table follows the local climate (same single roll, no extra RNG).
      const r = this.rand(),
        k = climateTreat(this.climateAt(p.x, p.y), r);
      this.spawnOrb(k, x, y);
      this.fx.push({ k: 'txt', id: p.id, s: 'Something dropped!' });
    }
    // Running through tall grass, surfing, or bumping trees shakes things loose: rare treats and the odd ambush.
    forage(p, dt) {
      const bump = p.bump;
      p.bump = null;
      if ((p.rustT -= dt) > 0 || Math.hypot(p.vx, p.vy) < 80) return;
      p.rustT = 0.5;
      const t = this.tile(p.x, p.y),
        ahead = [p.x + Math.cos(p.face) * (p.r + 45), p.y + Math.sin(p.face) * (p.r + 45)];
      const side = p.face + (this.rand() < 0.5 ? 1.2 : -1.2),
        beside = [p.x + Math.cos(side) * (p.r + 70), p.y + Math.sin(side) * (p.r + 70)];
      if (t === T.TALL) {
        this.fx.push({ k: 'rustle', x: Math.round(p.x), y: Math.round(p.y + p.r * 0.6) });
        if (this.rand() < 0.015) this.dropTreat(p, ...ahead);
        else if (this.rand() < 0.03) this.ambush(p, ['bug', 'grass', 'normal'], 'jumped out of the grass', ...beside);
      } else if (t === T.WATER) {
        this.fx.push({ k: 'splash', x: Math.round(p.x), y: Math.round(p.y + p.r * 0.6) });
        if (this.rand() < 0.01) this.dropTreat(p, ...ahead);
        else if (this.rand() < 0.03) this.ambush(p, ['water'], 'surfaced', ...beside);
      }
      if (bump && (p.bumpCd ?? 0) <= this.time) {
        const [tx, ty] = bump,
          behind = [p.x - Math.cos(p.face) * 30, p.y - Math.sin(p.face) * 30];
        p.bumpCd = this.time + 1.2;
        this.fx.push({ k: 'shake', tx, ty, x: tx * TILE + 16, y: ty * TILE + 16 });
        if (this.rand() < 0.12) this.dropTreat(p, ...behind);
        else if (this.rand() < 0.05) this.ambush(p, ['bug', 'flying', 'grass'], 'fell out of the tree', ...beside);
        else if (typeof this.giveEgg === 'function' && this.rand() < EGG.bumpChance) this.giveEgg(p, 'tree');
      }
    }
    traitTell(p) {
      const t = p?.tr;
      if (typeof t === 'string' && Object.prototype.hasOwnProperty.call(TRAIT_INFO, t)) {
        const info = TRAIT_INFO[t];
        return { id: t, n: info.n, d: info.d, quip: WILD_TELLS[t] || '' };
      }
      return { id: 'unknown', n: 'Unknown', d: 'No known trait.', quip: '' };
    }
    think(p, dt) {
      // BR-FUN-R3: trained bots (not NPC leaders or wilds) watch incoming shots every tick and roll sideways.
      if (!p.npc && p.tier != null) this.reactShot(p);
      else p.wantDodge = false;
      if (p.npc && p.npc.kind === 'wanderer') return this.thinkWanderer(p, dt);
      if ((p.think -= dt) > 0) return;
      const tier = BOT_TIERS[p.tier] || BOT_TIERS.normal;
      p.think = tier.react[0] + this.rand() * tier.react[1];
      if (p.npc) return this.thinkLeader(p);
      if (p.duel && !p.wild && !p.npc) return;
      if (p.wander > 0) return;
      const trait = traitOf(p);
      const moved = Math.hypot(p.x - (p.lx ?? 0), p.y - (p.ly ?? 0));
      p.lx = p.x;
      p.ly = p.y;
      if (moved < 3 && (p.ix || p.iy) && !p.wild) {
        const rx = this.rand() - 0.5,
          ry = this.rand() - 0.5;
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
      const reach = bout ? Infinity : BOT_FOE_RANGE * noticeMul(trait);
      const pressured = bout && this.staleN > 0;
      let foe = null,
        fd = reach,
        fr = Infinity;
      for (const q of this.players.values()) {
        if (q === p || q.dead || q.prot > 0 || q.duel) continue;
        if (bout && (q.wild || q.npc)) continue;
        const provoked = p.lastHit === q.id || q.aggro === p.id;
        // Bots leave much weaker trainers alone unless provoked, so fresh spawns get room to grow.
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
      if (foe && !pressured && hpR < 0.3 && foe.lvl >= p.lvl - 5) return this.steer(p, p.x - foe.x, p.y - foe.y);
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
      if (this.rand() < 0.15) {
        if (this.rand() < 0.4) {
          p.ix = p.iy = 0;
        } else {
          const rx = this.rand() - 0.5,
            ry = this.rand() - 0.5; // same two draws as the random wander; discarded when a curious wild heads for an orb
          const orb = trait === 'curious' && !p.aggro ? this.nearOrb(p, 400) : null;
          if (orb) this.steer(p, orb.x - p.x, orb.y - p.y);
          else this.steer(p, rx, ry);
        }
      }
    }
    // BR-FUN-FS: boss phase index from current health: 0 above 60%, 1 at or below 60%, 2 at or below 30%.
    bossPhase(p) {
      const r = p.mh > 0 ? p.hp / p.mh : 0;
      return r <= BOSS.phase3 ? 2 : r <= BOSS.phase2 ? 1 : 0;
    }
    // Deterministic slam layout for a phase: 1 mark at the foe's feet, 2 marks (feet + led spot), or 5 marks (led
    // spot plus a fixed four-way ring). No RNG draws; the pattern directions and lead time are constants.
    bossSlamPlan(p, foe, ph) {
      const x = foe.x,
        y = foe.y,
        lead = ph >= 1 ? BOSS.lead : 0,
        tx = x + (foe.vx || 0) * lead,
        ty = y + (foe.vy || 0) * lead,
        r = BOSS.radius[ph];
      if (ph === 0) return [{ x: tx, y: ty, r }];
      if (ph === 1)
        return [
          { x, y, r },
          { x: tx, y: ty, r },
        ];
      return [
        { x, y, r },
        { x: tx + BOSS.spread, y: ty, r },
        { x: tx - BOSS.spread, y: ty, r },
        { x: tx, y: ty + BOSS.spread, r },
        { x: tx, y: ty - BOSS.spread, r },
      ];
    }
    // BR-FUN-FS: one think tick of the boss kit. Phase changes roar and grant a brief guard, each slam is queued
    // through the shared strike list with a wind-up (boss stands still, telegraph text + ring fx) and a recovery
    // window (boss only closes distance). Zero RNG draws: every timing and pattern is constant/deterministic.
    bossFight(p, foe) {
      const ph = this.bossPhase(p),
        now = this.time;
      if (ph > (p.bossPh ?? 0)) {
        p.bossPh = ph;
        p.bossT = 0;
        p.bossRec = now + BOSS.phasePause;
        p.prot = Math.max(p.prot || 0, BOSS.phaseGuard);
        this.fx.push({ k: 'txt', id: p.id, s: `${this.spName(p)} enters phase ${ph + 1}!` });
      }
      const d = Math.hypot(foe.x - p.x, foe.y - p.y);
      if (p.bossT > now) {
        p.ix = 0;
        p.iy = 0;
        return;
      }
      if ((p.bossRec || 0) > now) {
        if (d > 190) this.steer(p, foe.x - p.x, foe.y - p.y);
        else {
          p.ix = 0;
          p.iy = 0;
        }
        return;
      }
      const mv =
        p.moves.find(id => {
          const m = this.d.moves[id];
          return m && m.c !== 'status' && (m.p || 0) > 0;
        }) || p.moves[0];
      const m = mv ? this.d.moves[mv] : null;
      if (!m) return;
      const plan = this.bossSlamPlan(p, foe, ph),
        pw = m.c === 'status' ? 60 : Math.max(40, m.p || 60),
        ang = +Math.atan2(foe.y - p.y, foe.x - p.x).toFixed(2);
      let queued = 0;
      for (const s of plan) {
        if (this.overBudget('strike')) break;
        const sx = Math.round(s.x),
          sy = Math.round(s.y);
        this.strikes.push({ x: sx, y: sy, r: s.r, t: BOSS.windup[ph], o: p.id, mv, boss: 1, cap: BOSS.cap[ph], pw, ph });
        this.fx.push({ k: 'strike', id: p.id, mv, t: m.t, x: sx, y: sy, r: Math.round(s.r), a: ang });
        queued++;
      }
      if (!queued) return;
      p.bossT = now + BOSS.windup[ph];
      p.bossRec = p.bossT + BOSS.recover[ph];
      p.ix = 0;
      p.iy = 0;
      this.fx.push({ k: 'txt', id: p.id, s: `${this.spName(p)} is winding up a ${ph === 0 ? 'Slam' : ph === 1 ? 'Twin Slam' : 'Ring Slam'}!` });
    }
    // BR-FUN-R3: predicted-shot dodge for trained bots. Pure geometry, zero RNG; sets wantDodge + dodgeDir for
    // movement, which rolls on the next step if the dodge cooldown is ready.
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
      const smart = p.tier != null || !!p.npc;
      let aim = Math.atan2(f.y - p.y, f.x - p.x);
      // BR-FUN-R3: trained bots and leaders lead moving targets; wilds keep the old aim and draw order.
      if (smart && (f.vx || f.vy)) {
        const lt = Math.min(BOT_FEEL.lead, d / 520);
        aim = Math.atan2(f.y + (f.vy || 0) * lt - p.y, f.x + (f.vx || 0) * lt - p.x);
      }
      // Aim error is the only aiming change: normal has none, so it does not consume a random draw.
      if (tier.aim) aim += (this.rand() - 0.5) * 2 * tier.aim;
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
          } else if (d > 200 || this.rand() < 0.7) return;
        }
        const s = m.c === 'status' ? (smart ? this.statusScore(p, f, m, d) : this.rand() * 30) : (m.p || 50) * typeMul(this.d.types, m.t, f.types) * (p.types.includes(m.t) ? 1.5 : 1);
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
    // BR-HERDS: one migrating herd at a time. The spawn slot is a pure hash of seed/cycle (shared/herds.js);
    // positions and levels are seeded draws/lookups, so a seed plus an input log still replays exactly.
    herdFoe(p, herd) {
      for (const id of herd.members) {
        if (id === p.id) continue;
        const m = this.players.get(id);
        if (!m || m.dead || !(m.aggroT > 0)) continue;
        const f = m.aggro && this.players.get(m.aggro);
        if (!f || f.dead || (f.duel && f.duel.id !== p.id)) continue;
        if (this.quiet && !f.wild) continue;
        return f;
      }
      return null;
    }
    // The alpha claims its ground: nearest unprotected trainer inside the alpha range (multiplied by its notice trait).
    herdAlphaPick(p) {
      const reach = HERD.alphaRange * noticeMul(traitOf(p));
      let pick = null,
        pd = reach;
      for (const q of this.players.values()) {
        if (q.wild || q.dead || q.prot > 0 || q.duel) continue;
        const d = Math.hypot(q.x - p.x, q.y - p.y);
        if (d < pd) {
          pick = q;
          pd = d;
        }
      }
      return pick;
    }
    herdWaypoint(h, alpha) {
      h.migT = HERD.migrateEvery;
      const a = this.rand() * Math.PI * 2,
        d = HERD.migrateR0 + this.rand() * (HERD.migrateR1 - HERD.migrateR0),
        tx = clamp(alpha.x + Math.cos(a) * d, TILE * 4, WORLD - TILE * 4),
        ty = clamp(alpha.y + Math.sin(a) * d, TILE * 4, WORLD - TILE * 4);
      const spot = this.nearSpot(alpha, tx, ty, 0, 320);
      [h.wx, h.wy] = spot || [tx, ty];
      alpha.hx = h.wx;
      alpha.hy = h.wy;
    }
    stepHerds(dt) {
      if (!this.herdsOn || this.over) return;
      this.herds ??= new Map();
      for (const h of [...this.herds.values()]) this.stepHerd(h, dt);
      if (this.time < HERD.first || this.herds.size) return;
      const c = Math.floor((this.time - HERD.first) / HERD.cycle);
      if (c <= (this.herdC ?? -1)) return;
      this.herdC = c;
      const s = herdFor(this.seed, c);
      if (s) this.spawnHerd(s);
    }
    stepHerd(h, dt) {
      h.t -= dt;
      const alive = [];
      for (const id of h.members) {
        const p = this.players.get(id);
        if (!p || p.dead || !p.wild || p.herd !== h.id) {
          if (p && p.herd === h.id) {
            p.herd = 0;
            p.alpha = false;
          }
          continue;
        }
        alive.push(id);
      }
      h.members = alive;
      if (!alive.length) {
        this.herds.delete(h.id);
        return;
      }
      let alpha = this.players.get(h.alphaId);
      if (!alpha || alpha.dead || !alpha.wild) {
        // Succession: the strongest survivor (level, then lowest id) takes the lead and inherits the migration waypoint.
        alpha = alive.map(id => this.players.get(id)).sort((a, b) => b.lvl - a.lvl || a.id - b.id)[0];
        h.alphaId = alpha.id;
        alpha.alpha = true;
        alpha.hx = h.wx;
        alpha.hy = h.wy;
        this.fx.push({ k: 'feed', s: HERD_FEED.succession(this.spName(alpha)) });
      }
      h.migT -= dt;
      if (h.migT <= 0 || Math.hypot(alpha.x - h.wx, alpha.y - h.wy) < HERD.waypointSlack) this.herdWaypoint(h, alpha);
      if (h.t <= 0) {
        for (const id of alive) {
          const p = this.players.get(id);
          if (p) {
            p.herd = 0;
            p.alpha = false;
          }
        }
        this.herds.delete(h.id);
        this.fx.push({ k: 'feed', s: HERD_FEED.disperse(this.spName(alpha)) });
      }
    }
    spawnHerd(s) {
      if (this.herds?.size) return null;
      const anchors = this.anchors();
      if (!anchors.length || !Array.isArray(this.starters) || !this.starters.length) return null;
      const ref = anchors[0],
        region = this.regionOf(ref.x, ref.y),
        size = clamp(s.size | 0 || HERD.sizeMin, HERD.sizeMin, HERD.sizeMax);
      let n = 0;
      for (const p of this.players.values()) if (p.wild && !p.dead) n++;
      if (n + size > Math.max(this.wildTarget || 0, size) + 20) return null;
      const pool = this.starters.filter(b => this.inGen(b, region)),
        bases = pool.length ? pool : this.starters,
        base = bases[(s.pick >>> 0) % bases.length],
        [ax, ay] = this.spotNearAnchor(null, 900, NEAR),
        lvl = clamp((ref.lvl || 5) - 2, 3, 100),
        id = (this.herdSeq = (this.herdSeq || 0) + 1);
      this.herds ??= new Map();
      const h = { id, alphaId: 0, members: [], t: HERD.dur, migT: 0, wx: ax, wy: ay, region, seq: s.cycle };
      this.herds.set(id, h);
      for (let i = 0; i < size; i++) {
        const isA = i === 0,
          sp = herdSpecies(this.d.species, base, isA ? 1 : 0, (s.salt + i) >>> 0),
          L = clamp(lvl + (isA ? HERD.alphaBonus : 0) - (isA ? 0 : i % 3), 2, 100),
          ang = i * 2.399963,
          rad = isA ? 0 : HERD.slot0 + (i % 3) * HERD.slotStep,
          tx = ax + Math.cos(ang) * rad,
          ty = ay + Math.sin(ang) * rad,
          spot = this.nearSpot(null, tx, ty, 0, 60) || [tx, ty];
        const w = this.addPlayer('', sp, { wild: true, lvl: L, at: spot });
        this.place(w, base, sp, L, spot[0], spot[1]);
        w.herd = id;
        w.alpha = isA;
        w.aggro = 0;
        w.aggroT = 0;
        h.members.push(w.id);
        if (isA) h.alphaId = w.id;
      }
      const alpha = this.players.get(h.alphaId);
      if (alpha) this.herdWaypoint(h, alpha);
      this.fx.push({ k: 'feed', s: HERD_FEED.spawn(alpha ? this.spName(alpha) : base, REGIONS[region].n, size) });
      return h;
    }
    upkeepWild(dt) {
      if (this.over) return;
      this.stepHerds(dt);
      let n = 0,
        boss = false;
      for (const p of this.players.values())
        if (p.wild && !p.dead) {
          n++;
          boss ||= p.boss;
        }
      // BR-WORLDEVENTS: do not spawn the periodic roaming boss during a legendary sighting telegraph.
      boss ||= this.ev?.k === 'legend' && this.ev.ph === 0;
      const target = Math.min(this.wildTarget, 45 * Math.max(1, this.anchors().length));
      if (n < target && this.rand() < dt * 4) this.spawnWild(false);
      if (!boss && this.legends.length && (this.bossT -= dt) <= 0) {
        this.bossT = BOSS_EVERY;
        this.spawnWild(true);
      }
    }
    spawnWild(boss) {
      if (!boss) return this.spawnTiered(this.addPlayer('', this.pick(this.starters), { wild: true }), -2);
      const p = this.addPlayer('', this.pick(this.legends), { wild: true, boss, lvl: 60 + ((this.rand() * 20) | 0), at: this.spotNearAnchor(null, 1500, NEAR) });
      this.fx.push({ k: 'feed', s: `A ${this.label(p)} appeared in ${REGIONS[this.regionOf(p.x, p.y)].n}!`, boss: 1, x: Math.round(p.x), y: Math.round(p.y) });
      return p;
    }
    // ---- Leagues: gym leaders, Elite Four and champions as real-time boss trainers ----
    rootOf(sp) {
      let s = sp;
      while (this.d.species[s].from && this.d.species[this.d.species[s].from]) s = this.d.species[s].from;
      return s;
    }
    leaderInfo(L) {
      const n = L.npc;
      if (n.kind === 'gym') return { name: n.name, type: n.type, ace: n.ace, title: n.badge };
      const [name, type, ace] = n.members[n.stage];
      return { name, type, ace, title: n.league };
    }
    spawnLeaders() {
      for (const t of this.towns) {
        const reg = REGIONS[t.region],
          spots = [...t.gyms.map(gi => ['gym', gi]), ...(t.league ? [['league', 0]] : [])];
        spots.forEach(([kind, gi], k) => {
          const g = reg.gyms[gi],
            npc =
              kind === 'gym'
                ? { kind, region: t.region, idx: gi, name: g[0], type: g[1], badge: g[2], ace: g[4] }
                : { kind, region: t.region, idx: 0, stage: 0, members: reg.league.members, league: reg.league.n };
          const L = this.addPlayer(kind === 'gym' ? g[0] : reg.league.n, this.starters[0], { npc });
          L.home = [t.x + (k - (spots.length - 1) / 2) * 90, t.y + TILE * 2.5];
          this.idle(L, 0);
        });
      }
    }
    idle(L, cool) {
      L.npc.stage = 0;
      const { name, ace } = this.leaderInfo(L),
        sp = this.d.species[ace] ? ace : this.starters[0];
      this.place(L, this.rootOf(sp), sp, 30, ...L.home);
      Object.assign(L, { name: L.npc.kind === 'gym' ? name : L.npc.league, dormant: true, cool, prot: 1e9, challenger: 0, party: [], dead: false, face: Math.PI / 2 });
    }
    challenge(p, id, badges) {
      const L = this.players.get(id);
      if (L?.npc?.kind === 'wanderer') return this.wandererChallenge(L, p);
      if (!L?.npc || !L.dormant || L.cool > 0 || p.dead || p.wild || p.duel || Math.hypot(L.x - p.x, L.y - p.y) > 340) return;
      const need = Math.min(8, REGIONS[L.npc.region].gyms.length);
      if (L.npc.kind === 'league' && (badges | 0) < need) return this.fx.push({ k: 'txt', id: L.id, s: `Come back with ${need} ${REGIONS[L.npc.region].n} badges!` });
      L.npc.stage = 0;
      this.wake(L, p);
    }
    wake(L, ch) {
      const { name, type, ace } = this.leaderInfo(L),
        league = L.npc.kind === 'league';
      const lvl = clamp(ch.lvl + 2 + (league ? 3 + L.npc.stage : L.npc.idx >> 1), 5, 100);
      const stage = clamp(this.depthOf(ch.sp) + (league || L.npc.idx >= 5 ? 1 : 0), 0, 2);
      // BR-CLIMATE-S3: leaders prefer Pokemon matching both their gym type and the climate around their home town.
      const cid = this.climateAt(L.home[0], L.home[1]),
        ctypes = climateById(cid)?.types || [],
        typeOk = b => this.typed(b, [type], L.npc.region),
        climateOk = ctypes.length ? b => this.typed(b, ctypes, L.npc.region) : null,
        pools = [];
      if (climateOk)
        pools.push(
          b => typeOk(b) && climateOk(b) && this.inGen(b, L.npc.region),
          b => typeOk(b) && climateOk(b),
        );
      pools.push(b => typeOk(b) && this.inGen(b, L.npc.region), typeOk);
      const picks = [0, 1].map(() => this.lineAt(stage, ...pools).sp);
      const team = [...picks, this.d.species[ace] ? ace : picks[0]].map((sp, i) => {
        this.place(L, this.rootOf(sp), sp, lvl + (i === 2 ? 2 : 0), ...L.home);
        return this.pack(L);
      });
      this.load(L, team[0]);
      Object.assign(L, { party: team.slice(1), name, dormant: false, prot: 0, challenger: ch.id, aggro: ch.id, aggroT: 1e9, chT: 150, dead: false });
      L.hp = L.mh;
      this.fx.push({ k: 'challenge', id: ch.id, s: `${name} wants to battle! (${type.toUpperCase()})` }, { k: 'feed', s: `${ch.name} challenged ${name}!` });
    }
    stepLeader(L, dt) {
      if (L.dormant) {
        L.cool -= dt;
        L.vx = L.vy = 0;
        L.hp = L.mh;
        [L.x, L.y] = L.home;
        return true;
      }
      const ch = this.players.get(L.challenger);
      if (!ch || ch.dead || (L.chT -= dt) <= 0 || Math.hypot(ch.x - L.home[0], ch.y - L.home[1]) > 1400) {
        this.fx.push({ k: 'feed', s: `${L.name} won! ${ch?.name || 'The challenger'} must train harder.` });
        this.idle(L, 5);
        return true;
      }
      return false;
    }
    thinkLeader(L) {
      const ch = this.players.get(L.challenger);
      if (!ch) return;
      if (Math.hypot(L.x - L.home[0], L.y - L.home[1]) > 600) return this.steer(L, L.home[0] - L.x, L.home[1] - L.y);
      if (ch.duel) {
        L.ix = 0;
        L.iy = 0;
        return;
      }
      if (L.party.length && L.hp < L.mh * 0.25 && L.swapCd <= 0) {
        const i = L.party.findIndex(m => !m.fainted);
        if (i >= 0) return this.swapTo(L, i);
      }
      this.fight(L, ch, Math.hypot(ch.x - L.x, ch.y - L.y));
    }
    leaderDefeated(L) {
      const ch = this.players.get(L.challenger),
        n = L.npc,
        reg = REGIONS[n.region],
        info = this.leaderInfo(L);
      const reward = big => {
        if (!ch || ch.dead) return;
        this.gain(ch, this.lvlChunk(ch) * (big ? 40 : 16));
        this.spawnOrb('rare-candy', ch.x + 40, ch.y);
        this.spawnOrb(this.pick(HELD_NAMES), ch.x - 40, ch.y);
        ch.hp = Math.min(ch.mh, ch.hp + ch.mh * 0.4);
      };
      this.fx.push({ k: 'ko', id: L.id, x: Math.round(L.x), y: Math.round(L.y), by: ch?.id ?? 0, sp: L.sp, b: 0, w: 0 });
      if (n.kind === 'gym') {
        reward(false);
        if (ch)
          this.fx.push(
            { k: 'badge', id: ch.id, region: n.region, idx: n.idx, kind: 'gym', s: `You defeated ${info.name} and earned the ${n.badge}!` },
            { k: 'feed', s: `${ch.name} earned the ${n.badge} from ${info.name}!`, boss: 1 },
          );
        return this.idle(L, 20);
      }
      if (++n.stage < n.members.length && ch && !ch.dead) {
        reward(false);
        this.fx.push({ k: 'feed', s: `${ch.name} defeated ${info.name}! ${n.members[n.stage][0]} steps up!`, boss: 1 });
        return this.wake(L, ch);
      }
      reward(true);
      if (ch)
        this.fx.push(
          { k: 'badge', id: ch.id, region: n.region, kind: 'champion', s: `${ch.name} conquered the ${reg.league.n}!` },
          { k: 'win', id: ch.id, s: `${ch.name} is the ${reg.league.n} Champion!` },
        );
      this.idle(L, 30);
    }
  };
}
