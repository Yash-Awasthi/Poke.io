import { TILE, MAP, T, BIOMES, REGIONS, bodySize } from '/shared/sim.js';
import { TREES, GRID } from '/shared/map.js';
import { chunkProps, PROP_CHUNK } from '/shared/chunkgen.js';
import { DUEL } from '/shared/rules.js';
import { setupCanvas } from '/js/canvas.js';
import { Interp } from './interp.js';
import { prefersReducedMotion, motionPolicy, shakeAllowed } from './feedback.js';
import { THEME, OUTLINE, STATUS_UI, typeColor, typeUi, rgba as rgbaCss } from './tokens.js';
import { TERRAIN_MINIMAP, BASE_OF_BIOME, EDGE } from './terrain-palette.js';
import { buildTiles, bakeChunkCanvas, edgeRects, drawEdges, chunkKey, coordHash, CHUNK_TILES, CHUNK_PX } from './terrain-tiles.js';
import { townTier, dayTint, MARKER } from './env-theme.js';
import { researchStops } from '/shared/researchStops.js';
import { buildRelics, RELIC } from '/shared/story.js';
import { climateAt as climateForTile, climateTintRgb, climateAmbientFx, seasonPhase } from '/shared/climates.js';
import { rng } from './art/geom.js';
import { featureDrawWorld, featureDrawHud } from './features/registry.js';
import {
  makeCenter,
  makeGym,
  makeLeague,
  makeVillage,
  drawBuilding,
  townArtFor,
  drawTownLabel,
  drawTownGlow,
  townCullPad,
  drawOrb as drawOrbArt,
  gymTypeOf,
  markerFor,
  drawMiniMarker,
} from './art/props.js';
import { SPR_PAD, flashGate, modulationFor, glintAlpha, statusRingFor, shadowFor, snapAnchor, spriteScale, bucketFor, zFor, darkGroundFor, depthOrder } from './sprite-style.js';
import { createPrep, drawGroundShadow, drawStatusRing, drawOwnRing, drawGlint, drawProtectRing, drawShieldStar, drawStatusBadge, drawHpBar, depthItems, fallbackMon, tailSprite } from './art/mons.js';
import { FX_CAPS, FX_FLASH, FX_TOKENS, FX_CLASS, fxColors, typeCode, lifeFor, particleBudget, safeRect } from './fx-theme.js';
import { drawZoneRing, drawProj as drawProjArt, drawFxList, drawLabels, drawParticles, ring as fxRing, labelPlate } from './art/fx.js';
import { drawEgg } from './art/eggs.js';

const FONT = THEME.type.font;
const TWO_PI = Math.PI * 2;
const ITEMS = [
  'oran-berry',
  'sitrus-berry',
  'lum-berry',
  'rare-candy',
  'fire-stone',
  'water-stone',
  'thunder-stone',
  'leaf-stone',
  'moon-stone',
  'sun-stone',
  'shiny-stone',
  'dusk-stone',
  'dawn-stone',
  'ice-stone',
  'mega',
  'dmax',
  'poke-ball',
  'choice-band',
  'choice-specs',
  'choice-scarf',
  'leftovers',
  'life-orb',
  'focus-sash',
  'shell-bell',
  'quick-claw',
  'expert-belt',
  'rocky-helmet',
  'scope-lens',
  'lucky-egg',
  'assault-vest',
  'eviolite',
];
const ATTACKS = new Set(['melee', 'aoe', 'quake', 'self', 'shield', 'weather', 'beam', 'strike', 'zone', 'proj', 'multi']);

// Numeric tile ids -> packed rgb ints, built once from the palette minimap (no per-tile parseInt).
const MINI_RGB = Object.fromEntries(Object.entries(TERRAIN_MINIMAP).map(([name, hex]) => [T[name], parseInt(hex.slice(1), 16)]));

// BR-MAP-S2: chunk-local ambient ground props drawn over wild ground only; colours come from FX_TOKENS.
const PROP_GROUND = new Set([T.GRASS, T.TALL, T.FLOWER, T.SAND, T.SNOW, T.HILL, T.ASH, T.MUD, T.DEADGRASS, T.SWAMP, T.CAVE, T.ICE]);
const PROP_COLORS = Object.freeze({
  pebble: FX_TOKENS.resist,
  tuft: FX_TOKENS.heal,
  bloom: FX_TOKENS.capture,
  mushroom: FX_TOKENS.super,
  shell: FX_TOKENS.paper,
  ember: FX_TOKENS.level,
});
const PROP_DRAW_MAX = 96;
const PROP_CACHE_MAX = 256;

// Biome dark vignettes (cave / haunted) composited as a radial overlay.
const VIGNETTE = { Cave: rgbaCss('#120d1e', 0.72), 'Haunted Grounds': rgbaCss('#1e0e34', 0.6) };
const SKY = {
  rain: rgbaCss('#aac8ff', 0.55),
  sand: rgbaCss('#dcbe78', 0.5),
  snow: rgbaCss('#ffffff', 0.85),
  sandVeil: rgbaCss('#d2aa64', 0.18),
  rainVeil: rgbaCss('#283c6e', 0.12),
  fogRgb: '220,225,235',
  sunRgb: '255,240,170',
};
const PARTICLE_SOFT = [rgbaCss('#ffffff', 0.7), rgbaCss('#c8b48c', 0.7)];
const NOTICE = { npc: FX_TOKENS.level, streak5: FX_TOKENS.buff, boss: FX_TOKENS.magic, me: FX_TOKENS.paper, wild: '#c8f0c8', bot: '#f8d8a0', foe: '#f8a0a0' };
const PRIORITY_FX = new Set(FX_CLASS.priority);
const FORM_BURST = [fxColors('psychic').fill, FX_TOKENS.level, fxColors('water').fill, fxColors('grass').fill];
// BR-HOT: kind 'heal' has no FX_LIFE/textStyle entry in fx-theme.js (not owned here), so the renderer supplies its own lifetime and label.
const HEAL_FX_LIFE = 0.9;
const HEAL_LABELS_MAX = 8;
// BR-SIGNATURE: kind 'sig' is a renderer-only marker (not in fx-theme.js), so it gets its own lifetime, plate cap and coalesce radius.
const SIG_FX_LIFE = 1;
const SIG_LABELS_MAX = 6;
const SIG_MARK_RADIUS = 120;
// BR-ENVCOMBAT: environmental zone overlays keyed by snapshot `env`; colours come only from fxColors()/FX_TOKENS and reduced=true keeps every animated term static.
const ENV_ZONE_STYLE = Object.freeze({
  ice: Object.freeze({ tint: fxColors('ice').fill, core: fxColors('ice').core, outerDash: Object.freeze([10, 6]), innerDash: Object.freeze([5, 7]), marks: 7 }),
  fire: Object.freeze({ tint: fxColors('fire').fill, core: fxColors('fire').core, outerDash: Object.freeze([9, 6]), innerDash: null, marks: 9 }),
  water: Object.freeze({ tint: fxColors('water').fill, core: fxColors('water').core, outerDash: Object.freeze([12, 6]), innerDash: Object.freeze([4, 8]), marks: 4 }),
  grass: Object.freeze({ tint: fxColors('grass').fill, core: fxColors('grass').core, outerDash: Object.freeze([6, 7]), innerDash: null, marks: 6 }),
});
// BR-EXPLORE: hidden sites keyed by snapshot `sites[].t`; labels and fills come only from typeColor()/FX_TOKENS, and the marker stays static while opts.motion (reduced motion) is set.
const SITE_DEFAULT_R = 48;
const SITE_MIN_R = 24;
const SITE_MAX_R = 160;
const SITE_CULL_PAD = 160;
const SITE_DRAW_MAX = 48;
const SITE_LABELS_MAX = 8;
const SITE_FADE_ALPHA = 0.5;
const SITE_PLATE_ALPHA = 0.8;
const SITE_RING_DASH = Object.freeze([12, 7]);
const SITE_STYLE = Object.freeze({
  cave: Object.freeze({ label: 'CAVE', fill: typeColor('rock'), glyph: 'arch' }),
  ruin: Object.freeze({ label: 'RUIN', fill: typeColor('psychic'), glyph: 'pillar' }),
  underwater: Object.freeze({ label: 'GROTTO', fill: typeColor('water'), glyph: 'wave' }),
  island: Object.freeze({ label: 'ISLAND', fill: typeColor('grass'), glyph: 'palm' }),
});
// BR-STORY-S2: regional relic markers (ground, minimap and world map) use tokens only; gold diamond hidden, heal check found.
const RELIC_DRAW_MAX = 25;

