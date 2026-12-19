// WorldCore: core methods, mixed into World by sim.js.
import {
  BOSS_EVERY,
  BOT_NAMES,
  CELL,
  DAY,
  FAR,
  HELD,
  HELD_NAMES,
  MAP,
  NEAR,
  ORBS,
  REGIONS,
  RS,
  SKIES,
  SOLID,
  STONES,
  T,
  TILE,
  WILDS,
  WORLD,
  clamp,
  genMap,
  prep,
  randomSeed,
  rng,
  starterList,
} from './util.js';
import { BOT_TIERS, pickTeam } from '../rules.js';
import { FIELD_WEATHER, fieldBoost, skyWeatherKind, weatherKind, weatherType } from '../fieldWeather.js';
import { DISCOVER_RADIUS, SITE_TYPES, buildSites, hash32 } from '../sites.js';
import { buildRelics } from '../story.js';
import { climateAt as climateForTile, regionSkyPool, seasonPhase } from '../climates.js';
import { featureInit, featureTick, featurePlayerTick, featureOnEvent } from '../features/registry.js';

/**
 * The base layer of the World chain: state, ticking and lookups. `Base` is left loose on purpose, so
 * this layer can call the methods that later layers add (step, spawnTiered, …) without a cycle.
 * @param {new (...args: any[]) => any} [Base]
 */
