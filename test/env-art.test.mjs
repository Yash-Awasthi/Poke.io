// Pure art tests for env-theme.js and art/props.js: tokens, emblem contrast, town tiers, orb geometry/IoU, day tint and mock-canvas drawings.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as env from '../public/js/env-theme.js';
import * as props from '../public/js/art/props.js';
import { TYPE_COLORS } from '../shared/rules.js';
import { T, TILE } from '../shared/map.js';
import { REGIONS } from '../shared/regions.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Spec §4.4 TERRAIN_MINIMAP fallback, keyed by tile id.
const SPEC_MINI = {
  [T.GRASS]: '#9cbd84',
  [T.FLOWER]: '#9cbd84',
  [T.HILL]: '#b6b684',
  [T.TALL]: '#7cab77',
  [T.PATH]: '#c8ad8d',
  [T.ICE]: '#b5d5dd',
  [T.TREE]: '#54806c',
  [T.ASH]: '#908187',
  [T.PAVE]: '#bdb9c3',
  [T.WATER]: '#527d8c',
  [T.LAVA]: '#a84a44',
  [T.HOUSE]: '#7189a6',
  [T.SAND]: '#e0d0b0',
  [T.ROCK]: '#9a8d84',
  [T.GRAVE]: '#c9c2d2',
  [T.SNOW]: '#e8edf0',
  [T.CAVE]: '#8f8174',
  [T.DEADGRASS]: '#9b93a6',
  [T.SNOWTREE]: '#8ea9bf',
  [T.CACTUS]: '#6fa373',
  [T.DEADTREE]: '#5d5474',
  [T.SWAMP]: '#869b7c',
  [T.MUD]: '#a39277',
  [T.PALM]: '#6fa373',
  [T.BUILD]: '#c07a5c',
};

async function loadMini() {
  const file = path.join(root, 'public/js/terrain-palette.js');
  if (!fs.existsSync(file)) return SPEC_MINI;
  try {
    const mod = await import(pathToFileURL(file).href);
    const raw = mod.TERRAIN_MINIMAP || mod.MINI || mod.default?.MINI || mod.default?.TERRAIN_MINIMAP;
    if (Array.isArray(raw) && raw.length === 25) {
      const out = {};
      raw.forEach((colour, i) => {
        out[i] = colour;
      });
      return out;
    }
    if (raw && typeof raw === 'object' && Object.keys(raw).length === 25) return { ...raw };
  } catch {
    // The terrain module may still be mid-write; fall through to the spec literal.
  }
  return SPEC_MINI;
}
const MINI = await loadMini();

const EMBLEM_ROWS = [
  '....ooooo....',
  '...ooEEEoo...',
  '..oEEEEEEEo..',
  '.oEEEEEEEEEo.',
  'ooEEEEEEEEEoo',
  'oEEEEoooEEEEo',
  'ooooooWoooooo',
  'oWWWWoooWWWWo',
  'ooWWWWWWWWWoo',
  '.oWWWWWWWWWo.',
  '..oWWWWWWWo..',
  '...ooWWWoo...',
  '....ooooo....',
];

// ---------- independent WCAG helpers ----------
function parseHex(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/, `expected 6-digit lowercase hex, got ${hex}`);
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
}
function channelLum(c) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
function luminance(hex) {
  const [r, g, b] = parseHex(hex).map(channelLum);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function assertNear(actual, expected, eps, msg) {
  assert.ok(typeof actual === 'number' && Number.isFinite(actual) && Math.abs(actual - expected) <= eps, `${msg}: expected ${expected} ± ${eps}, got ${actual}`);
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) out[k] = obj[k];
  return out;
}

function emblemChars() {
  let o = 0;
  let E = 0;
  let W = 0;
  for (const row of env.EMBLEM) {
    for (const ch of row) {
      if (ch === 'o') o++;
      else if (ch === 'E') E++;
      else if (ch === 'W') W++;
    }
  }
  return { o, E, W };
}

// ---------- mock 2d context + canvas factory ----------
const PAINTED = new Set(['fill', 'stroke', 'fillRect', 'strokeRect', 'fillText', 'strokeText', 'drawImage']);

function makeMockCtx({ roundRect = true } = {}) {
  const ops = [];
  let path = [];
  const state = { fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, lineJoin: 'miter', globalAlpha: 1, font: '10px monospace', textAlign: 'left' };
  const clonePath = () => path.map(step => ({ cmd: step.cmd, args: step.args.slice() }));
  const ctx = {
    state,
    ops,
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v) {
      state.fillStyle = v;
    },
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(v) {
      state.strokeStyle = v;
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(v) {
      state.lineWidth = v;
    },
    get lineJoin() {
      return state.lineJoin;
    },
    set lineJoin(v) {
      state.lineJoin = v;
    },
    get globalAlpha() {
      return state.globalAlpha;
    },
    set globalAlpha(v) {
      state.globalAlpha = v;
    },
    get font() {
      return state.font;
    },
    set font(v) {
      state.font = String(v);
    },
    get textAlign() {
      return state.textAlign;
    },
    set textAlign(v) {
      state.textAlign = v;
    },
    beginPath() {
      path = [];
    },
    closePath() {
      path.push({ cmd: 'closePath', args: [] });
    },
    moveTo(x, y) {
      path.push({ cmd: 'moveTo', args: [x, y] });
    },
    lineTo(x, y) {
      path.push({ cmd: 'lineTo', args: [x, y] });
    },
    arc(...args) {
      path.push({ cmd: 'arc', args });
    },
    rect(x, y, w, h) {
      path.push({ cmd: 'rect', args: [x, y, w, h] });
    },
    fill() {
      ops.push({ op: 'fill', path: clonePath(), fillStyle: state.fillStyle, globalAlpha: state.globalAlpha });
    },
    stroke() {
      ops.push({ op: 'stroke', path: clonePath(), strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, globalAlpha: state.globalAlpha });
    },
    fillRect(x, y, w, h) {
      ops.push({ op: 'fillRect', args: [x, y, w, h], fillStyle: state.fillStyle, globalAlpha: state.globalAlpha });
    },
    strokeRect(x, y, w, h) {
      ops.push({ op: 'strokeRect', args: [x, y, w, h], strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, globalAlpha: state.globalAlpha });
    },
    drawImage(...args) {
      ops.push({ op: 'drawImage', args });
    },
    save() {},
    restore() {},
    setLineDash() {},
    getLineDash() {
      return [];
    },
    clearRect() {},
    measureText(text) {
      const m = /(-?\d*\.?\d+)px/.exec(state.font);
      const px = m ? parseFloat(m[1]) : 10;
      return { width: String(text).length * px };
    },
    fillText(text, x, y, ...rest) {
      ops.push({ op: 'fillText', args: [text, x, y, ...rest], fillStyle: state.fillStyle, textAlign: state.textAlign });
    },
    strokeText(text, x, y, ...rest) {
      ops.push({ op: 'strokeText', args: [text, x, y, ...rest], strokeStyle: state.strokeStyle, lineWidth: state.lineWidth, textAlign: state.textAlign });
    },
  };
  if (roundRect) ctx.roundRect = (x, y, w, h, r) => path.push({ cmd: 'roundRect', args: [x, y, w, h, r] });
  return ctx;
}

function makeTinyOrbCtx() {
  const ops = [];
  let path = [];
  const ctx = {
    fillStyle: '#000000',
    ops,
    beginPath() {
      path = [];
    },
    arc(...args) {
      path.push({ cmd: 'arc', args });
    },
    moveTo(...args) {
      path.push({ cmd: 'moveTo', args });
    },
    lineTo(...args) {
      path.push({ cmd: 'lineTo', args });
    },
    closePath() {
      path.push({ cmd: 'closePath', args: [] });
    },
    fill() {
      ops.push({ op: 'fill', path: path.map(s => ({ cmd: s.cmd, args: s.args.slice() })), fillStyle: ctx.fillStyle });
    },
    fillRect(x, y, w, h) {
      ops.push({ op: 'fillRect', args: [x, y, w, h], fillStyle: ctx.fillStyle });
    },
    drawImage(...args) {
      ops.push({ op: 'drawImage', args });
    },
  };
  return ctx;
}

function makeMockFactory(opts = {}) {
  const canvases = [];
  const mk = (w, h) => {
    const ctx = makeMockCtx(opts);
    const canvas = {
      width: w,
      height: h,
      ctx,
      getContext(kind) {
        assert.equal(kind, '2d', 'canvas factory must request the 2d context');
        return ctx;
      },
    };
    canvases.push(canvas);
    return canvas;
  };
  return { mk, canvases };
}

function rectOps(ops) {
  return ops.filter(o => o.op === 'fillRect');
}
function fillOps(ops) {
  return ops.filter(o => o.op === 'fill');
}
function hasRect(ops, style, [x, y, w, h], eps = 1e-9) {
  return ops.some(
    o =>
      o.op === 'fillRect' &&
      (style === null || o.fillStyle === style) &&
      Math.abs(o.args[0] - x) <= eps &&
      Math.abs(o.args[1] - y) <= eps &&
      Math.abs(o.args[2] - w) <= eps &&
      Math.abs(o.args[3] - h) <= eps,
  );
}
function inBox(op, x0, y0, x1, y1) {
  const [x, y, w, h] = op.args;
  return x >= x0 - 1e-9 && y >= y0 - 1e-9 && x + w <= x1 + 1e-9 && y + h <= y1 + 1e-9;
}
function arcOf(op) {
  return op.path ? op.path.find(s => s.cmd === 'arc') : null;
}
function discOf(op) {
  const a = arcOf(op);
  return a ? { x: a.args[0], y: a.args[1], r: a.args[2], fill: op.fillStyle } : null;
}
function rhombusOf(op) {
  if (!op.path) return null;
  const pts = op.path.filter(s => s.cmd === 'moveTo' || s.cmd === 'lineTo').map(s => [s.args[0], s.args[1]]);
  if (pts.length !== 4) return null;
  const xs = pts.map(p => p[0]);
  const ys = pts.map(p => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, r: (maxX - minX) / 2, ry: (maxY - minY) / 2, pts, fill: op.fillStyle };
}
function pathRectOf(op) {
  if (!op.path) return null;
  const r = op.path.find(s => s.cmd === 'roundRect') || op.path.find(s => s.cmd === 'rect');
  return r ? { cmd: r.cmd, args: r.args } : null;
}
function paintColour(op) {
  if (!op) return undefined;
  return op.fillStyle ?? op.strokeStyle;
}

// Assert every cell of the 13x13 EMBLEM is painted at x 26..38, y 7..19 with the expected fill.
function assertEmblemCells(ops, emblemColour, label) {
  const inner = rectOps(ops).filter(o => inBox(o, 26, 7, 39, 20));
  const counts = emblemChars();
  assert.equal(inner.length, counts.o + counts.E + counts.W, `${label}: expected ${counts.o + counts.E + counts.W} emblem cell rects, got ${inner.length}`);
  const byPos = new Map(inner.map(o => [`${Math.round(o.args[0])},${Math.round(o.args[1])}`, o]));
  for (let r = 0; r < 13; r++) {
    for (let c = 0; c < 13; c++) {
      const ch = env.EMBLEM[r][c];
      const key = `${26 + c},${7 + r}`;
      const op = byPos.get(key);
      if (ch === '.') {
        assert.equal(op, undefined, `${label}: dot cell (${c},${r}) must stay unpainted`);
        continue;
      }
      assert.ok(op, `${label}: emblem cell (${c},${r}) '${ch}' missing at ${key}`);
      assert.deepEqual(op.args, [26 + c, 7 + r, 1, 1], `${label}: emblem cell (${c},${r}) rect`);
      const expected = ch === 'o' ? env.ENV.ink : ch === 'E' ? emblemColour : env.ENV.emblemWhite;
      assert.equal(op.fillStyle, expected, `${label}: emblem cell (${c},${r}) '${ch}' fill`);
    }
  }
  return { o: inner.filter(o => o.fillStyle === env.ENV.ink).length, E: inner.filter(o => o.fillStyle === emblemColour).length, W: inner.filter(o => o.fillStyle === env.ENV.emblemWhite).length };
}

// =====================================================================
// 1. Tokens and contract tables
// =====================================================================

test('env-theme exports the frozen token, palette and helper tables', () => {
  for (const name of ['ENV', 'COLORS', 'ORB', 'EMBLEM', 'MARKER', 'TOWN', 'CENTER_PAL', 'GYM_PAL', 'HOUSE_ROOFS', 'HOUSE_PAL', 'LEAGUE', 'VILLAGE', 'DAY_TINT', 'SEED7_TOWN_COUNTS']) {
    assert.notEqual(env[name], undefined, `env-theme.js must export ${name}`);
    assert.ok(Object.isFrozen(env[name]), `${name} must be frozen`);
  }
  for (const fn of ['xRadius', 'orbShape', 'orbPulse', 'townPulse', 'orbGlow', 'silhouetteIoU', 'townTier', 'underlayTile', 'dayTint', 'cullPad']) {
    if (fn === 'cullPad') continue; // covered in the glow test, accepts the townCullPad alias
    assert.equal(typeof env[fn], 'function', `env-theme.js must export ${fn}()`);
  }
  assert.ok(typeof env.cullPad === 'function' || typeof env.townCullPad === 'function', 'env-theme.js must export cullPad(z)');
});

