// WorldAiHerd: migrating herd spawn/alpha/waypoint/step methods, mixed into World by sim.js.
import { HERD, HERD_FEED, herdFor, herdSpecies } from '../herds.js';
import { NEAR, REGIONS, TILE, WORLD, clamp } from './util.js';
import { noticeMul, traitOf } from './ai-util.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldAiHerd(Base) {
  return class extends Base {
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
  };
}