export function WorldCore(Base = class {}) {
  return class extends Base {
    /**
     * @param {any} data the fetched game data (`data/game.json` or a fixture)
     * @param {{seed?: number, wilds?: number, mode?: string, quiet?: boolean, teams?: boolean, tier?: string, events?: boolean, trainers?: boolean, story?: boolean, mapFeatures?: boolean, herds?: boolean}} [opts]
     */
    constructor(
      data,
      { seed = randomSeed(), wilds = WILDS, mode = 'ffa', quiet = false, teams = false, tier = 'normal', events = true, trainers = false, story = true, mapFeatures = true, herds = true } = {},
    ) {
      super();
      this.d = prep(data);
      this.seed = seed;
      // Every random choice below draws from this stream, so a seed plus an input log is a replay.
      this.rand = rng(seed);
      this.mode = mode;
      // Quiet (explore) mode: a trainer cannot be knocked out and wilds ignore them until they strike first.
      this.quiet = !!quiet;
      // Team mode: trainers are split into two sides with friendly fire off. The rules live in shared/rules.js.
      this.teamsOn = !!teams;
      // Bot difficulty for every bot this world adds; per-player opts.tier still wins. See BOT_TIERS.
      this.botTier = BOT_TIERS[tier] ? tier : 'normal';
      // Lazily generated chunk world; everything that lives in it spawns around players.
      this.world = genMap(seed, { features: mapFeatures !== false });
      // Hidden sites (caves, ruins, underwater areas, secret islands) are built from the same seed as the map.
      try {
        this.sites = buildSites(seed, this.world);
      } catch {
        this.sites = [];
      }
      if (!Array.isArray(this.sites)) this.sites = [];
      // Regional relics and lore (BR-STORY): one deterministic hidden relic per region.
      try {
        this.relics = story === false ? [] : buildRelics(seed, this.world);
      } catch {
        this.relics = [];
      }
      if (!Array.isArray(this.relics)) this.relics = [];
      // BR-COOP: active co-op expedition state (null while idle), its sequence counter and coop action replay log.
      /** @type {any} */
      this.exp = null;
      this.expSeq = 0;
      this.expLog = [];
      // BR-BASES-S2: active camp defense wave state (null while idle) and its sequence counter.
      this.defense = null;
      this.defenseSeq = 0;
      // BR-SOCIAL: active Team Challenge and its cooldown timer.
      this.tc = null;
      this.tcCd = 0;
      // BR-HOSTED: active shared survey rally, hosting cooldown and sequence counter.
      this.survey = null;
      this.hostCd = 0;
      this.hostSeq = 0;
      // BR-ACTIVITIES-S2: per-world sequence counters for deterministic fishing, contest and bracket instances.
      this.fishSeq = 0;
      this.contestSeq = 0;
      this.bracketSeq = 0;
      this.map = this.world;
      this.towns = this.world.towns;
      this.players = new Map();
      this.proj = [];
      this.zones = [];
      this.strikes = [];
      this.orbs = new Map();
      this.og = new Map();
      this.fx = [];
      this.added = [];
      this.removed = [];
      this.nid = 1;
      this.oid = 1;
      this.pid = 1;
      this.time = 0;
      this.ambient = 0;
      this.round = 1;
      this.over = 0;
      this.wildTarget = wilds;
      this.bossT = BOSS_EVERY / 2;
      this.starters = starterList(data);
      this.starterSet = new Set(this.starters);
      this.legends = Object.keys(data.species).filter(n => data.species[n].leg && data.pokemon[data.species[n].base]);
      this.legendSet = new Set(this.legends);
      if (mode === 'br') this.initZone();
      // BR-6: one world-level field weather shared by every entity (null when no weather move/ability is active).
      this.field = null;
      this.sky = REGIONS.map(() => ({ k: 'clear', t: 20 + this.rand() * 60 }));
      // BR-WORLDEVENTS: seeded rare world events (off with events:false or in Battle Royale).
      this.eventsOn = events !== false;
      this.ev = null;
      this.evC = -1;
      // BR-NPCTRAINERS: opt-in travelling trainers (off by default; never in Battle Royale or quiet mode).
      this.trainersOn = trainers === true && mode !== 'br' && !quiet;
      // BR-HERDS: migrating wild herds with alpha leaders (off with herds:false or in Battle Royale); schedule hashes live in shared/herds.js.
      this.herdsOn = herds !== false && mode !== 'br';
      this.herds = new Map();
      this.herdSeq = 0;
      this.herdC = -1;
      if (mode !== 'br') this.spawnLeaders();
    }
    // Seeded helpers: the sim never touches host randomness.
    pick(a) {
      return a[(this.rand() * a.length) | 0];
    }
    rollItem() {
      const r = this.rand();
      if (r < 0.88) return 'e';
      if (r < 0.92) return r < 0.905 ? 'oran-berry' : r < 0.915 ? 'sitrus-berry' : 'lum-berry';
      if (r < 0.926) return 'rare-candy';
      if (r < 0.946) return this.pick(STONES);
      if (r < 0.955) return 'mega';
      if (r < 0.964) return 'dmax';
      if (r < 0.98) return 'poke-ball';
      return this.pick(HELD_NAMES);
    }
    tile(x, y) {
      return this.world.tile(Math.floor(x / TILE), Math.floor(y / TILE));
    }
    biomeAt(x, y) {
      return this.world.biome((x / TILE) | 0, (y / TILE) | 0);
    }
    // BR-CLIMATE: pure per-tile climate id from the seed, tile coordinates and local biome (no RNG, no stored grid).
    climateAt(x, y) {
      const tx = clamp((x / TILE) | 0, 0, MAP - 1),
        ty = clamp((y / TILE) | 0, 0, MAP - 1);
      // BR-CLIMATE-S2: seasonal drift is a pure function of world time (no RNG), so climate stays deterministic.
      return climateForTile(this.world.seed, tx, ty, this.world.biome(tx, ty), seasonPhase(this.time)).id;
    }
    regionOf(x, y) {
      return this.world.regionAt(clamp((x / TILE) | 0, 0, MAP - 1), clamp((y / TILE) | 0, 0, MAP - 1));
    }
    // Living things cluster around anchors (humans, or bots when nobody is playing) so the huge world stays lively where it matters.
    anchors() {
      const t = this.time;
      if (this.anchorT !== t) {
        this.anchorT = t;
        const humans = [...this.players.values()].filter(p => !p.bot && !p.dead);
        this.anchorList = humans.length ? humans : [...this.players.values()].filter(p => p.bot && !p.wild && !p.npc && !p.dead).slice(0, 3);
      }
      return this.anchorList;
    }
    nearAnchor(x, y, d) {
      return this.anchors().some(a => Math.abs(a.x - x) < d && Math.abs(a.y - y) < d);
    }
    nearSpot(p, x, y, r0, r1) {
      for (let i = 0; i < 60; i++) {
        const a = this.rand() * Math.PI * 2,
          d = r0 + this.rand() * (r1 - r0),
          sx = clamp(x + Math.cos(a) * d, TILE * 4, WORLD - TILE * 4),
          sy = clamp(y + Math.sin(a) * d, TILE * 4, WORLD - TILE * 4);
        if (!this.solid(p, sx, sy) && this.tile(sx, sy) !== T.LAVA && this.inZone(sx, sy, 60)) return [sx, sy];
      }
      return null;
    }
    spotNearAnchor(p, r0 = 900, r1 = NEAR) {
      const a = this.pick(this.anchors());
      return (a && this.nearSpot(p, a.x, a.y, r0, r1)) || this.freeSpot(p);
    }
    // Home region of a species = the region of the generation that introduced it.
    speciesRegion(sp) {
      const id = this.d.pokemon[this.d.species[sp].base].id;
      return Math.max(
        0,
        REGIONS.findIndex(r => r.gen.some(([lo, hi]) => id >= lo && id <= hi)),
      );
    }
    nearTown(x, y, d = 170) {
      return this.towns.find(t => Math.hypot(t.x - x, t.y - y) < d);
    }
    lavaSafe(p) {
      return p.types.includes('fire') || p.types.includes('flying') || !!p.A.hover;
    }
    solid(p, x, y) {
      const t = this.tile(x, y);
      return SOLID.has(t) || (t === T.WATER && !p?.swim) || (t === T.LAVA && (!p || (p.bot && !this.lavaSafe(p))));
    }
    expAt(sp, lvl) {
      return this.d.growth[this.d.species[sp].g][lvl];
    }
    spName(p) {
      return this.d.species[p.sp].n;
    }
    label(p) {
      return p.boss ? `Legendary ${this.spName(p)}` : p.wild ? `Wild ${this.spName(p)}` : `${p.name}'s ${this.spName(p)}`;
    }
    abName(p) {
      return this.d.abilities?.[p.ab]?.n || p.ab;
    }
    held(p) {
      return HELD[p.item] || {};
    }
    trainers() {
      return [...this.players.values()].filter(p => !p.wild && !p.npc);
    }
    crowded(p, x, y, d) {
      for (const q of this.players.values()) if (q !== p && !q.dead && !q.wild && Math.hypot(q.x - x, q.y - y) < d) return true;
      return false;
    }
    inZone(x, y, margin = 0) {
      const z = this.zone;
      return !z || Math.hypot(x - z.x, y - z.y) < z.r - margin;
    }
    freeSpot(p, prefer, region) {
      if (this.zone) return this.nearSpot(p, this.zone.x, this.zone.y, 0, this.zone.r - 100) || [this.zone.x, this.zone.y];
      if (region === undefined) region = (this.rand() * REGIONS.length) | 0;
      const [ox, oy] = this.world.regionBox(region),
        span = RS;
      for (let i = 0; i < 200; i++) {
        const x = TILE * (ox + 8 + this.rand() * (span - 16)),
          y = TILE * (oy + 8 + this.rand() * (span - 16));
        if (this.solid(p, x, y) || this.tile(x, y) === T.LAVA) continue;
        if (i < 160 && !this.inZone(x, y, 60)) continue;
        if (prefer !== undefined && i < 80 && this.tile(x, y) !== prefer) continue;
        if (p && !p.wild && i < 120 && this.crowded(p, x, y, 700)) continue;
        return [x, y];
      }
      return this.zone ? [this.zone.x, this.zone.y] : [WORLD / 2, WORLD / 2];
    }
    spawnOrb(k, x, y, v = 1) {
      const o = { id: this.oid++, k, x, y, v };
      if (!k) {
        o.k = this.rollItem();
        [o.x, o.y] = this.spotNearAnchor(null, 150, NEAR);
        o.a = 1;
        this.ambient++;
      }
      o.x = Math.round(clamp(o.x, TILE * 3, WORLD - TILE * 3));
      o.y = Math.round(clamp(o.y, TILE * 3, WORLD - TILE * 3));
      o.ck = ((o.x / CELL) | 0) * 1000 + ((o.y / CELL) | 0);
      if (!this.og.has(o.ck)) this.og.set(o.ck, new Set());
      this.og.get(o.ck).add(o);
      this.orbs.set(o.id, o);
      this.added.push(o);
    }
    removeOrb(o) {
      this.orbs.delete(o.id);
      this.og.get(o.ck)?.delete(o);
      this.removed.push(o.id);
      if (o.a) this.ambient--;
    }
    // Orbs live in a coarse grid so pickups and bot foraging only look at nearby cells.
    *orbsNear(x, y, rad) {
      const x0 = ((x - rad) / CELL) | 0,
        x1 = ((x + rad) / CELL) | 0,
        y0 = ((y - rad) / CELL) | 0,
        y1 = ((y + rad) / CELL) | 0;
      for (let cx = Math.max(0, x0); cx <= x1; cx++)
        for (let cy = Math.max(0, y0); cy <= y1; cy++) {
          const b = this.og.get(cx * 1000 + cy);
          if (b) yield* b;
        }
    }
    addPlayer(name, sp, o = {}) {
      const p = { id: this.nid++, name, bot: !!(o.bot || o.wild || o.npc), wild: !!o.wild, boss: !!o.boss, kills: 0, pref: sp, opts: o.opts || {}, npc: o.npc || null };
      if (this.teamsOn && !o.wild && !o.npc) p.team = o.team || pickTeam(this.players.values());
      p.tier = p.bot && !p.wild && !p.npc ? (BOT_TIERS[o.tier] ? o.tier : this.botTier) : null;
      this.players.set(p.id, p);
      this.reset(p, sp, o.lvl || 5, o.at || (p.bot ? [0, 0] : null));
      // BR-EGGS-S3: restore a client-persisted egg pouch (sanitized server-side) for human players on join.
      if (p.opts?.eggs && !p.bot && !p.wild && !p.npc && typeof this.restoreEggs === 'function') this.restoreEggs(p, p.opts.eggs);
      return p;
    }
    addBots(n) {
      for (let i = 0; i < n; i++) this.spawnTiered(this.addPlayer(this.pick(BOT_NAMES), this.pick(this.starters), { bot: true }));
    }
    removePlayer(id) {
      const p = this.players.get(id);
      if (p?.duel) this.endDuel(p, 'gone');
      this.players.delete(id);
    }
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
    tick(dt) {
      const fx0 = this.fx.length;
      featureInit(this);
      this.time += dt;
      this.stepField(dt);
      for (const p of this.players.values()) {
        const d0 = Array.isArray(p.disc) ? p.disc.length : 0;
        const r0 = Array.isArray(p.relics) ? p.relics.length : 0;
        this.step(p, dt);
        if (!p.wild && !p.npc && !p.bot) this.stepEggs(p, dt);
        this.stepSites(p);
        this.stepRelics(p);
        // BR-STORY-S2: regional mystery chapter 3 completes once a studied relic's region site is discovered.
        this.stepMysteries(p);
        // BR-HOSTED: new site/relic discoveries by survey members advance the shared survey rally.
        if (this.survey && ((Array.isArray(p.disc) && p.disc.length > d0) || (Array.isArray(p.relics) && p.relics.length > r0))) this.noteSurveyDiscovery(p);
        featurePlayerTick(this, p, dt);
      }
      this.stepProj(dt);
      this.stepAreas(dt);
      if (this.zone) this.stepZone(dt);
      this.stepSky(dt);
      this.stepEvents(dt);
      if (this.trainersOn) this.upkeepWanderers();
      if (this.exp) this.stepExpedition(dt);
      if (this.defense) this.stepDefense(dt);
      this.stepTeamChallenge(dt);
      this.stepHosted(dt);
      featureTick(this, dt);
      const want = Math.min(ORBS, 1000 * Math.max(1, this.anchors().length));
      for (let i = 0; i < 40 && this.ambient < want; i++) this.spawnOrb();
      this.recycle();
      this.upkeepWild(dt);
      for (let i = fx0; i < this.fx.length; i++) featureOnEvent(this, this.fx[i]);
    }
    // A few far-away ambient orbs and idle wilds are recycled each tick so population follows the players.
    recycle() {
      if (!this.orbIt) this.orbIt = this.orbs.values();
      for (let i = 0; i < 40; i++) {
        let n = this.orbIt.next();
        if (n.done) {
          this.orbIt = this.orbs.values();
          n = this.orbIt.next();
          if (n.done) break;
        }
        if (n.value.a && !this.nearAnchor(n.value.x, n.value.y, FAR)) this.removeOrb(n.value);
      }
      if (this.rand() < 0.2) for (const p of this.players.values()) if (p.wild && !p.boss && !p.herd && !p.duel && !p.aggro && !this.nearAnchor(p.x, p.y, FAR)) this.players.delete(p.id);
    }
    daylight() {
      return 0.5 - 0.5 * Math.cos((this.time / DAY) * Math.PI * 2 + Math.PI * 0.6);
    }
    isNight() {
      return this.daylight() < 0.3;
    }
    stepSky(dt) {
      this.sky.forEach((s, i) => {
        if (Object.hasOwn(s, 'ev')) return;
        if ((s.t -= dt) > 0) return;
        // BR-CLIMATE: sky weights follow the region's climate histogram (one biome sky per mix entry) with one RNG draw.
        const k = this.pick(regionSkyPool(REGIONS[i].mix, SKIES));
        if (k !== s.k && k !== 'clear')
          this.fx.push({
            k: 'feed',
            s: `${REGIONS[i].n}: ${{ rain: 'It started to rain', sun: 'The sunlight turned harsh', sand: 'A sandstorm kicked up', snow: 'It started to snow', fog: 'A thick fog rolled in' }[k]}!`,
            sky: 1,
          });
        s.k = k;
        s.t = 70 + this.rand() * 80;
      });
    }
    skyAt(x, y) {
      return this.sky[this.regionOf(x, y)].k;
    }
    // BR-6: field weather state. One shared field overrides the regional sky while active; no RNG is drawn.
    fieldKind() {
      const f = this.field;
      return f && f.t > 0 && Object.hasOwn(FIELD_WEATHER.kinds, f.k) ? f.k : null;
    }
    setWeather(v, time = FIELD_WEATHER.time, by = null) {
      const k = weatherKind(v);
      if (!k) return null;
      const f = { k, t: Number.isFinite(time) && time > 0 ? time : FIELD_WEATHER.time, by: by?.id ?? null };
      this.field = f;
      return f;
    }
    clearWeather() {
      this.field = null;
    }
    stepField(dt) {
      const f = this.field;
      if (!f) return;
      if (Number.isFinite(f.t) && (f.t -= dt) <= 0) this.field = null;
    }
    // Effective weather kind at a world position: active field weather wins over the region sky.
    weatherAt(x, y) {
      const k = this.fieldKind();
      if (k) return k;
      return skyWeatherKind(this.skyAt(x ?? 0, y ?? 0));
    }
    weatherTypeAt(p) {
      const k = this.weatherAt(p?.x ?? 0, p?.y ?? 0);
      return k ? weatherType(k) : null;
    }
    fieldMul(type) {
      return fieldBoost(this.fieldKind(), type);
    }
    // Terrain weather only affects grounded entities: Flying types and levitators float above it.
    grounded(p) {
      if (!p) return false;
      const types = Array.isArray(p.types) ? p.types : [];
      return !types.includes('flying') && !p.A?.hover;
    }
    flush() {
      this.fx = [];
      this.added = [];
      this.removed = [];
    }
    // Hidden sites: discovery, rewards and hazards run off pure hashes of the world seed, never the main RNG stream.
    stepSites(p) {
      // Only human trainers discover sites; wilds, NPCs and bots never trigger discovery rewards or hazards.
      if (!p || p.dead || p.wild || p.npc || p.bot || this.over || this.mode === 'br') return;
      if (!Array.isArray(this.sites) || !this.sites.length) return;
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
      if (!Array.isArray(p.disc)) p.disc = [];
      // Spawn protection or a duel pauses discovery: the site waits at full strength until the trainer is exposed again.
      if (p.prot > 0 || p.duel) return;
      for (const s of this.sites) {
        if (!s || p.disc.includes(s.id)) continue;
        if (!Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        const rr = Number.isFinite(s.radius) && s.radius > 0 ? s.radius : DISCOVER_RADIUS || 70;
        if (Math.hypot(p.x - s.x, p.y - s.y) > rr) continue;
        // A site is discovered at most once per player, ever: p.disc survives respawn.
        p.disc.push(s.id);
        this.fx.push({ k: 'disc', id: p.id, site: s.id, ty: s.type, x: Math.round(s.x), y: Math.round(s.y), s: `Discovered ${s.n || s.type || 'site'}!` });
        this.siteReward(p, s);
        this.siteHazard(p, s);
      }
    }
    // Deterministic orb spot near a site; the seed and site id pick the angle and radius, resampling off blocked ground.
    siteSpot(s, k) {
      let fallback = null;
      for (let j = 0; j < 6; j++) {
        const raw = hash32(this.seed, 'rw', s.id, k, j);
        const h = Number.isFinite(raw) ? raw >>> 0 : 0;
        const a = ((h % 360) * Math.PI) / 180;
        const d = 40 + ((h >>> 9) % 24);
        const x = clamp(s.x + Math.cos(a) * d, TILE * 3, WORLD - TILE * 3);
        const y = clamp(s.y + Math.sin(a) * d, TILE * 3, WORLD - TILE * 3);
        if (!fallback) fallback = [x, y];
        const t = this.tile(x, y);
        // Water counts as open ground so underwater grotto caches land in the water around their site.
        if (!SOLID.has(t) && t !== T.LAVA) return [x, y];
      }
      return fallback || [s.x, s.y];
    }
    // Held item rolled for a ruin or island cache from a pure hash, or null when the item table is empty.
    siteHeld(s) {
      if (!Array.isArray(HELD_NAMES) || !HELD_NAMES.length) return null;
      const raw = hash32(this.seed, 'item', s.id);
      const h = Number.isFinite(raw) ? raw >>> 0 : 0;
      return HELD_NAMES[h % HELD_NAMES.length] || null;
    }
    // First non-solid spot around a site at angle a, trying 56, 70 then 42 px; null when every probe is blocked.
    siteEdge(s, a) {
      for (const d of [56, 70, 42]) {
        const x = clamp(s.x + Math.cos(a) * d, TILE * 3, WORLD - TILE * 3);
        const y = clamp(s.y + Math.sin(a) * d, TILE * 3, WORLD - TILE * 3);
        if (!this.solid(null, x, y) && this.tile(x, y) !== T.LAVA) return [x, y];
      }
      return null;
    }
    // Discovery rewards. Every orb gets a truthy kind so spawnOrb never draws the ambient rollItem branch.
    siteReward(p, s) {
      if (s.type === 'cave') {
        this.spawnOrb('rare-candy', ...this.siteSpot(s, 0));
        this.spawnOrb('e', ...this.siteSpot(s, 1));
        this.spawnOrb('e', ...this.siteSpot(s, 2));
      } else if (s.type === 'ruin') {
        this.spawnOrb(this.siteHeld(s) || 'rare-candy', ...this.siteSpot(s, 0));
        this.spawnOrb('e', ...this.siteSpot(s, 1));
        this.spawnOrb('e', ...this.siteSpot(s, 2));
      } else if (s.type === 'underwater') {
        const mul = Number.isFinite(SITE_TYPES?.underwater?.expMul) ? SITE_TYPES.underwater.expMul : 1.5;
        if (typeof this.gain === 'function') this.gain(p, this.lvlChunk(p) * mul);
        this.spawnOrb('e', ...this.siteSpot(s, 0));
      } else if (s.type === 'island') {
        this.spawnOrb('rare-candy', ...this.siteSpot(s, 0));
        this.spawnOrb(this.siteHeld(s) || 'rare-candy', ...this.siteSpot(s, 1));
        this.spawnOrb('e', ...this.siteSpot(s, 2));
        this.spawnOrb('e', ...this.siteSpot(s, 3));
      }
    }
    // Discovery hazards, only reached when spawn protection has expired. A duelist is isolated from world hazards.
    siteHazard(p, s) {
      if (p.duel) return;
      if (s.type === 'cave') {
        // Magic Guard shrugs off rockfall; explore mode ignores trainer damage, so skip the misleading fx too.
        if (p.A?.magicGuard || this.quiet) return;
        const dmg = Number.isFinite(SITE_TYPES?.cave?.dmg) ? SITE_TYPES.cave.dmg : 0.08;
        this.damage(p, p.mh * dmg, null);
        this.fx.push({ k: 'txt', id: p.id, s: 'Rockfall!' });
      } else if (s.type === 'ruin') {
        // applyStatus blocks on existing status, noStatus (insomnia, vital spirit, ...) and duel isolation.
        if (p.hp <= 0 || p.status) return;
        if (this.applyStatus(p, 'sleep', null)) this.fx.push({ k: 'txt', id: p.id, s: 'A trap seals your senses!' });
      } else if (s.type === 'underwater') {
        const push = Number.isFinite(SITE_TYPES?.underwater?.push) ? SITE_TYPES.underwater.push : 120;
        p.wet = 4;
        const a = p.x === s.x && p.y === s.y ? (((hash32(this.seed, 'rw', s.id, 9) >>> 0) % 360) * Math.PI) / 180 : Math.atan2(p.y - s.y, p.x - s.x);
        // Take the largest open stride from the pre-push position, so the current never shoves a trainer into walls
        // or lava and never moves them farther than push. Water is allowed: underwater grottoes mostly sit on water tiles.
        const x0 = p.x,
          y0 = p.y;
        for (const step of [push, push * 0.5, push * 0.25]) {
          const nx = clamp(x0 + Math.cos(a) * step, TILE * 3, WORLD - TILE * 3),
            ny = clamp(y0 + Math.sin(a) * step, TILE * 3, WORLD - TILE * 3);
          const t = this.tile(nx, ny);
          if (SOLID.has(t) || t === T.LAVA) continue;
          p.x = nx;
          p.y = ny;
          break;
        }
        this.fx.push({ k: 'txt', id: p.id, s: 'The current sweeps you back!' });
      } else if (s.type === 'island') {
        const n = clamp(Math.trunc(Number.isFinite(SITE_TYPES?.island?.wilds) ? SITE_TYPES.island.wilds : 2), 0, 4);
        const wildNow = [...this.players.values()].filter(q => q.wild).length;
        const roomCap = Math.max(0, (Number.isFinite(this.wildTarget) ? this.wildTarget : 0) + 20 - wildNow);
        const spawnN = Math.min(n, roomCap);
        if (!spawnN || !Array.isArray(this.starters) || !this.starters.length) return;
        const h = hash32(this.seed, 'amb', s.id) >>> 0;
        const sp = this.starters[h % this.starters.length];
        const lvl = clamp((p.lvl || 5) + 1, 2, 100);
        const base = ((h >>> 8) % 360) * (Math.PI / 180);
        let spawned = 0;
        for (let k = 0; k < n && spawned < spawnN; k++) {
          const spot = this.siteEdge(s, base + (spawned * Math.PI * 2) / n);
          if (!spot) continue;
          const [x, y] = spot;
          // addPlayer goes through reset, which draws exactly 8 values per wild (1 shiny, 6 iv, 1 nat).
          const w = this.addPlayer('', sp, { wild: true, lvl, at: [x, y] });
          w.aggro = p.id;
          w.aggroT = 10;
          spawned++;
        }
        if (spawned) this.fx.push({ k: 'txt', id: p.id, s: 'Ambush!' });
      }
    }
  };
}