test('master tokens: COLORS and ENV aliases match spec §3 and §5', () => {
  const expectedColors = {
    ink: '#2b2338',
    inkSoft: '#4a4159',
    muted: '#6a6078',
    paper: '#fbf6e4',
    surface: '#fffdf6',
    sunken: '#e7dcc0',
    trim: '#b5810c',
    red: '#c4302f',
    blue: '#3060b0',
    blueDeep: '#203878',
    gold: '#f8d030',
    goldTint: '#fdf1b5',
    amber: '#f8b030',
    amberInk: '#8a5200',
    green: '#4fc46a',
    greenInk: '#1f6b38',
    info: '#40c8f8',
    infoInk: '#0b5c78',
    purple: '#7838c8',
    purpleHover: '#8848d8',
    purpleDeep: '#56268a',
    slate: '#565e7a',
    hpHigh: '#4fc46a',
    hpMid: '#f8d030',
    hpLow: '#f0564a',
    xp: '#40c8f8',
    quest: '#f8b030',
    statLow: '#f08a3c',
    track: '#3d3348',
    onDark: '#fffdf6',
    disabledFg: '#5a5168',
    overlayDanger: '#a32240',
    overlayFeed: '#4a3f60',
    focus: '#f8d030',
    stampMid: '#cfc8de',
    stampLow: '#a79fba',
    worldVoid: '#54806c',
    highlight: '#fff3c4',
    rimWarm: '#ffe08a',
    inkOnDark: '#cfc7e8',
  };
  for (const [k, v] of Object.entries(expectedColors)) {
    assert.equal(env.COLORS[k], v, `COLORS.${k}`);
    assert.match(env.COLORS[k] ?? '', /^#[0-9a-f]{6}$|^rgba\(/, `COLORS.${k} must be lowercase hex or rgba()`);
  }

  const expectedEnv = {
    ink: '#2b2338',
    inkSoft: '#4a4159',
    shadow: 'rgba(24,16,40,0.30)',
    shadowColor: '#181028',
    shadowDom: '2px 3px 0 rgba(43,35,56,0.42)',
    shadowLip: '#2b2338',
    shadowPressed: '1px 1px 0 #2b2338',
    shadowGroundSoft: 'rgba(24,16,40,0.22)',
    apron: 'rgba(24,16,40,0.28)',
    veil: 'rgba(0,0,0,0.20)',
    gloss: 'rgba(255,255,255,0.26)',
    spec: '#fffbe6',
    label: '#f8f8a0',
    plate: 'rgba(24,16,40,0.78)',
    glow: '#f8a0c0',
    worldVoid: '#54806c',
    roofFallback: '#888888',
    emblemWhite: '#f8f8f0',
  };
  for (const [k, v] of Object.entries(expectedEnv)) {
    assert.equal(env.ENV[k], v, `ENV.${k}`);
  }
  assert.deepEqual(env.ENV.shadowRgb, [24, 16, 40], 'ENV.shadowRgb');
  for (const [k, v] of Object.entries(env.ENV)) {
    if (typeof v !== 'string' || k === 'shadowDom' || k === 'shadowPressed') continue;
    assert.match(v, /^#[0-9a-f]{6}$|^rgba\(/, `ENV.${k}=${v} must be lowercase hex or rgba()`);
  }
});

test('EMBLEM is the exact 13×13 ink-ringed emblem glyph', () => {
  assert.ok(Array.isArray(env.EMBLEM), 'EMBLEM must be an array of rows');
  assert.equal(env.EMBLEM.length, 13, 'EMBLEM must have 13 rows');
  assert.deepEqual(env.EMBLEM, EMBLEM_ROWS, 'EMBLEM rows must match the spec glyph');
  for (const [r, row] of env.EMBLEM.entries()) {
    assert.equal(typeof row, 'string', `EMBLEM row ${r} must be a string`);
    assert.equal(row.length, 13, `EMBLEM row ${r} length`);
    assert.match(row, /^[.oEW]+$/, `EMBLEM row ${r} has unexpected chars: ${row}`);
    for (const ch of row) {
      if (ch === 'E') assert.ok(r >= 1 && r <= 5, `E cells belong to rows 1-5, found at row ${r}`);
      if (ch === 'W') assert.ok(r >= 6, `W cells belong to rows >= 6, found at row ${r}`);
    }
  }
  const counts = emblemChars();
  assert.equal(counts.E, 36, 'E cell count');
  assert.equal(counts.W, 37, 'W cell count');
  assert.equal(counts.o, 56, 'o cell count');
  assert.ok(counts.E > 0 && counts.W > 0 && counts.o > 0);
});

test('emblem contrast holds across the 18 TYPE_COLORS roofs and league variant', () => {
  assert.equal(Object.keys(TYPE_COLORS).length, 18, 'TYPE_COLORS must have 18 types');
  let worst = { type: '', roof: '', best: Infinity, ink: 0, white: 0 };
  for (const [type, roof] of Object.entries(TYPE_COLORS)) {
    const inkR = contrast(env.COLORS.ink, roof);
    const whiteR = contrast('#f8f8f0', roof);
    const best = Math.max(inkR, whiteR);
    if (best < worst.best) worst = { type, roof, best, ink: inkR, white: whiteR };
  }
  assert.ok(worst.best >= 4.8, `emblem max(CR(ink,roof), CR(white,roof)) min = ${worst.best.toFixed(4)} on ${worst.type} ${worst.roof} (ink ${worst.ink.toFixed(2)}, white ${worst.white.toFixed(2)})`);
  const goldR = contrast(env.LEAGUE.emblem, env.LEAGUE.roof);
  const whiteLeague = contrast(env.ENV.emblemWhite, env.LEAGUE.roof);
  const inkLeague = contrast(env.COLORS.ink, env.LEAGUE.roof);
  assert.ok(goldR >= 4.39, `league gold emblem vs roof ${env.LEAGUE.roof} = ${goldR.toFixed(4)}`);
  assert.ok(whiteLeague >= 6.14, `league white emblem vs roof ${env.LEAGUE.roof} = ${whiteLeague.toFixed(4)}`);
  assert.ok(inkLeague >= 2.28, `league ink ring vs roof ${env.LEAGUE.roof} = ${inkLeague.toFixed(4)}`);
});

test('building palettes keep ramp spans and the HOUSE_ROOFS blue/red/green/purple order', () => {
  const centerSpan = contrast(env.CENTER_PAL.roofHi, env.CENTER_PAL.roofDeep);
  assert.ok(centerSpan >= 2.3, `CENTER_PAL roofHi vs roofDeep span = ${centerSpan.toFixed(3)}`);
  const gymSpan = contrast(env.GYM_PAL.wallHi, env.GYM_PAL.wallShade);
  assert.ok(gymSpan >= 2.2, `GYM_PAL wallHi vs wallShade span = ${gymSpan.toFixed(3)}`);
  assert.deepEqual(
    pick(env.CENTER_PAL, [
      'roofHi',
      'roofMid',
      'roofShade',
      'roofDeep',
      'wall',
      'wallHi',
      'wallShade',
      'base',
      'glass',
      'glassLo',
      'glassHi',
      'door',
      'doorLo',
      'doorHi',
      'doorSeam',
      'signW',
      'signR',
      'step',
      'stepLo',
    ]),
    {
      roofHi: '#f87a68',
      roofMid: '#e8483c',
      roofShade: '#b82c24',
      roofDeep: '#7c1c1c',
      wall: '#f8f8f0',
      wallHi: '#ffffff',
      wallShade: '#d0d0d8',
      base: '#c0c0cc',
      glass: '#5890f8',
      glassLo: '#3868c8',
      glassHi: '#c8e8ff',
      door: '#a8d0f8',
      doorLo: '#7c9cd0',
      doorHi: '#e0f4ff',
      doorSeam: '#3868c8',
      signW: '#f8f8f0',
      signR: '#e8483c',
      step: '#e8e8e0',
      stepLo: '#b8b8c0',
    },
    'CENTER_PAL values',
  );
  assert.deepEqual(
    pick(env.GYM_PAL, ['wallHi', 'wall', 'wallShade', 'glass', 'glassLo', 'glassHi', 'door', 'doorLo', 'doorSeam', 'step', 'stepLo']),
    {
      wallHi: '#d0d0dc',
      wall: '#a8a8b8',
      wallShade: '#888898',
      glass: '#5890f8',
      glassLo: '#3868c8',
      glassHi: '#c8e8ff',
      door: '#d8d8e8',
      doorLo: '#a8a8c0',
      doorSeam: '#8888a0',
      step: '#d0d0dc',
      stepLo: '#9c9cac',
    },
    'GYM_PAL values',
  );
  assert.equal(env.HOUSE_ROOFS.length, 4, 'HOUSE_ROOFS length');
  const roofs = [
    ['#7c9ce8', '#4c74cc', '#34549c'],
    ['#f08c68', '#cc6444', '#9c442c'],
    ['#6cbc80', '#42905a', '#2c6642'],
    ['#cc84d0', '#a658ac', '#7a3c80'],
  ];
  env.HOUSE_ROOFS.forEach((entry, i) => {
    assert.equal(typeof entry.name, 'string', `HOUSE_ROOFS[${i}].name`);
    assert.deepEqual([entry.hi, entry.mid, entry.shade], roofs[i], `HOUSE_ROOFS[${i}] ${entry.name}`);
    for (const c of [entry.hi, entry.mid, entry.shade]) assert.match(c, /^#[0-9a-f]{6}$/, `HOUSE_ROOFS[${i}] colour ${c}`);
  });
  assert.deepEqual(pick(env.LEAGUE, ['roof', 'emblem', 'trim']), { roof: '#7838c8', emblem: '#f8d030', trim: '#f8d030' }, 'LEAGUE');
});

test('TOWN, VILLAGE, HOUSE_PAL and DAY_TINT constants match the contract', () => {
  assert.deepEqual(
    pick(env.TOWN, [
      'fontSize',
      'fallbackFontSize',
      'maxWidth',
      'maxPad',
      'maxChars',
      'anchorOffset',
      'plateFill',
      'platePad',
      'plateHeight',
      'plateBottomOffset',
      'plateRadius',
      'plateStroke',
      'plateStrokePx',
      'textFill',
      'textStroke',
      'textStrokeFactor',
      'glowColor',
      'glowRadius',
      'glowAlphaBase',
      'glowAlphaPulse',
      'cullPadMin',
      'cullPadFactor',
      'nightLightRadius',
      'nightLightAlpha',
      'villageNightLightRadius',
      'villageNightLightAlpha',
    ]),
    {
      fontSize: 10,
      fallbackFontSize: 8,
      maxWidth: 240,
      maxPad: 8,
      maxChars: 29,
      anchorOffset: -24,
      plateFill: 'rgba(24,16,40,0.78)',
      platePad: 4,
      plateHeight: 15,
      plateBottomOffset: 11,
      plateRadius: 3,
      plateStroke: '#f8f8a0',
      plateStrokePx: 1,
      textFill: '#f8f8a0',
      textStroke: '#2b2338',
      textStrokeFactor: 2,
      glowColor: '#f8a0c0',
      glowRadius: 170,
      glowAlphaBase: 0.12,
      glowAlphaPulse: 0.05,
      cullPadMin: 200,
      cullPadFactor: 132,
      nightLightRadius: 260,
      nightLightAlpha: 0.9,
      villageNightLightRadius: 120,
      villageNightLightAlpha: 0.6,
    },
    'TOWN constants',
  );
  assert.deepEqual(
    pick(env.HOUSE_PAL, ['ink', 'wallHi', 'wall', 'wallShade', 'glass', 'glassShade', 'glint', 'shadow']),
    { ink: '#2b2338', wallHi: '#ffffff', wall: '#f8f8f0', wallShade: '#d0d0d8', glass: '#88c0f8', glassShade: '#5c94d8', glint: '#ffffff', shadow: 'rgba(24,16,40,0.28)' },
    'HOUSE_PAL',
  );
  assert.deepEqual(pick(env.VILLAGE, ['cols', 'rows', 'topTransparent', 'cellSize', 'apronTop']), { cols: 4, rows: 3, topTransparent: 8, cellSize: 16, apronTop: 56 }, 'VILLAGE');
  assert.equal(typeof env.VILLAGE.roofAt, 'function', 'VILLAGE.roofAt');
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) assert.equal(env.VILLAGE.roofAt(c, r), (c + r) & 3, `VILLAGE.roofAt(${c},${r})`);
  assert.deepEqual(
    pick(env.DAY_TINT, ['nightMax', 'nightEnd', 'nightSpan', 'warmMax', 'warmStart', 'warmEnd', 'warmSpan']),
    { nightMax: 0.55, nightEnd: 0.55, nightSpan: 0.45, warmMax: 0.16, warmStart: 0.1, warmEnd: 0.6, warmSpan: 0.5 },
    'DAY_TINT',
  );
  assert.deepEqual(env.DAY_TINT.nightRgb, [18, 16, 44], 'DAY_TINT.nightRgb');
  assert.deepEqual(env.DAY_TINT.warmRgb, [248, 140, 60], 'DAY_TINT.warmRgb');
});

// =====================================================================
// 2. Town tiers
// =====================================================================

test('townTier applies league > gyms > village > town precedence for every combination', () => {
  for (const league of [true, false, undefined]) {
    for (const gyms of [[], [[0, 'fire']], undefined]) {
      for (const village of [true, false, undefined]) {
        const t = {};
        if (league !== undefined) t.league = league;
        if (gyms !== undefined) t.gyms = gyms;
        if (village !== undefined) t.village = village;
        const expected = league ? 'league' : gyms && gyms.length ? 'gym' : village ? 'village' : 'town';
        assert.equal(env.townTier(t), expected, `townTier(${JSON.stringify(t)})`);
      }
    }
  }
  assert.equal(env.townTier(null), 'town', 'townTier(null)');
  assert.equal(env.townTier(undefined), 'town', 'townTier(undefined)');
  assert.equal(env.townTier({ league: false, gyms: undefined, village: undefined }), 'town');
  assert.equal(env.townTier({ gyms: null }), 'town');
  assert.equal(env.townTier({ league: true, gyms: [[0, 'water']], village: true }), 'league');
  assert.equal(env.townTier({ gyms: [[0, 'water']], village: true }), 'gym');
});

test('townTier reproduces the seed-7 tier counts on a synthetic 733-town world', () => {
  const towns = [
    ...Array.from({ length: 25 }, () => ({ league: true, gyms: [], village: false })),
    ...Array.from({ length: 114 }, () => ({ league: false, gyms: [[0, 'fire']], village: false })),
    ...Array.from({ length: 44 }, () => ({ league: false, gyms: [], village: false })),
    ...Array.from({ length: 550 }, () => ({ league: false, gyms: [], village: true })),
  ];
  assert.equal(towns.length, 733, 'synthetic town count');
  const counts = { league: 0, gym: 0, town: 0, village: 0 };
  for (const t of towns) counts[env.townTier(t)]++;
  const expected = { league: 25, gym: 114, town: 44, village: 550 };
  assert.deepEqual(counts, expected, `synthetic tier counts ${JSON.stringify(counts)}`);
  assert.deepEqual({ ...env.SEED7_TOWN_COUNTS }, expected, `SEED7_TOWN_COUNTS ${JSON.stringify(env.SEED7_TOWN_COUNTS)}`);
  assert.equal(counts.league + counts.gym + counts.town + counts.village, 733);
  // A seed-7-like mix with 550 villages still resolves every village out of the residual non-league/non-gym towns.
  const reordered = [...towns].reverse();
  const counts2 = { league: 0, gym: 0, town: 0, village: 0 };
  for (const t of reordered) counts2[env.townTier(t)]++;
  assert.deepEqual(counts2, expected, 'counts are order independent');
});

// =====================================================================
// 3. Orb constants, geometry, silhouette IoU, contrast
// =====================================================================

test('ORB constants match spec §5.3 exactly', () => {
  assert.equal(env.ORB.ink, '#2b2338', 'ORB.ink');
  assert.deepEqual(
    pick(env.ORB.e, ['kind', 'shape', 'r', 'haloR', 'halo', 'ringR', 'coreR', 'core', 'hiR', 'hiDx', 'hiDy', 'hi', 'specR', 'specDx', 'specDy', 'spec']),
    {
      kind: 'e',
      shape: 'disc',
      r: 4,
      haloR: 7.6,
      halo: 'rgba(248,232,120,0.38)',
      ringR: 6,
      coreR: 4,
      core: '#f8d848',
      hiR: 3.2,
      hiDx: -0.5,
      hiDy: -0.5,
      hi: '#f8e878',
      specR: 1.2,
      specDx: -1.5,
      specDy: -1.5,
      spec: '#ffffff',
    },
    'ORB.e',
  );
  assert.deepEqual(
    pick(env.ORB.x, ['kind', 'shape', 'haloFactor', 'halo', 'ringPad', 'core', 'hiFactor', 'hiDx', 'hiDy', 'hi', 'specFactor', 'specDx', 'specDy', 'spec', 'rMin', 'rMax', 'logK', 'logBase']),
    {
      kind: 'x',
      shape: 'rhombus',
      haloFactor: 1.9,
      halo: 'rgba(120,200,248,0.42)',
      ringPad: 2,
      core: '#4c9cf0',
      hiFactor: 0.6,
      hiDx: -0.18,
      hiDy: -0.18,
      hi: '#9cdcff',
      specFactor: 0.28,
      specDx: -0.35,
      specDy: -0.35,
      spec: '#ffffff',
      rMin: 4,
      rMax: 12,
      logK: 1.6,
      logBase: 4,
    },
    'ORB.x',
  );
  assert.deepEqual(
    {
      item: pick(env.ORB.badge.item, ['haloR', 'halo', 'accentR', 'accent', 'ringR', 'plateR', 'plate']),
      mega: pick(env.ORB.badge.mega, ['haloR', 'halo', 'accentR', 'accent', 'ringR', 'plateR', 'plate']),
      dmax: pick(env.ORB.badge.dmax, ['haloR', 'halo', 'accentR', 'accent', 'ringR', 'plateR', 'plate']),
    },
    {
      item: { haloR: 18, halo: 'rgba(255,255,255,0.40)', accentR: 0, accent: null, ringR: 15.5, plateR: 14, plate: '#f8f8f0' },
      mega: { haloR: 19, halo: 'rgba(224,96,232,0.45)', accentR: 17.5, accent: '#e060e8', ringR: 15.5, plateR: 14, plate: '#f8f8f0' },
      dmax: { haloR: 19, halo: 'rgba(248,64,96,0.45)', accentR: 17.5, accent: '#f84060', ringR: 15.5, plateR: 14, plate: '#f8f8f0' },
    },
    'ORB.badge',
  );
  assert.deepEqual(pick(env.ORB.icon, ['size', 'off']), { size: 28, off: 14 }, 'ORB.icon');
  assert.deepEqual(pick(env.ORB.fallback, ['size', 'block', 'dotSize', 'dot']), { size: 9, block: '#2b2338', dotSize: 3, dot: '#fffbe6' }, 'ORB.fallback');
  assert.deepEqual(pick(env.ORB.cap, ['full', 'drawn']), { full: 48, drawn: 96 }, 'ORB.cap');
});

test('xRadius follows min(12, 4 + log10(v+1)*1.6) with guards and monotonic growth', () => {
  const formula = v => Math.min(12, 4 + Math.log10(v + 1) * 1.6);
  assert.equal(env.xRadius(0), 4, 'xRadius(0)');
  assertNear(env.xRadius(1), 4.48164799306237, 1e-3, 'xRadius(1)');
  assertNear(env.xRadius(999), 8.8, 1e-3, 'xRadius(999)');
  assert.equal(env.xRadius(99999), 12, 'xRadius(99999)');
  assert.equal(env.xRadius(1e9), 12, 'xRadius(1e9)');
  assert.equal(env.xRadius(-5), 4, 'xRadius(-5)');
  assert.equal(env.xRadius(NaN), 4, 'xRadius(NaN)');
  assert.equal(env.xRadius(undefined), 4, 'xRadius(undefined)');
  let prev = -Infinity;
  for (const v of [0, 1, 10, 100, 999, 9999, 99999]) {
    const got = env.xRadius(v);
    assertNear(got, formula(v), 1e-9, `xRadius(${v})`);
    assert.ok(got >= prev, `xRadius must be non-decreasing: ${got} after ${prev}`);
    prev = got;
  }
  assert.equal(env.xRadius(1), env.xRadius(1), 'xRadius deterministic');
});

test('orbShape geometry for e, x, item, mega, dmax and unknown kinds', () => {
  const e = env.orbShape(10, 20, 1, 'e');
  assert.equal(e.kind, 'e', 'e kind');
  assert.equal(e.shape, 'disc', 'e shape');
  assert.equal(e.haloR, 7.6, 'e haloR');
  assert.equal(e.ringR, 6, 'e ringR');
  assert.equal(e.coreR ?? e.r, 4, 'e core radius');
  assert.equal(e.core, '#f8d848', 'e core');
  assert.equal(e.hiR, 3.2, 'e hiR');
  assert.equal(e.hiX, 9.5, 'e hiX');
  assert.equal(e.hiY, 19.5, 'e hiY');
  assert.equal(e.hi, '#f8e878', 'e hi');
  assert.equal(e.specR, 1.2, 'e specR');
  assert.equal(e.specX, 8.5, 'e specX');
  assert.equal(e.specY, 18.5, 'e specY');
  assert.equal(e.spec, '#ffffff', 'e spec');

  const r1 = 4 + Math.log10(2) * 1.6;
  const x = env.orbShape(10, 20, 1, 'x');
  assert.equal(x.kind, 'x', 'x kind');
  assert.equal(x.shape, 'rhombus', 'x shape');
  assert.equal(x.core, '#4c9cf0', 'x core');
  assert.equal(x.hi, '#9cdcff', 'x hi');
  assert.equal(x.spec, '#ffffff', 'x spec');
  assertNear(x.haloR, 1.9 * r1, 1e-9, 'x haloR');
  assertNear(x.ringR, r1 + 2, 1e-9, 'x ringR');
  assertNear(x.hiR, 0.6 * r1, 1e-9, 'x hiR');
  assertNear(x.hiX, 10 - 0.18 * r1, 1e-9, 'x hiX');
  assertNear(x.hiY, 20 - 0.18 * r1, 1e-9, 'x hiY');
  assertNear(x.specR, 0.28 * r1, 1e-9, 'x specR');
  assertNear(x.specX, 10 - 0.35 * r1, 1e-9, 'x specX');
  assertNear(x.specY, 20 - 0.35 * r1, 1e-9, 'x specY');

  for (const [kind, expectedKind, haloR, accentR, accent] of [
    ['oran-berry', 'item', 18, 0, null],
    ['mega', 'mega', 19, 17.5, '#e060e8'],
    ['dmax', 'dmax', 19, 17.5, '#f84060'],
    ['', 'item', 18, 0, null],
    [null, 'item', 18, 0, null],
  ]) {
    const s = env.orbShape(40, 50, 0, kind);
    assert.equal(s.kind, expectedKind, `orbShape kind for ${JSON.stringify(kind)}`);
    assert.equal(s.shape, 'disc', `orbShape shape for ${JSON.stringify(kind)}`);
    assert.equal(s.haloR, haloR, `orbShape haloR for ${JSON.stringify(kind)}`);
    assert.equal(s.ringR, 15.5, `orbShape ringR for ${JSON.stringify(kind)}`);
    assert.equal(s.plateR, 14, `orbShape plateR for ${JSON.stringify(kind)}`);
    assert.equal(s.accentR, accentR, `orbShape accentR for ${JSON.stringify(kind)}`);
    assert.equal(s.accent, accent, `orbShape accent for ${JSON.stringify(kind)}`);
    assert.equal(s.iconX, 40 - 14, `orbShape iconX for ${JSON.stringify(kind)}`);
    assert.equal(s.iconY, 50 - 14, `orbShape iconY for ${JSON.stringify(kind)}`);
    assert.equal(s.iconSize, 28, `orbShape iconSize for ${JSON.stringify(kind)}`);
  }
});

test('e-disc vs x-rhombus silhouette IoU is invariant and stays in 0.635–0.640', () => {
  const N = 1024;
  const analytic = 2 / Math.PI;
  assert.ok(analytic >= 0.635 && analytic <= 0.64, `analytic IoU 2/π = ${analytic.toFixed(6)} must lie in [0.635, 0.640]`);
  const cases = [];
  for (const v of [0, 1, 999, 99999]) {
    const r = Math.min(12, 4 + Math.log10(v + 1) * 1.6);
    const R = r + 2;
    const step = (2 * R) / N;
    let inter = 0;
    let union = 0;
    let discA = 0;
    let rhombA = 0;
    for (let i = 0; i < N; i++) {
      const dx = -R + (i + 0.5) * step;
      for (let j = 0; j < N; j++) {
        const dy = -R + (j + 0.5) * step;
        const inDisc = dx * dx + dy * dy <= R * R;
        const inRhomb = Math.abs(dx) + Math.abs(dy) <= R;
        if (inDisc) discA++;
        if (inRhomb) rhombA++;
        if (inDisc && inRhomb) inter++;
        if (inDisc || inRhomb) union++;
      }
    }
    const iou = inter / union;
    const areaRatio = discA / rhombA;
    assert.ok(iou >= 0.635 && iou <= 0.64, `independent IoU v=${v} r=${r.toFixed(3)} R=${R} N=${N}: ${iou.toFixed(6)} must lie in [0.635, 0.640]`);
    assert.ok(iou <= 0.7, `independent IoU v=${v} = ${iou.toFixed(6)} must be <= 0.70`);
    assert.ok(areaRatio >= 1.55 && areaRatio <= 1.58, `e-disc/x-rhombus area ratio v=${v}: ${areaRatio.toFixed(4)} must lie in [1.55, 1.58]`);
    const mod = env.silhouetteIoU(v);
    assert.ok(mod >= 0.635 && mod <= 0.64, `env-theme silhouetteIoU(${v}) = ${Number(mod).toFixed(6)} must lie in [0.635, 0.640]`);
    assert.ok(mod <= 0.7, `env-theme silhouetteIoU(${v}) = ${Number(mod).toFixed(6)} must be <= 0.70`);
    cases.push({ v, r, iou, areaRatio, mod });
  }
  // Deterministic repeat call.
  assert.equal(env.silhouetteIoU(1), env.silhouetteIoU(1), 'silhouetteIoU deterministic');
});

test('fallback chip contrast sits far above the 9:1 / 12:1 floors', () => {
  const block = env.ORB.fallback.block;
  const plate = env.ORB.badge.item.plate;
  const dot = env.ORB.fallback.dot;
  const blockVsPlate = contrast(block, plate);
  const dotVsBlock = contrast(dot, block);
  assert.ok(blockVsPlate >= 9, `fallback ink block ${block} vs plate ${plate} = ${blockVsPlate.toFixed(3)} must be >= 9`);
  assert.ok(dotVsBlock >= 12, `fallback dot ${dot} vs ink block ${block} = ${dotVsBlock.toFixed(3)} must be >= 12`);
  assert.equal(env.ORB.fallback.size, 9, 'fallback chip size');
  assert.equal(env.ORB.fallback.dotSize, 3, 'fallback dot size');
});

test('dual-ring contrast holds over all 25 MINI colours and MINI has 25 lowercase entries', () => {
  const entries = Object.entries(MINI);
  assert.equal(entries.length, 25, `MINI must have 25 entries, got ${entries.length}`);
  for (const [key, colour] of entries) {
    assert.match(colour, /^#[0-9a-f]{6}$/, `MINI[${key}] = ${colour} must be a 6-digit lowercase hex`);
  }
  const keys = entries.map(([k]) => k);
  assert.equal(new Set(keys).size, 25, 'MINI tile ids must be unique');
  if (keys.every(k => /^\d+$/.test(k))) {
    assert.deepEqual(
      keys.map(Number).sort((a, b) => a - b),
      Object.values(T).sort((a, b) => a - b),
      'numeric MINI ids must cover all 25 tile ids',
    );
  } else if (Object.keys(T).includes(keys[0])) {
    assert.deepEqual(keys.slice().sort(), Object.keys(T).sort(), 'named MINI ids must cover all 25 tile ids');
  }

  const ink = env.COLORS.ink;
  const cores = { e: env.ORB.e.hi, x: env.ORB.x.hi, item: env.ORB.badge.item.plate };
  const floors = { e: 3.5, x: 3.3, item: 3.9 };
  for (const kind of ['e', 'x', 'item']) {
    let worst = { key: '', colour: '', eff: Infinity, ink: 0, core: 0 };
    let below = 0;
    for (const [key, colour] of entries) {
      const inkR = contrast(ink, colour);
      const coreR = contrast(cores[kind], colour);
      const eff = Math.max(inkR, coreR);
      if (eff < 3) below++;
      if (eff < worst.eff) worst = { key, colour, eff, ink: inkR, core: coreR };
    }
    assert.equal(below, 0, `${kind}: ${below} MINI floors fall below the 3.0 dual-ring floor (worst ${worst.key} ${worst.colour} ${worst.eff.toFixed(3)})`);
    assert.ok(
      worst.eff >= floors[kind],
      `${kind}: worst dual-ring floor ${worst.key} ${worst.colour} eff=${worst.eff.toFixed(3)} (ink ${worst.ink.toFixed(3)}, core ${worst.core.toFixed(3)}) must be >= ${floors[kind]}`,
    );
  }
});

// =====================================================================
// 4. Static V1 pulses, MARKER, dayTint
// =====================================================================

test('V1 pulses are frozen to zero and orbGlow returns null', () => {
  assert.equal(env.orbPulse(0, { id: 1 }), 0, 'orbPulse(0,{id:1})');
  assert.equal(env.orbPulse(123.4, { id: 7 }), 0, 'orbPulse(123.4,{id:7})');
  assert.equal(env.orbPulse(NaN, {}), 0, 'orbPulse(NaN,{})');
  assert.equal(env.orbPulse(99, undefined), 0, 'orbPulse(99,undefined)');
  assert.equal(env.townPulse(0), 0, 'townPulse(0)');
  assert.equal(env.townPulse(99), 0, 'townPulse(99)');
  assert.equal(env.townPulse(NaN), 0, 'townPulse(NaN)');
  assert.equal(env.orbGlow(0, { id: 1 }, 10, 0.5), null, 'orbGlow(...)');
  assert.equal(env.orbGlow(), null, 'orbGlow()');
});

test('MARKER table matches the contract and gym stays distinct from BUILD', () => {
  assert.equal(env.MARKER.keyline, '#2b2338', 'MARKER.keyline');
  assert.equal(env.MARKER.keylineWidth, 1, 'MARKER.keylineWidth');
  assert.deepEqual(
    {
      me: pick(env.MARKER.me, ['fill', 'shape', 'size']),
      boss: pick(env.MARKER.boss, ['fill', 'shape', 'size']),
      npc: pick(env.MARKER.npc, ['fill', 'shape', 'size']),
      battle: pick(env.MARKER.battle, ['fill', 'shape', 'size']),
      wild: pick(env.MARKER.wild, ['fill', 'shape', 'size']),
      league: pick(env.MARKER.league, ['fill', 'shape', 'size']),
      gym: pick(env.MARKER.gym, ['fill', 'shape', 'size']),
      town: pick(env.MARKER.town, ['fill', 'shape', 'size']),
      village: pick(env.MARKER.village, ['fill', 'shape', 'size']),
    },
    {
      me: { fill: '#ffffff', shape: 'diamond', size: 6 },
      boss: { fill: '#c060ff', shape: 'disc', size: 7 },
      npc: { fill: '#f8d030', shape: 'disc', size: 4 },
      battle: { fill: '#f8a030', shape: 'disc', size: 4 },
      wild: { fill: '#f83838', shape: 'disc', size: 4 },
      league: { fill: '#f8d030', shape: 'disc', size: 5 },
      gym: { fill: '#e84038', shape: 'disc', size: 4 },
      town: { fill: '#ffffff', shape: 'disc', size: 4 },
      village: { fill: '#ffffff', shape: 'dot', size: 2 },
    },
    'MARKER kinds',
  );
  for (const kind of ['me', 'boss', 'npc', 'battle', 'wild', 'league', 'gym', 'town', 'village']) {
    assert.match(env.MARKER[kind].fill, /^#[0-9a-f]{6}$/, `MARKER.${kind}.fill`);
  }
  assert.equal(env.MARKER.me.shape, 'diamond');
  assert.equal(env.MARKER.village.shape, 'dot');
  assert.equal(env.MARKER.village.size, 2);
  assert.match(env.MARKER.visited.stroke, /^#[0-9a-f]{6}$/, 'MARKER.visited.stroke');
  assert.ok(env.MARKER.gym.fill !== SPEC_MINI[T.BUILD], `gym marker ${env.MARKER.gym.fill} must differ from BUILD ${SPEC_MINI[T.BUILD]}`);
  assert.equal(env.MARKER.gym.fill, '#e84038');
});

test('dayTint follows the continuous night/warm formulas at key days', () => {
  const d1 = env.dayTint(1);
  assert.equal(d1.day, 1, 'dayTint(1).day');
  assert.equal(d1.nightA, 0, 'nightA at day 1');
  assert.equal(d1.warmA, 0, 'warmA at day 1');
  assert.ok(d1.night.startsWith('rgba(18,16,44,'), `night string at day 1: ${d1.night}`);
  assert.ok(d1.warm.startsWith('rgba(248,140,60,'), `warm string at day 1: ${d1.warm}`);

  const d055 = env.dayTint(0.55);
  assertNear(d055.nightA, 0, 1e-9, 'nightA at day 0.55');
  assert.ok(d055.warmA > 0 && d055.warmA < 0.16, `warmA at day 0.55 must lie in (0, 0.16), got ${d055.warmA}`);
  // dayTint rounds alphas to 6 decimals for stable colour strings.
  assertNear(d055.warmA, 0.16 * Math.sin((Math.PI * (0.55 - 0.1)) / 0.5), 2e-6, 'warmA at day 0.55');

  // night runs to day 0.55, so day 0.35 still carries night tint 0.55 * (0.55 - 0.35) / 0.45.
  const d035 = env.dayTint(0.35);
  assertNear(d035.nightA, (0.55 * (0.55 - 0.35)) / 0.45, 2e-6, 'nightA at day 0.35');
  assertNear(d035.warmA, 0.16, 1e-6, 'warmA at day 0.35');
  assert.ok(d035.night.startsWith('rgba(18,16,44,'), `night string at day 0.35: ${d035.night}`);
  assert.ok(d035.warm.startsWith('rgba(248,140,60,'), `warm string at day 0.35: ${d035.warm}`);

  const d010 = env.dayTint(0.1);
  assertNear(d010.warmA, 0, 1e-9, 'warmA at day 0.10');
  assertNear(d010.nightA, 0.55, 1e-9, 'nightA at day 0.10');

  const d0 = env.dayTint(0);
  assertNear(d0.nightA, 0.55, 1e-9, 'nightA at day 0');
  assertNear(d0.warmA, 0, 1e-9, 'warmA at day 0');

  const d060 = env.dayTint(0.6);
  assertNear(d060.warmA, 0, 1e-9, 'warmA at day 0.60');
  assertNear(d060.nightA, 0, 1e-9, 'nightA at day 0.60');
});

test('dayTint is continuous, monotone, bounded and treats non-finite days as full day', () => {
  let prev = env.dayTint(0);
  let maxDN = 0;
  let maxDW = 0;
  let maxWarm = 0;
  for (let i = 1; i <= 100; i++) {
    const day = i / 100;
    const cur = env.dayTint(day);
    assert.equal(cur.day, day, `dayTint(${day}).day`);
    assert.ok(cur.nightA >= 0 && cur.nightA <= 0.55, `nightA at ${day} = ${cur.nightA} outside [0, 0.55]`);
    assert.ok(cur.warmA >= 0 && cur.warmA <= 0.16, `warmA at ${day} = ${cur.warmA} outside [0, 0.16]`);
    const dn = Math.abs(cur.nightA - prev.nightA);
    const dw = Math.abs(cur.warmA - prev.warmA);
    maxDN = Math.max(maxDN, dn);
    maxDW = Math.max(maxDW, dw);
    assert.ok(dn <= 0.0123, `|ΔnightA| at day ${day} = ${dn.toFixed(5)} must be <= 0.0123`);
    assert.ok(dw <= 0.0101, `|ΔwarmA| at day ${day} = ${dw.toFixed(5)} must be <= 0.0101`);
    assert.ok(cur.nightA <= prev.nightA + 1e-12, `nightA must be non-increasing at day ${day}: ${prev.nightA} -> ${cur.nightA}`);
    maxWarm = Math.max(maxWarm, cur.warmA);
    prev = cur;
  }
  assert.ok(maxDN <= 0.0123 && maxDW <= 0.0101, `max |ΔnightA|=${maxDN.toFixed(5)} |ΔwarmA|=${maxDW.toFixed(5)}`);
  assertNear(maxWarm, 0.16, 1e-6, 'max warmA over day 0..1');
  assertNear(env.dayTint(0.35).warmA, maxWarm, 1e-12, 'warmA peaks at day 0.35');

  for (const bad of [NaN, undefined, null, Infinity, -Infinity, 'noon']) {
    const r = env.dayTint(bad);
    assert.equal(r.day, 1, `dayTint(${String(bad)}).day`);
    assert.equal(r.nightA, 0, `dayTint(${String(bad)}).nightA`);
    assert.equal(r.warmA, 0, `dayTint(${String(bad)}).warmA`);
    assert.ok(r.night.startsWith('rgba(18,16,44,'), `dayTint(${String(bad)}).night`);
    assert.ok(r.warm.startsWith('rgba(248,140,60,'), `dayTint(${String(bad)}).warm`);
  }
  const cold = env.dayTint(-2);
  assert.ok(cold.nightA >= 0 && cold.nightA <= 0.55, `dayTint(-2).nightA = ${cold.nightA}`);
  assert.ok(cold.warmA >= 0 && cold.warmA <= 0.16, `dayTint(-2).warmA = ${cold.warmA}`);
  assert.equal(env.dayTint(2).nightA, 0, 'dayTint(2).nightA');
  assert.equal(env.dayTint(2).warmA, 0, 'dayTint(2).warmA');
  assert.equal(env.dayTint(1.2).warmA, 0, 'warm overlay only exists for day in [0.10, 0.60]');
});

// =====================================================================
// 5. Props: buildings and village
// =====================================================================

test('props module exports constants and the drawing helpers', () => {
  assert.equal(props.TILE, 32, 'props.TILE');
  assert.equal(props.BUILDING_SIZE, 64, 'props.BUILDING_SIZE');
  assert.equal(props.BUILDING_DRAW, 128, 'props.BUILDING_DRAW');
  assert.equal(4 * TILE, 128, '4 * TILE');
  for (const fn of [
    'makeCenter',
    'makeGym',
    'makeLeague',
    'makeVillage',
    'buildingRect',
    'drawBuilding',
    'drawTown',
    'miniTownColor',
    'townArtFor',
    'gymTypeOf',
    'townLabelLayout',
    'drawTownLabel',
    'townGlowSpec',
    'drawTownGlow',
    'drawOrb',
    'drawMiniMarker',
    'markerFor',
  ]) {
    assert.equal(typeof props[fn], 'function', `art/props.js must export ${fn}()`);
  }
});

test('makeCenter paints the 64×64 centre with ink frame, awning, windows and apron under step', () => {
  const { mk } = makeMockFactory();
  const canvas = props.makeCenter(mk);
  assert.equal(canvas.width, 64, 'makeCenter canvas width');
  assert.equal(canvas.height, 64, 'makeCenter canvas height');
  const ops = canvas.ctx.ops;
  assert.ok(ops.length > 100, `makeCenter should emit its full rect list, got ${ops.length} ops`);
  assert.ok(
    ops.every(o => o.op === 'fillRect'),
    `makeCenter must paint only with fillRect, got ${[...new Set(ops.map(o => o.op))].join(',')}`,
  );

  for (const frame of [
    [0, 6, 64, 50],
    [1, 5, 62, 1],
    [2, 4, 60, 1],
  ]) {
    assert.ok(hasRect(ops, env.ENV.ink, frame), `makeCenter ink frame rect [${frame}] missing`);
  }
  assert.ok(hasRect(ops, env.CENTER_PAL.roofMid, [1, 6, 62, 15]), 'makeCenter roofMid rect missing');
  assert.ok(hasRect(ops, env.CENTER_PAL.roofHi, [1, 5, 62, 1]), 'makeCenter roofHi rect missing');
  assert.ok(hasRect(ops, env.CENTER_PAL.roofShade, [59, 6, 4, 15]), 'makeCenter roofShade rect missing');
  assert.ok(
    ops.some(o => o.fillStyle === env.ENV.inkSoft && o.args[0] === 1 && o.args[2] === 62 && o.args[3] === 1 && (o.args[1] === 20 || o.args[1] === 21)),
    'makeCenter eave seam ENV.inkSoft rect missing',
  );

  // Striped awning: 62 one-px ops at y=22 alternating roofMid (3 px) and wallHi (2 px).
  const awning = rectOps(ops).filter(o => o.args[1] === 22 && o.args[2] === 1);
  assert.equal(awning.length, 62, `makeCenter awning must have 62 stripe ops, got ${awning.length}`);
  assert.equal(new Set(awning.map(o => o.args[0])).size, 62, 'awning x positions must be unique');
  for (let x = 1; x <= 62; x++) {
    const red = (x - 1) % 12 < 6;
    const opsAtX = awning.filter(o => o.args[0] === x);
    assert.equal(opsAtX.length, 1, `awning stripe x=${x}`);
    assert.equal(opsAtX[0].fillStyle, red ? env.CENTER_PAL.roofMid : env.CENTER_PAL.wallHi, `awning stripe colour x=${x}`);
    assert.equal(opsAtX[0].args[3], red ? 3 : 2, `awning stripe height x=${x}`);
  }

  // Two ink-framed windows at x 5 and 45.
  assert.ok(hasRect(ops, env.ENV.ink, [5, 29, 14, 10]), 'makeCenter window frame at x=5 missing');
  assert.ok(hasRect(ops, env.ENV.ink, [45, 29, 14, 10]), 'makeCenter window frame at x=45 missing');
  assert.equal(rectOps(ops).filter(o => o.fillStyle === env.ENV.ink && o.args[1] === 29 && o.args[2] === 14 && o.args[3] === 10).length, 2, 'makeCenter must have exactly two window frames');

  // Apron shadow rows, then step slab on top.
  const apronRects = [
    [2, 56, 62, 4],
    [8, 60, 56, 3],
    [16, 63, 44, 1],
  ];
  const apronIdx = apronRects.map(r => {
    const i = ops.findIndex(o => o.op === 'fillRect' && o.fillStyle === env.ENV.apron && o.args.every((v, n) => Math.abs(v - r[n]) <= 1e-9));
    assert.ok(i >= 0, `makeCenter apron shadow rect [${r}] missing`);
    return i;
  });
  const stepIdx = ops.findIndex(o => o.op === 'fillRect' && o.fillStyle === env.CENTER_PAL.step && o.args.every((v, n) => Math.abs(v - [25, 56, 14, 2][n]) <= 1e-9));
  const stepLoIdx = ops.findIndex(o => o.op === 'fillRect' && o.fillStyle === env.CENTER_PAL.stepLo && o.args.every((v, n) => Math.abs(v - [25, 58, 14, 1][n]) <= 1e-9));
  assert.ok(stepIdx >= 0, 'makeCenter step rect [25,56,14,2] missing');
  assert.ok(stepLoIdx >= 0, 'makeCenter step shade rect [25,58,14,1] missing');
  assert.ok(Math.max(...apronIdx) < Math.min(stepIdx, stepLoIdx), `makeCenter apron ops ${apronIdx} must precede step ops ${stepIdx}/${stepLoIdx}`);
});

test('makeCenter uses only CENTER_PAL/ENV/ORB colours inside the 64×64 canvas', () => {
  const { mk } = makeMockFactory();
  const canvas = props.makeCenter(mk);
  const allowed = new Set([
    ...Object.values(env.CENTER_PAL).filter(v => typeof v === 'string'),
    ...Object.values(env.ENV).filter(v => typeof v === 'string'),
    env.ORB.fallback.block,
    env.ORB.fallback.dot,
    env.ORB.badge.item.plate,
    env.COLORS.ink,
  ]);
  for (const op of canvas.ctx.ops) {
    assert.ok(allowed.has(op.fillStyle), `makeCenter used non-palette fillStyle ${op.fillStyle} at [${op.args}]`);
    const [x, y, w, h] = op.args;
    for (const [name, v] of [
      ['x', x],
      ['y', y],
      ['w', w],
      ['h', h],
    ]) {
      assert.ok(Number.isFinite(v), `makeCenter rect ${name} is not finite: ${op.args}`);
    }
    assert.ok(x >= -1e-9 && y >= -1e-9 && x + w <= 64 + 1e-9 && y + h <= 64 + 1e-9, `makeCenter fillRect [${op.args}] escapes the 64×64 canvas`);
  }
});

test('makeGym paints roof, gloss, 9 veil ribs, eave, emblem cells and apron', () => {
  const { mk } = makeMockFactory();
  const roof = '#a040a0';
  const emblemColour = '#f8d030';
  const canvas = props.makeGym(roof, emblemColour, mk);
  assert.equal(canvas.width, 64, 'makeGym canvas width');
  assert.equal(canvas.height, 64, 'makeGym canvas height');
  const ops = canvas.ctx.ops;
  assert.ok(
    ops.every(o => o.op === 'fillRect'),
    `makeGym must paint only with fillRect, got ${[...new Set(ops.map(o => o.op))].join(',')}`,
  );
  assert.ok(hasRect(ops, roof, [1, 4, 62, 16]), 'makeGym roof rect [1,4,62,16] missing');
  assert.ok(hasRect(ops, roof, [2, 3, 60, 1]), 'makeGym roof top rect [2,3,60,1] missing');
  assert.ok(hasRect(ops, env.ENV.ink, [0, 4, 64, 52]), 'makeGym ink frame rect missing');
  assert.ok(hasRect(ops, env.ENV.gloss, [3, 4, 58, 1]), 'makeGym gloss rect [3,4,58,1] missing');
  const ribs = rectOps(ops).filter(o => o.fillStyle === env.ENV.veil && o.args[1] === 5 && o.args[2] === 2 && o.args[3] === 14);
  assert.equal(ribs.length, 9, `makeGym veil rib count = ${ribs.length}, expected 9`);
  assert.deepEqual(
    ribs.map(o => o.args[0]).sort((a, b) => a - b),
    [5, 11, 17, 23, 29, 35, 41, 47, 53],
    'makeGym veil rib x positions',
  );
  assert.ok(hasRect(ops, env.ENV.inkSoft, [1, 20, 62, 1]), 'makeGym eave seam ENV.inkSoft rect [1,20,62,1] missing');
  const cellCounts = assertEmblemCells(ops, emblemColour, 'makeGym');
  const counts = emblemChars();
  assert.deepEqual(cellCounts, counts, `makeGym emblem cell fill counts ${JSON.stringify(cellCounts)}`);
  assert.equal(rectOps(ops).filter(o => o.fillStyle === roof && inBox(o, 26, 7, 39, 20)).length, 0, 'makeGym roof colour must not leak into the emblem box');
  for (const r of [
    [2, 56, 62, 4],
    [8, 60, 56, 3],
    [16, 63, 44, 1],
  ]) {
    assert.ok(hasRect(ops, env.ENV.apron, r), `makeGym apron rect [${r}] missing`);
  }
  assert.ok(hasRect(ops, env.GYM_PAL.step, [25, 56, 14, 2]), 'makeGym step rect missing');
  assert.ok(hasRect(ops, env.GYM_PAL.stepLo, [25, 58, 14, 1]), 'makeGym step shade rect missing');
});

test('makeGym with the default white emblem paints every cell and falls back for missing roof/emblem', () => {
  const { mk } = makeMockFactory();
  const white = props.makeGym('#a040a0', '#f8f8f0', mk);
  const whiteOps = white.ctx.ops;
  assert.ok(hasRect(whiteOps, '#a040a0', [1, 4, 62, 16]), 'makeGym roof rect with white emblem missing');
  const counts = emblemChars();
  const inner = rectOps(whiteOps).filter(o => inBox(o, 26, 7, 39, 20));
  assert.equal(inner.length, counts.o + counts.E + counts.W, 'all 129 emblem cells painted');
  assert.equal(inner.filter(o => o.fillStyle === '#f8f8f0').length, counts.E + counts.W, 'E and W cells both paint #f8f8f0');
  assert.equal(inner.filter(o => o.fillStyle === env.ENV.ink).length, counts.o, 'o cells paint ink');
  const whiteCells = assertEmblemCells(whiteOps, '#f8f8f0', 'makeGym white emblem');
  assert.equal(whiteCells.o, counts.o, 'white-emblem ink cell count');

  let fallback;
  assert.doesNotThrow(() => {
    fallback = props.makeGym(null, undefined, mk);
  }, 'makeGym must not throw with missing roof/emblem');
  assert.equal(fallback.width, 64, 'fallback gym width');
  assert.equal(fallback.height, 64, 'fallback gym height');
  const fbOps = fallback.ctx.ops;
  assert.ok(hasRect(fbOps, '#888888', [1, 4, 62, 16]), 'fallback roof rect must be #888888');
  assertEmblemCells(fbOps, '#f8f8f0', 'makeGym fallback emblem');
  const fbInner = rectOps(fbOps).filter(o => inBox(o, 26, 7, 39, 20));
  assert.equal(fbInner.filter(o => o.fillStyle === '#f8f8f0').length, counts.E + counts.W, 'fallback emblem E and W cells paint #f8f8f0');
});

test('makeLeague uses the purple roof, gold emblem and gold trim row', () => {
  const { mk } = makeMockFactory();
  const canvas = props.makeLeague(mk);
  assert.equal(canvas.width, 64, 'makeLeague canvas width');
  assert.equal(canvas.height, 64, 'makeLeague canvas height');
  const ops = canvas.ctx.ops;
  assert.ok(hasRect(ops, '#7838c8', [1, 4, 62, 16]), 'makeLeague roof rect must be #7838c8');
  assert.ok(hasRect(ops, '#f8d030', [1, 19, 62, 1]), 'makeLeague trim row rect [1,19,62,1] must be #f8d030');
  const counts = emblemChars();
  const cells = assertEmblemCells(ops, '#f8d030', 'makeLeague');
  assert.equal(cells.E, counts.E, 'league E cells paint #f8d030');
  assert.equal(cells.W, counts.W, 'league W cells paint #f8f8f0');
  assert.equal(cells.o, counts.o, 'league o cells paint ink');
});

test('makeVillage paints a 4×3 house mosaic with rows 0-7 transparent, apron and no step', () => {
  const { mk } = makeMockFactory();
  const canvas = props.makeVillage(null, mk);
  assert.equal(canvas.width, 64, 'makeVillage canvas width');
  assert.equal(canvas.height, 64, 'makeVillage canvas height');
  const ops = canvas.ctx.ops;
  assert.ok(
    ops.every(o => o.op === 'fillRect'),
    `makeVillage without pave must paint only fillRect, got ${[...new Set(ops.map(o => o.op))].join(',')}`,
  );
  const rects = rectOps(ops);
  for (const r of rects) {
    assert.ok(r.args[1] >= 8 - 1e-9, `makeVillage must leave rows 0-7 transparent, got rect [${r.args}]`);
    assert.ok(r.args[0] >= -1e-9 && r.args[0] + r.args[2] <= 64 + 1e-9 && r.args[1] + r.args[3] <= 64 + 1e-9, `makeVillage rect [${r.args}] escapes canvas`);
  }
  const midByCell = new Map();
  const mids = new Set(env.HOUSE_ROOFS.map(r => r.mid));
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const x0 = c * 16;
      const y0 = 8 + r * 16;
      const cell = rects.filter(o => inBox(o, x0, y0, x0 + 16, y0 + 16));
      assert.ok(
        cell.some(o => o.fillStyle === env.ENV.ink),
        `makeVillage cell (${c},${r}) must contain ink`,
      );
      const usedMids = new Set(cell.filter(o => mids.has(o.fillStyle)).map(o => o.fillStyle));
      assert.equal(usedMids.size, 1, `makeVillage cell (${c},${r}) must use exactly one roof mid colour, got ${[...usedMids].join(',')}`);
      const mid = [...usedMids][0];
      const expected = env.HOUSE_ROOFS[(c + r) & 3].mid;
      assert.equal(mid, expected, `makeVillage cell (${c},${r}) roof mid ${mid} must be ${expected}`);
      midByCell.set(`${c},${r}`, mid);
    }
  }
  assert.equal(new Set(midByCell.values()).size, 4, `makeVillage must use all 4 HOUSE_ROOFS mids, got ${[...new Set(midByCell.values())].join(',')}`);
  assert.equal(new Set(midByCell.values()).size, mids.size);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      if (c < 3) assert.notEqual(midByCell.get(`${c},${r}`), midByCell.get(`${c + 1},${r}`), `horizontal roof neighbour (${c},${r})-(${c + 1},${r}) must differ`);
      if (r < 2) assert.notEqual(midByCell.get(`${c},${r}`), midByCell.get(`${c},${r + 1}`), `vertical roof neighbour (${c},${r})-(${c},${r + 1}) must differ`);
    }
  }
  for (const r of [
    [2, 56, 62, 4],
    [8, 60, 56, 3],
    [16, 63, 44, 1],
  ]) {
    assert.ok(hasRect(ops, env.ENV.apron, r), `makeVillage apron rect [${r}] missing`);
  }
  const stepColours = new Set([env.CENTER_PAL.step, env.CENTER_PAL.stepLo, env.GYM_PAL.step, env.GYM_PAL.stepLo]);
  const steps = rects.filter(o => stepColours.has(o.fillStyle));
  assert.equal(steps.length, 0, `makeVillage must not draw a step slab, found ${steps.map(o => o.args).join(' / ')}`);
});

test('makeVillage blits the pave underlay at all 12 cells before painting', () => {
  const plain = makeMockFactory();
  const plainCanvas = props.makeVillage(null, plain.mk);
  const plainRects = rectOps(plainCanvas.ctx.ops).map(o => ({ args: o.args, fillStyle: o.fillStyle }));

  const paved = makeMockFactory();
  const paveFake = { width: 16, height: 16, name: 'pave-fake' };
  const canvas = props.makeVillage(paveFake, paved.mk);
  const ops = canvas.ctx.ops;
  const draws = ops.map((o, i) => ({ ...o, i })).filter(o => o.op === 'drawImage');
  assert.equal(draws.length, 12, `makeVillage(pave) must call drawImage 12 times, got ${draws.length}`);
  const rects = ops.map((o, i) => ({ ...o, i })).filter(o => o.op === 'fillRect');
  assert.deepEqual(
    rects.map(o => ({ args: o.args, fillStyle: o.fillStyle })),
    plainRects,
    'pave underlay must not add or alter fillRect paint ops',
  );
  const origins = new Set();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const x0 = c * 16;
      const y0 = 8 + r * 16;
      origins.add(`${x0},${y0}`);
      const d = draws.find(o => o.args[0] === paveFake && Math.abs(o.args[1] - x0) <= 1e-9 && Math.abs(o.args[2] - y0) <= 1e-9);
      assert.ok(d, `makeVillage(pave) missing drawImage at cell (${c},${r}) origin (${x0},${y0})`);
      const firstPaint = rects.find(o => inBox(o, x0, y0, x0 + 16, y0 + 16));
      assert.ok(firstPaint, `cell (${c},${r}) has no paint ops`);
      assert.ok(d.i < firstPaint.i, `drawImage for cell (${c},${r}) at op ${d.i} must precede first paint op ${firstPaint.i}`);
    }
  }
  assert.equal(origins.size, 12, '12 distinct cell origins');
  const originsSeen = new Set(draws.map(o => `${o.args[1]},${o.args[2]}`));
  assert.deepEqual(originsSeen, origins, 'drawImage calls must cover the 4×3 cell origins exactly');
});

