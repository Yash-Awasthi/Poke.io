// Integration contracts for the V1 art-direction modules: Node import hygiene, export names, terrain tile keys,
// shared shadow/ink aliases, FX tables and the legacy feedback exports. Missing modules are reported by path.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = p => path.relative(ROOT, p).split(path.sep).join('/');
const abs = r => path.join(ROOT, ...r.split('/'));

const REQUIRED_MODULES = [
  'public/js/tokens.js',
  'public/js/terrain-palette.js',
  'public/js/terrain-tiles.js',
  'public/js/env-theme.js',
  'public/js/sprite-style.js',
  'public/js/fx-theme.js',
  'public/js/art/geom.js',
  'public/js/art/props.js',
  'public/js/art/mons.js',
  'public/js/art/fx.js',
];

const TOKENS_REQUIRED = [
  'CSS_VARS',
  'COLORS',
  'SPACE',
  'TYPE_SCALE',
  'RADIUS',
  'BORDER',
  'OUTLINE',
  'SHADOW',
  'MOTION',
  'TYPE_UI',
  'STATUS_UI',
  'TYPE_STYLE',
  'TYPE_VARS',
  'CONTRAST',
  'THEME',
  'cssVars',
  'cssTokens',
  'cssVar',
  'token',
  'parseColor',
  'toHex',
  'luminance',
  'contrastRatio',
  'composite',
  'rgba',
  'mix',
  'typeUi',
  'statusUi',
  'typeStyle',
  'typeColor',
  'paintType',
  'clearType',
];

const SPRITE_REQUIRED = [
  'SPRITE_STYLE',
  'LIGHT',
  'PULSE_MAX_HZ',
  'SPR_TREATMENT_VERSION',
  'zFor',
  'bucketFor',
  'spriteScale',
  'snapAnchor',
  'darkGroundFor',
  'rimAlphaFor',
  'shadowFor',
  'statusRingFor',
  'flashGate',
  'modulationFor',
  'glintAlpha',
  'depthOrder',
];

const FX_REQUIRED = [
  'FX_TOKENS',
  'FX_STROKE',
  'FX_SHADOW',
  'FX_TEXT',
  'FX_FLASH',
  'FX_CAPS',
  'FX_LIFE',
  'FX_LIGHT',
  'FX_STATUS',
  'TYPE_FX',
  'FX_CLASS',
  'fxColors',
  'typeCode',
  'lifeFor',
  'alphaAt',
  'easeOutCubic',
  'easeOutQuad',
  'pulse',
  'damageStyle',
  'textStyle',
  'labelTier',
  'particleBudget',
  'damageSlots',
  'safeRect',
  'fxTier',
  'pushCapped',
];

const EXACT_CONTRACTS = [
  ['public/js/tokens.js', TOKENS_REQUIRED],
  ['public/js/art/geom.js', ['rng', 'star', 'zigzag']],
  ['public/js/art/props.js', ['makeCenter', 'makeGym', 'drawTown', 'miniTownColor']],
  ['public/js/art/mons.js', ['monShadow', 'outlineCanvas', 'fallbackMon', 'tailSprite']],
  ['public/js/art/fx.js', ['drawBall', 'drawOrb', 'drawZone', 'drawZoneRing', 'drawProj', 'drawMelee', 'drawFxList', 'drawParticles']],
  ['public/js/sprite-style.js', SPRITE_REQUIRED],
  ['public/js/fx-theme.js', FX_REQUIRED],
];

const PALETTE_EXPORT_NAMES = ['TERRAIN_PALETTES', 'GROUND_PALETTE', 'GROUND_PALETTES', 'PALETTE', 'PALETTES', 'TERRAIN_PALETTE', 'GROUNDS'];

const RETIRED_INK = ['#141d18', '#1b1626', '#1b1630', '#202020'];
const FX_RETIRED = ['#383838', '#e83838'];

const HEAD_LIFE_KEYS = [
  'ball',
  'free',
  'catch',
  'raid',
  'melee',
  'aoe',
  'quake',
  'self',
  'shield',
  'weather',
  'beam',
  'strike',
  'boom',
  'zone',
  'pop',
  'dmg',
  'ko',
  'evo',
  'lvl',
  'stat',
  'txt',
  'form',
];
const LIFE_VALUES = {
  ball: 0.4,
  free: 0.55,
  catch: 1.6,
  raid: 1.6,
  melee: 0.28,
  aoe: 0.45,
  quake: 0.7,
  self: 0.6,
  shield: 0.4,
  weather: 1.2,
  beam: 0.32,
  strike: 0.5,
  boom: 0.6,
  zone: 0.3,
  pop: 0.3,
  dmg: 0.9,
  ko: 0.9,
  evo: 1.4,
  lvl: 1.2,
  stat: 0.8,
  form: 1.4,
};
const FX_CAP_VALUES = {
  shapes: 48,
  priorityShapes: 16,
  labels: 32,
  priorityLabels: 8,
  labelSlots: 6,
  partsHigh: 1000,
  partsLow: 400,
  perEvent: 24,
  emitPerFrame: 240,
  trails: 6,
  trailReduced: 3,
  detailedProj: 24,
  drawnProj: 96,
  detailedZones: 12,
  drawnZones: 64,
  fullOrbs: 48,
  drawnOrbs: 96,
  entities: 48,
  weatherHigh: 160,
  weatherLow: 50,
  nightLights: 20,
  mapEntries: 256,
  backlog: 96,
  dialogQ: 12,
};

const loaded = new Map();

async function load(moduleRel) {
  if (loaded.has(moduleRel)) return loaded.get(moduleRel);
  const file = abs(moduleRel);
  let entry;
  if (!fs.existsSync(file)) entry = { ok: false, error: 'file missing' };
  else {
    try {
      entry = { ok: true, mod: await import(pathToFileURL(file).href) };
    } catch (err) {
      entry = { ok: false, error: err?.message || String(err) };
    }
  }
  loaded.set(moduleRel, entry);
  return entry;
}

function artDirFiles() {
  const dir = abs('public/js/art');
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter(name => name.endsWith('.js'))
    .map(name => `public/js/art/${name}`);
}

function hasOwn(obj, key) {
  return obj !== null && obj !== undefined && Object.prototype.hasOwnProperty.call(obj, key);
}

function preview(value) {
  if (typeof value === 'function') return '[function]';
  try {
    const s = JSON.stringify(value);
    return s === undefined ? String(value) : s.length > 80 ? `${s.slice(0, 77)}...` : s;
  } catch {
    return String(value);
  }
}

function failureBlock(title, list) {
  return `${title}:\n${list.map(s => `  - ${s}`).join('\n')}`;
}

function stripComments(src) {
  let out = '';
  let i = 0;
  const n = src.length;
  let quote = '';
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\') {
        out += next === undefined ? '' : next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = '';
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    if (ch === '/' && next === '/') {
      const end = src.indexOf('\n', i + 2);
      i = end === -1 ? n : end;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') quote = ch;
    out += ch;
    i++;
  }
  return out;
}

