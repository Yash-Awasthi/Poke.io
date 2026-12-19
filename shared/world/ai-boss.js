// WorldAiBoss: boss phase, slam planning and fight methods, mixed into World by sim.js.
import { BOSS } from '../rules.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldAiBoss(Base) {
  return class extends Base {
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
  };
}