// =====================================================================
// 6. Props: placement, tier selection, labels, glow, orbs, markers
// =====================================================================

test('buildingRect and drawBuilding place the 128×128 art at the legacy top-left', () => {
  assert.deepEqual(props.buildingRect(5, 7), { x: 96, y: 112, w: 128, h: 128 }, 'buildingRect(5,7)');
  assert.deepEqual(props.buildingRect(10, 20), { x: 256, y: 528, w: 128, h: 128 }, 'buildingRect(10,20)');
  const g = makeMockCtx();
  const art = { width: 64, height: 64, tag: 'art' };
  props.drawBuilding(g, art, 5, 7);
  const draws = g.ops.filter(o => o.op === 'drawImage');
  assert.equal(draws.length, 1, `drawBuilding must issue one drawImage, got ${draws.length}`);
  assert.deepEqual(draws[0].args, [art, 96, 112, 128, 128], 'drawBuilding(5,7) drawImage args');
  assert.equal(draws[0].args[3], 4 * TILE, 'drawing height must be 4*TILE');
  assert.equal(draws[0].args[4], 4 * TILE, 'drawing width must be 4*TILE');
});

test('townArtFor selects league, gym, village and center art by townTier', () => {
  const arts = { league: { id: 'league' }, gym: type => ({ id: `gym:${type}` }), village: { id: 'village' }, center: { id: 'center' } };
  assert.equal(props.townArtFor({ league: true }, arts), arts.league, 'league town');
  assert.equal(props.townArtFor({ league: true, gyms: [[0, 'fire']], village: true }, arts), arts.league, 'league wins over gyms+village');
  assert.deepEqual(props.townArtFor({ gyms: [[0, 'water']] }, arts), { id: 'gym:water' }, 'gym town');
  assert.deepEqual(props.townArtFor({ gyms: [[0, 'water']], village: true }, arts), { id: 'gym:water' }, 'gym wins over village');
  assert.equal(props.townArtFor({ village: true }, arts), arts.village, 'village hamlet');
  assert.equal(props.townArtFor({ gyms: [] }, arts), arts.center, 'plain town Centre');
  assert.equal(props.townArtFor({}, arts), arts.center, 'empty town Centre');
});

