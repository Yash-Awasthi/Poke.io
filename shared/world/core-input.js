// WorldCoreInput: player input assignment, mixed into World by sim.js.
import { clamp } from './util.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldCoreInput(Base) {
  return class extends Base {
    setInput(p, i) {
      const n = (v, lo, hi) => (Number.isFinite(v) ? clamp(v, lo, hi) : 0);
      p.ix = n(i.ix, -1, 1);
      p.iy = n(i.iy, -1, 1);
      const L = Math.hypot(p.ix, p.iy);
      if (L > 1) {
        p.ix /= L;
        p.iy /= L;
      }
      p.aim = n(i.aim, -7, 7);
      p.ad = n(i.ad, 0, 2000) || 250;
      p.use = Number.isInteger(i.use) && i.use >= 0 && i.use < 4 ? i.use : -1;
      p.wantDodge = !!i.dodge;
      p.wantCatch = !!(i.throw || i.catch);
    }
  };
}
