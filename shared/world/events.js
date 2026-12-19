// WorldEvents: seeded rare world events mixed into World above WorldCore (BR-WORLDEVENTS, item 19).
// Schedule, type, region, sky, spawn spots and shard kinds are pure hashes of seed/cycle (zero main-RNG draws);
// only the legendary spawn goes through addPlayer -> reset (8 draws), like the periodic roaming boss.
import { EVENT, EVENT_FEED, EVENT_TABLE, eventDuration, eventFor, hash32, unusualSky } from '../worldevents.js';
import { HELD_NAMES, REGIONS, RS, TILE, WORLD, clamp } from './util.js';

/** @param {any} Base @returns {any} */
export function WorldEvents(Base) {
  return class extends Base {
    hasBoss() {
      for (const p of this.players.values()) if (p.wild && p.boss && !p.dead) return true;
      return false;
    }
    // Walkable non-water non-lava tile in region r near (x, y): exact point first, then deterministic tile rings.
    eventSpot(r, x, y) {
      const [bx, by] = this.world.regionBox(r);
      const x0 = clamp(bx * TILE, TILE * 3, WORLD - TILE * 3),
        y0 = clamp(by * TILE, TILE * 3, WORLD - TILE * 3),
        x1 = clamp((bx + RS) * TILE - 1, TILE * 3, WORLD - TILE * 3),
        y1 = clamp((by + RS) * TILE - 1, TILE * 3, WORLD - TILE * 3);
      const cx = clamp(Number.isFinite(x) ? x : (x0 + x1) / 2, x0, x1),
        cy = clamp(Number.isFinite(y) ? y : (y0 + y1) / 2, y0, y1);
      const ok = (px, py) => px >= x0 && px <= x1 && py >= y0 && py <= y1 && !this.solid(null, px, py);
      const at = (ix, iy) => [clamp((ix + 0.5) * TILE, x0, x1), clamp((iy + 0.5) * TILE, y0, y1)];
      const tx = (cx / TILE) | 0,
        ty = (cy / TILE) | 0;
      const first = at(tx, ty);
      if (ok(first[0], first[1])) return first;
      for (let ring = 1; ring <= 8; ring++) {
        for (let dy = -ring; dy <= ring; dy++) {
          for (let dx = -ring; dx <= ring; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
            const p = at(tx + dx, ty + dy);
            if (ok(p[0], p[1])) return p;
          }
        }
      }
      return [cx, cy];
    }
    stepEvents(dt) {
      if (!this.eventsOn || this.mode === 'br' || this.over > 0) return;
      const ev = this.ev;
      if (ev) {
        ev.t -= dt;
        if (ev.ph === 0 && ev.t <= 0) {
          ev.ph = 1;
          ev.t += ev.dur;
          this.activateEvent(ev);
        }
        if (this.ev === ev && ev.ph === 1) {
          if (ev.k === 'meteor') this.stepMeteor(ev, dt);
          else if (ev.k === 'legend') {
            const p = this.players.get(ev.pid);
            if (!p || p.dead) this.endEvent('defeated');
          }
        }
        if (this.ev === ev && ev.t <= 0) this.endEvent('done');
        return;
      }
      if (this.time < EVENT.first) return;
      const c = Math.floor((this.time - EVENT.first) / EVENT.cycle);
      if (c <= this.evC) return;
      this.evC = c;
      const s = eventFor(this.seed, c);
      if (s) this.startEvent(s);
    }
    startEvent(s) {
      if (!s || typeof s.k !== 'string') return null;
      const row = EVENT_TABLE[s.k];
      if (!row || !row.ready) return null;
      const anchors = this.anchors();
      const slot = Number.isInteger(s.region) ? s.region : 0;
      const r = anchors.length ? this.regionOf(anchors[slot % anchors.length].x, anchors[slot % anchors.length].y) : ((slot % REGIONS.length) + REGIONS.length) % REGIONS.length;
      let k = s.k;
      // Meteor showers need a night sky: a daytime slot deterministically resolves as unusual weather instead.
      if (k === 'meteor' && !this.isNight()) k = 'weather';
      if (k === 'legend' && (this.hasBoss() || !Array.isArray(this.legends) || !this.legends.length)) return null;
      const erow = EVENT_TABLE[k];
      if (!erow || !erow.ready) return null;
      const rn = REGIONS[r].n;
      const ev = {
        k,
        r,
        cyc: s.cycle,
        salt: s.salt >>> 0 || 0,
        sky: k === 'weather' ? unusualSky(r, s.salt) : null,
        ph: 0,
        t: EVENT.telegraph,
        dur: eventDuration(k, s.salt),
        seq: 0,
        pts: 0,
        ids: [],
        pend: [],
        saved: null,
        pid: 0,
        n: 0,
        shT: 0,
      };
      this.ev = ev;
      const fx = { k: 'feed', s: EVENT_FEED.telegraph(k, rn) };
      if (k === 'legend') fx.boss = 1;
      this.fx.push(fx);
      return ev;
    }
    activateEvent(ev) {
      if (ev.k === 'weather') {
        const s = this.sky[ev.r];
        ev.saved = { k: s.k, t: s.t };
        s.k = ev.sky;
        s.t = Infinity;
        s.ev = ev.cyc;
        this.fx.push({ k: 'feed', s: EVENT_FEED.skyStart(ev.sky, REGIONS[ev.r].n) });
      } else if (ev.k === 'legend') {
        if (this.hasBoss() || !Array.isArray(this.legends) || !this.legends.length) {
          this.endEvent('skip');
          return;
        }
        this.spawnEventLegend(ev);
      } else if (ev.k === 'meteor') {
        ev.shT = 0;
      }
    }
    spawnEventLegend(ev) {
      const row = EVENT_TABLE.legend;
      const sp = this.legends[hash32(this.seed, ev.cyc, 'lg', EVENT.hashSalt) % this.legends.length];
      const pool = this.anchors().filter(a => !a.dead && this.regionOf(a.x, a.y) === ev.r);
      let bx, by;
      if (pool.length) {
        const a = pool[hash32(this.seed, ev.cyc, 'la', EVENT.hashSalt) % pool.length];
        bx = a.x;
        by = a.y;
      } else {
        const c = this.world.regionCenter(ev.r);
        bx = c[0];
        by = c[1];
      }
      const ang = ((hash32(this.seed, ev.cyc, 'lx', EVENT.hashSalt) % 360) * Math.PI) / 180;
      const d = row.r0 + (hash32(this.seed, ev.cyc, 'ld', EVENT.hashSalt) % (row.r1 - row.r0 + 1));
      const [x, y] = this.eventSpot(ev.r, bx + Math.cos(ang) * d, by + Math.sin(ang) * d);
      const p = this.addPlayer('', sp, { wild: true, boss: true, lvl: row.lvl, at: [x, y] });
      ev.pid = p.id;
      let town = null,
        td = Infinity;
      for (const t of this.towns || []) {
        if (t.region !== ev.r) continue;
        const dd = Math.hypot(t.x - x, t.y - y);
        if (dd < td) {
          td = dd;
          town = t;
        }
      }
      this.fx.push({ k: 'feed', s: EVENT_FEED.legendSpawn(this.spName(p), town?.n || 'the wilds', REGIONS[ev.r].n), boss: 1 });
    }
    spawnMeteorShard(ev) {
      if (ev.pts + ev.pend.length >= EVENT.orbCap) return false;
      const row = EVENT_TABLE.meteor;
      const i = ev.seq++;
      const pool = this.anchors().filter(a => !a.dead && this.regionOf(a.x, a.y) === ev.r);
      let bx,
        by,
        baseAnchor = null;
      if (pool.length) {
        baseAnchor = pool[hash32(this.seed, ev.cyc, 'ma', i) % pool.length];
        bx = baseAnchor.x;
        by = baseAnchor.y;
      } else {
        const c = this.world.regionCenter(ev.r);
        bx = c[0];
        by = c[1];
      }
      const ang = ((hash32(this.seed, ev.cyc, 'mx', i) % 360) * Math.PI) / 180;
      const d = row.r0 + (hash32(this.seed, ev.cyc, 'md', i) % (row.r1 - row.r0 + 1));
      const [x, y] = this.eventSpot(ev.r, bx + Math.cos(ang) * d, by + Math.sin(ang) * d);
      let kind = 'x',
        val = 1;
      if (i % row.rareEvery === row.rareEvery - 1 && hash32(this.seed, ev.cyc, 'mk', i) % 100 < row.rareChance) {
        kind = hash32(this.seed, ev.cyc, 'mk', i) % 2 ? 'rare-candy' : HELD_NAMES[hash32(this.seed, ev.cyc, 'mi', i) % HELD_NAMES.length] || 'rare-candy';
      } else {
        const refLvl = Math.min(row.capLvl, Math.max(1, baseAnchor ? baseAnchor.lvl || 5 : 5));
        val = row.mul * this.lvlChunk({ lvl: refLvl });
      }
      ev.pend.push({ k: kind, v: val, x, y, t: row.warn });
      this.fx.push({ k: 'boom', x: Math.round(x), y: Math.round(y) });
      return true;
    }
    stepMeteor(ev, dt) {
      const row = EVENT_TABLE.meteor;
      ev.shT -= dt;
      while (ev.shT <= 0 && ev.t > row.warn && ev.pts + ev.pend.length < EVENT.orbCap) {
        ev.shT += row.every;
        const n = 2 + (hash32(this.seed, ev.cyc, 'mn', ev.n++) % 2);
        for (let j = 0; j < n; j++) if (!this.spawnMeteorShard(ev)) break;
      }
      for (let i = ev.pend.length - 1; i >= 0; i--) {
        const q = ev.pend[i];
        q.t -= dt;
        if (q.t > 0) continue;
        ev.pend.splice(i, 1);
        const id = this.oid;
        this.spawnOrb(q.k, q.x, q.y, q.v);
        ev.ids.push(id);
        ev.pts++;
      }
    }
    endEvent(reason) {
      const ev = this.ev;
      if (!ev) return;
      this.ev = null;
      const rn = REGIONS[ev.r]?.n || '';
      if (ev.k === 'weather') {
        const s = this.sky[ev.r];
        if (s && ev.saved) {
          s.k = ev.saved.k;
          s.t = ev.saved.t;
          delete s.ev;
        }
        this.fx.push({ k: 'feed', s: EVENT_FEED.passed(rn) });
      } else if (ev.k === 'meteor') {
        for (const id of ev.ids) {
          const o = this.orbs.get(id);
          if (o) this.removeOrb(o);
        }
        ev.ids.length = 0;
        ev.pend.length = 0;
      } else if (ev.k === 'legend') {
        if (reason !== 'defeated' && reason !== 'skip') {
          const p = this.players.get(ev.pid);
          if (p && !p.dead) {
            this.players.delete(p.id);
            this.fx.push({ k: 'feed', s: EVENT_FEED.legendGone(this.spName(p)) });
          }
        }
      }
    }
    eventBoost(a, type) {
      const ev = this.ev;
      if (!ev || ev.ph !== 1 || ev.k !== 'meteor') return 1;
      if (type !== 'rock' && type !== 'dragon') return 1;
      return a && this.regionOf(a.x, a.y) === ev.r ? 1.15 : 1;
    }
    eventSkyAt(x, y) {
      const ev = this.ev;
      if (!ev || ev.ph !== 1 || ev.k !== 'weather') return null;
      return this.regionOf(x, y) === ev.r ? ev.sky : null;
    }
  };
}