test('townArtFor resolves numeric gym indices through REGIONS[region].gyms[index][1] (HEAD semantics)', () => {
  const arts = { league: { id: 'league' }, gym: type => ({ id: `gym:${type}` }), village: { id: 'village' }, center: { id: 'center' } };
  // Real town shape from shared/map.js layTowns: region id + numeric indices into REGIONS[region].gyms.
  let checked = 0;
  for (let ri = 0; ri < REGIONS.length; ri++) {
    const region = REGIONS[ri];
    if (!Array.isArray(region.gyms)) continue;
    for (let gi = 0; gi < region.gyms.length; gi++) {
      const expectedType = region.gyms[gi][1];
      assert.equal(typeof expectedType, 'string', `REGIONS[${ri}].gyms[${gi}][1] must be a type string`);
      // A town is placed on the town named by g[3]; build a gym-town with this single gym index.
      const t = { region: ri, gyms: [gi], league: false, village: false };
      const head = REGIONS[t.region].gyms[t.gyms[0]][1];
      assert.equal(head, expectedType, 'HEAD resolution matches the region gym tuple');
      assert.equal(props.gymTypeOf(t), expectedType, `gymTypeOf region ${ri} gym ${gi}`);
      assert.deepEqual(props.townArtFor(t, arts), { id: `gym:${expectedType}` }, `townArtFor region ${ri} gym ${gi}`);
      checked++;
    }
  }
  assert.ok(checked >= 40, `expected at least 40 region gyms, checked ${checked}`);
  // Kanto (region 0): index 1 is Misty (water), 7 is Giovanni (ground); numeric index alone is not a type.
  assert.equal(props.gymTypeOf({ region: 0, gyms: [1] }), 'water', 'Kanto gym index 1 → water');
  assert.equal(props.gymTypeOf({ region: 0, gyms: [7] }), 'ground', 'Kanto gym index 7 → ground');
  assert.deepEqual(props.townArtFor({ region: 0, gyms: [1], village: true }, arts), { id: 'gym:water' }, 'numeric gym town beats village tier');
  // A town keeping a numeric index but a region without that gym must not throw or read a number as a type.
  assert.equal(props.gymTypeOf({ region: 0, gyms: [999] }), undefined, 'out-of-range gym index resolves to undefined');
  assert.equal(props.gymTypeOf({ gyms: [1] }), undefined, 'missing region resolves to undefined');
  assert.doesNotThrow(() => props.townArtFor({ gyms: [1] }, arts), 'missing region must not throw');
  assert.equal(props.gymTypeOf({ region: 0, gyms: [] }), undefined, 'empty gyms resolves to undefined');
  assert.equal(props.gymTypeOf(null), undefined, 'null town resolves to undefined');
  // Already-resolved forms stay supported for synthetic callers.
  assert.equal(props.gymTypeOf({ gyms: [[0, 'fire']] }), 'fire', '[index, type] pair');
  assert.equal(props.gymTypeOf({ gyms: ['ice'] }), 'ice', 'bare type string');
});