export class Renderer {
  constructor(canvas, mini, data) {
    this.c = canvas;
    this.g = setupCanvas(canvas, { width: canvas.width, height: canvas.height });
    this.mini = mini;
    this.d = data;
    const mk = (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    };
    this.mk = mk;
    this.tiles = buildTiles();
    this.center = makeCenter(mk);
    this.village = makeVillage(this.tiles[T.PAVE]?.frames?.[0], mk);
    this.leagueArt = makeLeague(mk);
    this.gyms = new Map();
    this.relics = null; // BR-STORY-S2: client-built relic positions for map/minimap/ground markers
    this.mons = createPrep({ mk });
    this.spriteStyle = 'full';
    this.imgs = new Map();
    this.boxes = new Map();
    this.tailBoxes = new Map();
    this.tails = new Map();
    this.shakes = new Map();
    this.towns = [];
    this.fx = [];
    this.parts = [];
    this.ent = new Map();
    this.interp = new Interp();
    this.anim = new Map();
    this.hurt = new Map();
    this.trails = new Map();
    this.cam = { x: 0, y: 0, z: 1 };
    this.shake = 0;
    this.opts = { particles: 'high', shake: true, names: true, motion: prefersReducedMotion(typeof matchMedia === 'function' ? matchMedia : null) };
    this.M = motionPolicy(this.opts);
    this.terrainChunks = new Map();
    this.chunkPropsCache = new Map();
    this.useChunkCache = true;
    this.firstChunkFrame = true;
    this.stats = { tiles: 0, tileBlits: 0, chunkBlits: 0, chunkBuilds: 0, lastChunkBuildMs: 0, props: 0 };
    this._tw = new Map();
    this._now = 0;
    this._emitFrame = 0;
    this.night = document.createElement('canvas');
    const dr = rng(0x5eed);
    this.drops = Array.from({ length: 160 }, () => ({ x: dr(), y: dr(), s: 0.6 + dr() * 0.8 }));
    // BR-CLIMATE-S3: deterministic climate ambient particles, separate from sky weather drops.
    this.cdrops = Array.from({ length: 96 }, () => ({ x: dr(), y: dr(), s: 0.6 + dr() * 0.8, w: dr() }));
    this.last = performance.now() / 1000;
    this.items = Object.fromEntries(ITEMS.map(k => [k, this.img(`/items/${k}.png`)]));
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  gymArt(type) {
    const key = type || 'normal';
    if (!this.gyms.has(key)) {
      if (this.gyms.size >= 18) this.gyms.delete(this.gyms.keys().next().value);
      this.gyms.set(key, makeGym(typeColor(key), FX_TOKENS.paper, this.mk));
    }
    return this.gyms.get(key);
  }

  prepStats() {
    return this.mons.stats();
  }

  variant(img, kind = 'ink', opts = {}) {
    return this.mons.variant(img, kind, opts);
  }

  // Whole-world overview for the world map; the corner minimap is redrawn locally from real chunks.
  setMap(world) {
    this.world = world;
    this.stops = null;
    this.relics = null;
    this.towns = world.towns;
    this.miniAt = -1e9;
    this.terrainChunks.clear();
    this.firstChunkFrame = true;
    this.stats.tiles = 0;
    this.stats.tileBlits = 0;
    this.stats.chunkBlits = 0;
    this.stats.chunkBuilds = 0;
    this.stats.lastChunkBuildMs = 0;
    this.stats.props = 0;
    const ov = world.overview(),
      c = document.createElement('canvas'),
      g = c.getContext('2d');
    c.width = c.height = ov.n;
    const img = g.createImageData(ov.n, ov.n);
    ov.tiles.forEach((t, i) => {
      const n = MINI_RGB[t] ?? MINI_RGB[T.GRASS];
      img.data.set([n >> 16, (n >> 8) & 255, n & 255, 255], i * 4);
    });
    g.putImageData(img, 0, 0);
    this.miniBg = c;
    this.localMini = document.createElement('canvas');
  }

  // BR-STORY-S2: deterministic relic positions rebuilt client-side from the world seed (snapshots never carry coordinates).
  storyRelics() {
    if (this.relics) return this.relics;
    let list = [];
    try {
      if (this.world && typeof this.world.tile === 'function') list = buildRelics(this.world.seed ?? 0, this.world);
    } catch {
      list = [];
    }
    this.relics = Array.isArray(list) ? list : [];
    return this.relics;
  }

  // Local minimap: 360×360 tiles around the camera, sampled every 3 tiles, each tinted by its tile climate.
  refreshLocalMini(time = 0) {
    const W = 120,
      STEP = 3,
      c = this.localMini,
      g = c.getContext('2d');
    if (c.width !== W) c.width = c.height = W;
    const img = g.createImageData(W, W),
      cx = ((this.cam.x / TILE) | 0) - (W * STEP) / 2,
      cy = ((this.cam.y / TILE) | 0) - (W * STEP) / 2,
      w = this.world,
      seed = w?.seed,
      useClimate = Number.isFinite(seed) && typeof w.biome === 'function',
      season = seasonPhase(Number.isFinite(time) ? time : 0);
    for (let y = 0; y < W; y++)
      for (let x = 0; x < W; x++) {
        const tx = cx + x * STEP,
          ty = cy + y * STEP;
        let n = MINI_RGB[w.tile(tx, ty)] ?? MINI_RGB[T.GRASS];
        if (useClimate) n = climateTintRgb(n, climateForTile(seed, tx, ty, w.biome(tx, ty), season).id);
        img.data.set([n >> 16, (n >> 8) & 255, n & 255, 255], (y * W + x) * 4);
      }
    g.putImageData(img, 0, 0);
    this.localOrigin = [cx * TILE, cy * TILE, W * STEP * TILE];
  }

  resize() {
    this.dpr = devicePixelRatio || 1;
    this.W = innerWidth;
    this.H = innerHeight;
    setupCanvas(this.c, { width: this.W, height: this.H, dpr: this.dpr });
  }

  img(src) {
    let i = this.imgs.get(src);
    if (!i) {
      i = new Image();
      i.src = src;
      this.imgs.set(src, i);
    }
    return i;
  }

  // Sprite sheets from different generations pad differently; crop to the opaque box so sizes compare fairly.
  box(img) {
    let b = this.boxes.get(img);
    if (b) return b;
    const w = img.naturalWidth,
      h = img.naturalHeight,
      c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, w, h).data;
    let x0 = w,
      y0 = h,
      x1 = 0,
      y1 = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (px[(y * w + x) * 4 + 3] > 20) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      }
    b = x1 >= x0 ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : { x: 0, y: 0, w, h };
    this.boxes.set(img, b);
    return b;
  }

  sprite(form, shiny, back) {
    const p = this.d.pokemon[form];
    if (!p) return null;
    const id = p.img ? p.id : (p.imgOf ?? this.d.pokemon[this.d.species[p.sp].base].id);
    if (back && p.bk) return this.img(shiny && p.bks ? `/sprites/back/shiny/${p.id}.png` : `/sprites/back/${p.id}.png`);
    return this.img(shiny ? `/sprites/shiny/${id}.png` : `/sprites/${id}.png`);
  }

  label(p) {
    const n = this.d.species[p.sp]?.n || p.sp;
    // BR-ACHIEVEMENTS-S2: a human player's equipped title (snapshot ti) prefixes the name tag, visible to LAN peers.
    return p.b ? `★ ${n}` : p.w ? n : p.ti ? `${p.ti} ${p.n}` : `${p.n}`;
  }

  screenToWorld(sx, sy) {
    return [this.cam.x + (sx - this.W / 2) / this.cam.z, this.cam.y + (sy - this.H / 2) / this.cam.z];
  }

  // Cached text width for screen-space FX labels (key = px + text), bounded to 512 entries.
  measureLabel(text, px) {
    const key = `${px}:${text}`;
    const hit = this._tw.get(key);
    if (hit !== undefined) return hit;
    const g = this.g;
    g.font = `${px}px ${FONT}`;
    const m = typeof g.measureText === 'function' ? g.measureText(text) : null;
    const w = m && Number.isFinite(m.width) ? m.width : 0;
    if (this._tw.size > 512) this._tw.clear();
    this._tw.set(key, w);
    return w;
  }

  rgb(hex = FX_TOKENS.white) {
    const n = parseInt(hex.slice(1), 16);
    return `${n >> 16},${(n >> 8) & 255},${n & 255}`;
  }

  emit(x, y, n, col, o = {}) {
    const t = Number.isFinite(this._now) && this._now > 0 ? this._now : performance.now() / 1000;
    const budget = particleBudget(n, this.opts, o.cls === 'decor' ? 'decor' : 'hit');
    const left = Math.max(0, FX_CAPS.emitPerFrame - this._emitFrame);
    const count = Math.min(budget, left);
    if (!(count > 0)) return;
    this._emitFrame += count;
    const cap = this.M?.partsCap ?? FX_CAPS.partsHigh;
    for (let i = 0; i < count; i++) {
      const a = o.dir !== undefined ? o.dir + (Math.random() - 0.5) * (o.spread ?? 1) : Math.random() * TWO_PI,
        s = (o.spd ?? 120) * (0.4 + Math.random() * 0.8);
      this.parts.push({
        x: x + (Math.random() - 0.5) * (o.jit ?? 0),
        y: y + (Math.random() - 0.5) * (o.jit ?? 0),
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - (o.up ?? 0),
        t0: t,
        life: (o.life ?? 0.5) * (0.6 + Math.random() * 0.6),
        col: Array.isArray(col) ? col[(Math.random() * col.length) | 0] : col,
        size: o.size ?? 4,
        g: o.grav ?? 0,
        sh: o.shape,
      });
    }
    if (this.parts.length > cap) this.parts.splice(0, this.parts.length - cap);
  }

  addFx(f, players, meId) {
    if (!f || typeof f !== 'object') return;
    const now = performance.now() / 1000;
    const M = motionPolicy(this.opts);
    // Work on a shallow copy so the snapshot-owned effect record is never mutated.
    const ev = { ...f };
    const p = ev.id !== undefined && players ? players.get(ev.id) : undefined;
    const mp = players ? players.get(meId) : undefined;
    const c = fxColors(ev.t);
    const col = c.fill,
      lt = c.core;
    if (ev.x === undefined && p) {
      ev.x = p.x;
      ev.y = p.y - p.r;
    }
    const nearMe = mp && ev.x !== undefined && Math.hypot(ev.x - mp.x, ev.y - mp.y) < 700;
    if (p && ATTACKS.has(ev.k)) this.anim.set(ev.id, { t0: now, a: ev.a ?? p.fa, k: ev.k });
    const emit = (x, y, n, cols, o = {}) => this.emit(x, y, n, cols, o);
    if (ev.k === 'dmg') {
      if (ev.v > 0) {
        this.hurt.set(ev.id, now);
        emit(ev.x, ev.y + 10, ev.e > 1 || ev.c ? 14 : 7, [FX_TOKENS.white, FX_TOKENS.level, FX_TOKENS.buff], { spd: 220, life: 0.35, size: 3 });
        if (ev.id === meId && shakeAllowed(this.opts)) {
          const amt = Math.min(12, 3 + (ev.v / (mp?.mh || 50)) * 30);
          this.shake = Math.max(this.shake, amt);
        }
      }
    } else if (ev.k === 'quake' || ev.k === 'boom') {
      if (nearMe && shakeAllowed(this.opts)) this.shake = Math.max(this.shake, ev.k === 'quake' ? 10 : 7);
      emit(ev.x, ev.y, 22, [col, lt, FX_TOKENS.crack], { spd: 260, life: 0.6, size: 5, grav: 300 });
    } else if (ev.k === 'beam') {
      const ex = ev.x + Math.cos(ev.a) * ev.l,
        ey = ev.y + Math.sin(ev.a) * ev.l;
      emit(ex, ey, 12, [col, lt], { spd: 200, life: 0.4 });
    } else if (ev.k === 'aoe') emit(ev.x, ev.y, 24, [col, lt], { spd: ev.r * 2.2, life: 0.45, size: 5 });
    else if (ev.k === 'self') emit(ev.x, ev.y + 10, 18, [col, lt], { spd: 40, up: 140, life: 0.8, jit: 50, size: 4, shape: this.d.moves[ev.mv]?.hl > 0 ? 'plus' : null });
    else if (ev.k === 'roll' && p) emit(p.x, p.y + p.r * 0.7, 10, PARTICLE_SOFT, { dir: ev.a + Math.PI, spread: 1.2, spd: 120, life: 0.4, size: p.r * 0.2, cls: 'decor' });
    else if (ev.k === 'rustle') emit(ev.x, ev.y, 4, ['#58b848', '#88d860', FX_TOKENS.ink], { spd: 70, up: 50, life: 0.45, size: 3, cls: 'decor' });
    else if (ev.k === 'splash') emit(ev.x, ev.y, 4, ['#a8d0f8', FX_TOKENS.white], { spd: 70, up: 60, life: 0.4, size: 3, grav: 200, cls: 'decor' });
    else if (ev.k === 'shake') {
      this.shakes.set(ev.ty * MAP + ev.tx, now);
      emit(ev.x, ev.y - 10, 6, ['#409040', '#70c060'], { spd: 50, up: 30, life: 0.6, size: 3, grav: 120, cls: 'decor' });
    } else if (ev.k === 'catch' || ev.k === 'raid')
      emit(ev.x ?? p?.x, (ev.y ?? p?.y) - 10, 24, [FX_TOKENS.capture, FX_TOKENS.white, FX_TOKENS.captureRed], { spd: 180, up: 60, life: 1, size: 4, shape: 'star' });
    else if (ev.k === 'free') emit(ev.x, ev.y, 12, [FX_TOKENS.white, FX_TOKENS.ballRed], { spd: 200, life: 0.4, size: 4 });
    else if (ev.k === 'pop') emit(ev.x, ev.y, 10, [col, lt], { spd: 160, life: 0.3 });
    else if (ev.k === 'ko') emit(ev.x, ev.y, ev.b ? 24 : 20, [FX_TOKENS.white, FX_TOKENS.resist, FX_TOKENS.paper], { spd: 120, up: 40, life: 0.9, size: 7 });
    else if (ev.k === 'evo' || ev.k === 'form' || ev.k === 'lvl')
      emit(ev.x, ev.y + 20, ev.k === 'lvl' ? 14 : 24, ev.k === 'form' ? FORM_BURST : [FX_TOKENS.white, FX_TOKENS.orbExp], { spd: 160, up: 60, life: 1, size: 4, shape: 'star' });
    else if (ev.k === 'pick') emit(ev.x, ev.y, 6, [FX_TOKENS.level, FX_TOKENS.white], { spd: 90, up: 40, life: 0.4, size: 3, cls: 'decor' });
    else if (ev.k === 'assist') {
      const ax = Number.isFinite(ev.x) ? ev.x : Number.isFinite(p?.x) ? p.x : NaN;
      const ay = Number.isFinite(ev.y) ? ev.y : Number.isFinite(p?.y) ? p.y - (Number.isFinite(p?.r) ? p.r : 0) : NaN;
      if (Number.isFinite(ax) && Number.isFinite(ay)) {
        const tp = fxColors(ev.ty);
        emit(ax, ay, 12, [tp.fill, tp.core, FX_TOKENS.level], { spd: 150, up: 60, life: 0.5, size: 3 });
      }
    } else if (ev.k === 'heal') {
      const hx = Number.isFinite(ev.x) ? ev.x : Number.isFinite(p?.x) ? p.x : NaN;
      const hy = Number.isFinite(ev.y) ? ev.y : Number.isFinite(p?.y) ? p.y - (Number.isFinite(p?.r) ? p.r : 0) : NaN;
      if (Number.isFinite(hx) && Number.isFinite(hy))
        emit(hx, hy + 8, 12, [FX_TOKENS.healCore, FX_TOKENS.heal, FX_TOKENS.white], { dir: -Math.PI / 2, spread: 2.2, spd: 80, up: 30, life: 0.7, size: 3, jit: 18, shape: 'plus' });
    } else if (ev.k === 'play') {
      // BR-BASES-S2: camp play burst around the active partner and bench.
      const px = Number.isFinite(ev.x) ? ev.x : Number.isFinite(p?.x) ? p.x : NaN;
      const py = Number.isFinite(ev.y) ? ev.y : Number.isFinite(p?.y) ? p.y - 12 : NaN;
      if (Number.isFinite(px) && Number.isFinite(py))
        emit(px, py, 14, [FX_TOKENS.level, FX_TOKENS.buff, FX_TOKENS.paper], { dir: -Math.PI / 2, spread: 2.4, spd: 110, up: 80, life: 0.7, size: 3, jit: 20, shape: 'star' });
    }
    const life = lifeFor(ev) || (ev.k === 'heal' ? HEAL_FX_LIFE : 0);
    if (life > 0 && ev.x !== undefined) this.pushFx({ ...ev, t0: now, life });
    if (ev.sg) {
      const ax = Number.isFinite(ev.x) ? ev.x : Number.isFinite(p?.x) ? p.x : NaN;
      const ay = Number.isFinite(ev.y) ? ev.y : Number.isFinite(p?.y) ? p.y - (Number.isFinite(p?.r) ? p.r : 0) : NaN;
      if (Number.isFinite(ax) && Number.isFinite(ay)) {
        // BR-SIGNATURE: gold star burst at the cast point plus a dedicated marker plate; emit() applies the particle budget and reduced-motion tier.
        emit(ax, ay, 14, [FX_TOKENS.level, FX_TOKENS.white, FX_TOKENS.capture], { spd: 170, up: 70, life: 0.75, size: 4, shape: 'star', jit: 18 });
        // Far-off casts only burst in world space; the screen-space plate is kept for casts near the camera (same 700 px radius as the other addFx checks), so off-screen plates neither clamp to the HUD edge nor eat the 6-plate cap.
        if (nearMe) this.pushSigMarker(ax, ay, now);
      }
    }
    void M;
  }

  // BR-SIGNATURE: refresh a fresh marker within SIG_MARK_RADIUS so recasts share one fx slot; otherwise push a new evictable marker.
  pushSigMarker(x, y, now) {
    const fx = this.fx;
    for (let i = fx.length - 1; i >= 0; i--) {
      const m = fx[i];
      if (!m || m.k !== 'sig') continue;
      if (!Number.isFinite(m.x) || !Number.isFinite(m.y) || !Number.isFinite(m.t0) || !Number.isFinite(m.life)) continue;
      if (!(now - m.t0 < m.life) || Math.hypot(m.x - x, m.y - y) > SIG_MARK_RADIUS) continue;
      m.x = Math.round(x);
      m.y = Math.round(y);
      m.t0 = now;
      m.life = SIG_FX_LIFE;
      return m;
    }
    return this.pushFx({ k: 'sig', x: Math.round(x), y: Math.round(y), t0: now, life: SIG_FX_LIFE });
  }

  // Bounded in-place insert: shape cap 48, evicting the oldest non-priority effect first; renderer-only sig markers go before real shapes.
  pushFx(item) {
    this.fx.push(item);
    while (this.fx.length > FX_CAPS.shapes) {
      let idx = -1,
        sig = -1;
      for (let i = 0; i < this.fx.length; i++) {
        const k = this.fx[i]?.k;
        if (PRIORITY_FX.has(k)) continue;
        if (idx < 0) idx = i;
        if (k === 'sig') {
          sig = i;
          break;
        }
      }
      this.fx.splice(sig >= 0 ? sig : idx >= 0 ? idx : 0, 1);
    }
    return item;
  }

  draw(snap, me, orbs, touch, input, at) {
    const { g, W, H, dpr } = this;
    const now = Number.isFinite(at) ? at : performance.now() / 1000;
    const dt = Math.max(0, Math.min(0.1, now - this.last));
    this.last = now;
    this._now = now;
    this._emitFrame = 0;
    const M = (this.M = motionPolicy(this.opts));
    this.mons.beginFrame();
    snap = this.interp.frame(snap, now, me?.id) || { p: [] };
    // The local player is drawn where net.js predicted it at now, not on the delayed snapshot timeline.
    if (Number.isFinite(me?.px)) {
      const i = snap.p.findIndex(p => p.id === me.id);
      if (i >= 0) snap = { ...snap, p: snap.p.map((p, j) => (j === i ? { ...p, x: me.px, y: me.py } : p)) };
    }
    let mp = snap.p.find(p => p.id === me?.id);
    if (mp?.d && me?.spec) mp = snap.p.find(p => p.id === me.spec) || mp;
    // A spectator has no entity of its own: main.js sets follow to the leader each frame.
    if (!mp) mp = this.follow;
    if (mp) {
      const zt = zFor(mp.r, W, H);
      if (!this.camInit) {
        this.cam.x = mp.x;
        this.cam.y = mp.y;
        this.cam.z = zt;
        this.camInit = true;
      }
      this.cam.x += (mp.x - this.cam.x) * 0.25;
      this.cam.y += (mp.y - this.cam.y) * 0.25;
      this.cam.z += (zt - this.cam.z) * 0.05;
    }
    if (!mp) this.follow = null;
    this.shake = shakeAllowed(this.opts) ? this.shake * Math.max(0, 1 - dt * 8) : 0;
    const sx = this.shake > 0.01 ? (Math.random() - 0.5) * this.shake : 0,
      sy = this.shake > 0.01 ? (Math.random() - 0.5) * this.shake : 0;
    if (this.shake > 0.01 && typeof window !== 'undefined' && window.__pokeio && this.shake > (window.__pokeio.shakePeak || 0)) window.__pokeio.shakePeak = this.shake;
    const { x: cx, y: cy, z } = this.cam;
    const camSet = () => {
      g.setTransform(dpr * z, 0, 0, dpr * z, Math.round(dpr * (W / 2 - cx * z + sx)), Math.round(dpr * (H / 2 - cy * z + sy)));
    };
    const screen = (wx, wy) => [(wx - cx) * z + W / 2 + sx, (wy - cy) * z + H / 2 + sy];
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    g.fillStyle = THEME.terrain.void;
    g.fillRect(0, 0, W, H);
    camSet();

    // 1. Terrain: cached 16x16-tile chunks with inline fallback, edge rims, and tree-shake overlays.
    const x0 = Math.max(0, Math.floor((cx - W / 2 / z) / TILE)),
      x1 = Math.min(MAP - 1, Math.ceil((cx + W / 2 / z) / TILE)),
      y0 = Math.max(0, Math.floor((cy - H / 2 / z) / TILE)),
      y1 = Math.min(MAP - 1, Math.ceil((cy + H / 2 / z) / TILE));
    this.stats.tiles = 0;
    this.stats.tileBlits = 0;
    this.stats.chunkBlits = 0;
    this.stats.chunkBuilds = 0;
    this.stats.lastChunkBuildMs = 0;
    this.stats.props = 0;
    if (this.world) {
      const cols = Math.max(0, x1 - x0 + 1),
        rows = Math.max(0, y1 - y0 + 1);
      this.stats.tiles = cols * rows;
      if (this.useChunkCache) this.drawTerrainChunks(g, x0, x1, y0, y1, cx, cy);
      else this.drawTerrainInline(g, x0, x1, y0, y1);
      this.drawChunkProps(g, x0, x1, y0, y1);
      this.drawTreeShakes(g, x0, x1, y0, y1, now);
      this.firstChunkFrame = false;
    }

    const vis = (x, y, pad = 60) => Math.abs(x - cx) < W / 2 / z + pad && Math.abs(y - cy) < H / 2 / z + pad;

    // 2. Buildings, town labels/plates and static glow (before entities; labels never over mons).
    const townPad = townCullPad(z);
    const arts = { league: this.leagueArt, gym: type => this.gymArt(type), village: this.village, center: this.center };
    for (const t of this.towns) {
      if (!vis(t.x, t.y, townPad)) continue;
      const art = townArtFor(t, arts);
      drawBuilding(g, art, t.tx, t.ty);
      drawTownLabel(g, t, z);
      drawTownGlow(g, t, now);
    }

    // 3. Hazard zone floor decals; their type-code plates are queued for the screen-space label pass.
    const labels = [];
    let zoneDrawn = 0;
    for (const zn of snap.z || []) {
      if (!zn || typeof zn !== 'object' || !Number.isFinite(zn.x) || !Number.isFinite(zn.y) || !Number.isFinite(zn.r) || zn.r < 0) continue;
      if (zoneDrawn >= FX_CAPS.drawnZones) break;
      if (!vis(zn.x, zn.y, 120 + (zn.r || 0))) continue;
      const desc = drawZoneRing(g, zn, now, z, !!M.motion);
      // BR-ENVCOMBAT: helpers treat reduced=true as static; opts.motion (settings + prefers-reduced-motion) lets env animate only in full motion.
      if (zn.env) drawEnvZoneFx(g, zn, now, z, !!this.opts?.motion);
      labels.push({ kind: 'code', k: 'code', code: desc.code, fill: desc.fill, x: desc.x, y: desc.y, tier: FX_CAPS.detailedZones > 0 ? 8 : 8, alpha: 0.85 });
      zoneDrawn++;
    }

    // 3b. BR-EXPLORE: hidden site markers (cave / ruin / underwater / island) on the ground under entities.
    const siteList = Array.isArray(snap.sites) && snap.sites.length ? snap.sites : null;
    const siteSeen = siteList ? siteDiscovered(me, snap) : null;
    let siteDrawn = 0;
    if (siteList) {
      for (let i = 0; i < siteList.length && siteDrawn < SITE_DRAW_MAX; i++) {
        const s = siteList[i];
        if (!s || typeof s !== 'object' || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
        const st = typeof s.t === 'string' && Object.hasOwn(SITE_STYLE, s.t) ? SITE_STYLE[s.t] : null;
        if (!st) continue;
        const r = siteRadius(s);
        if (!vis(s.x, s.y, SITE_CULL_PAD + r)) continue;
        // motionPolicy() carries no `motion` flag; opts.motion is true under reduced motion (same flag drawEnvZoneFx reads), so animate only when it is false.
        drawSiteMarker(g, s.x, s.y, r, st, { z, now, animate: !this.opts?.motion, seen: siteIsDiscovered(siteSeen, s.id), seed: siteSeed(s.id, i) });
        siteDrawn++;
      }
    }

    // 3b2. BR-STORY-S2: regional relic markers on the ground (gold diamond; dim check badge once discovered).
    const relicList = this.storyRelics();
    const relicSeen = relicList.length ? relicDiscovered(me, snap) : null;
    let relicDrawn = 0;
    for (let i = 0; i < relicList.length && relicDrawn < RELIC_DRAW_MAX; i++) {
      const r = relicList[i];
      if (!r || !Number.isFinite(r.x) || !Number.isFinite(r.y)) continue;
      if (!vis(r.x, r.y, 100)) continue;
      const rr = Number.isFinite(r.radius) && r.radius > 0 ? r.radius : RELIC.radius;
      drawRelicMarker(g, r.x, r.y, rr, { z, now, animate: !this.opts?.motion, seen: relicIsDiscovered(relicSeen, r.id) });
      relicDrawn++;
    }

    // 3c. BR-ACTIVITIES: local Town Circuit gates drawn under entities; colours come only from FX_TOKENS.
    // BR-ACTIVITIES-S2: local race/circuit gates and fishing bobber drawn under entities; colours come only from FX_TOKENS.
    if (me?.race && Array.isArray(me.race.gates)) {
      for (let i = 0; i < me.race.gates.length; i++) {
        const gt = me.race.gates[i];
        if (!gt || !Number.isFinite(gt.x) || !Number.isFinite(gt.y) || !vis(gt.x, gt.y, 100)) continue;
        drawRaceGate(g, gt.x, gt.y, i === me.race.cp, i < me.race.cp, now, z, !!me.race.circuit);
      }
    }
    if (me?.fish && Number.isFinite(me.fish.bx) && Number.isFinite(me.fish.by) && vis(me.fish.bx, me.fish.by, 80)) drawFishBobber(g, me.fish.bx, me.fish.by, !!me.fish.bite, now, z);

    // 3d. BR-BASES: player camps (radius ring, tent, decoration glyphs and crafted art) drawn under entities; FX_TOKENS only.
    for (const p of snap.p || []) {
      const b = p.camp;
      if (!b || !Number.isFinite(b.x) || !Number.isFinite(b.y) || !vis(b.x, b.y, 320)) continue;
      drawBaseMarker(g, b, now, z, p.campC);
    }

    // 3e. BR-COOP: active expedition ring drawn under entities; colors come only from FX_TOKENS.
    if (snap.ex && Number.isFinite(snap.ex.x) && Number.isFinite(snap.ex.y) && vis(snap.ex.x, snap.ex.y, (snap.ex.r || 240) + 60)) {
      drawExpeditionMarker(g, snap.ex, now, z);
    }

    // 3f. BR-BASES-S2: active camp defense ring drawn under entities; colors come only from FX_TOKENS.
    if (snap.def && Number.isFinite(snap.def.x) && Number.isFinite(snap.def.y) && vis(snap.def.x, snap.def.y, (snap.def.r || 190) + 60)) {
      drawDefenseMarker(g, snap.def, now, z);
    }

    // 4. Battle-royale ring floor decal (moved before orbs/entities).
    if (snap.br) this.drawZone2(snap.br, cx, cy, z, now, M);
    // 4b. BR-CATCH duels: dashed arena ring around each live pair, under orbs/entities.
    this.drawDuels(snap, cx, cy, z, now, M, vis);

    // 5. Static pickups.
    let orbDrawn = 0;
    if (orbs && typeof orbs.values === 'function') {
      for (const o of orbs.values()) {
        if (orbDrawn >= FX_CAPS.drawnOrbs) break;
        if (!vis(o.x, o.y)) continue;
        drawOrbArt(g, o, this.items[o.k], now, { motion: !!M.motion });
        orbDrawn++;
      }
    }

    // 6 + 7. Entity prep, feet-keyed ground pre-pass, then sorted tails and bodies.
    const list = (snap.p || []).filter(p => !p.d && vis(p.x, p.y, 400));
    const frames = new Map();
    for (const p of list) {
      if (p.pf && p.pf.length) {
        let tail = this.tails.get(p.id);
        if (!tail) {
          tail = [];
          this.tails.set(p.id, tail);
        }
        const last = tail[tail.length - 1];
        if (!last || Math.hypot(last[0] - p.x, last[1] - p.y) > 14) {
          tail.push([p.x, p.y]);
          if (tail.length > 40) tail.shift();
        }
      }
      frames.set(p.id, this.entFrame(p, now, dt, M, me));
    }
    const tailR = (p, i) => {
      const form = p.pf?.[i]?.[0];
      const pk = this.d.pokemon[form];
      return pk ? bodySize(pk.h) * 0.8 : p.r * 0.8;
    };
    const feet = depthItems(list, { tails: this.tails, tailR });
    const meId = me?.id;
    for (const it of feet) {
      if (it.kind === 0) {
        const p = it.p;
        const st = frames.get(p.id);
        if (!st) continue;
        this.drawAura(g, p, now, M);
        drawGroundShadow(g, p.x, p.y, p.r, { step: st.step, kind: p.b ? 'boss' : p.rl ? 'roll' : 'mon' });
        if (p.s) drawStatusRing(g, p, z, p.s);
        if (p.id === meId) drawOwnRing(g, p, z);
      } else if (it.kind === -1) {
        const p = it.p;
        const st = frames.get(p.id);
        const fainted = !!p.pf?.[it.i]?.[2];
        drawGroundShadow(g, it.x, it.y, it.r, { step: st ? st.step : 0, kind: fainted ? 'faint' : 'tail' });
      }
    }
    for (const it of feet) {
      if (it.kind === -1) this.drawTailItem(it, now, M, z, me);
      else if (it.kind === 0) {
        const p = it.p;
        this.drawPoke(p, p.id === meId, now, dt, frames.get(p.id), M, me);
      }
    }
    // BR-EGGS-S3: procedural tier egg sprites carried beside incubating trainers (halo when a boost is active).
    let eggSprites = 0;
    for (const p of list) {
      if (!p.egt || eggSprites >= 48) continue;
      const er = Math.max(6, Math.min(13, (p.r || 16) * 0.34)),
        bob = this.opts?.motion ? 0 : Math.sin(now * 3 + p.id) * 1.4;
      drawEgg(g, p.egt, p.x + (p.r || 16) * 0.95, p.y - er * 0.25 + bob, er, { boost: !!p.egb, alpha: 0.95 });
      eggSprites++;
    }

    // 8. Projectiles and balls in flight, above mons.
    const seenProj = new Set();
    let projDrawn = 0,
      trailBook = 0;
    for (const b of snap.pr || []) {
      seenProj.add(b.id);
      if (trailBook >= FX_CAPS.detailedProj + 72) continue;
      trailBook++;
      const tr = this.trails.get(b.id) || [];
      tr.push([b.x, b.y]);
      if (tr.length > FX_CAPS.trails + 1) tr.shift();
      this.trails.set(b.id, tr);
      if (!vis(b.x, b.y) || projDrawn >= FX_CAPS.drawnProj) continue;
      drawProjArt(g, b, tr, now, z, { motion: !!M.motion, trailLen: M.trailLen });
      if (b.sup && !b.ball) drawAssistMark(g, b, now, z, !!M.motion);
      projDrawn++;
      if (!b.ball && b.t === 'fire' && M.decorScale > 0 && Math.random() < 0.5) emitSparks(this, b);
    }
    if (this.trails.size > FX_CAPS.mapEntries) {
      for (const id of this.trails.keys()) {
        if (this.trails.size <= FX_CAPS.mapEntries) break;
        if (!seenProj.has(id)) this.trails.delete(id);
      }
    }
    for (const id of [...this.trails.keys()]) if (!seenProj.has(id)) this.trails.delete(id);

    // 9. Screen-space overlays: biome vignette, continuous day/night/dusk tint, weather.
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const dark = VIGNETTE[BIOMES[me?.biome]?.n];
    if (dark) {
      const grd = g.createRadialGradient(W / 2, H / 2, 120, W / 2, H / 2, Math.max(W, H) * 0.6);
      grd.addColorStop(0, rgbaCss('#000000', 0));
      grd.addColorStop(1, dark);
      g.fillStyle = grd;
      g.fillRect(0, 0, W, H);
    }
    this.drawSky(snap, me, mp, now, dt, M);

    // 10. World FX shapes and particles, after overlays.
    camSet();
    let w = 0;
    for (let i = 0; i < this.fx.length; i++) {
      const f = this.fx[i];
      if (now - f.t0 < f.life) this.fx[w++] = f;
    }
    this.fx.length = w;
    drawFxList(g, this.fx, now, z, { motion: !!M.motion, trailLen: M.trailLen, labels, isHeal: null });
    drawParticles(g, this.parts, now, dt, { partsCap: M.partsCap, motion: !!M.motion, particles: this.opts.particles });

    // 10b. Client features in world space (camera transform is active).
    const fstate = { id: me?.id ?? null, snap, f: snap?.f || {}, me, now, W, H, dpr };
    featureDrawWorld(g, { x: cx, y: cy, z, sx, sy }, fstate);

    // 11. Screen-space labels with HUD safe-rect clamp.
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    let coarse = false,
      chatOpen = false;
    try {
      coarse = typeof matchMedia === 'function' && !!matchMedia('(pointer: coarse)').matches;
      chatOpen = typeof document !== 'undefined' && document.activeElement?.id === 'chatIn';
    } catch {}
    const rect = safeRect(W, H, coarse, chatOpen);
    if (labels.length) {
      drawLabels(g, labels, {
        W,
        H,
        motion: !!M.motion,
        coarse,
        chatOpen,
        cam: this.cam,
        shakeX: sx,
        shakeY: sy,
        now,
        rect,
        measure: (text, px) => this.measureLabel(text, px),
        screen,
      });
    }
    // BR-HOT: textStyle has no 'heal' entry, so drawLabels skips heal fx; draw their REGEN plate here instead.
    this.drawHealLabels(g, now, M, screen, rect);
    // BR-SIGNATURE: 'sig' markers are renderer-only, so their gold SIGNATURE plate is drawn here too.
    this.drawSigLabels(g, now, M, screen, rect);
    // BR-EXPLORE: static site name plates (CAVE / RUIN / GROTTO / ISLAND) above their markers.
    this.drawSiteLabels(g, now, M, screen, rect, siteList, siteSeen, vis);

    // 12. Reticle, touch stick, minimap.
    if (input && mp && !mp.d) this.drawAim(input, snap, now, M);
    if (touch?.active) {
      g.globalAlpha = 0.22;
      g.fillStyle = FX_TOKENS.white;
      g.beginPath();
      g.arc(touch.ox, touch.oy, 55, 0, TWO_PI);
      g.fill();
      g.globalAlpha = 0.5;
      g.strokeStyle = FX_TOKENS.white;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(touch.ox, touch.oy, 55, 0, TWO_PI);
      g.stroke();
      g.globalAlpha = 0.75;
      g.fillStyle = FX_TOKENS.white;
      g.beginPath();
      g.arc(touch.ox + touch.dx * 45, touch.oy + touch.dy * 45, 24, 0, TWO_PI);
      g.fill();
      g.globalAlpha = 1;
    }
    this.drawMini(snap, me);
    this.pruneMaps(snap, now);

    // State hygiene: leave the main context in a known flat state.
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g['filter'] = 'none';
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.lineCap = 'butt';
    g.lineJoin = 'miter';
    g.setLineDash([]);
    g.lineDashOffset = 0;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    featureDrawHud(g, fstate);
  }

  // BR-HOT: calm REGEN plate for each live heal fx, capped per frame; zero rise under reduced motion, plate still drawn.
  drawHealLabels(g, now, M, screen, rect) {
    if (!g || !Number.isFinite(now) || typeof screen !== 'function') return 0;
    const fx = this.fx;
    if (!Array.isArray(fx) || !fx.length) return 0;
    const motion = !!M?.motion;
    const style = { kind: 'heal', text: 'REGEN', main: 'REGEN', tags: [], tier: 8, px: 8, fill: FX_TOKENS.heal };
    const measure = (text, px) => this.measureLabel(text, px);
    let drawn = 0;
    for (let i = 0; i < fx.length && drawn < HEAL_LABELS_MAX; i++) {
      const f = fx[i];
      if (!f || f.k !== 'heal') continue;
      if (!Number.isFinite(f.x) || !Number.isFinite(f.y) || !Number.isFinite(f.t0) || !Number.isFinite(f.life) || f.life <= 0) continue;
      const prog = (now - f.t0) / f.life;
      if (!(prog >= 0 && prog < 1)) continue;
      const sp = screen(f.x, f.y);
      if (!sp || !Number.isFinite(sp[0]) || !Number.isFinite(sp[1])) continue;
      const rise = motion ? 0 : 14 * (1 - Math.pow(1 - Math.min(1, prog / 0.45), 3));
      const alpha = prog < 0.6 ? 1 : Math.max(0, 1 - (prog - 0.6) / 0.4);
      const y = Math.round(sp[1]) - 24 - Math.round(rise);
      if (labelPlate(g, Math.round(sp[0]), y, style, { alpha, rect, measure })) drawn++;
    }
    return drawn;
  }

  // BR-SIGNATURE: gold SIGNATURE plate for each live sig marker, capped per frame; zero rise under reduced motion, plate still drawn.
  drawSigLabels(g, now, M, screen, rect) {
    if (!g || !Number.isFinite(now) || typeof screen !== 'function') return 0;
    const fx = this.fx;
    if (!Array.isArray(fx) || !fx.length) return 0;
    const motion = !!M?.motion;
    const style = { kind: 'sig', text: '★ SIGNATURE', main: '★ SIGNATURE', tags: [], tier: 8, px: 8, fill: FX_TOKENS.level };
    const measure = (text, px) => this.measureLabel(text, px);
    let drawn = 0;
    for (let i = 0; i < fx.length && drawn < SIG_LABELS_MAX; i++) {
      const f = fx[i];
      if (!f || f.k !== 'sig') continue;
      if (!Number.isFinite(f.x) || !Number.isFinite(f.y) || !Number.isFinite(f.t0) || !Number.isFinite(f.life) || f.life <= 0) continue;
      const prog = (now - f.t0) / f.life;
      if (!(prog >= 0 && prog < 1)) continue;
      const sp = screen(f.x, f.y);
      if (!sp || !Number.isFinite(sp[0]) || !Number.isFinite(sp[1])) continue;
      const rise = motion ? 0 : 16 * (1 - Math.pow(1 - Math.min(1, prog / 0.45), 3));
      const alpha = prog < 0.6 ? 1 : Math.max(0, 1 - (prog - 0.6) / 0.4);
      const y = Math.round(sp[1]) - 24 - Math.round(rise);
      if (labelPlate(g, Math.round(sp[0]), y, style, { alpha, rect, measure })) drawn++;
    }
    return drawn;
  }

  // BR-EXPLORE: static name plate above each in-view site marker, capped per frame; discovered sites dim the plate and add a check tag.
  drawSiteLabels(g, now, M, screen, rect, sites, discovered, vis) {
    void now;
    void M;
    if (!g || typeof screen !== 'function' || !Array.isArray(sites) || !sites.length) return 0;
    const measure = (text, px) => this.measureLabel(text, px);
    const zz = Number.isFinite(this.cam?.z) && this.cam.z > 0 ? this.cam.z : 1;
    let drawn = 0;
    for (let i = 0; i < sites.length && drawn < SITE_LABELS_MAX; i++) {
      const s = sites[i];
      if (!s || typeof s !== 'object' || !Number.isFinite(s.x) || !Number.isFinite(s.y)) continue;
      const st = typeof s.t === 'string' && Object.hasOwn(SITE_STYLE, s.t) ? SITE_STYLE[s.t] : null;
      if (!st) continue;
      const r = siteRadius(s);
      if (typeof vis === 'function' && !vis(s.x, s.y, SITE_CULL_PAD + r)) continue;
      const sp = screen(s.x, s.y);
      if (!sp || !Number.isFinite(sp[0]) || !Number.isFinite(sp[1])) continue;
      const seen = siteIsDiscovered(discovered, s.id);
      const markerPx = Math.min(96, Math.max(8, Math.round(r * zz)));
      const y = Math.round(sp[1]) - markerPx - 10;
      const style = {
        kind: 'site',
        text: st.label,
        main: st.label,
        tags: seen ? [{ text: '✓', fill: FX_TOKENS.heal }] : [],
        tier: 8,
        px: 8,
        fill: st.fill,
      };
      if (labelPlate(g, Math.round(sp[0]), y, style, { alpha: seen ? SITE_PLATE_ALPHA : 1, rect, measure })) drawn++;
    }
    return drawn;
  }

  // BR-MAP-S2: chunk-local ambient ground props (pure hashes from shared/chunkgen.js) drawn on wild ground under entities.
  drawChunkProps(g, x0, x1, y0, y1) {
    const world = this.world;
    if (!world || typeof world.tile !== 'function') return 0;
    const seed = world.seed ?? 0;
    const cx0 = Math.floor(x0 / PROP_CHUNK),
      cx1 = Math.floor(x1 / PROP_CHUNK),
      cy0 = Math.floor(y0 / PROP_CHUNK),
      cy1 = Math.floor(y1 / PROP_CHUNK);
    let drawn = 0;
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const key = cx * 4096 + cy;
        let list = this.chunkPropsCache.get(key);
        if (!list) {
          list = chunkProps(seed, cx, cy);
          this.chunkPropsCache.set(key, list);
          if (this.chunkPropsCache.size > PROP_CACHE_MAX) this.chunkPropsCache.clear();
        }
        for (const p of list) {
          if (drawn >= PROP_DRAW_MAX) {
            g.globalAlpha = 1;
            return drawn;
          }
          const tx = cx * PROP_CHUNK + p.lx,
            ty = cy * PROP_CHUNK + p.ly;
          if (tx < x0 || tx > x1 || ty < y0 || ty > y1) continue;
          if (!PROP_GROUND.has(world.tile(tx, ty))) continue;
          const ox = tx * TILE + 7 + p.variant * 4,
            oy = ty * TILE + 9 + ((p.variant * 5) & 7);
          g.fillStyle = PROP_COLORS[p.kind] || FX_TOKENS.paper;
          g.globalAlpha = 0.75;
          if (p.kind === 'bloom') {
            g.fillRect(ox, oy, 2, 2);
            g.fillRect(ox + 3, oy + 2, 2, 2);
          } else if (p.kind === 'tuft') {
            g.fillRect(ox, oy, 1, 4);
            g.fillRect(ox + 2, oy - 1, 1, 5);
            g.fillRect(ox + 4, oy, 1, 4);
          } else if (p.kind === 'pebble') {
            g.fillRect(ox, oy, 4, 2);
            g.fillRect(ox + 1, oy - 1, 2, 1);
          } else if (p.kind === 'mushroom') {
            g.fillRect(ox + 1, oy + 1, 2, 3);
            g.fillRect(ox, oy, 4, 2);
          } else if (p.kind === 'shell') {
            g.fillRect(ox, oy, 4, 2);
            g.fillRect(ox + 1, oy - 1, 2, 1);
          } else {
            g.fillRect(ox, oy, 2, 2);
            g.fillRect(ox + 1, oy - 1, 1, 1);
          }
          drawn++;
          this.stats.props = (this.stats.props || 0) + 1;
        }
      }
    }
    g.globalAlpha = 1;
    return drawn;
  }

  drawTerrainChunks(g, x0, x1, y0, y1, cx, cy) {
    const seed = this.world.seed ?? 0;
    const ccx0 = Math.floor(x0 / CHUNK_TILES),
      ccx1 = Math.floor(x1 / CHUNK_TILES),
      ccy0 = Math.floor(y0 / CHUNK_TILES),
      ccy1 = Math.floor(y1 / CHUNK_TILES);
    let bakeLeft = this.firstChunkFrame ? Infinity : 1;
    for (let ccy = ccy0; ccy <= ccy1; ccy++) {
      for (let ccx = ccx0; ccx <= ccx1; ccx++) {
        const key = chunkKey(seed, ccx, ccy);
        let ch = this.terrainChunks.get(key);
        if (!ch && bakeLeft > 0) {
          const t0 = performance.now();
          try {
            ch = bakeChunkCanvas(this.world, ccx, ccy, this.tiles);
          } catch {
            ch = null;
          }
          const ms = performance.now() - t0;
          if (ch) {
            this.terrainChunks.set(key, ch);
            this.stats.chunkBuilds++;
            this.stats.lastChunkBuildMs = Math.max(this.stats.lastChunkBuildMs, ms);
            bakeLeft--;
          }
        }
        if (ch) {
          g.drawImage(ch.canvas, ccx * CHUNK_PX, ccy * CHUNK_PX);
          this.stats.chunkBlits++;
        } else {
          const tx0 = Math.max(x0, ccx * CHUNK_TILES),
            tx1 = Math.min(x1, ccx * CHUNK_TILES + CHUNK_TILES - 1),
            ty0 = Math.max(y0, ccy * CHUNK_TILES),
            ty1 = Math.min(y1, ccy * CHUNK_TILES + CHUNK_TILES - 1);
          for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) this.drawTileInline(g, tx, ty);
        }
      }
    }
    // LRU cap 40: evict the chunk farthest from the camera chunk.
    while (this.terrainChunks.size > 40) {
      const ctx = cx / TILE / CHUNK_TILES,
        cty = cy / TILE / CHUNK_TILES;
      let farKey = null,
        farD = -1;
      for (const [key, ch] of this.terrainChunks) {
        const part = key.split(':').pop() || '0,0';
        const [qx, qy] = part.split(',').map(Number);
        const d = Math.hypot(qx + 0.5 - ctx, qy + 0.5 - cty);
        if (d > farD) {
          farD = d;
          farKey = key;
        }
        void ch;
      }
      if (farKey === null) break;
      this.terrainChunks.delete(farKey);
    }
  }

  drawTileInline(g, tx, ty) {
    const t = this.world.tile(tx, ty);
    const v = this.tiles[t] || this.tiles[T.GRASS];
    if (!v) return;
    const under = v.under;
    let base = null;
    if (under === 'biome') {
      const bi = typeof this.world.biome === 'function' ? this.world.biome(tx, ty) : 0;
      const idx = Math.max(0, Math.min(BASE_OF_BIOME.length - 1, bi | 0));
      base = this.tiles[BASE_OF_BIOME[idx]]?.frames?.[0] || null;
    } else if (typeof under === 'number') base = this.tiles[under]?.frames?.[0] || null;
    if (base) {
      g.drawImage(base, tx * TILE, ty * TILE, TILE, TILE);
      this.stats.tileBlits++;
    }
    const frames = v.frames;
    if (frames && frames.length) {
      g.drawImage(frames[coordHash(tx, ty) & (frames.length - 1)] || frames[0], tx * TILE, ty * TILE, TILE, TILE);
      this.stats.tileBlits++;
    }
    if (v.edge !== EDGE.NONE) {
      const n = this.world.tile(tx, ty - 1),
        e = this.world.tile(tx + 1, ty),
        s = this.world.tile(tx, ty + 1),
        w = this.world.tile(tx - 1, ty);
      drawEdges(g, tx * TILE, ty * TILE, edgeRects(t, n, e, s, w));
    }
  }

  drawTerrainInline(g, x0, x1, y0, y1) {
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) this.drawTileInline(g, tx, ty);
  }

  // Trees knocked by a shake effect wobble on top of the cached terrain for 0.5 s.
  drawTreeShakes(g, x0, x1, y0, y1, now) {
    if (!this.shakes.size) return;
    for (const [key, t0] of this.shakes) {
      const age = now - t0;
      if (!(age >= 0 && age < 0.5)) continue;
      const ty = Math.floor(key / MAP),
        tx = key - ty * MAP;
      if (tx < x0 || tx > x1 || ty < y0 || ty > y1) continue;
      const t = this.world.tile(tx, ty);
      if (!TREES.has(t)) continue;
      const v = this.tiles[t];
      if (!v || !v.frames || !v.frames.length) continue;
      const off = Math.sin(age * 50) * 3 * (1 - age * 2);
      if (!off) continue;
      const base = this.tiles[BASE_OF_BIOME[0]]?.frames?.[0];
      if (base) g.drawImage(base, tx * TILE, ty * TILE, TILE, TILE);
      g.drawImage(v.frames[0], tx * TILE + off, ty * TILE, TILE, TILE);
      this.stats.tileBlits += 2;
    }
  }

  drawZone2(br, cx, cy, z, now, M) {
    const g = this.g,
      W = this.W / z,
      H = this.H / z;
    g.fillStyle = FX_TOKENS.brFill;
    g.beginPath();
    g.rect(cx - W, cy - H, W * 2, H * 2);
    g.arc(br.x, br.y, br.r, 0, TWO_PI, true);
    g.fill();
    fxRing(g, br.x, br.y, br.r, { ink: FX_TOKENS.ink, color: FX_TOKENS.br, inkPx: 10, colorPx: 6, z, alpha: 1 });
    if (br.tr < br.r) {
      fxRing(g, br.tx, br.ty, br.tr, {
        ink: FX_TOKENS.ink,
        color: FX_TOKENS.brInner,
        inkPx: 6,
        colorPx: 3,
        z,
        alpha: 0.85,
        dash: [18, 12],
        dashOffset: M.spin ? -now * 40 : 0,
      });
    }
  }

  // BR-CATCH duels: a dashed, type-tinted arena ring on the floor around each live pair, with a static DUEL label
  // ("DUEL Ns" = remaining seconds, DUEL.time minus the snapshot's elapsed dl.t; plain "DUEL" when t is absent).
  // Accepts p.dl as { id, t } or a bare numeric partner id; pairs are deduplicated and a missing partner falls back
  // to a 110 px ring around the live row. Under reduced motion (M.spin === false) the dash offset is 0, so the ring
  // and label are fully static. Requires the snapshot's dl.t to be elapsed seconds (server: d.t += dt, timeout at DUEL.time).
  drawDuels(snap, cx, cy, z, now, M, vis) {
    const rows = Array.isArray(snap?.p) ? snap.p : null;
    const g = this.g;
    if (!rows || !rows.length || !g) return;
    const byId = new Map();
    for (const p of rows) if (p && Number.isFinite(p.id)) byId.set(p.id, p);
    const near = typeof vis === 'function' ? vis : (x, y, pad = 60) => Math.abs(x - cx) < this.W / 2 / z + pad && Math.abs(y - cy) < this.H / 2 / z + pad;
    const seen = new Set();
    for (const p of rows) {
      if (!p || p.d || !Number.isFinite(p.id)) continue;
      const dl = p.dl;
      const otherId = dl && typeof dl === 'object' ? dl.id : dl;
      if (!Number.isFinite(otherId)) continue;
      const key = `${Math.min(p.id, otherId)}:${Math.max(p.id, otherId)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const o = byId.get(otherId);
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      let mx = p.x,
        my = p.y,
        r = 110;
      if (o && !o.d && Number.isFinite(o.x) && Number.isFinite(o.y)) {
        mx = (p.x + o.x) / 2;
        my = (p.y + o.y) / 2;
        r = Math.max(100, Math.min(150, Math.hypot(o.x - p.x, o.y - p.y) / 2 + 84));
      }
      if (!Number.isFinite(mx) || !Number.isFinite(my) || !Number.isFinite(r)) continue;
      if (!near(mx, my, r + 80)) continue;
      const row = o && (o.sp || o.f) ? o : p;
      const pk = this.d?.pokemon?.[this.d?.species?.[row.sp]?.base] ?? this.d?.pokemon?.[row.f];
      const type = pk?.t?.[0] || 'normal';
      const fill = fxColors(type)?.fill || FX_TOKENS.white;
      fxRing(g, mx, my, r, {
        ink: FX_TOKENS.ink,
        color: fill,
        inkPx: 9,
        colorPx: 6,
        z,
        alpha: 0.9,
        dash: [16, 10],
        dashOffset: M.spin ? -now * 18 : 0,
      });
      const lx = mx,
        ly = my - r - 10 / z;
      if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue;
      const dt = dl && typeof dl === 'object' && Number.isFinite(dl.t) ? dl.t : o?.dl && typeof o.dl === 'object' && Number.isFinite(o.dl.t) ? o.dl.t : null;
      const total = Number.isFinite(DUEL?.time) ? DUEL.time : 60;
      const secs = Number.isFinite(dt) ? Math.max(0, Math.ceil(total - dt)) : null;
      const text = secs !== null ? `DUEL ${secs}s` : 'DUEL';
      g.save();
      g.font = `${10 / z}px ${FONT}`;
      g.textAlign = 'center';
      g.lineWidth = 3 / z;
      g.strokeStyle = FX_TOKENS.ink;
      g.strokeText(text, lx, ly);
      g.fillStyle = FX_TOKENS.paper;
      g.fillText(text, lx, ly);
      g.restore();
    }
  }

  // Per-entity animation state for this frame: walk phase, cast lunge, hurt wobble and hit-flash gate.
  entFrame(p, now, dt, M, me) {
    let e = this.ent.get(p.id);
    if (!e) {
      e = { ph: 0, lx: p.x, ly: p.y, dust: 0, prevFl: false, flashStart: -Infinity, flashUntil: -Infinity };
      this.ent.set(p.id, e);
    }
    const moved = Math.hypot(p.x - e.lx, p.y - e.ly);
    e.lx = p.x;
    e.ly = p.y;
    if (p.mv && moved < 60) {
      e.ph += moved / Math.max(8, p.r * 0.55);
      e.dust += moved;
      if (e.dust > p.r * 1.4) {
        e.dust = 0;
        if (M.decorScale > 0) this.emit(p.x, p.y + p.r * 0.8, 2, PARTICLE_SOFT, { spd: 25, up: 20, life: 0.4, size: p.r * 0.18, cls: 'decor' });
      }
    } else e.ph += (Math.round(e.ph / Math.PI) * Math.PI - e.ph) * Math.min(1, dt * 10);
    const s = Math.sin(e.ph),
      step = Math.abs(s);
    let ox = 0,
      oy = -step * p.r * 0.2,
      sc = 1;
    const sxk = 1 + step * 0.05,
      syk = 1 - step * 0.06 + (p.mv ? 0 : M.bob ? Math.sin(now * 3 + p.id) * 0.025 : 0);
    const an = this.anim.get(p.id);
    if (an) {
      const k = (now - an.t0) / 0.25;
      if (k > 1) this.anim.delete(p.id);
      else if (M.expand) {
        const pulse = Math.sin(Math.PI * k);
        if (an.k === 'melee') {
          ox += Math.cos(an.a) * pulse * p.r * 0.5;
          oy += Math.sin(an.a) * pulse * p.r * 0.5;
        } else {
          ox -= Math.cos(an.a) * pulse * p.r * 0.15;
          oy -= Math.sin(an.a) * pulse * p.r * 0.15;
          sc += pulse * 0.1;
        }
      }
    }
    const hk = now - (this.hurt.get(p.id) ?? -9);
    if (M.wobble && hk < 0.2) {
      ox += (Math.random() - 0.5) * 6;
      oy += (Math.random() - 0.5) * 4;
    }
    const fl = !!p.fl;
    const gate = flashGate({ motion: !!this.opts.motion, fl, prevFl: !!e.prevFl, hurtAge: hk, sinceStart: now - (e.flashStart ?? -Infinity) });
    if (gate.start) {
      e.flashStart = now;
      e.flashUntil = now + FX_FLASH.ms / 1000;
    }
    e.prevFl = fl;
    const flashOn = M.flash && now < (e.flashUntil ?? -Infinity);
    if (flashOn && typeof window !== 'undefined' && window.__pokeio) window.__pokeio.flashFrames = (window.__pokeio.flashFrames || 0) + 1;
    void me;
    return { e, s, step, ox, oy, sc, sxk, syk, hk, flashOn };
  }

  // Weather auras: mega/gmax/boss/wx glow drawn in the ground pre-pass with one radial gradient.
  drawAura(g, p, now, M) {
    if (!(p.tm || p.b || p.wx)) return;
    const grd = g.createRadialGradient(p.x, p.y, p.r * 0.3, p.x, p.y, p.r * 1.8);
    const a0 = p.wx && !p.tm && !p.b ? '0.3' : '0.55';
    let c0;
    if (p.tm === 'mega') c0 = M.spin ? 'hsla(285,100%,65%,' : `hsla(${(now * 180) % 360},100%,65%,`;
    else if (p.tm === 'gmax') c0 = 'rgba(248,40,90,';
    else if (p.b) c0 = 'rgba(168,96,248,';
    else c0 = `rgba(${this.rgb(typeColor(p.wx))},`;
    grd.addColorStop(0, c0 + a0 + ')');
    grd.addColorStop(1, c0 + '0)');
    g.save();
    g.fillStyle = grd;
    g.beginPath();
    g.arc(p.x, p.y, p.r * 1.8, 0, TWO_PI);
    g.fill();
    g.restore();
    if (M.decorScale > 0 && Math.random() < 0.4 * M.decorScale) {
      if (p.wx === 'water') this.emit(p.x + (Math.random() - 0.5) * p.r * 3, p.y - p.r * 2, 1, ['#a8d0f8'], { dir: Math.PI / 2, spread: 0.1, spd: 300, life: 0.3, size: 2, cls: 'decor' });
      else if (p.wx === 'ice') this.emit(p.x + (Math.random() - 0.5) * p.r * 3, p.y - p.r * 2, 1, [FX_TOKENS.white], { dir: Math.PI / 2, spread: 0.6, spd: 60, life: 0.9, size: 3, cls: 'decor' });
      else if (p.wx === 'rock') this.emit(p.x - p.r * 2, p.y + (Math.random() - 0.5) * p.r * 2, 1, ['#d8c088'], { dir: 0, spread: 0.3, spd: 260, life: 0.5, size: 2, cls: 'decor' });
    }
  }

  // Draw a cached treated sprite canvas aligned over the clean box, including its 2-px ink pad.
  drawTreated(g, src, bx, r, factor, sc, alpha) {
    const z = this.cam.z;
    const B = bucketFor(r * factor * z * sc);
    const pad = SPR_PAD;
    const ww = Math.max(1, src.width - pad * 2),
      wh = Math.max(1, src.height - pad * 2);
    const k = (r * factor * sc) / Math.max(bx.w, bx.h);
    const dw = bx.w * k,
      dh = bx.h * k;
    const pwx = dw / ww,
      pwy = dh / wh;
    g.globalAlpha = alpha;
    g.drawImage(src, -dw / 2 - pad * pwx, -dh - pad * pwy, dw + pad * 2 * pwx, dh + pad * 2 * pwy);
    void B;
  }

  drawTailItem(it, now, M, z, me) {
    const g = this.g,
      p = it.p,
      i = it.i;
    const [form, sh, fainted] = p.pf?.[i] || [];
    const img = this.sprite(form, sh);
    const pk = this.d.pokemon[form];
    if (!img?.complete || !img.naturalWidth || !pk) return;
    const x = it.x,
      y = it.y,
      r = it.r;
    const tail = this.tails.get(p.id) || [];
    const kIdx = tail.length - 1 - (i + 1) * 3;
    const nx = tail[Math.min(tail.length - 1, kIdx + 1)]?.[0] ?? x;
    const bob = M.bob ? Math.abs(Math.sin(now * 10 + i * 2)) * -3 : 0;
    const mirror = nx > x;
    const plain = this.spriteStyle === 'plain' || this.opts?.spriteStyle === 'plain';
    const entry = plain ? null : this.mons.prepEntry(img);
    const bx = entry?.box || this.box(img);
    if (!bx || !(bx.w > 0) || !(bx.h > 0)) return;
    const tb = this.world?.tile((x / TILE) | 0, (y / TILE) | 0);
    const dark = darkGroundFor({ biome: BIOMES[me?.biome]?.n, tile: tb });
    const bucket = bucketFor(r * 2.6 * z);
    const treated = plain ? null : tailSprite(this.mons, img, { bucket, dark, rimSide: mirror ? 'UR' : 'UL', warm: false, faint: !!fainted });
    g.save();
    g.translate(x, y + r * 0.85 + bob);
    if (mirror) g.scale(-1, 1);
    const alpha = fainted ? 0.45 : 0.95;
    if (treated) this.drawTreated(g, treated, bx, r, 2.6, 1, alpha);
    else {
      const s = spriteScale(r, bx.w, bx.h, 2.6, 1) || (r * 2.6) / Math.max(bx.w, bx.h);
      g.globalAlpha = alpha;
      g.drawImage(img, bx.x, bx.y, bx.w, bx.h, (-bx.w * s) / 2, -bx.h * s, bx.w * s, bx.h * s);
    }
    g.restore();
  }

  drawPoke(p, isMe, now, dt, st, M, me) {
    const g = this.g,
      z = this.cam.z;
    if (!st) return;
    if (p.wt && M.decorScale > 0 && Math.random() < 0.3 * M.decorScale)
      this.emit(p.x + (Math.random() - 0.5) * p.r * 2, p.y - p.r, 1, ['#a8d0f8'], { dir: Math.PI / 2, spread: 0.3, spd: 60, life: 0.5, size: 3, cls: 'decor' });

    const pk = this.d.pokemon[p.f];
    const type = pk?.t?.[0] || 'normal';
    const back = Math.sin(p.fa) < -0.4;
    const img = this.sprite(p.f, p.sh, back);
    const faceRight = Math.cos(p.fa) > 0;
    const mirror = back ? !faceRight : faceRight;
    const plain = this.spriteStyle === 'plain' || this.opts?.spriteStyle === 'plain';
    const motion = !!this.opts.motion;
    const mod = modulationFor({ flash: st.flashOn, roll: !!p.rl, protect: !!p.pt, status: p.s || null, shiny: !!p.sh, boss: !!p.b }, now, { motion });

    if (img?.complete && img.naturalWidth) {
      const feet = this.world?.tile((p.x / TILE) | 0, ((p.y + p.r * 0.7) / TILE) | 0);
      const dark = darkGroundFor({ biome: BIOMES[me?.biome]?.n, tile: feet });
      const entry = plain ? null : this.mons.prepEntry(img);
      const bx = entry?.box || this.box(img);
      if (bx && bx.w > 0 && bx.h > 0) {
        const B = bucketFor(p.r * 2.7 * z * st.sc);
        const inkTreated = plain
          ? null
          : this.mons.variant(img, 'ink', {
              bucket: B,
              dark,
              rimSide: mirror ? 'UR' : 'UL',
              warm: !!(p.sh || p.b),
              faint: false,
            });
        const flashTreated = plain || !st.flashOn ? null : this.mons.variant(img, 'flash', { bucket: B });
        const k = spriteScale(p.r, bx.w, bx.h, 2.7, st.sc) || (p.r * 2.7 * st.sc) / Math.max(bx.w, bx.h);
        const w = bx.w * k,
          h = bx.h * k;
        g.save();
        g.translate(p.x + st.ox, p.y + p.r * 0.85 + st.oy);
        if (p.rl) {
          g.translate(0, -h / 2);
          g.rotate(M.spin ? 0 : now * 22 * (Math.cos(p.fa) > 0 ? 1 : -1));
          g.translate(0, h / 2);
        } else g.rotate(M.spin ? 0 : st.s * 0.07);
        g.scale(mirror ? -st.sxk : st.sxk, st.syk);
        if (inkTreated) {
          this.drawTreated(g, inkTreated, bx, p.r, 2.7, st.sc, mod.alpha);
          if (flashTreated) this.drawTreated(g, flashTreated, bx, p.r, 2.7, st.sc, FX_FLASH.alpha);
        } else if (flashTreated) this.drawTreated(g, flashTreated, bx, p.r, 2.7, st.sc, FX_FLASH.alpha);
        else {
          g.globalAlpha = mod.alpha;
          g.drawImage(img, bx.x, bx.y, bx.w, bx.h, -w / 2, -h, w, h);
        }
        g.restore();
      } else this.drawFallbackMon(g, p, type, z);
    } else this.drawFallbackMon(g, p, type, z);

    const ft = this.world?.tile((p.x / TILE) | 0, ((p.y + p.r * 0.7) / TILE) | 0);
    if (ft === T.TALL && !p.tm && this.tiles.blades) {
      g.save();
      g.beginPath();
      g.rect(p.x - p.r * 2, p.y + p.r * 0.35, p.r * 4, p.r);
      g.clip();
      for (let i = -2; i <= 2; i++) g.drawImage(this.tiles.blades, p.x + i * p.r * 0.7 - p.r * 0.5, p.y + p.r * 0.2, p.r, p.r * 0.8);
      g.restore();
    }
    if (p.sd) drawShieldStar(g, p, z, now, { motion });
    if (p.np?.[3] && !p.np[4]) {
      const by = p.y - p.r * 2.6 - 22 / z - Math.abs(Math.sin(now * 4)) * 6;
      g.fillStyle = FX_TOKENS.paper;
      g.strokeStyle = OUTLINE.color;
      g.lineWidth = 2 / z;
      g.beginPath();
      g.arc(p.x, by, 9 / z, 0, TWO_PI);
      g.fill();
      g.stroke();
      g.fillStyle = FX_TOKENS.ballRed;
      g.font = `${10 / z}px ${FONT}`;
      g.textAlign = 'center';
      g.fillText('!', p.x, by + 4 / z);
      g.textAlign = 'left';
    }
    if (p.pt && !p.np && mod.protectCircle) drawProtectRing(g, p, z, mod.protectCircle.alpha);
    if (p.sh) drawGlint(g, p, z, now, p.id, { motion, flash: st.flashOn });

    const w = Math.max(44, p.r * 2.4) / Math.max(z, 0.7),
      bx = p.x - w / 2,
      by = p.y - p.r * 2.1 - 8 / z;
    const ratio = Math.max(0, p.hp / p.mh);
    drawHpBar(g, p, z, bx, w, by, ratio);
    if (!this.opts.names && !isMe && !p.np && !p.b) {
      g.textAlign = 'left';
      return;
    }
    g.font = `${8 / z}px ${FONT}`;
    g.textAlign = 'center';
    const prefix = `${p.np ? '★ ' : ''}${isMe ? 'YOU ' : p.bt ? 'AI ' : ''}`;
    const text = `${prefix}${this.label(p)} Lv${p.l}${p.ks >= 3 ? ` ×${p.ks}` : ''}`;
    g.lineWidth = 3 / z;
    g.strokeStyle = OUTLINE.color;
    g.strokeText(text, p.x, by - 4 / z);
    g.fillStyle = p.np ? NOTICE.npc : p.ks >= 5 ? NOTICE.streak5 : p.b ? NOTICE.boss : isMe ? NOTICE.me : p.w ? NOTICE.wild : p.bt ? NOTICE.bot : NOTICE.foe;
    g.fillText(text, p.x, by - 4 / z);
    if (p.s && STATUS_UI[p.s]) drawStatusBadge(g, p, z, p.s, bx, w, by, { font: FONT });
    g.textAlign = 'left';
  }

  drawFallbackMon(g, p, type, z) {
    const ui = typeUi(type);
    fallbackMon(g, p.x, p.y, p.r, { color: typeColor(type), code: ui?.code || typeCode(type), z, font: FONT });
  }

  // Continuous time-of-day tint, night light pools and weather, drawn over the world in screen space.
  drawSky(snap, me, mp, now, dt, M) {
    const g = this.g,
      { W, H } = this,
      tint = dayTint(snap.day ?? 1);
    if (tint.nightA > 0.01) {
      const n = this.night,
        ng = n.getContext('2d');
      if (n.width !== W || n.height !== H) {
        n.width = W;
        n.height = H;
      }
      ng.globalCompositeOperation = 'source-over';
      ng.clearRect(0, 0, W, H);
      ng.fillStyle = tint.night;
      ng.fillRect(0, 0, W, H);
      ng.globalCompositeOperation = 'destination-out';
      const { x: cx, y: cy, z } = this.cam;
      const light = (wx, wy, r, a = 1) => {
        const lx = (wx - cx) * z + W / 2,
          ly = (wy - cy) * z + H / 2,
          R = r * z;
        if (lx < -R || ly < -R || lx > W + R || ly > H + R) return;
        const grd = ng.createRadialGradient(lx, ly, 0, lx, ly, R);
        grd.addColorStop(0, `rgba(0,0,0,${a})`);
        grd.addColorStop(1, 'rgba(0,0,0,0)');
        ng.fillStyle = grd;
        ng.fillRect(lx - R, ly - R, R * 2, R * 2);
      };
      let lit = 0;
      const cap = FX_CAPS.nightLights;
      for (const p of snap.p || []) {
        if (lit >= cap) break;
        if (p.d) continue;
        light(p.x, p.y, p.id === me?.id ? 300 : 130 + p.r * 2, p.id === me?.id ? 1 : 0.7);
        lit++;
      }
      for (const t of this.towns) {
        if (lit >= cap) break;
        if (townTier(t) === 'village') light(t.x, t.y, 120, 0.6);
        else light(t.x, t.y, 260, 0.9);
        lit++;
      }
      for (const b of snap.pr || []) {
        if (lit >= cap) break;
        light(b.x, b.y, 70, 0.8);
        lit++;
      }
      g.drawImage(n, 0, 0);
    }
    if (tint.warmA > 0.01) {
      g.fillStyle = tint.warm;
      g.fillRect(0, 0, W, H);
    }
    const sky = mp && snap.sky?.[me?.region];
    if (sky && sky !== 'clear') {
      const many = Math.min(this.drops.length, M.ambientDrops);
      if (many > 0) {
        if (sky === 'rain' || sky === 'snow' || sky === 'sand') {
          g.strokeStyle = sky === 'rain' ? SKY.rain : sky === 'sand' ? SKY.sand : SKY.snow;
          g.fillStyle = g.strokeStyle;
          g.lineWidth = 1.5;
          for (let i = 0; i < many; i++) {
            const d = this.drops[i];
            if (sky === 'rain') {
              d.y += dt * 1.6 * d.s;
              d.x += dt * 0.15;
            } else if (sky === 'snow') {
              d.y += dt * 0.18 * d.s;
              d.x += Math.sin(now + i) * dt * 0.03;
            } else {
              d.x += dt * 1.2 * d.s;
              d.y += dt * 0.05;
            }
            d.x = (d.x + 1) % 1;
            d.y = (d.y + 1) % 1;
            const x = d.x * W,
              y = d.y * H;
            if (sky === 'snow') {
              g.beginPath();
              g.arc(x, y, 2 * d.s, 0, TWO_PI);
              g.fill();
            } else {
              g.beginPath();
              g.moveTo(x, y);
              g.lineTo(x + (sky === 'rain' ? 4 : 18), y + (sky === 'rain' ? 16 : 2));
              g.stroke();
            }
          }
          if (sky === 'sand') {
            g.fillStyle = SKY.sandVeil;
            g.fillRect(0, 0, W, H);
          }
          if (sky === 'rain') {
            g.fillStyle = SKY.rainVeil;
            g.fillRect(0, 0, W, H);
          }
        } else if (sky === 'fog') {
          g.fillStyle = `rgba(${SKY.fogRgb},${0.28 + Math.sin(now * 0.5) * 0.05})`;
          g.fillRect(0, 0, W, H);
        } else if (sky === 'sun') {
          const grd = g.createRadialGradient(W * 0.85, -40, 10, W * 0.85, -40, W * 0.7);
          grd.addColorStop(0, `rgba(${SKY.sunRgb},0.45)`);
          grd.addColorStop(1, `rgba(${SKY.sunRgb},0)`);
          g.fillStyle = grd;
          g.fillRect(0, 0, W, H);
        }
      }
    }
    // BR-CLIMATE-S3: climate ambient particles follow the local climate even under a clear sky.
    const cfx = me?.climate ? climateAmbientFx(me.climate) : null;
    if (cfx) this.drawClimateAmbient(cfx, now, dt, M, W, H);
  }

  // BR-CLIMATE-S3: climate ambient particle layer (snow/wind/pollen/leaf/mist/rain/sand/ember/drip/wisp).
  // Reads its own seeded drop table and the motion ambient budget (0 under reduced motion); colours come from SKY/FX_TOKENS only.
  drawClimateAmbient(cfx, now, dt, M, W, H) {
    const g = this.g,
      drops = Array.isArray(this.cdrops) ? this.cdrops : [],
      budget = Number.isFinite(M?.ambientDrops) ? M.ambientDrops : 0,
      many = Math.min(drops.length, budget, 96);
    if (!(many > 0)) return;
    const kind = cfx?.p || 'pollen',
      rate = Number.isFinite(cfx?.rate) ? cfx.rate : 0.2,
      step = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
    let fill = FX_TOKENS.paper,
      alpha = 0.5,
      shape = 'dot',
      size = 1;
    if (kind === 'snow') {
      fill = SKY.snow;
      alpha = 0.85;
      size = 2.2;
    } else if (kind === 'wind') {
      fill = FX_TOKENS.white;
      alpha = 0.3;
      shape = 'streak';
    } else if (kind === 'pollen') {
      fill = FX_TOKENS.orbExp;
      alpha = 0.65;
      size = 1.8;
    } else if (kind === 'leaf') {
      fill = FX_TOKENS.heal;
      alpha = 0.5;
      shape = 'fleck';
    } else if (kind === 'mist') {
      fill = FX_TOKENS.paper;
      alpha = 0.1;
      size = 14;
    } else if (kind === 'rain') {
      fill = SKY.rain;
      alpha = 0.45;
      shape = 'rain';
    } else if (kind === 'sand') {
      fill = SKY.sand;
      alpha = 0.4;
      shape = 'streak';
    } else if (kind === 'ember') {
      fill = FX_TOKENS.super;
      alpha = 0.8;
      size = 1.8;
    } else if (kind === 'drip') {
      fill = FX_TOKENS.debuff;
      alpha = 0.7;
      size = 1.6;
    } else if (kind === 'wisp') {
      fill = FX_TOKENS.magic;
      alpha = 0.3;
      size = 3;
    }
    g.fillStyle = fill;
    g.strokeStyle = fill;
    g.lineWidth = 1.5;
    g.globalAlpha = alpha;
    for (let i = 0; i < many; i++) {
      const d = drops[i];
      if (kind === 'snow') {
        d.y += step * rate * d.s;
        d.x += Math.sin(now * 0.7 + i) * step * 0.02;
      } else if (kind === 'wind') {
        d.x += step * rate * (0.6 + d.s);
        d.y += Math.sin(now + i) * step * 0.01;
      } else if (kind === 'pollen' || kind === 'wisp') {
        d.x += Math.sin(now * 0.5 + i) * step * 0.03;
        d.y -= step * rate * d.s * 0.5;
      } else if (kind === 'leaf') {
        d.x += step * rate * d.s;
        d.y += step * rate * 0.7 * d.s;
      } else if (kind === 'mist') {
        d.x += step * rate * d.s;
      } else if (kind === 'rain' || kind === 'drip') {
        d.y += step * rate * (0.8 + d.s);
        if (kind === 'rain') d.x += step * rate * 0.2;
      } else if (kind === 'sand') {
        d.x += step * rate * (0.8 + d.s);
        d.y += step * 0.05;
      } else if (kind === 'ember') {
        d.y -= step * rate * (0.5 + d.s);
        d.x += Math.sin(now * 1.3 + i) * step * 0.04;
      } else {
        d.x += step * rate * 0.2;
        d.y += step * 0.05;
      }
      d.x = ((d.x % 1) + 1) % 1;
      d.y = ((d.y % 1) + 1) % 1;
      const x = d.x * W,
        y = d.y * H;
      if (shape === 'streak') {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 16 + d.s * 10, y + (kind === 'sand' ? 1.5 : 0));
        g.stroke();
      } else if (shape === 'fleck') {
        g.fillRect(x, y, 3 * d.s, 2 * d.s);
      } else if (shape === 'rain') {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + 3, y + 12 + d.s * 4);
        g.stroke();
      } else {
        g.beginPath();
        g.arc(x, y, size * d.s, 0, TWO_PI);
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }

  // Per-draw housekeeping: prune stale effect/animation maps and cap them at 256 entries.
  pruneMaps(snap, now) {
    const present = new Set();
    for (const p of snap.p || []) present.add(p.id);
    for (const id of this.ent.keys()) if (!present.has(id)) this.ent.delete(id);
    for (const id of this.tails.keys()) if (!present.has(id)) this.tails.delete(id);
    for (const id of this.hurt.keys()) if (!present.has(id) || now - this.hurt.get(id) > 0.25) this.hurt.delete(id);
    for (const id of this.anim.keys()) if (!present.has(id) || now - this.anim.get(id).t0 > 0.3) this.anim.delete(id);
    for (const id of this.shakes.keys()) if (now - this.shakes.get(id) > 0.5) this.shakes.delete(id);
    for (const id of this.trails.keys()) if (!present.has(id)) this.trails.delete(id);
    for (const map of [this.ent, this.tails, this.hurt, this.anim, this.shakes, this.trails]) {
      while (map.size > FX_CAPS.mapEntries) map.delete(map.keys().next().value);
    }
    if (this.boxes.size > FX_CAPS.mapEntries) this.boxes.clear();
  }

  drawWorld(c, snap, me) {
    const g = c.getContext('2d'),
      S = c.width,
      s = S / (MAP * TILE);
    g.imageSmoothingEnabled = false;
    g.drawImage(this.miniBg, 0, 0, S, S);
    g.strokeStyle = rgbaCss('#000000', 0.5);
    g.lineWidth = 2;
    for (let i = 1; i < GRID; i++) {
      g.beginPath();
      g.moveTo((i * S) / GRID, 0);
      g.lineTo((i * S) / GRID, S);
      g.moveTo(0, (i * S) / GRID);
      g.lineTo(S, (i * S) / GRID);
      g.stroke();
    }
    this.worldScale = s;
    g.textAlign = 'center';
    g.font = `${Math.max(8, Math.round(S / 120))}px ${FONT}`;
    for (const t of this.towns) {
      const x = t.x * s,
        y = t.y * s,
        tier = townTier(t),
        m = MARKER[tier] || MARKER.town,
        here = t.region === me?.region && tier !== 'village';
      const r = tier === 'league' ? 5 : tier === 'gym' ? 4 : tier === 'village' ? 1.5 : 2.5;
      g.fillStyle = m.fill;
      g.strokeStyle = OUTLINE.color;
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(x, y, r, 0, TWO_PI);
      g.fill();
      g.stroke();
      if (this.visited?.has(t.id)) {
        g.strokeStyle = MARKER.visited.stroke;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(x, y, 7, 0, TWO_PI);
        g.stroke();
      }
      if (here) {
        g.lineWidth = 3;
        g.fillStyle = FX_TOKENS.white;
        g.strokeText(t.n, x, y - 7);
        g.fillText(t.n, x, y - 7);
      }
    }
    // BR-RESSTOPS: deterministic town research stop markers on the world map.
    const stops = this.stops || (this.stops = researchStops(this.world.seed, this.towns));
    g.fillStyle = FX_TOKENS.level;
    g.strokeStyle = OUTLINE.color;
    g.lineWidth = 1;
    for (const st of stops) {
      const sx = st.x * s,
        sy = st.y * s;
      g.beginPath();
      g.arc(sx, sy, 2, 0, TWO_PI);
      g.fill();
      g.stroke();
    }
    // BR-STORY-S2: regional relic markers on the world map (gold diamond hidden, heal check once found).
    const relicMap = this.storyRelics();
    if (relicMap.length) {
      const foundRelics = relicDiscovered(me, snap);
      for (const r of relicMap) {
        if (!r || !Number.isFinite(r.x) || !Number.isFinite(r.y)) continue;
        drawRelicMapMarker(g, r.x * s, r.y * s, relicIsDiscovered(foundRelics, r.id), Math.max(3, S / 180));
      }
    }
    REGIONS.forEach((r, i) => {
      const cell = this.world.cellOf[i],
        x = (((cell % GRID) + 0.5) * S) / GRID,
        y = (((cell / GRID) | 0) * S) / GRID + 16;
      g.font = `${Math.round(S / 60)}px ${FONT}`;
      g.lineWidth = 4;
      g.strokeStyle = OUTLINE.color;
      g.fillStyle = i === me?.region ? FX_TOKENS.white : FX_TOKENS.level;
      g.strokeText(r.n, x, y);
      g.fillText(r.n, x, y);
    });
    if (snap.br) {
      g.strokeStyle = FX_TOKENS.br;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(snap.br.x * s, snap.br.y * s, snap.br.r * s, 0, TWO_PI);
      g.stroke();
    }
    for (const p of snap.p || []) {
      if (p.d || (p.w && !p.b) || p.np) continue;
      const mine = p.id === me?.id;
      g.fillStyle = mine ? MARKER.me.fill : p.b ? MARKER.boss.fill : p.bt ? MARKER.battle.fill : MARKER.wild.fill;
      g.beginPath();
      g.arc(p.x * s, p.y * s, mine ? 6 : p.b ? 7 : 3, 0, TWO_PI);
      g.fill();
      if (p.b) {
        g.fillStyle = FX_TOKENS.white;
        g.fillText('★', p.x * s, p.y * s + 4);
      }
      if (mine) {
        g.strokeStyle = OUTLINE.color;
        g.lineWidth = 2;
        g.stroke();
      }
      // BR-EGGS-S3: tier egg glyph beside incubating trainers on the world map.
      if (p.egt) drawEgg(g, p.egt, p.x * s + (mine ? 9 : 6), p.y * s - (mine ? 8 : 5), mine ? 3.4 : 2.6);
    }
    g.textAlign = 'left';
  }

  drawMini(snap, me) {
    const now = performance.now();
    if (now - (this.miniAt || 0) > 700) {
      this.miniAt = now;
      this.refreshLocalMini(snap?.t ?? 0);
    }
    const m = this.mini,
      g = m.getContext('2d'),
      [ox, oy, span] = this.localOrigin,
      s = m.width / span;
    g.imageSmoothingEnabled = false;
    g.drawImage(this.localMini, 0, 0, m.width, m.height);
    const inside = (x, y) => x >= ox && y >= oy && x < ox + span && y < oy + span;
    for (const t of this.towns) {
      if (!inside(t.x, t.y)) continue;
      const kind = markerFor(t);
      drawMiniMarker(g, kind, (t.x - ox) * s, (t.y - oy) * s, kind === 'gym' ? { gymFill: typeColor(gymTypeOf(t)) } : null);
    }
    // BR-STORY-S2: regional relic pips on the local minimap (gold diamond hidden, heal check once found).
    const relicMini = this.storyRelics();
    if (relicMini.length) {
      const foundRelics = relicDiscovered(me, snap);
      for (const r of relicMini) {
        if (!r || !Number.isFinite(r.x) || !Number.isFinite(r.y) || !inside(r.x, r.y)) continue;
        drawRelicMiniMarker(g, (r.x - ox) * s, (r.y - oy) * s, relicIsDiscovered(foundRelics, r.id));
      }
    }
    for (const p of snap.p || []) {
      if (p.d || (p.w && !p.b) || !inside(p.x, p.y)) continue;
      const mine = p.id === me?.id;
      const kind = mine ? 'me' : p.b ? 'boss' : p.np ? 'npc' : p.bt ? 'battle' : 'wild';
      drawMiniMarker(g, kind, (p.x - ox) * s, (p.y - oy) * s, null);
    }
    if (snap.br) {
      g.strokeStyle = FX_TOKENS.br;
      g.lineWidth = 2;
      g.beginPath();
      g.arc((snap.br.x - ox) * s, (snap.br.y - oy) * s, snap.br.r * s, 0, TWO_PI);
      g.stroke();
    }
    g.strokeStyle = rgbaCss('#ffffff', 0.8);
    g.lineWidth = 1;
    const { x, y, z } = this.cam;
    g.strokeRect((x - this.W / 2 / z - ox) * s, (y - this.H / 2 / z - oy) * s, (this.W / z) * s, (this.H / z) * s);
  }

  // Crosshair at the cursor, plus a pulsing ring on the soft-locked target.
  drawAim(input, snap, now, M) {
    const g = this.g,
      z = this.cam.z;
    const motion = !!this.opts.motion;
    const locked = input.lock ?? input.tap;
    const t = locked && (snap.p || []).find(p => p.id === locked);
    if (t && !t.d) {
      const sxx = (t.x - this.cam.x) * z + this.W / 2,
        syy = (t.y - this.cam.y) * z + this.H / 2,
        r = t.r * z * 1.4 + 6 + (motion ? 0 : Math.sin(now * 2 * Math.PI * 1.27) * 2);
      const rot = M.spin ? now : 0;
      for (const [col, lw] of [
        [OUTLINE.color, 5],
        [FX_TOKENS.dangerHot, 2.5],
      ]) {
        g.strokeStyle = col;
        g.lineWidth = lw;
        for (let i = 0; i < 4; i++) {
          const a = (i * Math.PI) / 2 + rot;
          g.beginPath();
          g.arc(Math.round(sxx), Math.round(syy), r, a, a + 0.9);
          g.stroke();
        }
      }
    }
    if (input.usedTouch || input.usedPad) return;
    const { x, y } = input.mouse;
    for (const [col, lw] of [
      [OUTLINE.color, 4],
      [t ? FX_TOKENS.dangerHot : FX_TOKENS.reticle, 2],
    ]) {
      g.strokeStyle = col;
      g.lineWidth = lw;
      g.beginPath();
      g.arc(x, y, 9, 0, TWO_PI);
      g.moveTo(x - 15, y);
      g.lineTo(x - 5, y);
      g.moveTo(x + 5, y);
      g.lineTo(x + 15, y);
      g.moveTo(x, y - 15);
      g.lineTo(x, y - 5);
      g.moveTo(x, y + 5);
      g.lineTo(x, y + 15);
      g.stroke();
    }
  }
}

// BR-ENVCOMBAT: clipped alpha for animated env marks.
function envAlpha(v, fallback) {
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
}

// BR-ENVCOMBAT: token-tinted floor disc (alpha carried by rgbaCss, never a raw colour).
function envDisc(g, x, y, radius, color, alpha) {
  g.globalAlpha = 1;
  g.fillStyle = rgbaCss(color, envAlpha(alpha, 0));
  g.beginPath();
  g.arc(x, y, radius, 0, TWO_PI);
  g.fill();
}

// BR-ENVCOMBAT: overlay for hazard zones carrying `env` (ice/fire/water/grass) on top of drawZoneRing.
// reduced=true => fully static: no animated read of `now`, dash offsets stay 0 and alphas stay constant.
function drawEnvZoneFx(g, zn, now, z, reduced) {
  if (!g || !zn || typeof zn !== 'object') return;
  const x = zn.x,
    y = zn.y,
    r = zn.r;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r <= 0) return;
  const env = zn.env;
  if (typeof env !== 'string' || !Object.hasOwn(ENV_ZONE_STYLE, env)) return;
  const style = ENV_ZONE_STYLE[env];
  const zz = Number.isFinite(z) && z > 0 ? z : 1;
  const t = Number.isFinite(now) ? now : 0;
  const animate = !reduced;
  const id = Number.isFinite(zn.id) ? zn.id : 0;
  const phase = (((id % 31) + 31) % 31) * 0.21;
  const rnd = rng(id);
  const ink = FX_TOKENS.ink;

  g.save();
  g.globalAlpha = 1;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;

  if (env === 'ice') {
    envDisc(g, x, y, r, style.tint, 0.18);
    envDisc(g, x, y, r * 0.62, style.core, 0.07);
    fxRing(g, x, y, r, {
      ink,
      color: style.core,
      inkPx: 7,
      colorPx: 3,
      z: zz,
      alpha: 0.86,
      dash: style.outerDash,
      dashOffset: animate ? -t * 14 : 0,
    });
    fxRing(g, x, y, r * 0.78, {
      ink,
      color: style.tint,
      inkPx: 4,
      colorPx: 2,
      z: zz,
      alpha: 0.74,
      dash: style.innerDash,
      dashOffset: animate ? t * 18 : 0,
    });
    g.globalAlpha = 1;
    for (let i = 0; i < style.marks; i++) {
      const a = rnd() * TWO_PI;
      const d = (0.12 + rnd() * 0.7) * r;
      const gx = x + Math.cos(a) * d;
      const gy = y + Math.sin(a) * d;
      const s = Math.max(3.5, Math.min(10, r * (0.045 + rnd() * 0.035)));
      const rot = rnd() * (Math.PI / 2);
      const twinkle = animate ? envAlpha(0.62 + 0.3 * Math.sin(t * 3.2 + phase + i * 1.7), 0.82) : 0.82;
      g.fillStyle = rgbaCss(style.core, twinkle);
      g.beginPath();
      for (let k = 0; k < 8; k++) {
        const ang = rot + k * (Math.PI / 4);
        const rad = k % 2 === 0 ? s : s * 0.36;
        const px = gx + Math.cos(ang) * rad;
        const py = gy + Math.sin(ang) * rad;
        if (k === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
    }
  } else if (env === 'fire') {
    envDisc(g, x, y, r, style.tint, 0.16);
    envDisc(g, x, y, r * 0.56, style.core, 0.1);
    const ringAlpha = animate ? envAlpha(0.8 + 0.12 * Math.sin(t * 5 + phase), 0.84) : 0.84;
    fxRing(g, x, y, r, {
      ink,
      color: style.tint,
      inkPx: 7,
      colorPx: 3,
      z: zz,
      alpha: ringAlpha,
      dash: style.outerDash,
      dashOffset: animate ? -t * 22 : 0,
    });
    fxRing(g, x, y, r * 0.72, {
      ink,
      color: style.core,
      inkPx: 4,
      colorPx: 2,
      z: zz,
      alpha: 0.72,
      dash: style.innerDash,
      dashOffset: 0,
    });
    for (let i = 0; i < style.marks; i++) {
      const a = rnd() * TWO_PI;
      const d = r * (0.6 + rnd() * 0.3);
      const ex = x + Math.cos(a) * d;
      const ey = y + Math.sin(a) * d;
      const rad = Math.max(2.2, Math.min(5.5, r * (0.028 + rnd() * 0.022)));
      const flick = animate ? envAlpha(0.45 + 0.35 * Math.sin(t * 6.2 + phase + i * 1.9), 0.68) : 0.68;
      envDisc(g, ex, ey, rad, i % 3 === 0 ? style.core : style.tint, flick);
    }
  } else if (env === 'water') {
    envDisc(g, x, y, r, style.tint, 0.15);
    envDisc(g, x, y, r * 0.54, style.core, 0.06);
    fxRing(g, x, y, r, {
      ink,
      color: style.tint,
      inkPx: 6,
      colorPx: 3,
      z: zz,
      alpha: 0.8,
      dash: style.outerDash,
      dashOffset: animate ? -t * 18 : 0,
    });
    fxRing(g, x, y, r * 0.74, {
      ink,
      color: style.core,
      inkPx: 4,
      colorPx: 2,
      z: zz,
      alpha: 0.66,
      dash: style.innerDash,
      dashOffset: animate ? t * 12 : 0,
    });
    for (let i = 0; i < style.marks; i++) {
      const a = rnd() * TWO_PI;
      const d = rnd() * r * 0.55;
      const rx = x + Math.cos(a) * d;
      const ry = y + Math.sin(a) * d;
      const rr = Math.max(3, r * (0.055 + rnd() * 0.045));
      const ripple = animate ? envAlpha(0.34 + 0.14 * Math.sin(t * 2.4 + phase + i * 1.5), 0.38) : 0.38;
      g.globalAlpha = 1;
      g.strokeStyle = rgbaCss(style.core, ripple);
      g.lineWidth = 2 / zz;
      g.setLineDash([]);
      g.lineDashOffset = 0;
      g.beginPath();
      g.arc(rx, ry, rr, 0, TWO_PI);
      g.stroke();
    }
  } else if (env === 'grass') {
    envDisc(g, x, y, r, style.tint, 0.14);
    envDisc(g, x, y, r * 0.5, style.core, 0.05);
    fxRing(g, x, y, r, {
      ink,
      color: style.tint,
      inkPx: 6,
      colorPx: 3,
      z: zz,
      alpha: 0.8,
      dash: style.outerDash,
      dashOffset: animate ? -t * 12 : 0,
    });
    for (let i = 0; i < style.marks; i++) {
      const a = rnd() * TWO_PI;
      const d = rnd() * r * 0.74;
      const tx = x + Math.cos(a) * d;
      const ty = y + Math.sin(a) * d;
      const h = Math.max(4, Math.min(11, r * (0.055 + rnd() * 0.03)));
      const sway = animate ? Math.sin(t * 1.8 + phase + i * 1.3) * h * 0.14 : 0;
      g.globalAlpha = 1;
      g.strokeStyle = rgbaCss(style.core, 0.72);
      g.lineWidth = 2 / zz;
      g.lineCap = 'round';
      g.setLineDash([]);
      g.lineDashOffset = 0;
      g.beginPath();
      g.moveTo(tx - h * 0.45, ty + h * 0.25);
      g.lineTo(tx - h * 0.2 + sway, ty - h * 0.45);
      g.moveTo(tx, ty + h * 0.3);
      g.lineTo(tx + sway, ty - h * 0.6);
      g.moveTo(tx + h * 0.45, ty + h * 0.25);
      g.lineTo(tx + h * 0.2 + sway, ty - h * 0.45);
      g.stroke();
    }
  }

  g.globalAlpha = 1;
  g.setLineDash([]);
  g.lineDashOffset = 0;
  g.restore();
}

// BR-EXPLORE: clamp a site radius into a sane world range (missing or non-finite falls back to SITE_DEFAULT_R).
function siteRadius(s) {
  const r = Number.isFinite(s?.r) ? s.r : SITE_DEFAULT_R;
  return Math.max(SITE_MIN_R, Math.min(SITE_MAX_R, r));
}

// BR-EXPLORE: deterministic seed from a site id (finite number kept, non-empty string hashed, otherwise the list index).
function siteSeed(id, index) {
  if (typeof id === 'number' && Number.isFinite(id)) return id;
  if (typeof id === 'string' && id !== '') {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (Math.imul(h, 31) + id.charCodeAt(i)) >>> 0;
    return h;
  }
  return Number.isFinite(index) ? index : 0;
}

// BR-EXPLORE: per-frame discovered id set from me.ds, else a disc id list (mine(p).disc is the id array), else the own snapshot row's ds; tolerates Sets and missing data.
function siteDiscovered(me, snap) {
  const out = new Set();
  const asList = v => (Array.isArray(v) || v instanceof Set ? v : null);
  let list = asList(me?.ds) || asList(me?.disc);
  if (!list && Array.isArray(snap?.p)) {
    const own = snap.p.find(p => p && p.id === me?.id);
    list = asList(own?.ds) || asList(own?.disc);
  }
  if (list) {
    for (const id of list) {
      if (typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id))) out.add(id);
    }
  }
  return out;
}

// BR-EXPLORE: raw id membership with string/number tolerance when the id is finite.
function siteIsDiscovered(set, id) {
  if (!set || set.size === 0) return false;
  if (set.has(id)) return true;
  if (typeof id === 'number' && Number.isFinite(id)) return set.has(String(id));
  if (typeof id === 'string' && id !== '' && Number.isFinite(Number(id))) return set.has(Number(id));
  return false;
}

// BR-STORY-S2: relic discovery set from me.rs (snapshot row ids), me.relics (mine id list) or the own snapshot row's rs.
function relicDiscovered(me, snap) {
  const out = new Set();
  const asList = v => (Array.isArray(v) || v instanceof Set ? v : null);
  let list = asList(me?.rs) || asList(me?.relics);
  if (!list && Array.isArray(snap?.p)) {
    const own = snap.p.find(p => p && p.id === me?.id);
    list = asList(own?.rs);
  }
  if (list) for (const id of list) if (typeof id === 'number' && Number.isFinite(id)) out.add(id);
  return out;
}

function relicIsDiscovered(set, id) {
  return !!set && set.size > 0 && set.has(id);
}

// BR-STORY-S2: world-space relic marker: faint gold ground wash, dashed ring with optional pulse, centre diamond
// (gold hidden, heal green with check badge once found). animate=false never reads now (static reduced motion).
function drawRelicMarker(g, x, y, r, { z = 1, now = 0, animate = false, seen = false } = {}) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r <= 0) return;
  const zz = Number.isFinite(z) && z > 0 ? z : 1;
  const ink = FX_TOKENS.ink;
  const gold = FX_TOKENS.level;
  const d = Math.max(10, Math.min(26, r * 0.34));
  g.save();
  g.globalAlpha = seen ? 0.5 : 0.95;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;
  g.fillStyle = rgbaCss(gold, seen ? 0.06 : 0.14);
  g.beginPath();
  g.arc(x, y, r, 0, TWO_PI);
  g.fill();
  if (seen) {
    fxRing(g, x, y, r, { ink, color: FX_TOKENS.heal, inkPx: 5, colorPx: 2, z: zz, alpha: 0.62 });
  } else {
    fxRing(g, x, y, r, { ink, color: gold, inkPx: 5, colorPx: 2, z: zz, alpha: 0.82, dash: [8, 8], dashOffset: 0 });
    if (animate) {
      const pulse = 0.5 + 0.5 * Math.sin((Number.isFinite(now) ? now : 0) * 2 + ((((x + y) % 7) + 7) % 7) * 0.3);
      fxRing(g, x, y, r * (0.92 + 0.1 * pulse), { ink, color: FX_TOKENS.paper, inkPx: 3, colorPx: 1.5, z: zz, alpha: 0.25 + 0.3 * pulse });
    }
  }
  g.beginPath();
  g.moveTo(x, y - d);
  g.lineTo(x + d, y);
  g.lineTo(x, y + d);
  g.lineTo(x - d, y);
  g.closePath();
  g.fillStyle = seen ? FX_TOKENS.heal : gold;
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 3 / zz;
  g.stroke();
  g.strokeStyle = rgbaCss(FX_TOKENS.paper, 0.85);
  g.lineWidth = 1.5 / zz;
  g.beginPath();
  g.moveTo(x - d * 0.45, y - d * 0.1);
  g.lineTo(x - d * 0.05, y - d * 0.5);
  g.stroke();
  if (seen) {
    const bx = x + d * 0.78;
    const by = y + d * 0.78;
    const br = Math.max(6, d * 0.5);
    g.beginPath();
    g.arc(bx, by, br, 0, TWO_PI);
    g.fillStyle = FX_TOKENS.heal;
    g.fill();
    g.strokeStyle = ink;
    g.lineWidth = 2.5 / zz;
    g.stroke();
    g.lineWidth = 2 / zz;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(bx - br * 0.46, by + br * 0.04);
    g.lineTo(bx - br * 0.1, by + br * 0.4);
    g.lineTo(bx + br * 0.5, by - br * 0.36);
    g.stroke();
  }
  g.globalAlpha = 1;
  g.setLineDash([]);
  g.lineDashOffset = 0;
  g.restore();
}

// BR-STORY-S2: world-map relic diamond (gold hidden, heal green with ink check once found).
function drawRelicMapMarker(g, x, y, seen, size = 4) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const d = Number.isFinite(size) && size > 0 ? size : 4;
  g.save();
  g.beginPath();
  g.moveTo(x, y - d);
  g.lineTo(x + d, y);
  g.lineTo(x, y + d);
  g.lineTo(x - d, y);
  g.closePath();
  g.fillStyle = seen ? FX_TOKENS.heal : FX_TOKENS.level;
  g.fill();
  g.strokeStyle = OUTLINE.color;
  g.lineWidth = 1.5;
  g.stroke();
  if (seen) {
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 1.5;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x - d * 0.45, y + d * 0.05);
    g.lineTo(x - d * 0.1, y + d * 0.4);
    g.lineTo(x + d * 0.5, y - d * 0.35);
    g.stroke();
  }
  g.restore();
}

// BR-STORY-S2: local-minimap relic pip (gold diamond hidden, heal diamond once found).
function drawRelicMiniMarker(g, x, y, seen) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const d = 3;
  g.save();
  g.beginPath();
  g.moveTo(x, y - d);
  g.lineTo(x + d, y);
  g.lineTo(x, y + d);
  g.lineTo(x - d, y);
  g.closePath();
  g.fillStyle = seen ? FX_TOKENS.heal : FX_TOKENS.level;
  g.fill();
  g.strokeStyle = FX_TOKENS.ink;
  g.lineWidth = 1;
  g.stroke();
  g.restore();
}

// BR-EXPLORE: world-space site marker: ground ring, token-fill disc with ink keyline and paper highlight, per-type glyph, check badge when discovered.
// animate is !opts.motion (true only when motion is allowed); when false the marker never reads `now`, so geometry and alpha stay static.
function drawSiteMarker(g, x, y, r, st, { z = 1, now = 0, animate = false, seen = false, seed = 0 } = {}) {
  if (!g || !st || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(r) || r <= 0) return;
  const zz = Number.isFinite(z) && z > 0 ? z : 1;
  const t = animate && Number.isFinite(now) ? now : 0;
  const phase = ((((Number.isFinite(seed) ? seed : 0) % 31) + 31) % 31) * 0.2;
  const ink = FX_TOKENS.ink;
  const tr = Math.max(8, Math.min(64, r * 0.38));
  const gs = tr * 0.6;
  g.save();
  g.globalAlpha = seen ? SITE_FADE_ALPHA : 1;
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  g.setLineDash([]);
  g.lineDashOffset = 0;

  // Faint token-tinted ground wash inside the ring (alpha carried by rgbaCss, never a raw colour).
  g.fillStyle = rgbaCss(st.fill, seen ? 0.1 : 0.18);
  g.beginPath();
  g.arc(x, y, r, 0, TWO_PI);
  g.fill();

  if (seen) {
    fxRing(g, x, y, r, { ink, color: st.fill, inkPx: 6, colorPx: 3, z: zz, alpha: 0.86 });
  } else {
    // Undiscovered sites carry a dashed ground ring plus, only when animation is allowed, a gentle pulse ring.
    fxRing(g, x, y, r, { ink, color: st.fill, inkPx: 6, colorPx: 3, z: zz, alpha: 0.86, dash: SITE_RING_DASH, dashOffset: 0 });
    if (animate) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + phase);
      fxRing(g, x, y, r * (1.05 + 0.14 * pulse), { ink, color: FX_TOKENS.level, inkPx: 4, colorPx: 2, z: zz, alpha: 0.4 + 0.35 * pulse });
    }
  }

  // Centre token disc: type fill, ink keyline, paper highlight arc (top-left light).
  g.beginPath();
  g.arc(x, y, tr, 0, TWO_PI);
  g.fillStyle = st.fill;
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 4 / zz;
  g.stroke();
  g.strokeStyle = rgbaCss(FX_TOKENS.paper, 0.85);
  g.lineWidth = 2 / zz;
  g.beginPath();
  g.arc(x, y, tr * 0.72, Math.PI * 1.08, Math.PI * 1.42);
  g.stroke();

  // Per-type vector glyph in ink (shape cue, not colour-only).
  g.fillStyle = ink;
  g.strokeStyle = ink;
  g.lineWidth = 2.5 / zz;
  if (st.glyph === 'arch') {
    // Cave: stone arch with a paper doorway.
    g.beginPath();
    g.moveTo(x - gs * 0.85, y + gs * 0.7);
    g.quadraticCurveTo(x - gs * 0.85, y - gs * 0.4, x, y - gs * 0.9);
    g.quadraticCurveTo(x + gs * 0.85, y - gs * 0.4, x + gs * 0.85, y + gs * 0.7);
    g.closePath();
    g.fill();
    g.fillStyle = FX_TOKENS.paper;
    g.beginPath();
    g.moveTo(x - gs * 0.42, y + gs * 0.7);
    g.quadraticCurveTo(x - gs * 0.42, y - gs * 0.08, x, y - gs * 0.45);
    g.quadraticCurveTo(x + gs * 0.42, y - gs * 0.08, x + gs * 0.42, y + gs * 0.7);
    g.closePath();
    g.fill();
    g.fillStyle = ink;
  } else if (st.glyph === 'pillar') {
    // Ruin: broken columns on a base slab.
    g.fillRect(x - gs * 0.9, y + gs * 0.68, gs * 1.8, gs * 0.22);
    g.fillRect(x - gs * 0.82, y - gs * 0.12, gs * 0.38, gs * 0.8);
    g.beginPath();
    g.moveTo(x - gs * 0.26, y + gs * 0.68);
    g.lineTo(x - gs * 0.26, y - gs * 0.45);
    g.lineTo(x + gs * 0.02, y - gs * 0.92);
    g.lineTo(x + gs * 0.24, y + gs * 0.68);
    g.closePath();
    g.fill();
    g.fillRect(x + gs * 0.4, y + gs * 0.22, gs * 0.38, gs * 0.46);
  } else if (st.glyph === 'wave') {
    // Underwater: three wave lines.
    g.lineCap = 'round';
    for (let k = -1; k <= 1; k++) {
      const yy = y + k * gs * 0.42;
      g.beginPath();
      g.moveTo(x - gs * 0.82, yy);
      g.quadraticCurveTo(x - gs * 0.41, yy - gs * 0.36, x, yy);
      g.quadraticCurveTo(x + gs * 0.41, yy + gs * 0.36, x + gs * 0.82, yy);
      g.stroke();
    }
  } else if (st.glyph === 'palm') {
    // Island: mound with a palm trunk and fronds.
    g.beginPath();
    g.moveTo(x - gs * 0.9, y + gs * 0.72);
    g.quadraticCurveTo(x, y + gs * 0.2, x + gs * 0.9, y + gs * 0.72);
    g.closePath();
    g.fill();
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(x, y + gs * 0.5);
    g.quadraticCurveTo(x - gs * 0.18, y - gs * 0.08, x + gs * 0.06, y - gs * 0.48);
    g.stroke();
    g.beginPath();
    g.moveTo(x + gs * 0.06, y - gs * 0.48);
    g.quadraticCurveTo(x - gs * 0.6, y - gs * 0.95, x - gs * 0.85, y - gs * 0.38);
    g.moveTo(x + gs * 0.06, y - gs * 0.48);
    g.quadraticCurveTo(x + gs * 0.62, y - gs * 0.95, x + gs * 0.88, y - gs * 0.34);
    g.moveTo(x + gs * 0.06, y - gs * 0.48);
    g.quadraticCurveTo(x + gs * 0.12, y - gs * 1.02, x + gs * 0.46, y - gs * 0.98);
    g.stroke();
  }

  // Discovered: check badge in heal green with an ink check (shape cue independent of colour).
  if (seen) {
    const bx = x + tr * 0.78;
    const by = y + tr * 0.78;
    const br = Math.max(7, tr * 0.46);
    g.beginPath();
    g.arc(bx, by, br, 0, TWO_PI);
    g.fillStyle = FX_TOKENS.heal;
    g.fill();
    g.strokeStyle = ink;
    g.lineWidth = 3 / zz;
    g.stroke();
    g.lineWidth = 2.5 / zz;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(bx - br * 0.46, by + br * 0.04);
    g.lineTo(bx - br * 0.1, by + br * 0.4);
    g.lineTo(bx + br * 0.5, by - br * 0.36);
    g.stroke();
  }

  g.globalAlpha = 1;
  g.setLineDash([]);
  g.lineDashOffset = 0;
  g.restore();
}

const ASSIST_DASH = Object.freeze([5, 4]);

// Thin keyed ring around a partner-assisted projectile; static under reduced motion.
function drawAssistMark(g, b, now, z, motion) {
  if (!g || !b || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return;
  const zz = Number.isFinite(z) && z > 0 ? z : 1;
  const r = Number.isFinite(b.r) && b.r > 0 ? b.r : 8;
  const t = Number.isFinite(now) ? now : 0;
  const id = Number.isFinite(b.id) ? b.id : 0;
  const wave = motion ? 0 : Math.sin(t * 6 + id);
  g.save();
  g.beginPath();
  g.arc(b.x, b.y, r * 1.95 + wave * 1.5, 0, TWO_PI);
  g.setLineDash(ASSIST_DASH);
  g.lineDashOffset = motion ? 0 : -t * 18;
  g.lineCap = 'round';
  g.strokeStyle = FX_TOKENS.ink;
  g.lineWidth = 4.5 / zz;
  g.stroke();
  g.strokeStyle = FX_TOKENS.level;
  g.lineWidth = 2 / zz;
  g.stroke();
  g.restore();
}

function emitSparks(renderer, b) {
  renderer.emit(b.x, b.y, 1, [FX_TOKENS.super, FX_TOKENS.ballRed], { spd: 30, up: 40, life: 0.3, size: 3 });
}

// BR-ACTIVITIES: Town Circuit gate ring under the runner (active gate pulses slightly, passed gates dim).
// BR-ACTIVITIES-S2: Grand Circuit gates add a wider concentric ring so multi-town checkpoints read differently.
function drawRaceGate(g, x, y, active, done, now, z = 1, circuit = false) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const s = z || 1;
  g.save();
  g.translate(x, y);
  const rad = (active ? 26 + Math.sin(now * 0.006) * 3 : 18) / s;
  g.lineWidth = (active ? 4 : 3) / s;
  g.strokeStyle = done ? FX_TOKENS.ink : active ? FX_TOKENS.level : FX_TOKENS.paper;
  g.globalAlpha = done ? 0.35 : 0.9;
  g.beginPath();
  g.ellipse(0, 0, rad, rad * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  if (circuit) {
    g.globalAlpha = done ? 0.25 : 0.55;
    g.strokeStyle = active ? FX_TOKENS.magic : FX_TOKENS.ink;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.ellipse(0, 0, rad * 1.7, rad * 0.95, 0, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = done ? 0.35 : 0.9;
  }
  if (active) {
    g.strokeStyle = FX_TOKENS.paper;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.ellipse(0, 0, rad * 0.55, rad * 0.3, 0, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
}

// BR-ACTIVITIES-S2: fishing bobber ring at the water tile beside the angler (pulses brighter while a bite is open).
function drawFishBobber(g, x, y, bite, now, z = 1) {
  if (!g || !Number.isFinite(x) || !Number.isFinite(y)) return;
  const s = z || 1;
  g.save();
  g.translate(x, y);
  const rad = (bite ? 16 + Math.sin(now * 0.01) * 3 : 10) / s;
  g.lineWidth = (bite ? 3.5 : 2) / s;
  g.strokeStyle = bite ? FX_TOKENS.level : FX_TOKENS.paper;
  g.globalAlpha = bite ? 0.95 : 0.6;
  g.beginPath();
  g.ellipse(0, 0, rad, rad * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = FX_TOKENS.paper;
  g.beginPath();
  g.arc(0, 0, 3.5 / s, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

// BR-BASES-S2: one small glyph per placed decoration or crafted art piece; colours come only from FX_TOKENS.
function drawBaseGlyph(g, id, x, y, s) {
  if (typeof id !== 'string' || !id) return;
  g.save();
  g.translate(x, y);
  g.lineWidth = 2 / s;
  g.strokeStyle = FX_TOKENS.ink;
  if (id === 'lantern') {
    g.fillStyle = FX_TOKENS.level;
    g.beginPath();
    g.arc(0, 0, 5 / s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(0, -8 / s);
    g.lineTo(0, -5 / s);
    g.stroke();
  } else if (id === 'cot') {
    g.fillStyle = FX_TOKENS.paper;
    g.fillRect(-7 / s, -2 / s, 14 / s, 5 / s);
    g.strokeRect(-7 / s, -2 / s, 14 / s, 5 / s);
  } else if (id === 'berry-pot') {
    g.fillStyle = FX_TOKENS.ballRed;
    g.beginPath();
    g.arc(0, 1 / s, 5 / s, 0, Math.PI);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = FX_TOKENS.heal;
    g.beginPath();
    g.arc(0, -3 / s, 2.4 / s, 0, Math.PI * 2);
    g.fill();
  } else if (id === 'banner') {
    g.fillStyle = FX_TOKENS.captureRed;
    g.beginPath();
    g.moveTo(-4 / s, -7 / s);
    g.lineTo(7 / s, -4 / s);
    g.lineTo(-4 / s, 0);
    g.closePath();
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(-4 / s, -7 / s);
    g.lineTo(-4 / s, 8 / s);
    g.stroke();
  } else if (id === 'signpost') {
    g.fillStyle = FX_TOKENS.paper;
    g.fillRect(-6 / s, -6 / s, 12 / s, 6 / s);
    g.strokeRect(-6 / s, -6 / s, 12 / s, 6 / s);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, 8 / s);
    g.stroke();
  } else if (id === 'windchime') {
    g.strokeStyle = FX_TOKENS.paper;
    g.beginPath();
    g.moveTo(-3 / s, -3 / s);
    g.lineTo(-3 / s, 6 / s);
    g.moveTo(2 / s, -5 / s);
    g.lineTo(2 / s, 4 / s);
    g.stroke();
    g.fillStyle = FX_TOKENS.shield;
    g.beginPath();
    g.arc(-3 / s, 6 / s, 1.8 / s, 0, Math.PI * 2);
    g.arc(2 / s, 4 / s, 1.8 / s, 0, Math.PI * 2);
    g.fill();
  } else if (id === 'herb-garden') {
    g.fillStyle = FX_TOKENS.heal;
    g.beginPath();
    g.ellipse(-4 / s, 0, 4 / s, 2.4 / s, -0.6, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.ellipse(4 / s, 0, 4 / s, 2.4 / s, 0.6, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.beginPath();
    g.moveTo(0, -1 / s);
    g.lineTo(0, 7 / s);
    g.stroke();
  } else if (id === 'training-post') {
    g.fillStyle = FX_TOKENS.buff;
    g.beginPath();
    g.moveTo(0, -7 / s);
    g.lineTo(6 / s, 0);
    g.lineTo(0, 7 / s);
    g.lineTo(-6 / s, 0);
    g.closePath();
    g.fill();
    g.stroke();
  } else if (id === 'hearth-stone') {
    g.fillStyle = FX_TOKENS.super;
    g.beginPath();
    g.arc(0, 2 / s, 5 / s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = FX_TOKENS.level;
    g.beginPath();
    g.moveTo(0, -7 / s);
    g.lineTo(3 / s, -1 / s);
    g.lineTo(-3 / s, -1 / s);
    g.closePath();
    g.fill();
  } else if (id === 'watch-bell') {
    g.fillStyle = FX_TOKENS.level;
    g.beginPath();
    g.arc(0, 0, 5 / s, Math.PI, 0);
    g.lineTo(6 / s, 5 / s);
    g.lineTo(-6 / s, 5 / s);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = FX_TOKENS.ink;
    g.beginPath();
    g.arc(0, 6 / s, 1.6 / s, 0, Math.PI * 2);
    g.fill();
  } else {
    g.fillStyle = FX_TOKENS.buff;
    g.beginPath();
    g.arc(0, 0, 4 / s, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

// BR-BASES: camp marker under entities; dashed radius ring, tent glyph, base decoration glyphs (up to four)
// and crafted art glyphs from the row's campC list (up to four).
function drawBaseMarker(g, b, now, z = 1, crafts = null) {
  if (!g || !Number.isFinite(b.x) || !Number.isFinite(b.y)) return;
  const s = z || 1,
    r = Number.isFinite(b.r) && b.r > 0 ? b.r : 150;
  g.save();
  g.translate(b.x, b.y);
  g.globalAlpha = 0.35;
  g.strokeStyle = FX_TOKENS.paper;
  g.lineWidth = 2 / s;
  if (typeof g.setLineDash === 'function') g.setLineDash([10 / s, 8 / s]);
  g.beginPath();
  g.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  if (typeof g.setLineDash === 'function') g.setLineDash([]);
  g.globalAlpha = 0.9;
  g.fillStyle = FX_TOKENS.level;
  g.strokeStyle = FX_TOKENS.ink;
  g.lineWidth = 2 / s;
  g.beginPath();
  g.moveTo(0, -24 / s);
  g.lineTo(22 / s, 8 / s);
  g.lineTo(-22 / s, 8 / s);
  g.closePath();
  g.fill();
  g.stroke();
  const baseList = Array.isArray(b.d) ? b.d : [];
  for (let i = 0; i < 4; i++) {
    const a = (Math.PI * 2 * i) / 4 + Math.PI / 4;
    const gx = (Math.cos(a) * 34) / s,
      gy = (Math.sin(a) * 20) / s;
    if (i < baseList.length) drawBaseGlyph(g, baseList[i], gx, gy, s);
    else if (i < 4 && baseList.length === 0) {
      // No decorations placed yet: keep the four empty dot sockets so an undecorated camp still reads as a camp.
      g.fillStyle = FX_TOKENS.buff;
      g.beginPath();
      g.arc(gx, gy, 2.5 / s, 0, Math.PI * 2);
      g.fill();
    }
  }
  const craftList = Array.isArray(crafts) ? crafts : [];
  for (let i = 0; i < 4 && i < craftList.length; i++) {
    const a = (Math.PI * 2 * i) / 4;
    drawBaseGlyph(g, craftList[i], (Math.cos(a) * 54) / s, (Math.sin(a) * 32) / s, s);
  }
  g.restore();
}

// BR-BASES-S2: active camp defense marker; dashed danger ring and one pip per wave (cleared waves filled).
function drawDefenseMarker(g, def, now, z = 1) {
  if (!g || !def || !Number.isFinite(def.x) || !Number.isFinite(def.y)) return;
  const s = z || 1,
    r = Number.isFinite(def.r) && def.r > 0 ? def.r : 190;
  g.save();
  g.translate(def.x, def.y);
  g.globalAlpha = 0.4;
  g.strokeStyle = FX_TOKENS.danger;
  g.lineWidth = 3 / s;
  if (typeof g.setLineDash === 'function') g.setLineDash([12 / s, 8 / s]);
  g.beginPath();
  g.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  if (typeof g.setLineDash === 'function') g.setLineDash([]);
  g.globalAlpha = 0.9;
  const waves = Math.max(1, Math.min(6, Number.isFinite(def.waves) ? def.waves : 3));
  const cur = Number.isFinite(def.wave) ? def.wave : 0;
  for (let i = 0; i < waves; i++) {
    const px = (-(waves - 1) * 12 + i * 24) / s;
    g.fillStyle = i < cur ? FX_TOKENS.dangerHot : FX_TOKENS.paper;
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.arc(px, -34 / s, 6 / s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  g.restore();
}

// BR-COOP / BR-COOP-S2: expedition ground ring with one pip per room (cleared rooms filled), the current room
// center ring (site for room 1, drifted for later rooms), a raid-gold ring for charters and a boss diamond while
// the boss leader is alive. Colours come only from FX_TOKENS.
function drawExpeditionMarker(g, ex, now, z = 1) {
  if (!g || !ex || !Number.isFinite(ex.x) || !Number.isFinite(ex.y)) return;
  const s = z || 1,
    r = Number.isFinite(ex.r) && ex.r > 0 ? ex.r : 300;
  const raid = ex.raid === 1;
  g.save();
  g.translate(ex.x, ex.y);
  g.globalAlpha = raid ? 0.42 : 0.32;
  g.strokeStyle = raid ? FX_TOKENS.buff : FX_TOKENS.magic;
  g.lineWidth = (raid ? 4 : 3) / s;
  if (typeof g.setLineDash === 'function') g.setLineDash([14 / s, 10 / s]);
  g.beginPath();
  g.ellipse(0, 0, r, r * 0.55, 0, 0, Math.PI * 2);
  g.stroke();
  if (typeof g.setLineDash === 'function') g.setLineDash([]);
  g.globalAlpha = 0.9;
  const rooms = Math.max(1, Math.min(6, Number.isFinite(ex.rooms) ? ex.rooms : Number.isFinite(ex.waves) ? ex.waves : 3));
  const cur = Number.isFinite(ex.room) ? ex.room : Number.isFinite(ex.wave) ? ex.wave : 0;
  for (let i = 0; i < rooms; i++) {
    const px = (-(rooms - 1) * 12 + i * 24) / s;
    g.fillStyle = i < cur ? (raid ? FX_TOKENS.buff : FX_TOKENS.level) : FX_TOKENS.paper;
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.arc(px, 0, 7 / s, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }
  const ox = (Number.isFinite(ex.rx) ? ex.rx : ex.x) - ex.x,
    oy = (Number.isFinite(ex.ry) ? ex.ry : ex.y) - ex.y;
  if (ox || oy) {
    g.globalAlpha = 0.5;
    g.strokeStyle = FX_TOKENS.level;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.ellipse(ox, oy, 96, 56, 0, 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 0.9;
  }
  if (ex.boss) {
    const k = 10 / s;
    g.fillStyle = FX_TOKENS.danger;
    g.strokeStyle = FX_TOKENS.ink;
    g.lineWidth = 2 / s;
    g.beginPath();
    g.moveTo(ox, oy - k);
    g.lineTo(ox + k, oy);
    g.lineTo(ox, oy + k);
    g.lineTo(ox - k, oy);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.restore();
}
