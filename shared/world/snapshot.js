// WorldSnapshot: snapshot methods, mixed into World by sim.js.
import { BUDGET, clamp } from './util.js';
import { teamScores } from '../rules.js';
import { FIELD_WEATHER, weatherType } from '../fieldWeather.js';
import { clampBond } from '../friendship.js';
import { EGG_TIER_BY_ID, eggTierFor } from '../eggs.js';
import { STORY } from '../story.js';
import { featureInit, featureSnapshot } from '../features/registry.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldSnapshot(Base) {
  return class extends Base {
    snapshot() {
      featureInit(this);
      const feat = featureSnapshot(this, null);
      // BR-6: field weather is shared, so every player row mirrors the active field type for the HUD/aura display.
      const fk = this.fieldKind ? this.fieldKind() : null;
      const ftype = fk ? weatherType(fk) : null;
      const P = [];
      for (const p of this.players.values()) {
        P.push({
          id: p.id,
          n: p.name,
          ...(p.title ? { ti: p.title } : {}),
          f: p.form,
          sp: p.sp,
          l: p.lvl,
          hp: Math.ceil(p.hp),
          mh: p.mh,
          x: Math.round(p.x),
          y: Math.round(p.y),
          a: +p.aim.toFixed(2),
          fa: +p.face.toFixed(2),
          mv: Math.hypot(p.vx, p.vy) > 25 || p.dash > 0 ? 1 : 0,
          r: Math.round(p.r),
          d: p.dead ? 1 : 0,
          s: p.status,
          tm: p.temp?.k || null,
          w: p.wild ? 1 : 0,
          b: p.boss ? 1 : 0,
          sh: p.shiny ? 1 : 0,
          k: p.kills,
          e: Math.round(p.exp),
          fl: p.flash > 0 ? 1 : 0,
          bt: p.bot && !p.wild ? 1 : 0,
          pt: p.prot > 0 ? 1 : 0,
          rl: p.roll > 0 ? 1 : 0,
          sd: p.shield > 0 ? 1 : 0,
          wx: ftype,
          ks: p.streak || 0,
          wt: p.wet > 0 ? 1 : 0,
          dl: p.duel ? { id: p.duel.id, t: Math.round(p.duel.t * 10) / 10 } : null,
          pc: p.pc?.length || 0,
          tr: p.tr || null,
          bd: clampBond(p.bd ?? 0),
          np: p.npc
            ? p.npc.kind === 'wanderer'
              ? [3, p.npc.region, p.npc.idx, p.dormant ? 1 : 0, p.cool > 0 || p.npc.mode !== 'travel' ? 1 : 0, p.npc.won ? 1 : 0]
              : [p.npc.kind === 'gym' ? 1 : 2, p.npc.region, p.npc.idx, p.dormant ? 1 : 0, p.cool > 0 ? 1 : 0, p.npc.stage || 0]
            : undefined,
          pf: p.party?.length ? p.party.map(m => [m.form, m.shiny ? 1 : 0, m.fainted ? 1 : 0, Array.isArray(m.hots) ? m.hots.length : 0, m.tr || null, clampBond(m.bd ?? 0)]) : undefined,
          sup: { cd: Array.isArray(p.supCds) ? p.supCds.map(v => Math.round(Math.max(0, v) * 10) / 10) : [], t: Math.round(Math.max(0, p.supT ?? 0) * 10) / 10 },
          hots: Array.isArray(p.hots) ? p.hots.map(h => ({ mv: h.mv, t: Math.round(Math.max(0, h.t) * 10) / 10, heal: Math.round(h.heal || 0) })) : [],
          disc: Array.isArray(p.disc) ? p.disc.length : 0,
          ds: Array.isArray(p.disc) ? p.disc.slice() : [],
          relics: Array.isArray(p.relics) ? p.relics.length : 0,
          rs: Array.isArray(p.relics) ? p.relics.slice() : [],
          ...(p.camp ? { camp: this.baseRow(p) } : {}),
          // BR-EGGS-S3: incubating trainers carry their tier egg sprite (and an active boost glow) in the snapshot.
          ...(p.incubator && !p.dead
            ? {
                egt: typeof p.incubator.tier === 'string' && Object.hasOwn(EGG_TIER_BY_ID, p.incubator.tier) ? p.incubator.tier : eggTierFor(p.incubator.src),
                ...(p.eggBoost && p.eggBoost.left > 0 ? { egb: 1 } : {}),
              }
            : {}),
          ...(p.camp && Array.isArray(p.campCraft) && p.campCraft.length ? { campC: p.campCraft.slice() } : {}),
          // BR-HERDS: herd id + alpha flag only for herd members, so herd-free rows keep their exact legacy shape.
          ...(p.herd ? { hd: p.herd, al: p.alpha ? 1 : 0 } : {}),
        });
      }
      const pr = this.proj.map(b => ({
        id: b.id,
        o: b.o,
        x: Math.round(b.x),
        y: Math.round(b.y),
        r: Math.round(b.r),
        t: b.t,
        mv: b.mv,
        a: +Math.atan2(b.vy, b.vx).toFixed(2),
        ball: b.ball || 0,
        sup: b.sup ? 1 : 0,
      }));
      const z = this.zones.map(q => ({ id: q.id, x: q.x, y: q.y, r: q.r, t: q.ty, mv: q.mv, env: q.env || null }));
      const zn = this.zone;
      // BR-ACTIVITIES-S2: activity leaderboard only while at least one player has earned medal points.
      const lb = typeof this.activityBoard === 'function' ? this.activityBoard() : [];
      const br = zn && {
        x: Math.round(zn.x),
        y: Math.round(zn.y),
        r: Math.round(zn.r),
        tx: Math.round(zn.tx),
        ty: Math.round(zn.ty),
        tr: Math.round(zn.tr),
        ph: zn.ph,
        wait: Math.ceil(Math.max(0, zn.wait)),
        shrink: zn.shrink > 0 ? 1 : 0,
        alive: this.trainers().filter(p => !p.dead).length,
        over: Math.ceil(this.over),
        round: this.round,
      };
      return {
        t: this.time,
        p: P,
        pr,
        z,
        br,
        fx: this.fx.length > BUDGET.fx ? this.fx.slice(-BUDGET.fx) : this.fx,
        day: +this.daylight().toFixed(3),
        sky: this.sky.map(s => s.k),
        sites: (Array.isArray(this.sites) ? this.sites : []).map(s => ({ id: s.id, x: Math.round(s.x), y: Math.round(s.y), t: s.type, n: s.n || s.type || '', r: s.radius })),
        ev: this.ev ? { k: this.ev.k, r: this.ev.r, ph: this.ev.ph, t: Math.ceil(Math.max(0, this.ev.t)) } : null,
        ...(this.field ? { fw: { k: fk, t: Number.isFinite(this.field.t) ? Math.ceil(Math.max(0, this.field.t)) : 0 } } : {}),
        ...(this.exp ? { ex: this.expeditionSnapshot() } : {}),
        ...(this.defense ? { def: this.defenseSnapshot() } : {}),
        ...(this.tc ? { tc: this.tcSnapshot() } : {}),
        ...(this.survey ? { sv: this.surveySnapshot() } : {}),
        ...(lb.length ? { lb } : {}),
        // BR-HERDS: live migrating herds for the client HUD; absent entirely while no herd is active.
        ...(this.herds?.size
          ? {
              herds: [...this.herds.values()]
                .map(h => {
                  const a = this.players.get(h.alphaId);
                  return a ? { id: h.id, x: Math.round(a.x), y: Math.round(a.y), r: h.region, n: h.members.length, sp: a.sp, t: Math.ceil(Math.max(0, h.t)) } : null;
                })
                .filter(Boolean),
            }
          : {}),
        ...(Object.keys(feat).length ? { f: feat } : {}),
      };
    }
    mine(p) {
      const fk = this.fieldKind ? this.fieldKind() : null;
      let spec = 0;
      if (p.dead) {
        const k = this.players.get(p.killerId);
        spec =
          k && !k.dead
            ? k.id
            : (this.trainers()
                .filter(q => !q.dead)
                .sort((a, b) => b.exp - a.exp)[0]?.id ?? 0);
      }
      return {
        id: p.id,
        moves: p.moves,
        cd: p.cd.map(c => Math.max(0, +c.toFixed(2))),
        pending: p.pending,
        exp: p.exp,
        lo: this.expAt(p.sp, p.lvl),
        hi: p.lvl < 100 ? this.expAt(p.sp, p.lvl + 1) : p.exp,
        killer: p.killer,
        dead: p.dead,
        deadT: p.deadT,
        st: p.st,
        temp: p.temp && { k: p.temp.k, t: Math.ceil(p.temp.t) },
        ab: p.ab,
        stat: p.stat,
        mh: p.mh,
        iv: p.iv,
        nat: p.nat,
        up: p.up,
        pts: p.pts,
        dcd: Math.max(0, +p.dodgeCd.toFixed(2)),
        dmax: clamp(1 + Math.sqrt(p.kg) / 8 + p.r / 60, 1.2, 4.5),
        wx: fk ? { t: weatherType(fk), s: Number.isFinite(this.field.t) ? Math.ceil(Math.max(0, this.field.t)) : 0 } : null,
        ...(fk ? { fw: { k: fk, s: Number.isFinite(this.field.t) ? Math.ceil(Math.max(0, this.field.t)) : 0 } } : {}),
        item: p.item,
        balls: p.balls ?? 0,
        duel: p.duel ? { id: p.duel.id, t: Math.round(p.duel.t * 10) / 10 } : null,
        pc: p.pc?.length || 0,
        tr: p.tr || null,
        bd: clampBond(p.bd ?? 0),
        streak: p.streak,
        swapCd: Math.max(0, +p.swapCd.toFixed(1)),
        place: p.place,
        wanderWins: p.wanderWins | 0,
        wanderStreak: p.wanderStreak | 0,
        spec,
        mode: this.mode,
        team: p.team || null,
        th: this.teamsOn ? teamScores(this.players.values()) : null,
        biome: this.biomeAt(p.x, p.y),
        climate: this.climateAt(p.x, p.y),
        region: this.regionOf(p.x, p.y),
        town: p.town,
        party: p.party.map(m => ({
          sp: m.sp,
          form: m.form,
          lvl: m.lvl,
          hp: Math.ceil(m.hp),
          mh: m.mh,
          sh: m.shiny ? 1 : 0,
          fainted: m.fainted ? 1 : 0,
          item: m.item,
          ht: Array.isArray(m.hots) ? m.hots.length : 0,
          tr: m.tr || null,
          bd: clampBond(m.bd ?? 0),
        })),
        sup: { cd: Array.isArray(p.supCds) ? p.supCds.map(v => Math.round(Math.max(0, v) * 10) / 10) : [], t: Math.round(Math.max(0, p.supT ?? 0) * 10) / 10 },
        hots: Array.isArray(p.hots) ? p.hots.map(h => ({ mv: h.mv, t: Math.round(Math.max(0, h.t) * 10) / 10, heal: Math.round(h.heal || 0) })) : [],
        disc: Array.isArray(p.disc) ? p.disc.slice() : [],
        sites: Array.isArray(this.sites) ? this.sites.length : 0,
        relics: Array.isArray(p.relics) ? p.relics.slice() : [],
        relicTotal: Array.isArray(this.relics) ? this.relics.length : 0,
        // BR-STORY-S2: per-region mystery chain steps (0..3) only once a chain has started, so idle mine stays unchanged.
        ...(Array.isArray(p.myst) && p.myst.some(v => v > 0) ? { myst: p.myst.map(v => Math.max(0, Math.min(STORY.steps, Number.isFinite(v) ? Math.floor(v) : 0))) } : {}),
        // BR-ACTIVITIES: race state and cooldown appear in mine(p) only while active or cooling, so idle hashes stay unchanged.
        ...(p.race
          ? {
              race: {
                town: p.race.town,
                cp: p.race.cp,
                gates: p.race.gates.map(g => (typeof g.tn === 'string' && g.tn ? { x: g.x, y: g.y, t: g.tn } : { x: g.x, y: g.y })),
                t: Math.round(p.race.t * 10) / 10,
                lim: p.race.lim,
                ...(p.race.circuit ? { circuit: 1, legs: Array.isArray(p.race.legs) ? p.race.legs.map(l => l.n) : [] } : {}),
              },
            }
          : {}),
        ...((p.raceCd ?? 0) > 0 ? { raceCd: Math.round(p.raceCd * 10) / 10 } : {}),
        // BR-ACTIVITIES-S2: fishing, contest, bracket, medals and the activity cooldown appear only while active or earned.
        ...(p.fish
          ? {
              fish: {
                bx: Math.round(p.fish.bx),
                by: Math.round(p.fish.by),
                bite: p.fish.bite ? 1 : 0,
                cast: p.fish.cast,
                casts: p.fish.casts,
                pts: p.fish.pts,
                rival: p.fish.rival,
                t: Math.round(p.fish.t * 10) / 10,
                lim: p.fish.lim,
              },
            }
          : {}),
        ...(p.contest
          ? {
              contest: {
                town: p.contest.town,
                tn: p.contest.tn,
                round: p.contest.round,
                rounds: p.contest.rounds,
                pts: p.contest.pts,
                rival: p.contest.rival,
                t: Math.round(p.contest.t * 10) / 10,
                lim: p.contest.lim,
              },
            }
          : {}),
        ...(p.bracket
          ? {
              bracket: {
                town: p.bracket.town,
                tn: p.bracket.tn,
                round: p.bracket.round,
                rounds: p.bracket.rounds,
                wins: p.bracket.wins,
                alive: Array.isArray(p.bracket.alive) ? p.bracket.alive.length : 0,
                t: Math.round(p.bracket.t * 10) / 10,
                lim: p.bracket.lim,
              },
            }
          : {}),
        ...(p.act && typeof p.act === 'object' ? { act: { pts: p.act.pts | 0, medals: p.act.medals && typeof p.act.medals === 'object' ? { ...p.act.medals } : {} } } : {}),
        ...((p.actCd ?? 0) > 0 ? { actCd: Math.round(p.actCd * 10) / 10 } : {}),
        ...(p.camp ? { camp: this.baseMine(p) } : {}),
        ...(p.camp ? { camp2: this.campS2Mine(p) } : {}),
        ...(this.exp && this.exp.members && this.exp.members.has(p.id) ? { ex: this.expeditionMine(p) } : {}),
        ...(typeof this.eggMine === 'function' ? this.eggMine(p) : {}),
      };
    }
  };
}