test('townLabelLayout fits 21-char, 40-char and low-z names inside 240 CSS px', () => {
  const g = makeMockCtx();
  const z = 1.3;
  const name = 'Laboratory of Ecology';
  const layout = props.townLabelLayout(g, name, z);
  assert.equal(layout.text, name, 'text stays whole for a 21-char name');
  assert.equal(layout.fontSize, 10, `fontSize for 21 chars: ${layout.fontSize}`);
  assertNear(layout.fontPx, 10 / z, 1e-9, 'fontPx at z=1.3');
  assertNear(layout.width, name.length * (10 / z), 1e-9, 'measured width');
  assert.ok(layout.plate.w * z <= 240 + 1e-9, `plate width ${layout.plate.w * z} CSS px must be <= 240`);
  assertNear(layout.plate.w * z, 218, 1e-6, '21-char plate width in CSS px');
  assertNear(layout.plate.h * z, 15, 1e-9, 'plate height in CSS px');
  assertNear(layout.plate.r * z, 3, 1e-9, 'plate radius in CSS px');
  assertNear(layout.plateLineWidth * z, 1, 1e-9, 'plate stroke width in CSS px');
  assertNear(layout.textLineWidth * z, 2, 1e-9, 'text stroke width in CSS px');
  assertNear(layout.plate.x, -layout.width / 2 - 4 / z, 1e-9, 'plate x centred on 0');
  assertNear(layout.plate.y, -11 / z, 1e-9, 'plate y for anchorY=0');
  assertNear(layout.plate.w, layout.width + 8 / z, 1e-9, 'plate width = text width + 8/z');
  assertNear(layout.x, 0, 1e-9, 'layout x');
  assertNear(layout.y, 0, 1e-9, 'layout y default anchorY');

  const long = 'A'.repeat(40);
  const longLayout = props.townLabelLayout(g, long, z);
  assert.ok(longLayout.text.length <= 29, `40-char name must truncate to <= 29 chars, got ${longLayout.text.length}`);
  assert.equal(longLayout.text.length, 29, 'truncated to 29 chars');
  assert.equal(longLayout.fontSize, 8, `fontSize for 40 chars: ${longLayout.fontSize}`);
  assertNear(longLayout.fontPx, 8 / z, 1e-9, 'fontPx fallback at 8/z');
  assert.ok(longLayout.plate.w * z <= 240 + 1e-9, `40-char plate width ${longLayout.plate.w * z} CSS px must be <= 240`);
  assert.ok(longLayout.width * z <= 232 + 1e-9, `truncated text width ${longLayout.width * z} CSS px must be <= 232`);
  assertNear(longLayout.plate.h * z, 15, 1e-9, '40-char plate height in CSS px');
  assertNear(longLayout.plateLineWidth * z, 1, 1e-9, '40-char plate stroke in CSS px');
  assertNear(longLayout.textLineWidth * z, 2, 1e-9, '40-char text stroke in CSS px');

  const zLow = 0.276;
  const low = props.townLabelLayout(g, name, zLow);
  assert.equal(low.fontSize, 10, 'fontSize at z=0.276');
  assertNear(low.fontPx, 10 / zLow, 1e-9, 'fontPx at z=0.276');
  assert.ok(low.plate.w * zLow <= 240 + 1e-9, `z=0.276 plate width ${low.plate.w * zLow} CSS px must be <= 240`);
  assertNear(low.plate.w * zLow, 218, 1e-6, 'z=0.276 plate width in CSS px');
  assertNear(low.plate.h * zLow, 15, 1e-9, 'z=0.276 plate height in CSS px');
  assertNear(low.plate.r * zLow, 3, 1e-9, 'z=0.276 plate radius in CSS px');
  assertNear(low.plateLineWidth * zLow, 1, 1e-9, 'z=0.276 plate stroke in CSS px');
  assertNear(low.textLineWidth * zLow, 2, 1e-9, 'z=0.276 text stroke in CSS px');

  const lowLong = props.townLabelLayout(g, long, zLow);
  assert.equal(lowLong.fontSize, 8, '40-char name at z=0.276 uses fallback font');
  assert.ok(lowLong.text.length <= 29, '40-char name at z=0.276 truncates');
  assert.ok(lowLong.plate.w * zLow <= 240 + 1e-9, `z=0.276 40-char plate width ${lowLong.plate.w * zLow} CSS px must be <= 240`);
});

