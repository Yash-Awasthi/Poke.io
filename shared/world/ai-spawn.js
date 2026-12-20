// WorldAi spawn: wild spawning, tiered trainers, ambushes, forage treats and wild upkeep, mixed into World by sim.js.
import { TRAIT_INFO } from '../personality.js';
import { BIOMES, BOSS_EVERY, NEAR, REGIONS, T, TILE, clamp } from './util.js';
import { climateById, climateLevelShift, climateAggroBonus, climateTreat } from '../climates.js';
import { EGG } from '../eggs.js';
import { WILD_TELLS } from './ai-util.js';

export { traitOf, noticeMul, WILD_TELLS, BOT_FOE_RANGE, BOSS_AGGRO_RANGE } from './ai-util.js';

/** @param {new (...args: any[]) => any} Base */
export function WorldAiSpawn(Base) {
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
      if (!ref) return { lvl: 5 + ((this.roll('spawn', 'spawn', 'ai-spawn') * 6) | 0), stage: 0, region: (this.roll('spawn', 'spawn', 'ai-spawn') * REGIONS.length) | 0 };
      let stage = this.depthOf(ref.sp);
      if (this.roll('spawn', 'spawn', 'ai-spawn') < 1 / 25) stage = Math.max(0, stage + (this.roll('spawn', 'spawn', 'ai-spawn') < 0.5 ? -1 : 1));
      return { lvl: clamp(ref.lvl + Math.round((this.roll('spawn', 'spawn', 'ai-spawn') * 2 - 1) * 3), 3, 100), stage, region: this.regionOf(ref.x, ref.y) };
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
      const night = p.wild && this.isNight() && this.roll('spawn', 'spawn', 'ai-spawn') < 0.4;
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
        L = clamp(p.lvl - 2 - ((this.roll('spawn', 'spawn', 'ai-spawn') * 4) | 0) + climateLevelShift(cid), 2, 100);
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
      const r = this.roll('spawn', 'spawn', 'ai-spawn'),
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
      const side = p.face + (this.roll('spawn', 'ai', 'ai-spawn') < 0.5 ? 1.2 : -1.2),
        beside = [p.x + Math.cos(side) * (p.r + 70), p.y + Math.sin(side) * (p.r + 70)];
      if (t === T.TALL) {
        this.fx.push({ k: 'rustle', x: Math.round(p.x), y: Math.round(p.y + p.r * 0.6) });
        if (this.roll('spawn', 'ai', 'ai-spawn') < 0.015) this.dropTreat(p, ...ahead);
        else if (this.roll('spawn', 'ai', 'ai-spawn') < 0.03) this.ambush(p, ['bug', 'grass', 'normal'], 'jumped out of the grass', ...beside);
      } else if (t === T.WATER) {
        this.fx.push({ k: 'splash', x: Math.round(p.x), y: Math.round(p.y + p.r * 0.6) });
        if (this.roll('spawn', 'ai', 'ai-spawn') < 0.01) this.dropTreat(p, ...ahead);
        else if (this.roll('spawn', 'ai', 'ai-spawn') < 0.03) this.ambush(p, ['water'], 'surfaced', ...beside);
      }
      if (bump && (p.bumpCd ?? 0) <= this.time) {
        const [tx, ty] = bump,
          behind = [p.x - Math.cos(p.face) * 30, p.y - Math.sin(p.face) * 30];
        p.bumpCd = this.time + 1.2;
        this.fx.push({ k: 'shake', tx, ty, x: tx * TILE + 16, y: ty * TILE + 16 });
        if (this.roll('spawn', 'ai', 'ai-spawn') < 0.12) this.dropTreat(p, ...behind);
        else if (this.roll('spawn', 'ai', 'ai-spawn') < 0.05) this.ambush(p, ['bug', 'flying', 'grass'], 'fell out of the tree', ...beside);
        else if (typeof this.giveEgg === 'function' && this.roll('spawn', 'ai', 'ai-spawn') < EGG.bumpChance) this.giveEgg(p, 'tree');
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
      if (n < target && this.roll('spawn', 'spawn', 'ai-spawn') < dt * 4) this.spawnWild(false);
      if (!boss && this.legends.length && (this.bossT -= dt) <= 0) {
        this.bossT = BOSS_EVERY;
        this.spawnWild(true);
      }
    }
    spawnWild(boss) {
      if (!boss) return this.spawnTiered(this.addPlayer('', this.pick(this.starters), { wild: true }), -2);
      const p = this.addPlayer('', this.pick(this.legends), { wild: true, boss, lvl: 60 + ((this.roll('spawn', 'spawn', 'ai-spawn') * 20) | 0), at: this.spotNearAnchor(null, 1500, NEAR) });
      this.fx.push({ k: 'feed', s: `A ${this.label(p)} appeared in ${REGIONS[this.regionOf(p.x, p.y)].n}!`, boss: 1, x: Math.round(p.x), y: Math.round(p.y) });
      return p;
    }
  };
}