function importSpecs(src) {
  const specs = [];
  const re = /(?:from\s*|import\s*\(\s*|import\s+)(['"])([^'"]+)\1/g;
  let m;
  while ((m = re.exec(src))) specs.push(m[2]);
  return specs;
}

function localImports(moduleRel, src) {
  const full = abs(moduleRel);
  const out = [];
  for (const spec of importSpecs(src)) {
    if (!spec.startsWith('.')) continue;
    const target = path.resolve(path.dirname(full), spec);
    if (fs.existsSync(target)) out.push(rel(target));
  }
  return out;
}

const ALIAS_MODULES = ['public/js/tokens.js', 'public/js/sprite-style.js', 'public/js/env-theme.js', 'public/js/terrain-palette.js', 'public/js/fx-theme.js'];

function localShadowVector(src) {
  const dx = /\bdx\s*[:=]\s*0*\.18\b/.exec(src);
  const dy = /\bdy\s*[:=]\s*1\.10?\b/.exec(src);
  if (dx && dy) return `${dx[0]} + ${dy[0]}`;
  const a = [...src.matchAll(/(?<![\d.])0\.18(?!\d)/g)].map(m => m.index);
  const b = [...src.matchAll(/(?<![\d.])1\.10?(?!\d)/g)].map(m => m.index);
  for (const i of a) for (const j of b) if (Math.abs(i - j) < 200) return '0.18/1.10 pair';
  return null;
}

function collectKeys(value, out = new Set(), depth = 0, seen = new Set()) {
  if (!value || typeof value !== 'object' || depth > 3 || seen.has(value)) return out;
  seen.add(value);
  for (const [k, v] of Object.entries(value)) {
    out.add(k);
    if (v && typeof v === 'object' && !Array.isArray(v)) collectKeys(v, out, depth + 1, seen);
  }
  return out;
}

function checkAliasValues(label, obj, failures, OUTLINE, SHADOW, depth = 0, seen = new Set()) {
  if (!obj || typeof obj !== 'object' || depth > 3 || seen.has(obj)) return;
  seen.add(obj);
  const groundRgb = SHADOW && SHADOW.ground ? SHADOW.ground.rgb : null;
  const groundRe = Array.isArray(groundRgb) ? new RegExp(`^rgba?\\(\\s*${groundRgb[0]}\\s*,\\s*${groundRgb[1]}\\s*,\\s*${groundRgb[2]}\\b`) : null;
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      checkAliasValues(`${label}.${k}`, v, failures, OUTLINE, SHADOW, depth + 1, seen);
      continue;
    }
    const darkKey = /(^|[_.])(ink_?dark|dark_?ink|ink_?on_?dark)$/i.test(k);
    const inkKey = !darkKey && /(^|[_.])ink$/i.test(k);
    const shadowKey = /(^|[_.])(shadow|shadow_?color|shadow_?hex)$/i.test(k);
    const shadowRgbKey = /(^|[_.])shadow_?rgb$/i.test(k);
    const voidKey = /world_?void$/i.test(k);
    if (typeof v === 'string') {
      if (darkKey && OUTLINE && OUTLINE.darkColor && v !== OUTLINE.darkColor) failures.push(`${label}.${k} = ${JSON.stringify(v)} must alias OUTLINE.darkColor ${OUTLINE.darkColor}`);
      else if (inkKey && OUTLINE && OUTLINE.color && v !== OUTLINE.color) failures.push(`${label}.${k} = ${JSON.stringify(v)} must alias OUTLINE.color ${OUTLINE.color}`);
      else if (shadowKey && SHADOW && SHADOW.color && v !== SHADOW.color && !(groundRe && groundRe.test(v))) {
        failures.push(`${label}.${k} = ${JSON.stringify(v)} must alias SHADOW.color ${SHADOW.color} or SHADOW.ground rgba(${Array.isArray(groundRgb) ? groundRgb.join(',') : '?'}, alpha)`);
      } else if (voidKey && v.toLowerCase() !== '#54806c') failures.push(`${label}.${k} = ${JSON.stringify(v)} must equal world void #54806c`);
    } else if (shadowRgbKey && Array.isArray(v) && Array.isArray(groundRgb) && (v.length !== groundRgb.length || v.some((n, i) => n !== groundRgb[i]))) {
      failures.push(`${label}.${k} = ${preview(v)} must alias SHADOW.ground.rgb ${preview(groundRgb)}`);
    }
  }
}

function retiredHexFailures(moduleRels, failures) {
  const seen = new Set();
  for (const moduleRel of moduleRels) {
    const file = abs(moduleRel);
    if (!fs.existsSync(file)) continue;
    const src = stripComments(fs.readFileSync(file, 'utf8'));
    const banned = new Set(RETIRED_INK);
    if (moduleRel === 'public/js/fx-theme.js' || moduleRel === 'public/js/art/fx.js') for (const h of FX_RETIRED) banned.add(h);
    const re = /(['"`])(#[0-9a-fA-F]{6})\1/g;
    let m;
    while ((m = re.exec(src))) {
      const hex = m[2].toLowerCase();
      if (!banned.has(hex)) continue;
      const key = `${moduleRel}|${hex}`;
      if (seen.has(key)) continue;
      seen.add(key);
      failures.push(`${moduleRel}: uses retired ink hex ${hex}`);
    }
  }
}

function makeCtx(canvas) {
  const gradient = { addColorStop() {} };
  const base = {
    canvas,
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    imageSmoothingEnabled: true,
    font: '10px monospace',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineDashOffset: 0,
    shadowBlur: 0,
    shadowColor: 'rgba(0, 0, 0, 0)',
    measureText: () => ({ width: 0 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createConicGradient: () => gradient,
    createPattern: () => null,
    getLineDash: () => [],
    setLineDash: () => {},
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    getImageData: (x, y, w, h) => {
      const ww = Number.isFinite(w) ? Math.max(0, Math.floor(w)) : canvas.width;
      const hh = Number.isFinite(h) ? Math.max(0, Math.floor(h)) : canvas.height;
      return { width: ww, height: hh, data: new Uint8ClampedArray(ww * hh * 4) };
    },
    createImageData: (w, h) => {
      const ww = Number.isFinite(w) ? Math.max(0, Math.floor(w)) : canvas.width;
      const hh = Number.isFinite(h) ? Math.max(0, Math.floor(h)) : canvas.height;
      return { width: ww, height: hh, data: new Uint8ClampedArray(ww * hh * 4) };
    },
    isPointInPath: () => false,
    isPointInStroke: () => false,
  };
  return new Proxy(base, {
    get(target, prop, receiver) {
      if (typeof prop === 'symbol') return Reflect.get(target, prop, receiver);
      if (Object.prototype.hasOwnProperty.call(target, prop)) return target[prop];
      const noop = () => {};
      target[prop] = noop;
      return noop;
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}

function makeCanvas(width = 300, height = 150) {
  return {
    width,
    height,
    _ctx: null,
    getContext() {
      if (!this._ctx) this._ctx = makeCtx(this);
      return this._ctx;
    },
    toDataURL() {
      return 'data:,';
    },
  };
}

function withDocStub(fn) {
  const had = hasOwn(globalThis, 'document');
  const prev = globalThis.document;
  globalThis.document = {
    createElement: () => makeCanvas(),
    createElementNS: () => makeCanvas(),
    documentElement: { dataset: {} },
  };
  try {
    return fn();
  } finally {
    if (had) globalThis.document = prev;
    else delete globalThis.document;
  }
}

function pairEntries(value) {
  if (value instanceof Map) return [...value.entries()];
  if (value && typeof value === 'object') return Object.entries(value);
  return [];
}

function tileIdOf(key, T) {
  if (typeof key === 'number') return Number.isInteger(key) ? key : null;
  if (typeof key === 'string') {
    if (/^\d+$/.test(key)) return Number(key);
    if (hasOwn(T, key)) return T[key];
  }
  return null;
}

function buildTilesFrom(mod) {
  const attempts = [];
  if (typeof mod.buildTiles === 'function') attempts.push(() => mod.buildTiles(makeCanvas));
  if (typeof mod.makeTiles === 'function') {
    attempts.push(() => {
      let tiles = mod.makeTiles(makeCanvas);
      if (typeof mod.makeBiomeTiles === 'function') {
        let res;
        try {
          res = mod.makeBiomeTiles(tiles, makeCanvas);
        } catch (err) {
          if (!(err instanceof TypeError)) throw err;
          res = mod.makeBiomeTiles(tiles);
        }
        if (res && typeof res === 'object' && res !== tiles) tiles = res;
      }
      return tiles;
    });
  }
  let lastErr = null;
  for (const fn of attempts) {
    try {
      const out = withDocStub(fn);
      const tiles = out && typeof out === 'object' && out.tiles && typeof out.tiles === 'object' ? out.tiles : out;
      if (tiles && typeof tiles === 'object' && pairEntries(tiles).length) return tiles;
    } catch (err) {
      lastErr = err;
    }
  }
  if (lastErr) throw lastErr;
  return null;
}

function staticTileEvidence(moduleRel, mod, T, headIds) {
  const specs = mod && mod.TILE_SPECS;
  if (specs && typeof specs === 'object') {
    const ids = new Set();
    for (const [k, spec] of pairEntries(specs)) {
      const fromKey = tileIdOf(k, T);
      const fromSpec = spec && typeof spec === 'object' ? tileIdOf(spec.id ?? spec.key ?? '', T) : null;
      const id = fromKey === null ? fromSpec : fromKey;
      if (id !== null) ids.add(id);
    }
    const missing = headIds.filter(id => !ids.has(id));
    if (!missing.length) return { ok: true, note: `tile keys verified from exported TILE_SPECS in ${moduleRel}` };
  }
  const file = abs(moduleRel);
  if (!fs.existsSync(file)) return { ok: false, note: `${moduleRel} missing` };
  const src = stripComments(fs.readFileSync(file, 'utf8'));
  const names = Object.keys(T);
  const missing = names.filter(name => !new RegExp(`\\bT\\.${name}\\b`).test(src));
  if (!missing.length) return { ok: true, note: `all 25 T.<name> tile keys referenced in ${moduleRel} source` };
  return { ok: false, note: `${moduleRel} static evidence missing tile keys: ${missing.join(', ')}` };
}

function checkMinimap(minimap, T, headIds, names, problems) {
  const byId = new Map();
  for (const [k, v] of Object.entries(minimap)) {
    const id = tileIdOf(k, T);
    if (id === null) {
      problems.push(`TERRAIN_MINIMAP has non-tile key ${JSON.stringify(k)}`);
      continue;
    }
    byId.set(id, v);
  }
  const missing = headIds.filter(id => !byId.has(id));
  const extra = [...byId.keys()].filter(id => !headIds.includes(id));
  if (missing.length) problems.push(`TERRAIN_MINIMAP missing tile ids: ${missing.map(id => `${names[id]}(${id})`).join(', ')}`);
  if (extra.length) problems.push(`TERRAIN_MINIMAP has extra tile ids: ${extra.join(', ')}`);
  if (Object.keys(minimap).length !== 25) problems.push(`TERRAIN_MINIMAP must have 25 entries, got ${Object.keys(minimap).length}`);
  for (const [id, v] of byId) {
    if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) problems.push(`TERRAIN_MINIMAP.${names[id] || id} must be a 6-digit #rrggbb hex, got ${JSON.stringify(v)}`);
  }
  const canonical = { GRASS: '#9cbd84', FLOWER: '#9cbd84', TREE: '#54806c', WATER: '#527d8c', LAVA: '#a84a44', HOUSE: '#7189a6', BUILD: '#c07a5c' };
  for (const [name, hex] of Object.entries(canonical)) {
    const id = T[name];
    if (!byId.has(id)) continue;
    const got = String(byId.get(id)).toLowerCase();
    if (got !== hex) problems.push(`TERRAIN_MINIMAP.${name} should be ${hex} (spec §4.4), got ${JSON.stringify(byId.get(id))}`);
  }
}

function checkMiniRgb(value, T, headIds, problems) {
  if (value === undefined || value === null) return;
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    if (value.length < headIds.length) problems.push(`MINI_RGB table has length ${value.length}, expected at least ${headIds.length}`);
    return;
  }
  if (typeof value !== 'object') {
    problems.push(`MINI_RGB must be an object/array colour table, got ${typeof value}`);
    return;
  }
  const ids = new Set();
  for (const [k, v] of Object.entries(value)) {
    const id = tileIdOf(k, T);
    if (id !== null) ids.add(id);
    const ok = typeof v === 'number' ? v >= 0 && v <= 0xffffff : Array.isArray(v) && v.length >= 3 && v.slice(0, 3).every(n => Number.isInteger(n) && n >= 0 && n <= 255);
    if (!ok) problems.push(`MINI_RGB.${k} is not a packed colour or [r,g,b]: ${preview(v)}`);
  }
  const missing = headIds.filter(id => !ids.has(id));
  if (missing.length) problems.push(`MINI_RGB missing tile ids: ${missing.join(', ')}`);
}

function checkPaletteTable(name, table, T, problems) {
  const expected = { GRASS: '#9cbd84', WATER: '#527d8c', LAVA: '#a84a44', SNOW: '#e8edf0', PATH: '#c8ad8d' };
  const baseOf = p => (Array.isArray(p) ? p[0] : p && typeof p === 'object' ? (p.base ?? p.b) : typeof p === 'string' ? p : null);
  for (const [ground, hex] of Object.entries(expected)) {
    const entry = hasOwn(table, ground) ? table[ground] : table[T[ground]];
    if (entry === undefined) {
      problems.push(`ground palette table ${name} missing ${ground}`);
      continue;
    }
    const base = baseOf(entry);
    if (typeof base !== 'string') problems.push(`ground palette table ${name}.${ground} has no base colour (got ${preview(entry)})`);
    else if (base.toLowerCase() !== hex) problems.push(`ground palette table ${name}.${ground} base should be ${hex} (spec §4.2), got ${JSON.stringify(base)}`);
  }
}

test('V1 art modules exist and import in Node without DOM globals', async () => {
  assert.equal(typeof globalThis.document, 'undefined', 'test process starts without a DOM document');
  assert.equal(typeof globalThis.window, 'undefined', 'test process starts without a DOM window');
  const names = [...REQUIRED_MODULES];
  for (const f of artDirFiles()) if (!names.includes(f)) names.push(f);
  const failures = [];
  for (const moduleRel of names) {
    const entry = await load(moduleRel);
    if (!entry.ok) {
      failures.push(`${moduleRel}: ${entry.error}`);
      continue;
    }
    if (typeof globalThis.document !== 'undefined' || typeof globalThis.window !== 'undefined') failures.push(`${moduleRel}: leaked a DOM global during import`);
  }
  for (const moduleRel of names) {
    const file = abs(moduleRel);
    if (!fs.existsSync(file)) continue;
    const src = stripComments(fs.readFileSync(file, 'utf8'));
    const filterHits = [];
    const re = /\.filter\s*=\s*([^;\n]+)/g;
    let m;
    while ((m = re.exec(src))) {
      const value = m[1].trim().replace(/^['"`]|['"`]$/g, '');
      if (value !== 'none') filterHits.push(m[0].trim());
    }
    if (filterHits.length) failures.push(`${moduleRel}: canvas filter use (${filterHits.join('; ')})`);
  }
  assert.equal(failures.length, 0, failureBlock('module import/hygiene failures', failures));
});

test('V1 art modules export their contract names', async () => {
  const problems = [];
  for (const [moduleRel, required] of EXACT_CONTRACTS) {
    const entry = await load(moduleRel);
    if (!entry.ok) {
      problems.push(`${moduleRel}: module unavailable (${entry.error})`);
      continue;
    }
    const missing = required.filter(name => !hasOwn(entry.mod, name) || entry.mod[name] === undefined);
    if (missing.length) problems.push(`${moduleRel}: missing exports: ${missing.join(', ')}`);
  }

  const sprite = await load('public/js/sprite-style.js');
  if (sprite.ok) {
    if (hasOwn(sprite.mod, 'PULSE_MAX_HZ') && sprite.mod.PULSE_MAX_HZ !== 3) problems.push(`public/js/sprite-style.js: PULSE_MAX_HZ must be 3 (got ${JSON.stringify(sprite.mod.PULSE_MAX_HZ)})`);
    if (hasOwn(sprite.mod, 'SPR_TREATMENT_VERSION') && sprite.mod.SPR_TREATMENT_VERSION !== 1)
      problems.push(`public/js/sprite-style.js: SPR_TREATMENT_VERSION must be 1 (got ${JSON.stringify(sprite.mod.SPR_TREATMENT_VERSION)})`);
  }

  const terrainPalette = await load('public/js/terrain-palette.js');
  if (!terrainPalette.ok) problems.push(`public/js/terrain-palette.js: module unavailable (${terrainPalette.error})`);
  else {
    const mod = terrainPalette.mod;
    for (const name of ['TERRAIN_MINIMAP', 'BASE_OF_BIOME', 'EDGE']) if (!hasOwn(mod, name) || mod[name] === undefined) problems.push(`public/js/terrain-palette.js: missing export ${name}`);
    if (!PALETTE_EXPORT_NAMES.some(n => mod[n] && typeof mod[n] === 'object'))
      problems.push(`public/js/terrain-palette.js: missing ground palette table export (one of ${PALETTE_EXPORT_NAMES.join(', ')})`);
    for (const name of Object.keys(mod))
      if (/VERSION/i.test(name) && typeof mod[name] !== 'number') problems.push(`public/js/terrain-palette.js: ${name} must be a number (got ${preview(mod[name])})`);
  }

  const terrainTileMods = ['public/js/terrain-tiles.js'];
  if (fs.existsSync(abs('public/js/art/tiles.js'))) terrainTileMods.push('public/js/art/tiles.js');
  for (const moduleRel of terrainTileMods) {
    const entry = await load(moduleRel);
    if (!entry.ok) {
      problems.push(`${moduleRel}: module unavailable (${entry.error})`);
      continue;
    }
    const mod = entry.mod;
    if (typeof mod.edgeRects !== 'function') problems.push(`${moduleRel}: missing export edgeRects (function)`);
    if (typeof mod.makeTiles !== 'function' && typeof mod.buildTiles !== 'function') problems.push(`${moduleRel}: missing export makeTiles or buildTiles (function)`);
    for (const name of Object.keys(mod)) if (/VERSION/i.test(name) && typeof mod[name] !== 'number') problems.push(`${moduleRel}: ${name} must be a number (got ${preview(mod[name])})`);
  }
  if (terrainPalette.ok) {
    const tt = await load('public/js/terrain-tiles.js');
    if (tt.ok && hasOwn(terrainPalette.mod, 'TERRAIN_VERSION') && hasOwn(tt.mod, 'TERRAIN_VERSION') && terrainPalette.mod.TERRAIN_VERSION !== tt.mod.TERRAIN_VERSION)
      problems.push(`TERRAIN_VERSION mismatch: terrain-palette.js ${terrainPalette.mod.TERRAIN_VERSION} vs terrain-tiles.js ${tt.mod.TERRAIN_VERSION}`);
  }

  const env = await load('public/js/env-theme.js');
  if (!env.ok) problems.push(`public/js/env-theme.js: module unavailable (${env.error})`);
  else {
    const mod = env.mod;
    if (typeof mod.townTier !== 'function') problems.push('public/js/env-theme.js: missing export townTier (function)');
    else {
      try {
        const tiers = [
          { league: true, gyms: [], village: false },
          { league: false, gyms: [['x', 'fire']], village: false },
          { league: false, gyms: [], village: true },
          { league: false, gyms: [], village: false },
        ].map(t => mod.townTier(t));
        if (tiers.some(v => typeof v !== 'string') || new Set(tiers).size !== 4)
          problems.push(`public/js/env-theme.js: townTier must classify league/gym/village/town into 4 distinct names (got ${JSON.stringify(tiers)})`);
      } catch (err) {
        problems.push(`public/js/env-theme.js: townTier threw: ${err?.message || err}`);
      }
    }
    const keys = new Set(Object.keys(mod));
    for (const v of Object.values(mod)) if (v && typeof v === 'object') collectKeys(v, keys);
    if (![...keys].some(k => /(buil|center|gym|village|town|label|glow|emblem)/i.test(k)))
      problems.push('public/js/env-theme.js: no building/town constant found among exports or nested keys (spec §5)');
    if (![...keys].some(k => /orb/i.test(k))) problems.push('public/js/env-theme.js: no orb constants found among exports or nested keys (spec §5.3)');
    for (const fn of ['orbPulse', 'townPulse']) {
      if (typeof mod[fn] !== 'function') continue;
      try {
        if (mod[fn](1, {}) !== 0) problems.push(`public/js/env-theme.js: ${fn}(...) must return 0 in V1 (got ${preview(mod[fn](1, {}))})`);
      } catch (err) {
        problems.push(`public/js/env-theme.js: ${fn} threw: ${err?.message || err}`);
      }
    }
  }

  assert.equal(problems.length, 0, failureBlock('export contract problems', problems));
});

test('terrain tile table matches HEAD T keys, frame contract and minimap', async t => {
  const sim = await import(pathToFileURL(abs('shared/sim.js')).href);
  const T = sim.T;
  const names = Object.fromEntries(Object.entries(T).map(([k, v]) => [v, k]));
  const headIds = Object.values(T).sort((a, b) => a - b);
  assert.equal(headIds.length, 25, 'HEAD shared/sim.js T exposes 25 tile ids');
  const problems = [];

  const palEntry = await load('public/js/terrain-palette.js');
  if (!palEntry.ok) problems.push(`public/js/terrain-palette.js: module unavailable (${palEntry.error})`);
  else {
    const palMod = palEntry.mod;
    const EDGE_EXPECT = { NONE: 0, WATER: 1, PATH: 2, PAVE: 3 };
    if (!palMod.EDGE || typeof palMod.EDGE !== 'object') problems.push('public/js/terrain-palette.js: EDGE export missing');
    else for (const [k, v] of Object.entries(EDGE_EXPECT)) if (palMod.EDGE[k] !== v) problems.push(`EDGE.${k} should be ${v}, got ${preview(palMod.EDGE[k])}`);
    if (!Array.isArray(palMod.BASE_OF_BIOME)) problems.push('BASE_OF_BIOME export missing or not an array');
    else {
      const got = palMod.BASE_OF_BIOME.map(x => (typeof x === 'string' && hasOwn(T, x) ? T[x] : x));
      const want = [T.GRASS, T.GRASS, T.ASH, T.SNOW, T.MUD, T.CAVE, T.SAND, T.GRASS, T.GRASS, T.GRASS, T.DEADGRASS, T.SAND];
      if (JSON.stringify(got) !== JSON.stringify(want)) problems.push(`BASE_OF_BIOME should be ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    }
    if (!palMod.TERRAIN_MINIMAP || typeof palMod.TERRAIN_MINIMAP !== 'object') problems.push('TERRAIN_MINIMAP export missing');
    else checkMinimap(palMod.TERRAIN_MINIMAP, T, headIds, names, problems);
    if (hasOwn(palMod, 'MINI_RGB')) checkMiniRgb(palMod.MINI_RGB, T, headIds, problems);
    const paletteName = PALETTE_EXPORT_NAMES.find(n => palMod[n] && typeof palMod[n] === 'object');
    if (!paletteName) problems.push(`ground palette table export missing (one of ${PALETTE_EXPORT_NAMES.join(', ')})`);
    else checkPaletteTable(paletteName, palMod[paletteName], T, problems);
  }

  const tileCandidates = ['public/js/terrain-tiles.js', 'public/js/art/tiles.js'];
  const candidateErrors = {};
  let tiles = null;
  let source = null;
  for (const moduleRel of tileCandidates) {
    const entry = await load(moduleRel);
    if (!entry.ok) {
      candidateErrors[moduleRel] = entry.error;
      continue;
    }
    try {
      const out = buildTilesFrom(entry.mod);
      if (out && typeof out === 'object' && pairEntries(out).length) {
        tiles = out;
        source = moduleRel;
        break;
      }
      candidateErrors[moduleRel] = 'tile builder (makeTiles/buildTiles) returned no tile map';
    } catch (err) {
      candidateErrors[moduleRel] = `tile builder threw: ${err?.message || err}`;
    }
  }

  if (!tiles) {
    const first = tileCandidates.find(m => fs.existsSync(abs(m)) && candidateErrors[m]);
    const entry = first ? await load(first) : null;
    const evidence = entry && entry.ok ? staticTileEvidence(first, entry.mod, T, headIds) : { ok: false, note: 'no terrain tile module available' };
    const envOnly = !!first && /(document|window) is not defined|OffscreenCanvas|HTMLCanvasElement|createImageBitmap|ImageData/.test(candidateErrors[first] || '');
    if (evidence.ok) {
      t.diagnostic(`tiles: runtime build unavailable (${candidateErrors[first]}); falling back to static evidence - ${evidence.note}`);
      if (!envOnly) problems.push(`${first}: ${candidateErrors[first]}`);
    } else {
      const detail = Object.entries(candidateErrors)
        .map(([k, v]) => `${k}: ${v}`)
        .join('; ');
      problems.push(`terrain tile table unavailable (${detail || 'no terrain tile module found'}); ${evidence.note}`);
    }
  } else {
    const entries = new Map();
    for (const [k, v] of pairEntries(tiles)) {
      if (k === 'blades') continue;
      const id = tileIdOf(k, T);
      if (id === null || !headIds.includes(id)) {
        problems.push(`${source}: unexpected tile key ${JSON.stringify(k)}`);
        continue;
      }
      entries.set(id, v);
    }
    const missing = headIds.filter(id => !entries.has(id));
    if (missing.length) problems.push(`${source}: missing tile ids ${missing.map(id => `${names[id]}(${id})`).join(', ')}`);
    const animated = new Set([T.WATER, T.LAVA, T.SWAMP]);
    const expectedEdge = id => (id === T.WATER ? 1 : id === T.PATH ? 2 : id === T.PAVE ? 3 : 0);
    for (const id of headIds) {
      if (!entries.has(id)) continue;
      const v = entries.get(id);
      const label = `${names[id]}(${id})`;
      let frames;
      if (Array.isArray(v)) {
        frames = v;
        t.diagnostic(`${source}: tile ${label} uses a bare frame array instead of {frames, fps, edge, under}`);
      } else if (v && typeof v === 'object' && Array.isArray(v.frames)) {
        frames = v.frames;
        if (!hasOwn(v, 'fps')) problems.push(`${source}: tile ${label} missing fps`);
        else if (v.fps !== 0) problems.push(`${source}: tile ${label} fps must be 0 in V1 (got ${preview(v.fps)})`);
        if (!hasOwn(v, 'edge')) problems.push(`${source}: tile ${label} missing edge`);
        else if (v.edge !== expectedEdge(id)) problems.push(`${source}: tile ${label} edge should be ${expectedEdge(id)} (spec §4.3), got ${preview(v.edge)}`);
        if (!hasOwn(v, 'under')) problems.push(`${source}: tile ${label} missing under`);
        else if (!(v.under === null || v.under === 'biome' || (typeof v.under === 'number' && headIds.includes(v.under)) || (typeof v.under === 'string' && hasOwn(T, v.under)))) {
          problems.push(`${source}: tile ${label} under ${preview(v.under)} is not null | 'biome' | tile id`);
        } else if (id === T.HOUSE && !(v.under === T.PAVE || v.under === 'PAVE')) problems.push(`${source}: tile HOUSE under should be PAVE (${T.PAVE}), got ${preview(v.under)}`);
      } else {
        problems.push(`${source}: tile ${label} is not {frames, fps, edge, under} or a frame array: ${preview(v)}`);
        continue;
      }
      if (![1, 2, 4].includes(frames.length)) problems.push(`${source}: tile ${label} frames length must be 1, 2 or 4 (got ${frames.length})`);
      if (animated.has(id) && frames.length !== 2) problems.push(`${source}: tile ${label} must have 2 frames in V1 (got ${frames.length})`);
    }
  }

  assert.equal(problems.length, 0, failureBlock('terrain contract problems', problems));
});

test('shared shadow/ink aliases and light direction are consumed by art modules', async () => {
  const failures = [];
  const tok = await load('public/js/tokens.js');
  let OUTLINE = null;
  let SHADOW = null;
  if (!tok.ok) failures.push(`public/js/tokens.js: ${tok.error}`);
  else {
    SHADOW = tok.mod.SHADOW;
    OUTLINE = tok.mod.OUTLINE;
    if (!SHADOW || typeof SHADOW !== 'object') failures.push('tokens.js SHADOW export missing');
    else {
      if (!(typeof SHADOW.dy === 'number' && SHADOW.dy > 0)) failures.push(`SHADOW.dy must be > 0 (got ${preview(SHADOW.dy)})`);
      if (!(typeof SHADOW.dx === 'number' && SHADOW.dx > 0)) failures.push(`SHADOW.dx must be > 0 (got ${preview(SHADOW.dx)})`);
      if (SHADOW.color !== '#181028') failures.push(`SHADOW.color must be #181028 (got ${preview(SHADOW.color)})`);
      const rgb = SHADOW.ground && SHADOW.ground.rgb;
      if (!Array.isArray(rgb) || rgb.length !== 3 || rgb[0] !== 24 || rgb[1] !== 16 || rgb[2] !== 40) failures.push(`SHADOW.ground.rgb must be [24,16,40] (got ${preview(rgb)})`);
    }
    if (!OUTLINE || typeof OUTLINE !== 'object') failures.push('tokens.js OUTLINE export missing');
    else {
      if (OUTLINE.color !== '#2b2338') failures.push(`OUTLINE.color must be #2b2338 (got ${preview(OUTLINE.color)})`);
      if (OUTLINE.darkColor !== '#cfc7e8') failures.push(`OUTLINE.darkColor must be #cfc7e8 (got ${preview(OUTLINE.darkColor)})`);
    }
    if (tok.mod.THEME?.terrain?.void !== '#54806c') failures.push(`THEME.terrain.void must be #54806c (got ${preview(tok.mod.THEME?.terrain?.void)})`);
  }

  const sprite = await load('public/js/sprite-style.js');
  if (!sprite.ok) failures.push(`public/js/sprite-style.js: ${sprite.error}`);
  else {
    const LIGHT = sprite.mod.LIGHT;
    if (!LIGHT || typeof LIGHT !== 'object') failures.push('sprite-style.js LIGHT export missing');
    else {
      const tr = LIGHT.travel;
      const tx = Array.isArray(tr) ? tr[0] : tr && typeof tr === 'object' ? tr.x : undefined;
      const ty = Array.isArray(tr) ? tr[1] : tr && typeof tr === 'object' ? tr.y : undefined;
      if (!(typeof tx === 'number' && tx > 0) || !(typeof ty === 'number' && ty > 0)) failures.push(`sprite-style.js LIGHT.travel must point down-right (+x,+y), got ${preview(tr)}`);
      if (typeof LIGHT.x === 'number' && !(LIGHT.x < 0)) failures.push(`sprite-style.js LIGHT.x must point to the upper-left light (-x), got ${LIGHT.x}`);
      if (typeof LIGHT.y === 'number' && !(LIGHT.y < 0)) failures.push(`sprite-style.js LIGHT.y must point to the upper-left light (-y), got ${LIGHT.y}`);
      if (LIGHT.azimuthDeg !== undefined && LIGHT.azimuthDeg !== -135) failures.push(`sprite-style.js LIGHT.azimuthDeg must be -135, got ${preview(LIGHT.azimuthDeg)}`);
      checkAliasValues('sprite-style.js SPRITE_STYLE', sprite.mod.SPRITE_STYLE, failures, OUTLINE, SHADOW);
    }
  }

  for (const moduleRel of ['public/js/art/mons.js', 'public/js/art/props.js']) {
    const file = abs(moduleRel);
    if (!fs.existsSync(file)) {
      failures.push(`${moduleRel}: file missing`);
      continue;
    }
    const src = stripComments(fs.readFileSync(file, 'utf8'));
    const imports = localImports(moduleRel, src);
    if (!imports.some(m => ALIAS_MODULES.includes(m))) {
      failures.push(`${moduleRel}: does not import tokens.js or an alias-parity module (${ALIAS_MODULES.join(', ')}) - must consume shared SHADOW/OUTLINE aliases`);
    }
    if (!/(\bSHADOW\b|\bOUTLINE\b|\bTHEME\b|\bink\b|\bINK\b|\bshadowFor\b|\bENV\b|SPR_INK|SPR_SHADOW)/.test(src)) failures.push(`${moduleRel}: never references SHADOW/OUTLINE/ink aliases`);
    const vec = localShadowVector(src);
    if (vec) failures.push(`${moduleRel}: defines a local shadow vector (${vec}) instead of consuming SHADOW`);
  }

  const env = await load('public/js/env-theme.js');
  if (env.ok) {
    checkAliasValues('env-theme.js', env.mod, failures, OUTLINE, SHADOW);
    checkAliasValues('env-theme.js ENV', env.mod.ENV, failures, OUTLINE, SHADOW);
    checkAliasValues('env-theme.js ENV.core', env.mod.ENV?.core, failures, OUTLINE, SHADOW);
  }
  const fp = await load('public/js/fx-theme.js');
  if (fp.ok) {
    if (fp.mod.FX_TOKENS && typeof fp.mod.FX_TOKENS.ink === 'string' && OUTLINE && fp.mod.FX_TOKENS.ink !== OUTLINE.color)
      failures.push(`fx-theme.js FX_TOKENS.ink = ${JSON.stringify(fp.mod.FX_TOKENS.ink)} must alias OUTLINE.color ${OUTLINE.color}`);
    checkAliasValues('fx-theme.js FX_TOKENS', fp.mod.FX_TOKENS, failures, OUTLINE, SHADOW);
  }
  const pal = await load('public/js/terrain-palette.js');
  if (pal.ok) {
    checkAliasValues('terrain-palette.js TERRAIN_ROLES', pal.mod.TERRAIN_ROLES, failures, OUTLINE, SHADOW);
    for (const [k, v] of Object.entries(pal.mod))
      if (typeof v === 'string' && /^ink$/i.test(k) && OUTLINE?.color && v !== OUTLINE.color) failures.push(`terrain-palette.js ${k} = ${JSON.stringify(v)} must alias OUTLINE.color ${OUTLINE.color}`);
  }

  const aliasScan = [...REQUIRED_MODULES.filter(m => !m.endsWith('/tokens.js'))];
  for (const f of artDirFiles()) if (!aliasScan.includes(f)) aliasScan.push(f);
  retiredHexFailures(aliasScan, failures);

  assert.equal(failures.length, 0, failureBlock('shared alias problems', failures));
});

test('fx-theme tables match the V1 FX contract', async () => {
  const entry = await load('public/js/fx-theme.js');
  assert.ok(entry.ok, `public/js/fx-theme.js: ${entry.error}`);
  const fx = entry.mod;
  const rules = await import(pathToFileURL(abs('shared/rules.js')).href);
  const TYPE_COLORS = rules.TYPE_COLORS;
  const problems = [];

  const life = fx.FX_LIFE;
  if (!life || typeof life !== 'object') problems.push('public/js/fx-theme.js: FX_LIFE export missing');
  else {
    const keys = Object.keys(life);
    const missing = HEAD_LIFE_KEYS.filter(k => !hasOwn(life, k));
    const extra = keys.filter(k => !HEAD_LIFE_KEYS.includes(k));
    if (missing.length) problems.push(`FX_LIFE missing HEAD LIFE keys: ${missing.join(', ')}`);
    if (extra.length) problems.push(`FX_LIFE has keys not in HEAD LIFE: ${extra.join(', ')}`);
    for (const [k, want] of Object.entries(LIFE_VALUES)) {
      if (!hasOwn(life, k)) continue;
      const got = life[k];
      if (typeof got !== 'number' || Math.abs(got - want) > 1e-9) problems.push(`FX_LIFE.${k} should be ${want} (spec §7.1), got ${preview(got)}`);
    }
    if (hasOwn(life, 'txt') && typeof life.txt !== 'number' && typeof life.txt !== 'function') problems.push(`FX_LIFE.txt should be a number or a length function, got ${typeof life.txt}`);
  }

  if (typeof fx.lifeFor !== 'function') problems.push('public/js/fx-theme.js: lifeFor is not a function');
  else {
    for (const [kind, want] of Object.entries(LIFE_VALUES)) {
      try {
        const got = fx.lifeFor({ k: kind });
        if (typeof got !== 'number' || Math.abs(got - want) > 1e-9) problems.push(`lifeFor({k:'${kind}'}) should be ${want}, got ${preview(got)}`);
      } catch (err) {
        problems.push(`lifeFor({k:'${kind}'}) threw: ${err?.message || err}`);
      }
    }
    for (const [len, want] of [
      [5, 1],
      [12, 1],
      [30, 1 + 0.03 * 18],
      [50, 1.7],
    ]) {
      const text = 'x'.repeat(len);
      try {
        const got = fx.lifeFor({ k: 'txt', s: text, text, msg: text, str: text });
        if (typeof got !== 'number' || Math.abs(got - want) > 1e-9) problems.push(`lifeFor txt len ${len} should be ${want} (min(1.7, 1.0+0.03*max(0,len-12))), got ${preview(got)}`);
      } catch (err) {
        problems.push(`lifeFor txt len ${len} threw: ${err?.message || err}`);
      }
    }
  }

  const caps = fx.FX_CAPS;
  if (!caps || typeof caps !== 'object') problems.push('public/js/fx-theme.js: FX_CAPS export missing');
  else {
    const keys = Object.keys(caps);
    const missing = Object.keys(FX_CAP_VALUES).filter(k => !hasOwn(caps, k));
    const extra = keys.filter(k => !hasOwn(FX_CAP_VALUES, k));
    if (missing.length) problems.push(`FX_CAPS missing keys: ${missing.join(', ')}`);
    if (extra.length) problems.push(`FX_CAPS has extra keys: ${extra.join(', ')}`);
    for (const [k, want] of Object.entries(FX_CAP_VALUES)) {
      if (hasOwn(caps, k) && caps[k] !== want) problems.push(`FX_CAPS.${k} should be ${want} (spec §7.4), got ${preview(caps[k])}`);
    }
  }

  const typeKeys = Object.keys(TYPE_COLORS);
  const tf = fx.TYPE_FX;
  if (!tf || typeof tf !== 'object') problems.push('public/js/fx-theme.js: TYPE_FX export missing');
  else {
    const missing = typeKeys.filter(t => !hasOwn(tf, t));
    const extra = Object.keys(tf).filter(t => !hasOwn(TYPE_COLORS, t));
    if (missing.length) problems.push(`TYPE_FX missing types: ${missing.join(', ')}`);
    if (extra.length) problems.push(`TYPE_FX has unknown types: ${extra.join(', ')}`);
    for (const t of typeKeys) {
      if (!hasOwn(tf, t)) continue;
      const fill = tf[t] && typeof tf[t] === 'object' ? tf[t].fill : undefined;
      if (fill !== TYPE_COLORS[t]) problems.push(`TYPE_FX.${t}.fill should equal TYPE_COLORS.${t} (${TYPE_COLORS[t]}), got ${preview(fill)}`);
    }
  }

  if (!fx.FX_TOKENS || fx.FX_TOKENS.ink !== '#2b2338') problems.push(`FX_TOKENS.ink must be '#2b2338' (spec §7.5), got ${preview(fx.FX_TOKENS?.ink)}`);

  if (typeof fx.fxColors === 'function') {
    try {
      const fallback = fx.fxColors('definitely-not-a-type');
      if (fallback === undefined || fallback === null) problems.push('fxColors(unknown type) must fall back without throwing/returning null');
    } catch (err) {
      problems.push(`fxColors(unknown type) threw: ${err?.message || err}`);
    }
  }

  assert.equal(problems.length, 0, failureBlock('FX contract problems', problems));
});

test('feedback legacy exports stay compatible and damageStyle keeps outcome labels', async () => {
  const entry = await load('public/js/feedback.js');
  assert.ok(entry.ok, `public/js/feedback.js: ${entry.error}`);
  const fb = entry.mod;
  const problems = [];
  for (const name of ['prefersReducedMotion', 'shakeAllowed', 'damageLabel', 'hitFlash']) if (typeof fb[name] !== 'function') problems.push(`public/js/feedback.js: export ${name} is not a function`);

  if (typeof fb.prefersReducedMotion === 'function') {
    const mm = q => ({ matches: q === '(prefers-reduced-motion: reduce)' });
    if (fb.prefersReducedMotion(mm) !== true) problems.push('prefersReducedMotion reads the reduce media query');
    if (fb.prefersReducedMotion(null) !== false) problems.push('prefersReducedMotion(null) must be false');
  }
  if (typeof fb.shakeAllowed === 'function') {
    const cases = [
      [undefined, true],
      [{ motion: false, shake: true }, true],
      [{ motion: false, shake: false }, false],
      [{ motion: true, shake: true }, false],
    ];
    for (const [input, want] of cases) {
      const got = input === undefined ? fb.shakeAllowed() : fb.shakeAllowed(input);
      if (got !== want) problems.push(`shakeAllowed(${preview(input)}) should be ${want}, got ${preview(got)}`);
    }
  }
  if (typeof fb.hitFlash === 'function') {
    const cases = [
      [{ motion: false, fl: true, hurtAge: 1 }, true],
      [{ motion: false, fl: false, hurtAge: 0.079 }, true],
      [{ motion: false, fl: false, hurtAge: 0.08 }, false],
      [{ motion: false, fl: false, hurtAge: 1 }, false],
      [{ motion: true, fl: true, hurtAge: 0 }, false],
    ];
    for (const [input, want] of cases) {
      const got = fb.hitFlash(input);
      if (got !== want) problems.push(`hitFlash(${preview(input)}) should be ${want}, got ${preview(got)}`);
    }
    try {
      const extended = fb.hitFlash({ motion: false, fl: true, hurtAge: 0.5, flashAge: 0.01, rearm: 0.34 });
      if (typeof extended !== 'boolean') problems.push(`hitFlash with extended fields must still return a boolean, got ${preview(extended)}`);
      if (typeof fb.hitFlash() !== 'boolean') problems.push('hitFlash() with no arguments must return a boolean');
    } catch (err) {
      problems.push(`hitFlash extended call threw: ${err?.message || err}`);
    }
  }
  if (typeof fb.damageLabel === 'function') {
    const cases = [
      [{ v: 12, e: 1 }, '12'],
      [{ v: 24, e: 2 }, '24!'],
      [{ v: 0, e: 0 }, 'No effect'],
      [{ v: 33, e: 2, c: 1 }, '33! CRIT'],
      [{ v: 5, e: 1, cb: 3 }, '5 x3'],
      [{ v: 5, e: 1, cb: 2 }, '5'],
      [{ v: 9, e: 1, c: 1, cb: 4 }, '9 CRIT x4'],
    ];
    for (const [input, want] of cases) {
      const got = fb.damageLabel(input);
      if (got !== want) problems.push(`damageLabel(${preview(input)}) should be ${want}, got ${preview(got)}`);
    }
    const resisted = fb.damageLabel({ v: 6, e: 0.5 });
    if (typeof resisted !== 'string' || !resisted.startsWith('6')) problems.push(`damageLabel({v:6,e:0.5}) should start with 6 (optional resisted marker allowed), got ${preview(resisted)}`);
  }

  const fxEntry = await load('public/js/fx-theme.js');
  if (fxEntry.ok && typeof fxEntry.mod.damageStyle === 'function') {
    const text = d => [d?.display, d?.main, d?.text].filter(x => typeof x === 'string').join(' ');
    const check = (label, input, predicate) => {
      try {
        const d = fxEntry.mod.damageStyle(input);
        if (!d || typeof d !== 'object') {
          problems.push(`damageStyle(${label}) should return an object, got ${preview(d)}`);
          return;
        }
        const t = text(d);
        if (!predicate(t, d)) problems.push(`damageStyle(${label}) display/main mismatch: ${preview(t)}`);
      } catch (err) {
        problems.push(`damageStyle(${label}) threw: ${err?.message || err}`);
      }
    };
    check('{v:12,e:1}', { v: 12, e: 1 }, t => t.includes('12') && !t.includes('!'));
    check('{v:24,e:2}', { v: 24, e: 2 }, t => t.includes('24!'));
    check('{v:0,e:0}', { v: 0, e: 0 }, t => t.includes('No effect'));
    check('{v:6,e:0.5}', { v: 6, e: 0.5 }, t => t.includes('6'));
  }

  assert.equal(problems.length, 0, failureBlock('feedback/damageStyle problems', problems));
});

test('tokens.js rejects unknown names and sizes the UI tables', async () => {
  const entry = await load('public/js/tokens.js');
  assert.ok(entry.ok, `public/js/tokens.js: ${entry.error}`);
  const tok = entry.mod;
  const rules = await import(pathToFileURL(abs('shared/rules.js')).href);
  const TYPE_COLORS = rules.TYPE_COLORS;
  const problems = [];

  if (typeof tok.token !== 'function') problems.push('tokens.js token is not a function');
  else {
    let threw = false;
    try {
      tok.token('nope');
    } catch {
      threw = true;
    }
    if (!threw) problems.push("token('nope') must throw");
  }
  if (typeof tok.typeStyle !== 'function') problems.push('tokens.js typeStyle is not a function');
  else {
    let threw = false;
    try {
      tok.typeStyle('nope');
    } catch {
      threw = true;
    }
    if (!threw) problems.push("typeStyle('nope') must throw");
  }

  const typeKeys = Object.keys(TYPE_COLORS);
  const ui = tok.TYPE_UI && typeof tok.TYPE_UI === 'object' ? tok.TYPE_UI : {};
  const uiMissing = typeKeys.filter(t => !hasOwn(ui, t));
  const uiExtra = Object.keys(ui).filter(t => !hasOwn(TYPE_COLORS, t));
  if (typeKeys.length !== 18) problems.push(`shared/rules.js TYPE_COLORS should have 18 types, got ${typeKeys.length}`);
  if (uiMissing.length) problems.push(`TYPE_UI missing types: ${uiMissing.join(', ')}`);
  if (uiExtra.length) problems.push(`TYPE_UI has unknown types: ${uiExtra.join(', ')}`);
  if (Object.keys(ui).length !== 18) problems.push(`TYPE_UI should have 18 entries, got ${Object.keys(ui).length}`);

  const statusKeys = ['burn', 'poison', 'paralysis', 'sleep', 'freeze', 'confusion', 'trap', 'leech-seed'];
  const st = tok.STATUS_UI && typeof tok.STATUS_UI === 'object' ? tok.STATUS_UI : {};
  const stMissing = statusKeys.filter(k => !hasOwn(st, k));
  const stExtra = Object.keys(st).filter(k => !statusKeys.includes(k));
  if (stMissing.length) problems.push(`STATUS_UI missing statuses: ${stMissing.join(', ')}`);
  if (stExtra.length) problems.push(`STATUS_UI has unknown statuses: ${stExtra.join(', ')}`);
  if (Object.keys(st).length !== 8) problems.push(`STATUS_UI should have 8 entries, got ${Object.keys(st).length}`);

  const ts = tok.TYPE_STYLE && typeof tok.TYPE_STYLE === 'object' ? tok.TYPE_STYLE : {};
  const tsMissing = typeKeys.filter(t => !hasOwn(ts, t));
  if (tsMissing.length) problems.push(`TYPE_STYLE missing types: ${tsMissing.join(', ')}`);
  for (const t of typeKeys) {
    if (!hasOwn(ts, t)) continue;
    if (ts[t]?.color !== TYPE_COLORS[t]) problems.push(`TYPE_STYLE.${t}.color should equal TYPE_COLORS.${t} (${TYPE_COLORS[t]}), got ${preview(ts[t]?.color)}`);
  }

  assert.equal(problems.length, 0, failureBlock('tokens sanity problems', problems));
});