test('townLabelLayout tolerates unknown names and honours anchorY', () => {
  const g = makeMockCtx();
  let empty;
  assert.doesNotThrow(() => {
    empty = props.townLabelLayout(g, '', 1.3);
  }, 'empty name must not throw');
  assert.equal(empty.text, '', 'empty name stays empty');
  assert.ok(Number.isFinite(empty.plate.w) && empty.plate.w * 1.3 <= 240, 'empty-name plate width finite and <= 240 CSS px');
  for (const weird of [undefined, null, 12345]) {
    assert.doesNotThrow(
      () => {
        const l = props.townLabelLayout(g, weird, 1.3);
        assert.equal(typeof l.text, 'string', `layout text for ${String(weird)} must be a string`);
        assert.ok(Number.isFinite(l.plate.w), `layout plate width for ${String(weird)} must be finite`);
      },
      `townLabelLayout must tolerate ${String(weird)}`,
    );
  }
  const anchorY = 50;
  const withAnchor = props.townLabelLayout(g, 'Twinleaf Town', 1.3, anchorY);
  assertNear(withAnchor.y, anchorY, 1e-9, 'layout y honours anchorY');
  assertNear(withAnchor.plate.y, anchorY - 11 / 1.3, 1e-9, 'plate y honours anchorY');
  assert.ok(withAnchor.plate.w * 1.3 <= 240 + 1e-9, 'anchorY does not change plate width');
  assert.equal(g.ops.length, 0, 'layout measurement issues no paint ops');
});

function callDrawTownLabel(g, t, z) {
  const before = g.ops.length;
  let ret;
  let firstErr = null;
  try {
    ret = props.drawTownLabel(g, t, z);
    if (g.ops.length > before) return ret;
  } catch (e) {
    firstErr = e;
  }
  g.ops.length = before;
  const anchorY = (t.ty - 3) * TILE - 24;
  return props.drawTownLabel(g, t.n, t.x, anchorY, z);
}

test('drawTownLabel paints plate fill, plate stroke, text stroke, text fill then resets align', () => {
  const z = 1.3;
  const t = { n: 'Laboratory of Ecology', x: 100, ty: 10 };
  const anchorY = (t.ty - 3) * TILE - 24;
  const g = makeMockCtx();
  g.textAlign = 'left';
  callDrawTownLabel(g, t, z);
  const labelOps = g.ops.filter(o => PAINTED.has(o.op));
  assert.deepEqual(
    labelOps.map(o => o.op),
    ['fill', 'stroke', 'strokeText', 'fillText'],
    `drawTownLabel op order must be fill, stroke, strokeText, fillText; got ${labelOps.map(o => o.op).join(',')}`,
  );
  const [plateFill, plateStroke, textStroke, textFill] = labelOps;
  const plate = pathRectOf(plateFill);
  assert.ok(plate, 'plate fill must use a rect/roundRect path');
  assert.equal(plate.cmd, 'roundRect', 'full ctx should use roundRect for the plate');
  assert.equal(plateFill.fillStyle, env.TOWN.plateFill, 'plate fill colour');
  assertNear(plate.args[0], t.x - (21 * (10 / z)) / 2 - 4 / z, 1e-9, 'plate x');
  assertNear(plate.args[1], anchorY - 11 / z, 1e-9, 'plate y');
  assertNear(plate.args[2], 21 * (10 / z) + 8 / z, 1e-9, 'plate width');
  assertNear(plate.args[3], 15 / z, 1e-9, 'plate height');
  assertNear(plate.args[4], 3 / z, 1e-9, 'plate radius');
  assert.equal(plateStroke.strokeStyle, env.TOWN.plateStroke, 'plate stroke colour');
  assertNear(plateStroke.lineWidth, 1 / z, 1e-9, 'plate stroke width');
  assert.equal(textStroke.strokeStyle, env.TOWN.textStroke, 'text stroke colour');
  assertNear(textStroke.lineWidth, 2 / z, 1e-9, 'text stroke width');
  assert.equal(textStroke.args[0], t.n, 'strokeText text');
  assert.equal(textFill.fillStyle, '#f8f8a0', 'fillText colour #f8f8a0');
  assert.equal(textFill.args[0], t.n, 'fillText text');
  assertNear(textFill.args[1], t.x, 1e-9, 'fillText x');
  assertNear(textFill.args[2], anchorY, 1e-9, 'fillText y');
  assert.equal(g.textAlign, 'left', `drawTownLabel must reset textAlign to left, got ${g.textAlign}`);
  assert.equal(g.globalAlpha, 1, 'drawTownLabel must leave globalAlpha at 1');

  // Minimal ctx without roundRect must fall back to rect().
  const gMin = makeMockCtx({ roundRect: false });
  gMin.textAlign = 'left';
  callDrawTownLabel(gMin, t, z);
  const minOps = gMin.ops.filter(o => PAINTED.has(o.op));
  assert.deepEqual(
    minOps.map(o => o.op),
    ['fill', 'stroke', 'strokeText', 'fillText'],
    `drawTownLabel without roundRect op order; got ${minOps.map(o => o.op).join(',')}`,
  );
  const minPlate = pathRectOf(minOps[0]);
  assert.ok(minPlate && minPlate.cmd === 'rect', 'without roundRect the plate must fall back to rect()');
  assert.equal(minOps[0].fillStyle, env.TOWN.plateFill, 'fallback plate fill colour');
  assert.equal(minOps[3].fillStyle, '#f8f8a0', 'fallback fillText colour');
  assert.equal(gMin.textAlign, 'left', 'minimal ctx textAlign reset');
});

