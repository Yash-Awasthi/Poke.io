// WorldCoreState: world construction and seeded state, mixed into World by sim.js.
import { BOSS_EVERY, HELD_NAMES, REGIONS, STONES, WILDS, genMap, prep, randomSeed, rng, starterList } from './util.js';
import { createStreams } from '../rng.js';
import { BOT_TIERS } from '../rules.js';
import { buildSites } from '../sites.js';
import { buildRelics } from '../story.js';

/**
 * The base layer of the World chain: state, ticking and lookups. `Base` is left loose on purpose, so
 * this layer can call the methods that later layers add (step, spawnTiered, …) without a cycle.
 * @param {new (...args: any[]) => any} [Base]
 */
export function WorldCoreState(Base = class {}) {
  return class extends Base {
    /**
     * @param {any} data the fetched game data (`data/game.json` or a fixture)
     * @param {{seed?: number, wilds?: number, mode?: string, quiet?: boolean, teams?: boolean, tier?: string, events?: boolean, trainers?: boolean, story?: boolean, mapFeatures?: boolean, herds?: boolean}} [opts]
     */
    constructor(data, opts = {}) {
      const {
        seed = randomSeed(),
        wilds = WILDS,
        mode = 'ffa',
        quiet = false,
        teams = false,
        tier = 'normal',
        events = true,
        trainers = false,
        story = true,
        mapFeatures = true,
        herds = true,
      } = opts && typeof opts === 'object' ? opts : {};
      super();
      this.d = prep(data);
      // Effective world options (including unknown feature opts) are exposed for feature modules
      // through the generic `world.opts` seam; non-enumerable so world own-key parity is preserved
      // and they are never serialized into snapshots.
      Object.defineProperty(this, 'opts', {
        value: {
          ...(opts && typeof opts === 'object' ? opts : {}),
          seed,
          wilds,
          mode,
          quiet: !!quiet,
          teams: !!teams,
          tier: BOT_TIERS[tier] ? tier : 'normal',
          events: events !== false,
          trainers: trainers === true,
          story: story !== false,
          mapFeatures: mapFeatures !== false,
          herds: herds !== false,
        },
        enumerable: false,
        writable: false,
        configurable: true,
      });
      this.seed = seed;
      // Every random choice below draws from this stream, so a seed plus an input log is a replay.
      this.rand = rng(seed);
      // Named subsystem streams fork from the same seed; non-enumerable so world own-key parity holds.
      Object.defineProperty(this, 'rngStreams', {
        value: createStreams(seed),
        enumerable: false,
        writable: false,
        configurable: true,
      });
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
    // Named subsystem stream: lazily forks an independent LCG from the world seed.
    stream(tag) {
      return this.rngStreams.stream(tag);
    }
    randFor(tag) {
      const s = this.stream(tag);
      return () => s.next();
    }
    // Labeled draw seam; the roll-ledger feature wraps this to record draws. The default
    // resolves the source and returns one number without recording or drawing extra values.
    roll(label, source, consumer) {
      if (typeof source === 'function') return source();
      if (source && typeof source.next === 'function') return source.next();
      if (typeof source === 'string') return this.stream(source).next();
      return this.rand();
    }
    rngState() {
      // A monkeypatched / stubbed rand may not expose state(); keep snapshots serialisable.
      const main = typeof this.rand?.state === 'function' ? this.rand.state() : 0;
      return { main, streams: this.rngStreams.states() };
    }
    restoreRngState(state) {
      if (!state || typeof state !== 'object') return false;
      if (!Number.isInteger(state.main)) return false;
      const streams = state.streams;
      if (streams !== undefined && (streams === null || typeof streams !== 'object')) return false;
      const entries = streams ? Object.keys(streams).sort() : [];
      for (const tag of entries) if (!Number.isInteger(streams[tag])) return false;
      this.rand.restore(state.main);
      for (const tag of entries) this.rngStreams.stream(tag).restore(streams[tag]);
      return true;
    }
  };
}
