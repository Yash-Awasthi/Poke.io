// WorldActivities: non-battle activities mixed into World (BR-ACTIVITIES, item 23).
// S1: Town Circuit race. S2: multi-town Grand Circuit, fishing competitions, move-appeal contests,
// battle bracket tournaments and medals/leaderboards. Gates, catches, rivals, brackets and appeals all come from
// the pure seed hash in shared/activities.js. Timers use dt only, never wall clocks, and consume zero main-RNG
// draws; finish rewards flow through the normal gain, upgrade-point and medal helpers.
import {
  RACE,
  RACE_FEED,
  raceCourse,
  hash32,
  CIRCUIT,
  CIRCUIT_FEED,
  circuitTowns,
  circuitCourse,
  routeHint,
  FISHING,
  FISHING_FEED,
  fishingCatch,
  fishingRival,
  CONTEST,
  CONTEST_FEED,
  moveAppeal,
  contestRival,
  BRACKET,
  BRACKET_FEED,
  bracketField,
  MEDAL_PTS,
  MEDAL_FEED,
  medalOf,
} from '../activities.js';
import { BOT_NAMES, MAP, T, TILE } from './util.js';
import { sparScore, sparWinner } from '../social.js';

const round = v => Math.round(v);

export function WorldActivities(Base) {
  return class extends Base {
    /** Nearest walkable spot in `region` to (x, y) that keeps at least minGap px from already taken gates; null if none. */
    raceGateSpot(region, x, y, taken = []) {
      // Round first, then validate the exact point a runner must stand on (avoids rounding onto a blocked tile).
      const fits = (gx, gy) => {
        const rx = round(gx),
          ry = round(gy);
        return Number.isFinite(gx) && Number.isFinite(gy) && this.regionOf(rx, ry) === region && this.wandererWalkable(rx, ry) && !taken.some(t => Math.hypot(t.x - rx, t.y - ry) < RACE.minGap);
      };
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

    /** True while the trainer is in any non-battle activity (race, fishing, contest or bracket). */
    activityBusy(p) {
      return !!(p && (p.race || p.fish || p.contest || p.bracket));
    }

    /** Basic guard shared by the S2 activities: living human, not duelling, not in BR or a finished round. */
    activityReady(p) {
      return !!p && !p.dead && !p.wild && !p.npc && !p.bot && this.mode !== 'br' && !this.over && !p.duel;
    }

    /** Start a Town Circuit race for a human standing calmly in a town; refuses every blocked state without drawing RNG. */
    startRace(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.mode === 'br' || this.over || p.duel) return false;
      if (this.activityBusy(p)) {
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

    /** Start a multi-town Grand Circuit from a town: 3 nearby same-region towns, 2 seeded gates each, one timer. */
    startCircuit(p) {
      if (!p || p.dead || p.wild || p.npc || p.bot || this.mode === 'br' || this.over || p.duel) return false;
      if (this.activityBusy(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: CIRCUIT_FEED.busy() });
        return false;
      }
      if ((p.raceCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: CIRCUIT_FEED.cool(p.raceCd) });
        return false;
      }
      const t = this.nearTown(p.x, p.y);
      if (!t) {
        this.fx.push({ k: 'txt', id: p.id, s: CIRCUIT_FEED.noTown() });
        return false;
      }
      if (p.calm < CIRCUIT.calm) {
        this.fx.push({ k: 'txt', id: p.id, s: CIRCUIT_FEED.noCalm() });
        return false;
      }
      const region = Number.isInteger(t.region) ? t.region : this.regionOf(t.x, t.y);
      const legs = circuitTowns(this.towns, t.id);
      if (legs.length < 2) {
        this.fx.push({ k: 'txt', id: p.id, s: CIRCUIT_FEED.noRoute() });
        return false;
      }
      const course = circuitCourse(this.seed, region, legs);
      const gates = [];
      const taken = [];
      for (const g of course) {
        const spot = this.raceGateSpot(region, g.x, g.y, taken);
        if (!spot) {
          this.fx.push({ k: 'txt', id: p.id, s: CIRCUIT_FEED.noRoute() });
          return false;
        }
        const gate = { x: spot[0], y: spot[1], town: g.town, tn: g.tn };
        taken.push({ x: spot[0], y: spot[1] });
        gates.push(gate);
      }
      if (gates.length < CIRCUIT.towns * CIRCUIT.gatesPerTown) return false;
      p.raceCd = 0;
      p.race = {
        region,
        town: t.id,
        tn: t.n,
        circuit: true,
        legs: legs.map(l => ({ id: l.id, n: l.n, x: round(l.x), y: round(l.y) })),
        cp: 0,
        t: 0,
        lim: CIRCUIT.time,
        gates,
      };
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: CIRCUIT_FEED.start(legs.map(l => l.n)) });
      return true;
    }

    /** Advance a race by dt: checkpoints in order within gateR, then finish; circuit legs shuttle to the next town. */
    stepRace(p, dt) {
      const r = p.race;
      if (!r) return false;
      if (!(dt > 0)) return false;
      if (this.over || this.mode === 'br') return this.endRace(p, 'cancel');
      r.t += dt;
      const g = r.gates[r.cp];
      const gateR = r.circuit ? CIRCUIT.gateR : RACE.gateR;
      if (g && Math.hypot(p.x - g.x, p.y - g.y) <= gateR) {
        r.cp++;
        if (r.cp >= r.gates.length) return this.finishRace(p);
        if (r.circuit) {
          const next = r.gates[r.cp];
          if (next && next.town !== g.town) {
            const leg = Array.isArray(r.legs) ? r.legs.find(l => l.id === next.town) : null;
            if (leg && Number.isFinite(leg.x) && Number.isFinite(leg.y)) {
              p.x = leg.x;
              p.y = leg.y;
              p.vx = p.vy = p.kx = p.ky = 0;
            }
            this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: CIRCUIT_FEED.leg(leg?.n || next.tn || 'Next') });
          }
          this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: RACE_FEED.gate(r.cp, r.gates.length) });
          const hint = routeHint({ cp: r.cp, gates: r.gates.map(gt => ({ x: gt.x, y: gt.y, t: gt.tn })) }, p.x, p.y);
          if (hint && hint.town && hint.dist !== null && hint.dir) this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: CIRCUIT_FEED.hint(hint.town, hint.dist, hint.dir) });
        } else {
          this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: RACE_FEED.gate(r.cp, r.gates.length) });
        }
      }
      if (r.t >= r.lim) return this.endRace(p, 'timeout');
      return false;
    }

    /** Pay and clear a completed race: town circuit 4x/1pt, Grand Circuit 8x/2pt, plus the matching medal. */
    finishRace(p) {
      const r = p.race;
      if (!r) return false;
      p.race = null;
      p.raceCd = RACE.cd;
      const circuit = !!r.circuit;
      const expMul = circuit ? CIRCUIT.expMul : RACE.expMul;
      const rewardPts = circuit ? CIRCUIT.rewardPts : RACE.rewardPts;
      if (typeof this.gain === 'function') this.gain(p, this.lvlChunk(p) * expMul);
      p.pts = (p.pts || 0) + rewardPts;
      const x = round(p.x),
        y = round(p.y);
      const line = circuit ? CIRCUIT_FEED.done(r.tn) : RACE_FEED.done(r.tn);
      this.fx.push({ k: 'txt', id: p.id, x, y, s: line, race: 1 });
      this.fx.push({ k: 'feed', s: line, x, y });
      this.awardMedal(p, circuit ? 'circuit' : 'race');
      return true;
    }

    /** Clear a race without reward and set the cooldown. `why` is timeout, dead, cancel or left. */
    endRace(p, why = 'cancel') {
      const r = p?.race;
      if (!r) return false;
      p.race = null;
      p.raceCd = RACE.cd;
      const msg = r.circuit ? (why === 'timeout' ? CIRCUIT_FEED.timeout(r.tn) : CIRCUIT_FEED.left()) : why === 'timeout' ? RACE_FEED.timeout(r.tn) : RACE_FEED.left();
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: msg });
      return true;
    }

    /**
     * Nearest water tile centre within `r` px of (x, y), or null. Pure tile lookup, no RNG.
     * @param {number} x @param {number} y @param {number} [r] @returns {[number, number] | null}
     */
    waterNear(x, y, r = FISHING.range) {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      const tx = Math.floor(x / TILE),
        ty = Math.floor(y / TILE),
        span = Math.ceil(r / TILE);
      let best = null,
        bd = r;
      for (let dy = -span; dy <= span; dy++) {
        for (let dx = -span; dx <= span; dx++) {
          const cx = tx + dx,
            cy = ty + dy;
          if (cx < 0 || cy < 0 || cx >= MAP || cy >= MAP) continue;
          if (this.world.tile(cx, cy) !== T.WATER) continue;
          const wx = cx * TILE + TILE / 2,
            wy = cy * TILE + TILE / 2;
          const d = Math.hypot(wx - x, wy - y);
          if (d <= bd) {
            bd = d;
            best = [wx, wy];
          }
        }
      }
      return best;
    }

    /** Start a fishing competition for a calm human standing within FISHING.range of water; seeded rival and casts. */
    startFishing(p) {
      if (!this.activityReady(p)) return false;
      if (this.activityBusy(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: FISHING_FEED.busy() });
        return false;
      }
      if ((p.actCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: FISHING_FEED.cool(p.actCd) });
        return false;
      }
      if (p.calm < FISHING.calm) {
        this.fx.push({ k: 'txt', id: p.id, s: FISHING_FEED.noCalm() });
        return false;
      }
      const water = this.waterNear(p.x, p.y, FISHING.range);
      if (!water) {
        this.fx.push({ k: 'txt', id: p.id, s: FISHING_FEED.noWater() });
        return false;
      }
      const region = this.regionOf(p.x, p.y);
      const seq = (this.fishSeq = (this.fishSeq || 0) + 1);
      const rival = fishingRival(this.seed, region, seq);
      p.fish = {
        region,
        seq,
        t: 0,
        lim: FISHING.time,
        cast: 0,
        casts: FISHING.casts,
        nextAt: FISHING.firstBite,
        bite: 0,
        biteUntil: 0,
        pts: 0,
        rival,
        catch: null,
        bx: round(water[0]),
        by: round(water[1]),
        wt: 0,
      };
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: FISHING_FEED.start(rival) });
      return true;
    }

    /** Dispatch a fishing action from a client: 'start' begins a competition, 'reel' reels the active bite. */
    fishAction(p, op) {
      if (op === 'reel') return this.reelFish(p);
      return this.startFishing(p);
    }

    /** Reel in the active bite: add its seeded points, advance the cast and finish after the last cast. */
    reelFish(p) {
      const r = p?.fish;
      if (!r || !r.bite) return false;
      const c = r.catch || fishingCatch(this.seed, r.region, r.seq, r.cast);
      r.pts += c.pts;
      r.cast++;
      r.bite = 0;
      r.catch = null;
      r.nextAt = r.t + FISHING.biteEvery;
      const sp = Array.isArray(this.starters) && this.starters.length ? this.starters[c.h % this.starters.length] : null;
      const name = sp && this.d?.species?.[sp]?.n ? this.d.species[sp].n : 'Pokemon';
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: FISHING_FEED.catch(name, c.pts, r.pts) });
      if (r.cast >= r.casts) return this.finishFishing(p);
      return true;
    }

    /** Advance a fishing competition by dt: open bites on schedule, consume move/L input to reel, expire missed bites. */
    stepFishing(p, dt) {
      const r = p.fish;
      if (!r) return false;
      if (!(dt > 0)) return false;
      if (this.over || this.mode === 'br' || p.dead) return this.endFishing(p, 'cancel');
      r.t += dt;
      if ((r.wt = (r.wt ?? 0) - dt) <= 0) {
        r.wt = 0.5;
        if (!this.waterNear(p.x, p.y, FISHING.range)) return this.endFishing(p, 'left');
      }
      const reel = p.use >= 0;
      p.use = -1;
      if (r.cast >= r.casts) return this.finishFishing(p);
      if (!r.bite) {
        if (r.t >= r.nextAt) {
          const c = fishingCatch(this.seed, r.region, r.seq, r.cast);
          r.bite = 1;
          r.biteUntil = r.t + FISHING.biteWindow;
          r.catch = c;
          this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: FISHING_FEED.bite() });
          if (reel) return this.reelFish(p);
        }
      } else if (reel) {
        return this.reelFish(p);
      } else if (r.t >= r.biteUntil) {
        r.cast++;
        r.bite = 0;
        r.catch = null;
        r.nextAt = r.t + FISHING.biteEvery;
        this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: FISHING_FEED.miss() });
        if (r.cast >= r.casts) return this.finishFishing(p);
      }
      if (r.t >= r.lim) return this.endFishing(p, 'timeout');
      return false;
    }

    /** Resolve a finished fishing competition: win pays EXP/points/medal; either way the cooldown is set. */
    finishFishing(p) {
      const r = p?.fish;
      if (!r) return false;
      p.fish = null;
      p.actCd = FISHING.cd;
      const x = round(p.x),
        y = round(p.y);
      if (r.pts >= r.rival) {
        if (typeof this.gain === 'function') this.gain(p, this.lvlChunk(p) * FISHING.expMul);
        p.pts = (p.pts || 0) + FISHING.rewardPts;
        const line = FISHING_FEED.win(r.pts, r.rival);
        this.fx.push({ k: 'txt', id: p.id, x, y, s: line });
        this.fx.push({ k: 'feed', s: line, x, y });
        this.awardMedal(p, 'fish');
      } else {
        this.fx.push({ k: 'txt', id: p.id, x, y, s: FISHING_FEED.lose(r.pts, r.rival) });
      }
      return true;
    }

    /** Clear a fishing competition without reward and set the activity cooldown (timeout, cancel, dead or left water). */
    endFishing(p, why = 'cancel') {
      const r = p?.fish;
      if (!r) return false;
      p.fish = null;
      p.actCd = FISHING.cd;
      const msg = why === 'timeout' ? FISHING_FEED.timeout() : FISHING_FEED.left();
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: msg });
      return true;
    }

    /** Start a move-appeal contest for a calm human in a town; seeded rival total and 3 appeal rounds. */
    startContest(p) {
      if (!this.activityReady(p)) return false;
      if (this.activityBusy(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: CONTEST_FEED.busy() });
        return false;
      }
      if ((p.actCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: CONTEST_FEED.cool(p.actCd) });
        return false;
      }
      const t = this.nearTown(p.x, p.y);
      if (!t) {
        this.fx.push({ k: 'txt', id: p.id, s: CONTEST_FEED.noTown() });
        return false;
      }
      if (p.calm < CONTEST.calm) {
        this.fx.push({ k: 'txt', id: p.id, s: CONTEST_FEED.noCalm() });
        return false;
      }
      const moves = Array.isArray(p.moves) ? p.moves : [];
      if (!moves.some(mv => this.d?.moves?.[mv])) {
        this.fx.push({ k: 'txt', id: p.id, s: CONTEST_FEED.noMoves() });
        return false;
      }
      const region = Number.isInteger(t.region) ? t.region : this.regionOf(t.x, t.y);
      const seq = (this.contestSeq = (this.contestSeq || 0) + 1);
      const rival = contestRival(this.seed, region, t.id, seq);
      p.contest = { region, town: t.id, tn: t.n, seq, round: 0, rounds: CONTEST.rounds, pts: 0, rival, last: null, lastT: -99, t: 0, lim: CONTEST.time };
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: CONTEST_FEED.start(rival) });
      return true;
    }

    /** Perform one appeal with the move in slot 0..3: move-appeal score, 1 point for repeating the previous move. */
    appealContest(p, slot) {
      const r = p?.contest;
      if (!r || r.round >= r.rounds) return false;
      if (!Number.isInteger(slot) || slot < 0 || slot >= 4) return false;
      const mv = Array.isArray(p.moves) ? p.moves[slot] : null;
      const m = mv ? this.d?.moves?.[mv] : null;
      if (!m) return false;
      if (r.t - r.lastT < CONTEST.gap - 1e-9) return false;
      const repeat = mv === r.last;
      const pts = repeat ? CONTEST.repeatPts : moveAppeal(m);
      r.pts += pts;
      r.round++;
      r.last = mv;
      r.lastT = r.t;
      const name = m.n || mv;
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: repeat ? CONTEST_FEED.repeat(name, pts, r.pts) : CONTEST_FEED.appeal(name, pts, r.pts) });
      if (r.round >= r.rounds) return this.finishContest(p);
      return true;
    }

    /** Advance a contest by dt: a move press (p.use) performs one appeal, then the deadline times out. */
    stepContest(p, dt) {
      const r = p.contest;
      if (!r) return false;
      if (!(dt > 0)) return false;
      if (this.over || this.mode === 'br' || p.dead) return this.endContest(p, 'cancel');
      r.t += dt;
      if (p.use >= 0) {
        const slot = p.use;
        p.use = -1;
        this.appealContest(p, slot);
        if (!p.contest) return true;
      }
      if (r.t >= r.lim) return this.endContest(p, 'timeout');
      return false;
    }

    /** Resolve a contest after its final appeal: beat the rival total for EXP, 1 point and the Appeal Ribbon medal. */
    finishContest(p) {
      const r = p?.contest;
      if (!r) return false;
      p.contest = null;
      p.actCd = CONTEST.cd;
      const x = round(p.x),
        y = round(p.y);
      if (r.pts >= r.rival) {
        if (typeof this.gain === 'function') this.gain(p, this.lvlChunk(p) * CONTEST.expMul);
        p.pts = (p.pts || 0) + CONTEST.rewardPts;
        const line = CONTEST_FEED.win(r.pts, r.rival);
        this.fx.push({ k: 'txt', id: p.id, x, y, s: line });
        this.fx.push({ k: 'feed', s: line, x, y });
        this.awardMedal(p, 'contest');
      } else {
        this.fx.push({ k: 'txt', id: p.id, x, y, s: CONTEST_FEED.lose(r.pts, r.rival) });
      }
      return true;
    }

    /** Clear a contest without reward and set the activity cooldown (timeout, cancel or dead). */
    endContest(p, why = 'cancel') {
      const r = p?.contest;
      if (!r) return false;
      p.contest = null;
      p.actCd = CONTEST.cd;
      const msg = why === 'timeout' ? CONTEST_FEED.timeout() : CONTEST_FEED.left();
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: msg });
      return true;
    }

    /** Deterministic friendly-duel-style power for a bracket entrant (no RNG). */
    bracketPower(p) {
      return sparScore({
        lvl: p.lvl,
        bench: Array.isArray(p.party) ? p.party.length : 0,
        bond: p.bd ?? 0,
        hpRatio: p.mh > 0 ? p.hp / p.mh : 1,
        kos: p.kills || 0,
      });
    }

    /** Start an 8-trainer seeded battle bracket for a calm human in a town; rounds resolve every BRACKET.roundEvery s. */
    startBracket(p) {
      if (!this.activityReady(p)) return false;
      if (this.activityBusy(p)) {
        this.fx.push({ k: 'txt', id: p.id, s: BRACKET_FEED.busy() });
        return false;
      }
      if ((p.actCd ?? 0) > 0) {
        this.fx.push({ k: 'txt', id: p.id, s: BRACKET_FEED.cool(p.actCd) });
        return false;
      }
      const t = this.nearTown(p.x, p.y);
      if (!t) {
        this.fx.push({ k: 'txt', id: p.id, s: BRACKET_FEED.noTown() });
        return false;
      }
      if (p.calm < BRACKET.calm) {
        this.fx.push({ k: 'txt', id: p.id, s: BRACKET_FEED.noCalm() });
        return false;
      }
      const region = Number.isInteger(t.region) ? t.region : this.regionOf(t.x, t.y);
      const seq = (this.bracketSeq = (this.bracketSeq || 0) + 1);
      const field = bracketField(this.seed, region, t.id, seq, p.lvl, BOT_NAMES);
      if (!field.length) return false;
      const pScore = this.bracketPower(p);
      const name = p.name || 'Trainer';
      const entrants = field.map(e => (e.me ? { i: e.i, me: true, name, lvl: p.lvl, power: pScore } : { i: e.i, me: false, name: e.name, lvl: e.lvl, power: e.power }));
      p.bracket = {
        region,
        town: t.id,
        tn: t.n,
        seq,
        round: 0,
        rounds: BRACKET.rounds,
        wins: 0,
        t: 0,
        lim: BRACKET.roundEvery * BRACKET.rounds,
        entrants,
        alive: entrants.slice(),
      };
      const line = BRACKET_FEED.start(name, t.n, entrants.length);
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: line });
      this.fx.push({ k: 'feed', s: line, x: round(p.x), y: round(p.y) });
      return true;
    }

    /** Resolve one bracket round for all alive entrants: seeded sparWinner per match; ends on player elimination/champion. */
    resolveBracketRound(p) {
      const r = p?.bracket;
      if (!r) return false;
      const rd = r.round;
      const label = ['Quarterfinal', 'Semifinal', 'Final'][rd] || `Round ${rd + 1}`;
      const winners = [];
      let lostTo = null;
      for (let m = 0; m * 2 + 1 < r.alive.length; m++) {
        const a = r.alive[m * 2],
          b = r.alive[m * 2 + 1];
        const salt = hash32(this.seed, 'bracket', r.seq, rd, m);
        const win = sparWinner(salt, a.i, b.i, a.power, b.power) === 0 ? a : b;
        const lose = win === a ? b : a;
        winners.push(win);
        if (a.me || b.me) {
          if (win.me) {
            r.wins++;
            this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: BRACKET_FEED.roundWin(label, lose.name) });
          } else lostTo = win.name;
        }
      }
      r.round = rd + 1;
      r.alive = winners;
      if (lostTo !== null) return this.finishBracket(p, 'out', label, lostTo);
      if (r.round >= r.rounds) return this.finishBracket(p, 'champ', label, null);
      return true;
    }

    /** Advance a bracket by dt: one round every BRACKET.roundEvery s, timeout fallback. */
    stepBracket(p, dt) {
      const r = p.bracket;
      if (!r) return false;
      if (!(dt > 0)) return false;
      if (this.over || this.mode === 'br' || p.dead) return this.endBracket(p, 'cancel');
      r.t += dt;
      const due = Math.min(r.rounds, Math.floor((r.t + 1e-9) / BRACKET.roundEvery));
      while (r.round < due && p.bracket) this.resolveBracketRound(p);
      if (p.bracket && r.t >= r.lim) return this.endBracket(p, 'timeout');
      return false;
    }

    /** Pay and clear a bracket: champion gets 8x EXP, 1 point and the Bracket Crown medal; losers keep 2x per win. */
    finishBracket(p, why = 'out', label = 'Quarterfinal', opp = null) {
      const r = p?.bracket;
      if (!r) return false;
      p.bracket = null;
      p.actCd = BRACKET.cd;
      const x = round(p.x),
        y = round(p.y);
      if (why === 'champ') {
        if (typeof this.gain === 'function') this.gain(p, this.lvlChunk(p) * BRACKET.champExp);
        p.pts = (p.pts || 0) + BRACKET.rewardPts;
        const line = BRACKET_FEED.champ(r.tn, p.name || 'Trainer');
        this.fx.push({ k: 'txt', id: p.id, x, y, s: BRACKET_FEED.champYou(r.tn) });
        this.fx.push({ k: 'feed', s: line, x, y });
        this.awardMedal(p, 'bracket');
      } else {
        const mult = r.wins * BRACKET.winExp;
        if (mult > 0 && typeof this.gain === 'function') this.gain(p, this.lvlChunk(p) * mult);
        const msg = opp ? BRACKET_FEED.roundLose(label, opp) : BRACKET_FEED.eliminated(r.wins, label);
        this.fx.push({ k: 'txt', id: p.id, x, y, s: msg });
      }
      return true;
    }

    /** Clear a bracket without reward and set its cooldown (timeout, cancel or dead). */
    endBracket(p, why = 'cancel') {
      const r = p?.bracket;
      if (!r) return false;
      p.bracket = null;
      p.actCd = BRACKET.cd;
      const msg = why === 'timeout' ? BRACKET_FEED.timeout() : BRACKET_FEED.left();
      this.fx.push({ k: 'txt', id: p.id, x: round(p.x), y: round(p.y), s: msg });
      return true;
    }

    /** Award one activity medal to a player: increments p.act (points + medal count) and emits personal and feed lines. */
    awardMedal(p, kind) {
      if (!p || !Object.hasOwn(MEDAL_PTS, kind)) return false;
      if (!p.act || typeof p.act !== 'object') p.act = { pts: 0, medals: {} };
      if (!p.act.medals || typeof p.act.medals !== 'object') p.act.medals = {};
      p.act.medals[kind] = (p.act.medals[kind] | 0) + 1;
      p.act.pts = (p.act.pts | 0) + MEDAL_PTS[kind];
      const label = medalOf(kind)?.n || kind;
      const x = round(p.x),
        y = round(p.y);
      this.fx.push({ k: 'txt', id: p.id, x, y, s: MEDAL_FEED.earned(label), medal: kind });
      this.fx.push({ k: 'feed', s: MEDAL_FEED.announce(p.name || 'A trainer', label), x, y });
      return true;
    }

    /** Activity leaderboard rows from world players carrying medal points, best first (top 8, ties by id). */
    activityBoard() {
      if (!this.players) return [];
      const rows = [];
      for (const q of this.players.values()) {
        if (!q || q.wild || q.npc || !q.act || !(q.act.pts > 0)) continue;
        let medals = 0;
        if (q.act.medals && typeof q.act.medals === 'object') for (const id of Object.keys(MEDAL_PTS)) medals += Math.max(0, q.act.medals[id] | 0);
        rows.push({ id: q.id, n: q.name || 'Trainer', p: q.act.pts | 0, m: medals });
      }
      rows.sort((a, b) => b.p - a.p || a.id - b.id);
      return rows.slice(0, 8).map(r => ({ n: r.n, p: r.p, m: r.m }));
    }

    /** Tick the shared activity cooldown and advance/cancel active fishing, contest and bracket states by dt. */
    stepActivities(p, dt) {
      if (!p || !(dt > 0)) return;
      if ((p.actCd ?? 0) > 0) p.actCd = Math.max(0, p.actCd - dt);
      if (p.fish) {
        if (p.dead || this.over || this.mode === 'br') this.endFishing(p, 'cancel');
        else this.stepFishing(p, dt);
      }
      if (p.contest) {
        if (p.dead || this.over || this.mode === 'br') this.endContest(p, 'cancel');
        else this.stepContest(p, dt);
      }
      if (p.bracket) {
        if (p.dead || this.over || this.mode === 'br') this.endBracket(p, 'cancel');
        else this.stepBracket(p, dt);
      }
    }
  };
}