test('townGlowSpec, drawTownGlow and cullPad follow the static V1 glow contract', () => {
  assert.equal(props.townGlowSpec({ x: 100, y: 120, village: true }, 0), null, 'village glow is null');
  assert.equal(props.townGlowSpec({ x: 100, y: 120, league: false, gyms: [], village: true }, 5), null, 'village glow null for any now');
  if (typeof props.townGlowAlpha === 'function') {
    assert.equal(props.townGlowAlpha(0), 0.12, 'townGlowAlpha(0)');
    assertNear(props.townGlowAlpha(99), 0.12, 1e-12, 'townGlowAlpha(99)');
    assertNear(props.townGlowAlpha(NaN), 0.12, 1e-12, 'townGlowAlpha(NaN)');
  }
  for (const t of [
    { x: 100, y: 120 },
    { x: 100, y: 120, league: true },
    { x: 100, y: 120, gyms: [[0, 'fire']] },
  ]) {
    for (const now of [0, 0.5, 99, -3, NaN]) {
      const spec = props.townGlowSpec(t, now);
      assert.ok(spec && typeof spec === 'object', `townGlowSpec(${JSON.stringify(t)}, ${now}) must return an object`);
      assert.equal(spec.x, 100, 'glow spec x');
      assert.equal(spec.y, 120, 'glow spec y');
      assert.equal(spec.r, 170, 'glow spec radius');
      assert.equal(spec.alpha, 0.12, `glow spec alpha at now=${now}`);
      assert.equal(spec.color, '#f8a0c0', 'glow spec colour');
    }
  }

  const g = makeMockCtx();
  const ret = props.drawTownGlow(g, { x: 100, y: 120 }, 1.25);
  assert.equal(ret, true, 'drawTownGlow returns true for a town');
  assert.equal(g.globalAlpha, 1, `drawTownGlow must reset globalAlpha to 1, got ${g.globalAlpha}`);
  const arcs = fillOps(g.ops).filter(o => arcOf(o));
  assert.ok(arcs.length >= 1, 'drawTownGlow must draw an arc fill');
  const a = discOf(arcs[0]);
  assertNear(a.x, 100, 1e-9, 'glow x');
  assertNear(a.y, 120, 1e-9, 'glow y');
  assertNear(a.r, 170, 1e-9, 'glow radius');
  assert.equal(a.fill, '#f8a0c0', 'glow fill colour');
  assertNear(g.ops.find(o => o.op === 'fill' && arcOf(o)).globalAlpha, 0.12, 1e-12, 'glow alpha during fill');

  const gV = makeMockCtx();
  const retV = props.drawTownGlow(gV, { x: 100, y: 120, village: true }, 1.25);
  assert.equal(retV, false, 'drawTownGlow returns false for a village');
  assert.equal(gV.ops.filter(o => arcOf(o)).length, 0, 'village glow must not draw an arc');
  assert.equal(gV.ops.length, 0, 'village glow must draw nothing');
  assert.equal(gV.globalAlpha, 1, 'village glow leaves globalAlpha at 1');

  const cullPad = env.cullPad ?? env.townCullPad;
  assert.equal(typeof cullPad, 'function', 'cullPad(z) must be exported');
  assert.equal(cullPad(1.3), 200, `cullPad(1.3) = ${cullPad(1.3)}`);
  assert.equal(cullPad(0.2), 660, `cullPad(0.2) = ${cullPad(0.2)}`);
  assert.equal(cullPad(10), 200, `cullPad(10) = ${cullPad(10)}`);
  assertNear(cullPad(0.276), 132 / 0.276, 1e-9, 'cullPad(0.276)');
});

test('drawOrb energy orb layers halo, ink ring, core, hi and spec discs', () => {
  const g = makeMockCtx();
  const ret = props.drawOrb(g, { k: 'e', x: 10, y: 20, v: 0, id: 1 }, null, 0.5);
  assert.equal(ret, 'e', 'drawOrb returns e');
  const fills = fillOps(g.ops);
  assert.equal(fills.length, 5, `e orb must issue 5 fills in order halo, ink, core, hi, spec; got ${fills.length}`);
  const discs = fills.map(discOf);
  for (const d of discs) assert.ok(d, 'e orb fills must be arc discs');
  const [halo, ink, core, hi, spec] = discs;
  assert.equal(halo.fill, 'rgba(248,232,120,0.38)', 'e halo colour');
  assertNear(halo.r, 7.6, 1e-9, 'e halo radius');
  assertNear(halo.x, 10, 1e-9, 'e halo x');
  assertNear(halo.y, 20, 1e-9, 'e halo y');
  assert.equal(ink.fill, '#2b2338', 'e ink ring colour');
  assertNear(ink.r, 6, 1e-9, 'e ink ring radius');
  assertNear(ink.x, 10, 1e-9, 'e ink ring x');
  assertNear(ink.y, 20, 1e-9, 'e ink ring y');
  assert.equal(core.fill, '#f8d848', 'e core colour');
  assertNear(core.r, 4, 1e-9, 'e core radius');
  assertNear(core.x, 10, 1e-9, 'e core x');
  assertNear(core.y, 20, 1e-9, 'e core y');
  assert.equal(hi.fill, '#f8e878', 'e hi colour');
  assertNear(hi.r, 3.2, 1e-9, 'e hi radius');
  assertNear(hi.x, 9.5, 1e-9, 'e hi x');
  assertNear(hi.y, 19.5, 1e-9, 'e hi y');
  assert.equal(spec.fill, '#ffffff', 'e spec colour');
  assertNear(spec.r, 1.2, 1e-9, 'e spec radius');
  assertNear(spec.x, 8.5, 1e-9, 'e spec x');
  assertNear(spec.y, 18.5, 1e-9, 'e spec y');
  assert.equal(g.ops.filter(o => o.op === 'fillRect' || o.op === 'drawImage').length, 0, 'e orb draws no fallback or icon');
});

test('drawOrb experience orb uses a rhombus that grows with value', () => {
  const r = 4 + Math.log10(2) * 1.6;
  const g = makeMockCtx();
  const ret = props.drawOrb(g, { k: 'x', x: 10, y: 20, v: 1, id: 2 }, null, 0.5);
  assert.equal(ret, 'x', 'drawOrb returns x');
  const fills = fillOps(g.ops);
  assert.equal(fills.length, 5, `x orb must issue 5 fills in order halo, ink, core, hi, spec; got ${fills.length}`);
  const halo = discOf(fills[0]);
  assert.ok(halo, 'x halo must be a disc');
  assert.equal(halo.fill, 'rgba(120,200,248,0.42)', 'x halo colour');
  assertNear(halo.r, 1.9 * r, 1e-9, 'x halo radius = 1.9r');
  assertNear(halo.x, 10, 1e-9, 'x halo x');
  assertNear(halo.y, 20, 1e-9, 'x halo y');
  for (const [name, op, fill, half, cx, cy] of [
    ['ink', fills[1], '#2b2338', r + 2, 10, 20],
    ['core', fills[2], '#4c9cf0', r, 10, 20],
    ['hi', fills[3], '#9cdcff', 0.6 * r, 10 - 0.18 * r, 20 - 0.18 * r],
    ['spec', fills[4], '#ffffff', 0.28 * r, 10 - 0.35 * r, 20 - 0.35 * r],
  ]) {
    const rh = rhombusOf(op);
    assert.ok(rh, `x ${name} must be a 4-point rhombus path`);
    assert.equal(rh.fill, fill, `x ${name} fill colour`);
    assertNear(rh.r, half, 1e-9, `x ${name} half-diagonal`);
    assertNear(rh.ry, half, 1e-9, `x ${name} half-height`);
    assertNear(rh.cx, cx, 1e-9, `x ${name} centre x`);
    assertNear(rh.cy, cy, 1e-9, `x ${name} centre y`);
  }
  const g2 = makeMockCtx();
  props.drawOrb(g2, { k: 'x', x: 0, y: 0, v: 999, id: 5 }, null, 0);
  const inkR = rhombusOf(fillOps(g2.ops)[1]);
  assertNear(inkR.r, 8.8 + 2, 1e-6, 'x ringR at v=999');
  const g3 = makeMockCtx();
  props.drawOrb(g3, { k: 'x', x: 0, y: 0, v: 99999, id: 6 }, null, 0);
  const capped = fillOps(g3.ops).map(discOf);
  assert.ok(capped[0] && Math.abs(capped[0].r - 1.9 * 12) <= 1e-9, 'x halo radius at the r=12 cap');
  const cappedInk = rhombusOf(fillOps(g3.ops)[1]);
  assertNear(cappedInk.r, 14, 1e-9, 'x ringR at the r=12 cap');
});

test('drawOrb item badge draws the 28×28 icon over halo, ink ring and plate', () => {
  const g = makeMockCtx();
  const img = { complete: true, naturalWidth: 28 };
  const ret = props.drawOrb(g, { k: 'oran-berry', x: 40, y: 50, v: 0, id: 3 }, img, 0.5);
  assert.equal(ret, 'item', 'drawOrb returns item');
  const fills = fillOps(g.ops);
  assert.equal(fills.length, 3, `item badge with icon must issue 3 disc fills, got ${fills.length}`);
  const discs = fills.map(discOf);
  for (const d of discs) assert.ok(d, 'item badge fills must be discs');
  const [halo, ink, plate] = discs;
  assert.equal(halo.fill, 'rgba(255,255,255,0.40)', 'item halo colour');
  assertNear(halo.r, 18, 1e-9, 'item halo radius');
  assertNear(halo.x, 40, 1e-9, 'item halo x');
  assertNear(halo.y, 50, 1e-9, 'item halo y');
  assert.equal(ink.fill, '#2b2338', 'item ink ring colour');
  assertNear(ink.r, 15.5, 1e-9, 'item ink ring radius');
  assert.equal(plate.fill, '#f8f8f0', 'item plate colour');
  assertNear(plate.r, 14, 1e-9, 'item plate radius');
  const draws = g.ops.filter(o => o.op === 'drawImage');
  assert.equal(draws.length, 1, 'loaded icon must issue one drawImage');
  assert.deepEqual(draws[0].args, [img, 26, 36, 28, 28], 'icon drawn at x-14, y-14, 28, 28');
  assert.equal(g.ops.filter(o => o.op === 'fillRect').length, 0, 'loaded icon draws no fallback chip');
  const idx = pred => g.ops.findIndex(pred);
  const iHalo = idx(o => o.op === 'fill' && discOf(o)?.fill === 'rgba(255,255,255,0.40)');
  const iInk = idx(o => o.op === 'fill' && discOf(o)?.fill === '#2b2338');
  const iPlate = idx(o => o.op === 'fill' && discOf(o)?.fill === '#f8f8f0');
  const iIcon = idx(o => o.op === 'drawImage');
  assert.ok(iHalo < iInk && iInk < iPlate && iPlate < iIcon, `item layer order halo(${iHalo}) < ink(${iInk}) < plate(${iPlate}) < icon(${iIcon})`);

  for (const missing of [null, undefined, { complete: false, naturalWidth: 28 }, { complete: true, naturalWidth: 0 }]) {
    const gf = makeMockCtx();
    const r = props.drawOrb(gf, { k: 'oran-berry', x: 10, y: 20, v: 0, id: 4 }, missing, 1);
    assert.equal(r, 'item', 'fallback item return');
    assert.equal(fillOps(gf.ops).length, 3, 'fallback item still paints halo, ink ring, plate');
    assert.equal(gf.ops.filter(o => o.op === 'drawImage').length, 0, 'missing icon must not drawImage');
    const rects = rectOps(gf.ops);
    assert.equal(rects.length, 2, `missing icon draws a 2-rect fallback chip, got ${rects.length}`);
    assert.equal(rects[0].fillStyle, '#2b2338', 'fallback block colour');
    assert.deepEqual(
      rects[0].args.map(v => Math.round(v * 1e6) / 1e6),
      [5.5, 15.5, 9, 9],
      'fallback block rect is 9×9 at x-4.5, y-4.5',
    );
    assert.equal(rects[1].fillStyle, '#fffbe6', 'fallback dot colour');
    assert.deepEqual(
      rects[1].args.map(v => Math.round(v * 1e6) / 1e6),
      [8.5, 18.5, 3, 3],
      'fallback dot rect is 3×3 at x-1.5, y-1.5',
    );
    assert.ok(gf.ops.indexOf(rects[0]) > gf.ops.indexOf(fillOps(gf.ops)[2]), 'fallback chip draws after the plate');
  }
});

