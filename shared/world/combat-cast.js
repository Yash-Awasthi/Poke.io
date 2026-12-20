// WorldCombatCast: move use, projectiles, areas, zones and round reset, mixed into World by sim.js.
import { BUDGET, KIND, REGIONS, SOLID, T, WEATHER, WORLD, clamp, cooldown } from './util.js';
import { STALEMATE, sameTeam } from '../rules.js';
import { FIELD_WEATHER, weatherKind } from '../fieldWeather.js';
import { ENV } from '../terrainCombat.js';
import { HEAL_ONE, HEAL_ALL } from './combat-util.js';
import { busEmit } from '../event-bus.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldCombatCast(Base) {
  return class extends Base {
    useMove(p, slot) {
      const name = p.moves[slot],
        m = this.d.moves[name];
      if (!m || p.cd[slot] > 0) return;
      const sg = this.isSignature(p, m);
      let cd = cooldown(m.pp, m.p) * (p.boss ? 1.5 : 1) * (p.A.truant ? 1.5 : 1) * (this.held(p).cd || 1);
      if (m.c === 'status' && p.A.prankster) cd *= 0.5;
      if (this.pressured(p)) cd *= 1.25;
      p.cd[slot] = cd;
      p.prot = 0;
      p.faceT = 0.35;
      if (p.status === 'paralysis' && this.roll('status', 'combat', 'combat-cast') < 0.25) return this.fx.push({ k: 'txt', id: p.id, s: 'Paralyzed!' });
      const kind = m.k;
      if (!p.bot) this.assist(p, kind);
      p.face = p.aim;
      const ax = Math.cos(p.aim),
        ay = Math.sin(p.aim),
        type = this.moveType(p, m);
      // BR-ENVCOMBAT: status moves never react with the terrain; damaging moves read the caster's tile once, no RNG.
      const damaging = m.c !== 'status';
      const react = damaging ? this.envReaction(type, p.x, p.y, true) : null;
      const f = { k: kind, mv: name, t: type, id: p.id, x: Math.round(p.x), y: Math.round(p.y), a: +p.aim.toFixed(2), r: Math.round(p.r) };
      if (sg) f.sg = 1;
      this.fx.push({
        k: 'cast',
        id: p.id,
        slot,
        mv: String(name || '').slice(0, 40),
        ty: String(type || '').slice(0, 16),
        kind: String(kind || '').slice(0, 16),
        c: typeof m.c === 'string' ? m.c.slice(0, 16) : '',
        cd: +cd.toFixed(2),
        x: Math.round(p.x),
        y: Math.round(p.y),
        a: +p.aim.toFixed(2),
        r: Math.round(p.r),
      });
      // First synchronous hit of this cast (map order) and any synchronously hit entity standing in water.
      let primary = null,
        wetHit = null;
      const hitIn = (cx, cy, rad, o) => {
        const locked = !!p.duel;
        for (const q of this.players.values()) {
          if (q === p || q.dead || !this.duelOkay(p, q) || Math.hypot(q.x - cx, q.y - cy) >= rad + q.r) continue;
          if (!primary) primary = q;
          if (this.tile(q.x, q.y) === T.WATER) wetHit = q;
          this.hit(p, q, m, o);
          if (locked && !p.duel) break; // the duel ended on this hit: later bystanders must not be swept in
        }
      };
      const target = () => {
        const d = clamp(p.ad, 60, KIND[kind].range);
        return [p.x + ax * d, p.y + ay * d];
      };
      if (kind === 'self') {
        this.effects(p, p, m);
      } else if (kind === 'heal') {
        // BR-HOT: healing moves never restore HP instantly; they queue a heal-over-time on their target(s).
        let targets;
        if (HEAL_ALL.has(name) || m.tg === 'user-and-allies' || m.tg === 'all-allies') targets = this.ownSide(p);
        else if (HEAL_ONE.has(name) || m.tg === 'ally' || m.tg === 'selected-pokemon') {
          let best = p,
            bs = Infinity;
          for (const t of this.ownSide(p)) {
            const r = t.hp / Math.max(1, t.mh);
            if (r < bs) {
              bs = r;
              best = t;
            }
          }
          targets = [best];
        } else targets = [p];
        const res = busEmit(this, 'heal', { id: p.id, v: m.hl, by: p.id, kind: 'move', move: name });
        const rv = res.payload?.v;
        const hl = Number.isFinite(rv) && rv > 0 ? rv : m.hl;
        if (!res.vetoed) for (const t of targets) this.applyHot(t, name, hl, p);
        f.s = 'Healing over time';
      } else if (kind === 'shield') {
        p.shield = 1.2;
      } else if (kind === 'weather') {
        // BR-6: weather moves set the shared field weather (not a personal aura) for every entity on the field.
        const k = weatherKind(WEATHER[name] || type);
        this.setWeather(k, FIELD_WEATHER.time, p);
        f.s = k ? FIELD_WEATHER.kinds[k].label : 'Terrain';
      } else if (kind === 'melee') {
        // BR-FUN-R1: dart forward along the aim line first; the slash resolves at the landing point. A target
        // already inside the standing slash radius skips the lunge so a close foe is never overshot.
        const preCx = p.x + ax * (p.r + 40),
          preCy = p.y + ay * (p.r + 40),
          preRad = 45 + p.r * 0.6;
        let close = false;
        for (const q of this.players.values()) {
          if (q === p || q.dead || q.prot > 0 || q.roll > 0 || (q.shield > 0 && !p.A.infiltrator) || (this.teamsOn && sameTeam(p, q))) continue;
          if (this.quiet && !q.wild && !q.npc) continue;
          if (!this.duelOkay(p, q) || Math.hypot(q.x - preCx, q.y - preCy) >= preRad + q.r) continue;
          close = true;
          break;
        }
        if (!close) this.meleeLunge(p, ax, ay);
        if (p.roll <= 0) {
          p.dash = 0;
          p.dx = ax;
          p.dy = ay;
        }
        const cx = p.x + ax * (p.r + 40),
          cy = p.y + ay * (p.r + 40),
          rad = 45 + p.r * 0.6;
        Object.assign(f, { x: Math.round(cx), y: Math.round(cy), r: Math.round(rad), st: m.st });
        hitIn(cx, cy, rad, { contact: 1 });
      } else if (kind === 'aoe' || kind === 'quake') {
        f.r = Math.round(130 + p.r * 1.5);
        const duelLocked = !!p.duel;
        hitIn(p.x, p.y, f.r);
        if (m.c !== 'status' && !duelLocked) this.benchBlast(p, type);
      } else if (kind === 'beam') {
        const len = 400 + p.r,
          w = (12 + p.r * 0.3 + (m.p || 40) / 12) * (p.A.bigShot ? 1.3 : 1);
        let L = len;
        for (let s = p.r; s < len; s += 12)
          if (SOLID.has(this.tile(p.x + ax * s, p.y + ay * s))) {
            L = s;
            break;
          }
        const beamLocked = !!p.duel;
        for (const q of this.players.values()) {
          if (q === p || q.dead || !this.duelOkay(p, q)) continue;
          const dx = q.x - p.x,
            dy = q.y - p.y,
            along = dx * ax + dy * ay;
          if (along > 0 && along < L + q.r && Math.abs(dx * ay - dy * ax) < w + q.r) {
            if (!primary) primary = q;
            if (this.tile(q.x, q.y) === T.WATER) wetHit = q;
            this.hit(p, q, m);
            if (beamLocked && !p.duel) break;
          }
        }
        Object.assign(f, { l: Math.round(L), w: Math.round(w) });
      } else if (kind === 'strike') {
        const [x, y] = target(),
          r = 70 + (m.p || 60) / 4;
        if (!this.overBudget('strike')) this.strikes.push({ x, y, r, t: 0.5, o: p.id, mv: name });
        Object.assign(f, { x: Math.round(x), y: Math.round(y), r: Math.round(r) });
      } else if (kind === 'zone') {
        const [x, y] = target();
        if (!this.overBudget('zone')) this.zones.push({ id: this.pid++, x: Math.round(x), y: Math.round(y), r: 90, t: 5, tick: 0, o: p.id, mv: name, ty: type });
        Object.assign(f, { x: Math.round(x), y: Math.round(y), r: 90 });
      } else if (kind === 'multi') {
        const [lo, hi] = m.mh,
          n = Math.min(5, p.A.skillLink ? hi : lo + ((this.roll('multi-hit', 'combat', 'combat-cast') * (hi - lo + 1)) | 0));
        for (let i = 0; i < n; i++) this.shoot(p, name, type, p.aim + (i - (n - 1) / 2) * 0.13, 0.75, 0.15);
      } else {
        this.shoot(p, name, type, p.aim, 1, 0.35);
      }
      // BR-ENVCOMBAT: deterministic water conduction. Triggers when the caster's tile reacts with water ('conduct')
      // or a synchronously hit target stands in water. Selection uses no RNG so ordering is seed-independent.
      if (damaging && type === 'electric' && (react?.kind === 'conduct' || wetHit)) {
        this.fx.push({ k: 'txt', id: p.id, s: 'The water conducts!' });
        const px = primary ? primary.x : p.x,
          py = primary ? primary.y : p.y;
        const chain = [...this.players.values()]
          .map(q => ({ q, d: Math.hypot(q.x - px, q.y - py) }))
          .filter(e => e.q !== p && e.q !== primary && !e.q.dead && this.duelOkay(p, e.q) && e.d <= ENV.conduct.radius)
          .sort((x, y) => x.d - y.d || (x.q.id > y.q.id ? 1 : x.q.id < y.q.id ? -1 : 0))
          .slice(0, ENV.conduct.maxTargets);
        for (const { q } of chain) {
          // Earlier chain hits can KO, winDuel or remove entities, so re-validate against the live world before each hit.
          if (q.dead || this.players.get(q.id) !== q || !this.duelOkay(p, q)) continue;
          this.hit(p, q, m, { pw: (m.p || 40) * ENV.conduct.scale, cap: 0.12, conduct: 1 });
        }
      }
      // BR-ENVCOMBAT: Fire on grass/Volcano leaves a burning patch; Ice on water/Snowfield leaves a slowing patch.
      // Both spawn at the cast point, consume the existing zone budget and use deterministic ids; no RNG.
      if (react?.kind === 'firePatch' && !this.overBudget('zone')) {
        this.zones.push({
          id: this.pid++,
          x: Math.round(p.x),
          y: Math.round(p.y),
          r: react.radius,
          t: react.time,
          tick: 0,
          o: p.id,
          mv: name,
          ty: type,
          env: 'fire',
          envTick: react.tick,
          envScale: react.scale,
        });
        this.fx.push({ k: 'txt', id: p.id, s: 'The grass catches fire!' });
      } else if (react?.kind === 'icePatch' && !this.overBudget('zone')) {
        this.zones.push({
          id: this.pid++,
          x: Math.round(p.x),
          y: Math.round(p.y),
          r: react.radius,
          t: react.time,
          tick: 0,
          o: p.id,
          mv: name,
          ty: type,
          env: 'ice',
          envTick: react.tick ?? 0.5,
          envScale: react.slow,
        });
        this.fx.push({ k: 'txt', id: p.id, s: 'The water freezes over!' });
      }
      this.fx.push(f);
    }
    // Documented per-tick budget: a burst of inputs or a crowded room cannot exceed these counts.
    overBudget(kind) {
      return kind === 'proj' ? this.proj.length >= BUDGET.proj : kind === 'strike' ? this.strikes.length >= BUDGET.strike : this.zones.length >= BUDGET.zone;
    }
    shoot(p, name, type, ang, scale, cap, ox, oy, opts = {}) {
      if (this.overBudget('proj')) return null;
      const m = this.d.moves[name],
        pw = Math.min(m.p || 40, 150),
        spd = 560 - pw * 1.3,
        big = p.A.bigShot ? 1.3 : 1;
      const from = ox === undefined ? p.r : 10;
      const b = {
        id: this.pid++,
        o: p.id,
        mv: name,
        t: type,
        cap,
        ttl: 1.1 * big,
        x: (ox ?? p.x) + Math.cos(ang) * from,
        y: (oy ?? p.y) + Math.sin(ang) * from,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r: (7 + pw / 12 + p.r * 0.12) * scale * big,
      };
      // Optional partner fields: explicit power / STAB types, assist flag (duel isolation + power fallback) and partner index for fx/HUD.
      if (Number.isFinite(opts.pw)) b.pw = Math.max(1, opts.pw);
      if (Array.isArray(opts.stabTypes)) b.stabTypes = opts.stabTypes.slice();
      b.sup = opts.sup !== undefined ? opts.sup : b.pw || b.stabTypes ? true : false;
      b.supBy = opts.supBy ?? null;
      this.proj.push(b);
      return b;
    }
    stepProj(dt) {
      // Accuracy stat is ignored: aiming the projectile is the accuracy check.
      this.proj = this.proj.filter(b => {
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if ((b.ttl -= dt) <= 0 || SOLID.has(this.tile(b.x, b.y))) return false;
        const a = this.players.get(b.o),
          m = this.d.moves[b.mv];
        for (const q of this.players.values()) {
          if (q.id === b.o || q.dead) continue;
          // Duel isolation: a follower shot never interferes while its owner duels, and shots pass unrelated duelists through.
          if (b.sup && a?.duel) continue;
          if (!this.duelOkay(a, q)) continue;
          const rr = q.r + b.r;
          if ((q.x - b.x) ** 2 + (q.y - b.y) ** 2 >= rr * rr) continue;
          if (a && !a.dead) this.hit(a, q, m, { cap: b.cap, pw: b.pw ?? (b.sup ? (m.p || 50) * 0.5 : 0), stabTypes: b.stabTypes ?? null });
          this.fx.push({ k: 'pop', x: Math.round(b.x), y: Math.round(b.y), t: b.t, mv: b.mv });
          return false;
        }
        return true;
      });
    }
    // BR-FUN-FS stalemate pressure: only a pure two-trainer bout (two living non-wild, non-npc trainers, no living
    // wilds, not Battle Royale or explore mode) builds the clock. Each knockout resets it in ko(). No RNG draws.
    stepStalemate(dt) {
      let tr = 0,
        wild = 0;
      for (const p of this.players.values()) {
        if (p.dead) continue;
        if (p.wild) wild++;
        else if (!p.npc) tr++;
      }
      if (tr !== 2 || wild > 0 || this.mode === 'br' || this.quiet) {
        this.staleT = 0;
        this.staleN = 0;
        return;
      }
      this.staleT = (this.staleT || 0) + dt;
      const past = this.staleT - STALEMATE.start;
      const n = past >= 0 ? Math.min(STALEMATE.maxStacks, 1 + Math.floor(past / STALEMATE.step)) : 0;
      if (n > 0 && !(this.staleN > 0)) this.fx.push({ k: 'feed', s: 'Stalemate pressure! Attacks sharpen and healing slows.' });
      this.staleN = n;
    }
    // True while a stalemate clock is running in a two-trainer bout with no living wild (used by the bot hunt rule).
    boutPressure() {
      if (this.mode === 'br' || this.quiet) return false;
      let tr = 0,
        wild = 0;
      for (const p of this.players.values()) {
        if (p.dead) continue;
        if (p.wild) wild++;
        else if (!p.npc) tr++;
      }
      return tr === 2 && wild === 0;
    }
    stepAreas(dt) {
      this.stepStalemate(dt);
      this.strikes = this.strikes.filter(s => {
        if ((s.t -= dt) > 0) return true;
        const a = this.players.get(s.o),
          m = this.d.moves[s.mv];
        if (a && !a.dead && m) {
          const locked = !!a.duel;
          for (const q of this.players.values()) {
            if (q === a || q.dead || !this.duelOkay(a, q) || Math.hypot(q.x - s.x, q.y - s.y) >= s.r + q.r) continue;
            // BR-FUN-FS: boss slams resolve with their own per-hit cap (below the 35% cap) and no knockback or status rolls.
            if (s.boss) this.hit(a, q, m, { pw: s.pw, cap: s.cap, zone: 1 });
            else this.hit(a, q, m);
            if (locked && !a.duel) break;
          }
        }
        this.fx.push({ k: 'boom', x: Math.round(s.x), y: Math.round(s.y), r: Math.round(s.r), t: m?.t, mv: s.mv });
        return false;
      });
      this.zones = this.zones.filter(z => {
        z.t -= dt;
        if ((z.tick -= dt) <= 0) {
          z.tick = 0.5;
          const a = this.players.get(z.o) || null,
            m = this.d.moves[z.mv];
          if (z.env === 'fire') {
            // BR-ENVCOMBAT: a fire patch burns everything inside except its owner, with no killer credit.
            // Duelists are ignored; the null source blocks credit in damage(); no RNG.
            const scale = Number.isFinite(z.envScale) ? z.envScale : 0;
            if (scale > 0) {
              for (const q of [...this.players.values()]) {
                if (q.dead || q.id === z.o || !this.duelOkay(a, q) || Math.hypot(q.x - z.x, q.y - z.y) > z.r + q.r * 0.5) continue;
                if (!q.status) this.applyStatus(q, 'burn', null);
                this.damage(q, (q.mh || 0) * scale, null);
              }
            }
          } else if (z.env !== 'ice' && a && !a.dead) {
            const locked = !!a.duel;
            for (const q of this.players.values()) {
              if (q === a || q.dead || !this.duelOkay(a, q) || Math.hypot(q.x - z.x, q.y - z.y) > z.r + q.r * 0.5) continue;
              this.hit(a, q, m, { pw: m.p ? m.p * 0.35 : 20, cap: 0.08, zone: 1 });
              if (locked && !a.duel) break; // duel finished on this tick's hit
              if (!this.players.has(q.id)) continue; // winDuel removed the wild: skip trailing status/stage on the caught mon
              if (z.mv === 'toxic-spikes' || z.mv === 'toxic-debris') this.applyStatus(q, 'poison', a);
              if (z.mv === 'sticky-web' && q.st[4] > -2) this.stage(q, 4, -1, true, a);
            }
          }
        }
        return z.t > 0;
      });
    }
    // Battle Royale: the safe circle waits, then shrinks toward a random smaller circle inside it; outside hurts more each phase.
    initZone() {
      const [x, y] = this.world.regionCenter((this.roll('spawn', 'combat', 'combat-cast') * REGIONS.length) | 0);
      this.zone = { x, y, r: 4200, ph: 0, wait: 40, shrink: 0 };
      this.nextZone();
    }
    nextZone() {
      const z = this.zone,
        tr = Math.max(160, z.r * 0.6),
        a = this.roll('zone', 'combat', 'combat-cast') * Math.PI * 2,
        d = this.roll('zone', 'combat', 'combat-cast') * (z.r - tr);
      z.tx = clamp(z.x + Math.cos(a) * d, tr, WORLD - tr);
      z.ty = clamp(z.y + Math.sin(a) * d, tr, WORLD - tr);
      z.tr = tr;
    }
    stepZone(dt) {
      const z = this.zone;
      if (this.over > 0) {
        if ((this.over -= dt) <= 0) this.newRound();
        return;
      }
      if (z.shrink > 0) {
        const k = Math.min(1, dt / z.shrink);
        z.x += (z.tx - z.x) * k;
        z.y += (z.ty - z.y) * k;
        z.r += (z.tr - z.r) * k;
        if ((z.shrink -= dt) <= 0) {
          z.ph++;
          z.wait = 30;
          if (z.r > 161) this.nextZone();
        }
      } else if ((z.wait -= dt) <= 0 && z.r > 161) {
        z.shrink = 18;
        this.fx.push({ k: 'feed', s: 'The zone is closing in!' });
      }
      const hurt = 0.02 + 0.015 * z.ph;
      for (const p of this.players.values()) if (!p.dead && Math.hypot(p.x - z.x, p.y - z.y) > z.r) this.damage(p, p.mh * hurt * dt, 0);
      const all = this.trainers(),
        alive = all.filter(p => !p.dead);
      if (all.length >= 2 && alive.length <= 1) {
        this.over = 8;
        const w = alive[0];
        if (w) w.place = 1;
        this.fx.push({ k: 'win', id: w?.id ?? 0, s: w ? `${w.name} wins the Battle Royale!` : 'Nobody survived!' });
      }
    }
    newRound() {
      this.round++;
      this.over = 0;
      for (const p of this.players.values()) if (p.duel) p.duel = null; // BR reset: no duel survives a new round
      for (const p of [...this.players.values()]) if (p.wild) this.players.delete(p.id);
      this.proj = [];
      this.zones = [];
      this.strikes = [];
      this.field = null;
      this.initZone();
      const ts = this.trainers();
      for (const p of ts) {
        if (p.bot) continue;
        if (busEmit(this, 'spawn', { id: p.id, round: this.round, bot: !!p.bot }).vetoed) continue;
        this.reset(p, p.pref);
      }
      for (const p of ts) {
        if (!p.bot) continue;
        if (busEmit(this, 'spawn', { id: p.id, round: this.round, bot: !!p.bot }).vetoed) continue;
        this.spawnTiered(p);
      }
      this.fx.push({ k: 'feed', s: `Round ${this.round} begins!` });
    }
  };
}
