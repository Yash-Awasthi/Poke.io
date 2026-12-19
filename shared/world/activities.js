// WorldActivities: non-battle Town Circuit race mixed into World (BR-ACTIVITIES, item 23).
// Gates come from the pure seed hash in shared/activities.js and are snapped to walkable land in the town's
// region by raceGateSpot. Racing uses dt timers only, never wall clocks, and consumes zero main-RNG draws;
// the finish reward flows through the normal gain and upgrade-point fields.
import { RACE, RACE_FEED, raceCourse } from '../activities.js';
import { TILE } from './util.js';

const round = v => Math.round(v);

export function WorldActivities(Base) {
  return class extends Base {
    /** Nearest walkable spot in `region` to (x, y) that keeps at least minGap px from already taken gates; null if none. */
    raceGateSpot(region, x, y, taken = []) {
      const fits = (gx, gy) =>
        Number.isFinite(gx) && Number.isFinite(gy) && this.regionOf(gx, gy) === region && this.wandererWalkable(gx, gy) && !taken.some(t => Math.hypot(t.x - gx, t.y - gy) < RACE.minGap);
      if (fits(x, y)) return [round(x), round(y)];
      for (let r = TILE; r <= TILE * 16; r += TILE) {
        for (let k = 0; k < 16; k++) {
          const a = (Math.PI * 2 * k) / 16;
          const gx = x + Math.cos(a) * r,
            gy = y + Math.sin(a) * r;
          if (fits(gx, gy)) return [round(gx), round(gy)];
        }
      }
      return null;
    }

    /** Start a Town Circuit race for a human standing calmly in a town; refuses every blocked state without drawing RNG. */
    startRace(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.mode === 'br' || this.over || p.duel) return false;
      if (p.race) {
        this.fx.push({ k: 'txt', id: p.id, s: RACE_FEED.busy() });
        return false;
      }
      if ((p.raceCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: RACE_FEED.cool(p.raceCd) });
        return false;
      }
      const t = this.nearTown(p.x, p.y);
      if (!t) {
        this.fx.push({ k: 'txt', id: p.id, s: RACE_FEED.noTown() });
        return false;
      }
      if (p.calm < RACE.calm) {
        this.fx.push({ k: 'txt', id: p.id, s: RACE_FEED.noCalm() });
        return false;
      }
      const region = Number.isInteger(t.region) ? t.region : this.regionOf(t.x, t.y);
      const course = raceCourse(this.seed, region, t);
      const gates = [];
      for (const g of course) {
        const spot = this.raceGateSpot(region, g.x, g.y, gates);
        if (!spot) {
          this.fx.push({ k: 'txt', id: p.id, s: RACE_FEED.noRoute() });
          return false;
        }
        gates.push({ x: spot[0], y: spot[1] });
      }
      if (gates.length < RACE.gates) return false;
      p.raceCd = 0;
      p.race = { region, town: t.id, tn: t.n, cp: 0, t: 0, lim: RACE.time, gates };
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: RACE_FEED.start(t.n) });
      return true;
    }

    /** Advance a race by dt: checkpoints in order within gateR, then finish; timeout or non-raceable states end it. */
    stepRace(p, dt) {
      const r = p.race;
      if (!r) return false;
      if (!(dt > 0)) return false;
      if (this.over || this.mode === 'br') return this.endRace(p, 'cancel');
      r.t += dt;
      const g = r.gates[r.cp];
      if (g && Math.hypot(p.x - g.x, p.y - g.y) <= RACE.gateR) {
        r.cp++;
        if (r.cp >= RACE.gates) return this.finishRace(p);
        this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: RACE_FEED.gate(r.cp, RACE.gates) });
      }
      if (r.t >= r.lim) return this.endRace(p, 'timeout');
      return false;
    }

    /** Pay and clear a completed race: lvlChunk * expMul EXP through gain, rewardPts upgrade points, cooldown cd. */
    finishRace(p) {
      const r = p.race;
      if (!r) return false;
      p.race = null;
      p.raceCd = RACE.cd;
      if (typeof this.gain === 'function') this.gain(p, this.lvlChunk(p) * RACE.expMul);
      p.pts = (p.pts || 0) + RACE.rewardPts;
      const x = round(p.x),
        y = round(p.y);
      this.fx.push({ k: 'txt', id: p.id, x, y, s: RACE_FEED.done(r.tn), race: 1 });
      this.fx.push({ k: 'feed', s: RACE_FEED.done(r.tn), x, y });
      return true;
    }

    /** Clear a race without reward and set the cooldown. `why` is timeout, dead, cancel or left. */
    endRace(p, why = 'cancel') {
      const r = p?.race;
      if (!r) return false;
      p.race = null;
      p.raceCd = RACE.cd;
      const msg = why === 'timeout' ? RACE_FEED.timeout(r.tn) : RACE_FEED.left();
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: msg });
      return true;
    }
  };
}