test('drawOrb mega and dmax accents sit between halo and ink; unknown kinds draw item badge + fallback', () => {
  const img = { complete: true, naturalWidth: 28 };
  for (const [kind, accent, halo, haloR, expectedKind] of [
    ['mega', '#e060e8', 'rgba(224,96,232,0.45)', 19, 'mega'],
    ['dmax', '#f84060', 'rgba(248,64,96,0.45)', 19, 'dmax'],
  ]) {
    const g = makeMockCtx();
    const ret = props.drawOrb(g, { k: kind, x: 10, y: 20, v: 0, id: 8 }, img, 0.5);
    assert.equal(ret, expectedKind, `drawOrb returns ${expectedKind}`);
    const fills = fillOps(g.ops);
    assert.equal(fills.length, 4, `${kind} badge with icon must issue 4 disc fills, got ${fills.length}`);
    const [dHalo, dAccent, dInk, dPlate] = fills.map(discOf);
    for (const d of [dHalo, dAccent, dInk, dPlate]) assert.ok(d, `${kind} fills must be discs`);
    assert.equal(dHalo.fill, halo, `${kind} halo colour`);
    assertNear(dHalo.r, haloR, 1e-9, `${kind} halo radius`);
    assert.equal(dAccent.fill, accent, `${kind} accent colour`);
    assertNear(dAccent.r, 17.5, 1e-9, `${kind} accent radius`);
    assert.equal(dInk.fill, '#2b2338', `${kind} ink ring colour`);
    assertNear(dInk.r, 15.5, 1e-9, `${kind} ink ring radius`);
    assert.equal(dPlate.fill, '#f8f8f0', `${kind} plate colour`);
    assertNear(dPlate.r, 14, 1e-9, `${kind} plate radius`);
    const idx = pred => g.ops.findIndex(pred);
    assert.ok(
      idx(o => o.op === 'fill' && discOf(o)?.fill === halo) < idx(o => o.op === 'fill' && discOf(o)?.fill === accent) &&
        idx(o => o.op === 'fill' && discOf(o)?.fill === accent) < idx(o => o.op === 'fill' && discOf(o)?.fill === '#2b2338') &&
        idx(o => o.op === 'fill' && discOf(o)?.fill === '#2b2338') < idx(o => o.op === 'fill' && discOf(o)?.fill === '#f8f8f0'),
      `${kind} layer order halo < accent < ink < plate`,
    );
    const draws = g.ops.filter(o => o.op === 'drawImage');
    assert.equal(draws.length, 1, `${kind} icon drawImage`);
    assert.deepEqual(draws[0].args, [img, -4, 6, 28, 28], `${kind} icon at x-14, y-14, 28, 28`);

    const gf = makeMockCtx();
    assert.equal(props.drawOrb(gf, { k: kind, x: 10, y: 20, v: 0, id: 8 }, null, 0.5), expectedKind);
    assert.equal(rectOps(gf.ops).length, 2, `${kind} missing icon draws fallback chip`);
    assert.equal(rectOps(gf.ops)[0].fillStyle, '#2b2338', `${kind} fallback block colour`);
    assert.equal(rectOps(gf.ops)[1].fillStyle, '#fffbe6', `${kind} fallback dot colour`);
  }

  for (const kind of ['mystery-id', undefined, null, '']) {
    const g = makeMockCtx();
    let ret;
    assert.doesNotThrow(
      () => {
        ret = props.drawOrb(g, { k: kind, x: 10, y: 20, v: 3, id: 9 }, null, 0.5);
      },
      `drawOrb must tolerate unknown kind ${String(kind)}`,
    );
    assert.equal(ret, 'item', `unknown kind ${String(kind)} draws an item badge`);
    const discs = fillOps(g.ops).map(discOf);
    assert.equal(discs.length, 3, 'unknown kind uses 3 item disc fills');
    assert.equal(discs[0].fill, 'rgba(255,255,255,0.40)', 'unknown kind halo');
    assertNear(discs[0].r, 18, 1e-9, 'unknown kind halo radius');
    assert.equal(discs[1].fill, '#2b2338', 'unknown kind ink ring');
    assertNear(discs[1].r, 15.5, 1e-9, 'unknown kind ink ring radius');
    assert.equal(discs[2].fill, '#f8f8f0', 'unknown kind plate');
    assertNear(discs[2].r, 14, 1e-9, 'unknown kind plate radius');
    const rects = rectOps(g.ops);
    assert.equal(rects.length, 2, 'unknown kind draws fallback chip');
    assert.deepEqual(
      rects[0].args.map(v => Math.round(v * 1e6) / 1e6),
      [5.5, 15.5, 9, 9],
      'unknown kind fallback block rect',
    );
    assert.deepEqual(
      rects[1].args.map(v => Math.round(v * 1e6) / 1e6),
      [8.5, 18.5, 3, 3],
      'unknown kind fallback dot rect',
    );
  }
});

test('drawOrb output does not depend on now and tolerates a minimal ctx', () => {
  const icon = { complete: true, naturalWidth: 28 };
  const cases = [
    [{ k: 'e', x: 10, y: 20, v: 0, id: 1 }, null],
    [{ k: 'x', x: 10, y: 20, v: 1, id: 2 }, null],
    [{ k: 'x', x: 10, y: 20, v: 999, id: 2 }, null],
    [{ k: 'oran-berry', x: 10, y: 20, v: 0, id: 3 }, icon],
    [{ k: 'oran-berry', x: 10, y: 20, v: 0, id: 3 }, null],
    [{ k: 'mega', x: 10, y: 20, v: 0, id: 4 }, icon],
    [{ k: 'dmax', x: 10, y: 20, v: 0, id: 5 }, null],
    [{ k: 'mystery-id', x: 10, y: 20, v: 0, id: 6 }, null],
  ];
  for (const [o, img] of cases) {
    const a = makeMockCtx();
    const b = makeMockCtx();
    props.drawOrb(a, o, img, 0.5, {});
    props.drawOrb(b, o, img, 99, {});
    assert.equal(JSON.stringify(a.ops), JSON.stringify(b.ops), `drawOrb(${String(o.k)}) must not read now`);
    const g = makeTinyOrbCtx();
    assert.doesNotThrow(() => props.drawOrb(g, o, img, 0.5), `drawOrb(${String(o.k)}) must work on a minimal ctx`);
    assert.ok(g.ops.length >= 3, `minimal ctx drawOrb(${String(o.k)}) records paint ops`);
  }
});

test('drawMiniMarker draws an ink keyline then the MARKER shape and fill for every kind', () => {
  for (const kind of ['me', 'boss', 'npc', 'battle', 'wild', 'league', 'gym', 'town', 'village']) {
    const g = makeMockCtx();
    const ret = props.drawMiniMarker(g, kind, 40, 60);
    assert.equal(ret, kind, `drawMiniMarker returns ${kind}`);
    const ops = g.ops.filter(o => PAINTED.has(o.op));
    assert.ok(ops.length >= 2, `${kind}: expected keyline + fill ops, got ${ops.length}`);
    assert.equal(paintColour(ops[0]), env.MARKER.keyline, `${kind}: first paint op must be ink keyline #2b2338, got ${paintColour(ops[0])}`);
    const fill = env.MARKER[kind].fill;
    if (kind === 'village') {
      const sq = ops.find(o => o.op === 'fillRect' && o.fillStyle === fill && Math.abs(o.args[2] - 2) <= 1e-9 && Math.abs(o.args[3] - 2) <= 1e-9);
      assert.ok(sq, `village must draw a 2×2 fillRect with fill ${fill}`);
      assert.ok(Math.abs(sq.args[0] - 39) <= 1 && Math.abs(sq.args[1] - 59) <= 1, `village 2×2 dot origin [${sq.args}] must sit on (40,60)`);
    } else if (kind === 'me') {
      const diamond = ops
        .filter(o => o.op === 'fill')
        .map(rhombusOf)
        .find(r => r && r.fill === fill);
      assert.ok(diamond, `me must fill a diamond path with ${fill}`);
      // MARKER sizes are full diameters/side lengths, matching village size 2 = 2×2 dot.
      assertNear(diamond.r, env.MARKER.me.size / 2, 1e-9, 'me diamond half-diagonal');
      assertNear(diamond.ry, env.MARKER.me.size / 2, 1e-9, 'me diamond half-height');
      assertNear(diamond.cx, 40, 1e-9, 'me diamond centre x');
      assertNear(diamond.cy, 60, 1e-9, 'me diamond centre y');
    } else {
      const disc = ops
        .filter(o => o.op === 'fill')
        .map(discOf)
        .find(d => d && d.fill === fill);
      assert.ok(disc, `${kind} must fill a disc with ${fill}`);
      assertNear(disc.r, env.MARKER[kind].size / 2, 1e-9, `${kind} disc radius`);
      assertNear(disc.x, 40, 1e-9, `${kind} disc x`);
      assertNear(disc.y, 60, 1e-9, `${kind} disc y`);
    }
  }
  const gg = makeMockCtx();
  props.drawMiniMarker(gg, 'gym', 40, 60, { gymFill: '#6890f0' });
  const gymOps = gg.ops.filter(o => PAINTED.has(o.op));
  assert.equal(paintColour(gymOps[0]), env.MARKER.keyline, 'gym override keeps the ink keyline first');
  assert.ok(
    gymOps.some(o => o.op === 'fill' && discOf(o)?.fill === '#6890f0'),
    'opts.gymFill overrides the gym fill colour',
  );
  assert.ok(!gymOps.some(o => o.fillStyle === env.MARKER.gym.fill), 'gym override must not paint the default gym red');

  let unknown;
  const gu = makeMockCtx();
  assert.doesNotThrow(() => {
    unknown = props.drawMiniMarker(gu, 'mystery', 40, 60);
  }, 'drawMiniMarker must tolerate an unknown kind');
  const uOps = gu.ops.filter(o => PAINTED.has(o.op));
  assert.ok(uOps.length >= 2, 'unknown kind still draws keyline + fill');
  assert.equal(paintColour(uOps[0]), env.MARKER.keyline, 'unknown kind keyline is ink');
  assert.ok(
    uOps.some(o => /^#[0-9a-f]{6}$/.test(o.fillStyle ?? '')),
    'unknown kind paints a hex fill',
  );
  assert.equal(typeof unknown, 'string', 'drawMiniMarker returns a kind string');
});

test('markerFor maps towns to marker kinds via townTier', () => {
  assert.equal(props.markerFor({ league: true }), 'league', 'markerFor league');
  assert.equal(props.markerFor({ gyms: [[0, 'fire']] }), 'gym', 'markerFor gym');
  assert.equal(props.markerFor({ village: true }), 'village', 'markerFor village');
  assert.equal(props.markerFor({ gyms: [] }), 'town', 'markerFor town');
  assert.equal(props.markerFor({ league: false, gyms: [], village: false }), 'town', 'markerFor empty town');
});

// =====================================================================
// 6b. Composite town draw helper and minimap town colour
// =====================================================================

test('drawTown blits the 128×128 art, labels the town and adds glow only for non-villages', () => {
  const art = { fakeArt: 'center' };
  const town = { n: 'Test Town', x: 100, y: 200, tx: 5, ty: 7, gyms: [], village: false };
  const g = makeMockCtx();
  const ret = props.drawTown(g, town, art, 3.5, 1.3);
  assert.equal(ret, art, 'drawTown returns the art it drew');
  const di = g.ops.findIndex(o => o.op === 'drawImage');
  assert.ok(di >= 0, 'drawTown must blit the building art');
  assert.deepEqual(g.ops[di].args, [art, 96, 112, 128, 128], 'building blit rect matches legacy top-left at 128×128');
  const fillTextIdx = g.ops.findIndex(o => o.op === 'fillText');
  const strokeTextIdx = g.ops.findIndex(o => o.op === 'strokeText');
  const glowIdx = g.ops.findIndex(o => o.op === 'fill' && discOf(o)?.r === env.TOWN.glowRadius);
  assert.ok(fillTextIdx > di, 'label text draws after the building');
  assert.ok(strokeTextIdx > di && strokeTextIdx < fillTextIdx, 'label ink stroke draws before the fill');
  assert.ok(glowIdx > fillTextIdx, 'static glow draws after the label');
  assert.equal(g.ops[glowIdx].globalAlpha, 0.12, 'V1 glow alpha is static 0.12');
  assert.equal(g.ops[glowIdx].fillStyle, env.ENV.glow, 'glow colour token');
  assert.equal(g.textAlign, 'left', 'drawTown resets textAlign');

  const gv = makeMockCtx();
  props.drawTown(gv, { n: 'Hamlet', x: 10, y: 20, tx: 1, ty: 2, gyms: [], village: true }, art, 9, 1.3);
  assert.ok(!gv.ops.some(o => o.op === 'fill' && discOf(o)?.r === env.TOWN.glowRadius), 'villages get no glow ring');
});

test('miniTownColor maps townTier to MARKER fills with an optional gym override', () => {
  assert.equal(props.miniTownColor({ league: true, gyms: [], village: false }), env.MARKER.league.fill, 'league marker colour');
  assert.equal(props.miniTownColor({ league: false, gyms: [[0, 'fire']], village: false }), env.MARKER.gym.fill, 'gym default marker colour');
  assert.equal(props.miniTownColor({ league: false, gyms: [[0, 'fire']], village: false }, '#6890f0'), '#6890f0', 'world-map gym type colour override');
  assert.equal(props.miniTownColor({ league: false, gyms: [], village: true }), env.MARKER.village.fill, 'village marker colour');
  assert.equal(props.miniTownColor({ league: false, gyms: [], village: false }), env.MARKER.town.fill, 'town marker colour');
  assert.equal(props.miniTownColor(null), env.MARKER.town.fill, 'null town falls back to town white');
  assert.notEqual(props.miniTownColor({ league: false, gyms: [[0, 'normal']], village: false }), env.MARKER.town.fill, 'gym marker differs from a plain town');
});

// =====================================================================
// 7. Module hygiene
// =====================================================================

test('module hygiene: env-theme.js and art/props.js are pure DOM-free ESM', () => {
  const envSrc = fs.readFileSync(path.join(root, 'public/js/env-theme.js'), 'utf8');
  const propsSrc = fs.readFileSync(path.join(root, 'public/js/art/props.js'), 'utf8');
  for (const [name, src] of [
    ['env-theme.js', envSrc],
    ['art/props.js', propsSrc],
  ]) {
    assert.ok(!/Math\.random/.test(src), `${name} must not call Math.random`);
    assert.ok(!/\bdocument\b/.test(src), `${name} must not reference document`);
  }
  assert.ok(!/^\s*import\b/m.test(envSrc), 'env-theme.js must have no import statements');
  assert.ok(!/\bimport\s*\(/.test(envSrc), 'env-theme.js must have no dynamic imports');
  assert.ok(!/Date\.now/.test(envSrc), 'env-theme.js must not read Date.now');
  assert.ok(!/new\s+Date\b/.test(envSrc), 'env-theme.js must not construct new Date');
  assert.ok(!/#141d18/.test(envSrc), 'env-theme.js must not carry stale ink hex #141d18');
  assert.ok(!/#2a3a32/.test(envSrc), 'env-theme.js must not carry stale inkSoft hex #2a3a32');
  const envDom = /\b(document|window|performance|navigator)\s*[.[]/.exec(envSrc);
  assert.equal(envDom, null, `env-theme.js must not touch DOM/window/performance: ${envDom?.[0]}`);

  const staticSpecs = [...propsSrc.matchAll(/from\s*['"]([^'"]+)['"]/g)].map(m => m[1]);
  const dynamicSpecs = [...propsSrc.matchAll(/import\s*\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1]);
  const specs = [...new Set([...staticSpecs, ...dynamicSpecs])];
  assert.ok(specs.length >= 1, 'art/props.js must import ../env-theme.js');
  assert.deepEqual(specs, ['../env-theme.js', '../../../shared/regions.js'], `art/props.js must import only ../env-theme.js and ../../../shared/regions.js, got ${specs.join(', ')}`);
  const propsDom = /\b(window|performance|document)\s*[.[]/.exec(propsSrc);
  assert.equal(propsDom, null, `art/props.js must not touch DOM/window/performance: ${propsDom?.[0]}`);
});
