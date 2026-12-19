// P0-w5 r1a: render-world-art part 1 partition, export list, slice-text parity and behavior parity with legacy render.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as mod from '../public/js/render-world-art.js';

const MODULE_URL = new URL('../public/js/render-world-art.js', import.meta.url);
const RENDER_URL = new URL('../public/js/render.js', import.meta.url);
const modSrc = readFileSync(MODULE_URL, 'utf8');
const renderSrc = readFileSync(RENDER_URL, 'utf8');
const modLines = modSrc.split(/\r?\n/);
const renderLines = renderSrc.split(/\r?\n/);

const CONST_NAMES = [
  'TWO_PI',
  'ENV_ZONE_STYLE',
  'SITE_DEFAULT_R',
  'SITE_MIN_R',
  'SITE_MAX_R',
  'SITE_CULL_PAD',
  'SITE_DRAW_MAX',
  'SITE_LABELS_MAX',
  'SITE_FADE_ALPHA',
  'SITE_PLATE_ALPHA',
  'SITE_RING_DASH',
  'SITE_STYLE',
  'RELIC_DRAW_MAX',
];
const FN_NAMES = ['envAlpha', 'envDisc', 'drawEnvZoneFx', 'siteRadius', 'siteSeed', 'siteDiscovered', 'siteIsDiscovered', 'relicDiscovered', 'relicIsDiscovered'];
const EXPECTED_EXPORTS = [...CONST_NAMES, ...FN_NAMES].sort();

// 1-based inclusive line slices owned by part 1 in the old public/js/render.js.
const OWNED_LINES = [{ from: 39, to: 39 }, { from: 114, to: 137 }, { from: 1914, to: 2171 }];

function stripExport(block) {
  return block.replace(/^export (?=(const|function) )/, '');
}

function extractConst(src, name) {
  const lines = src.split(/\r?\n/);
  const re = new RegExp(`^(export )?const ${name}\\b`);
  const start = lines.findIndex(l => re.test(l));
  if (start < 0) return null;
  const out = [];
  let depth = 0;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    out.push(line.replace(/\s+$/, ''));
    let inStr = null;
    for (const ch of line) {
      if (inStr) {
        if (ch === inStr) inStr = null;
      } else if (ch === "'" || ch === '"' || ch === '`') inStr = ch;
      else if (ch === '(' || ch === '[' || ch === '{') depth++;
      else if (ch === ')' || ch === ']' || ch === '}') depth--;
    }
    if (depth === 0 && /;\s*$/.test(line)) break;
  }
  return out.join('\n');
}

function extractFn(src, name) {
  const lines = src.split(/\r?\n/);
  const re = new RegExp(`^(export )?function ${name}\\(`);
  const start = lines.findIndex(l => re.test(l));
  if (start < 0) return null;
  const out = [];
  for (let i = start; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, '');
    out.push(line);
    if (i > start && /^\}/.test(line)) break;
  }
  return out.join('\n');
}

test('exported name list matches the part 1 contract', () => {
  assert.deepEqual(Object.keys(mod).sort(), EXPECTED_EXPORTS);
  assert.equal('default' in mod, false);
});

test('source line partition: no gaps or overlaps with part 2/3 slices', () => {
  // Disjoint, ascending owned slices.
  for (let i = 1; i < OWNED_LINES.length; i++) assert.ok(OWNED_LINES[i].from > OWNED_LINES[i - 1].to);
  // Constant slice: line 39 is TWO_PI, lines 114-137 hold every owned constant and nothing else.
  assert.equal(renderLines[38].trim(), 'const TWO_PI = Math.PI * 2;');
  const constSlice = renderLines.slice(113, 137).join('\n');
  for (const name of CONST_NAMES.filter(n => n !== 'TWO_PI')) {
    assert.match(constSlice, new RegExp(`^const ${name}\\b`, 'm'), `render.js const ${name}`);
  }
  const constDecls = [...constSlice.matchAll(/^const (\w+)\b/gm)].map(m => m[1]);
  assert.deepEqual(constDecls, CONST_NAMES.filter(n => n !== 'TWO_PI'));

  // Function slice 1914-2171: top-level function declarations exactly match the owned list.
  const fnSliceLines = renderLines.slice(1913, 2171);
  const fnDecls = [...fnSliceLines.join('\n').matchAll(/^function (\w+)\(/gm)].map(m => m[1]);
  assert.deepEqual(fnDecls, FN_NAMES);
  assert.equal(renderLines[1913].startsWith('function envAlpha('), true);
  assert.equal(renderLines[2170].trim(), '}');

  // Boundary with part 2: drawRelicMarker comment/function starts after 2171, so no overlap.
  assert.match(renderLines[2172], /^\/\/ BR-STORY-S2: world-space relic marker/);
  assert.match(renderLines[2174], /^function drawRelicMarker\(/);
  assert.ok(2173 > OWNED_LINES[2].to);
  // Module itself declares only the owned top-level functions and no extra declarations.
  const modFnDecls = [...modSrc.matchAll(/^(?:export )?function (\w+)\(/gm)].map(m => m[1]);
  assert.deepEqual(modFnDecls, FN_NAMES);
  const modConstDecls = [...modSrc.matchAll(/^(?:export )?const (\w+)\b/gm)].map(m => m[1]);
  assert.deepEqual(modConstDecls, CONST_NAMES);
});

test('normalized slice text equals legacy render.js text', () => {
  for (const name of CONST_NAMES) {
    const mine = extractConst(modSrc, name);
    const legacy = extractConst(renderSrc, name);
    assert.ok(mine, `module const ${name}`);
    assert.ok(legacy, `render.js const ${name}`);
    assert.equal(stripExport(mine), legacy, `const ${name}`);
  }
  for (const name of FN_NAMES) {
    const mine = extractFn(modSrc, name);
    const legacy = extractFn(renderSrc, name);
    assert.ok(mine, `module function ${name}`);
    assert.ok(legacy, `render.js function ${name}`);
    assert.equal(stripExport(mine), legacy, `function ${name}`);
  }
});

test('imports are minimal and never reference render.js', () => {
  const imports = [...modSrc.matchAll(/^import \{([^}]+)\} from '([^']+)';$/gm)].map(m => ({
    names: m[1].split(',').map(s => s.trim()).filter(Boolean),
    from: m[2],
  }));
  assert.deepEqual(
    imports.map(i => i.from),
    ['./fx-theme.js', './tokens.js', './art/geom.js', './art/fx.js'],
  );
  assert.deepEqual(imports[0].names, ['FX_TOKENS', 'fxColors']);
  assert.deepEqual(imports[1].names, ['typeColor', 'rgba as rgbaCss']);
  assert.deepEqual(imports[2].names, ['rng']);
  assert.deepEqual(imports[3].names, ['ring as fxRing']);
  assert.equal(modSrc.includes("from './render.js'"), false);
  // Every imported binding is referenced in the module body.
  assert.ok((modSrc.match(/\bFX_TOKENS\b/g) || []).length >= 2);
  assert.equal((modSrc.match(/\bfxColors\(/g) || []).length, 9);
  assert.equal((modSrc.match(/\btypeColor\(/g) || []).length, 5);
  assert.equal((modSrc.match(/\brgbaCss\(/g) || []).length, 4);
  assert.equal((modSrc.match(/\brng\(/g) || []).length, 1);
  assert.equal((modSrc.match(/\bfxRing\(/g) || []).length, 7);
});

test('colour literal budget: no raw colour literals, only tokens/rgba/fxColors/typeColor', () => {
  const code = modSrc.replace(/\/\/[^\n]*/g, '');
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(code), false, 'hex colour literal');
  assert.equal(/\b(?:rgba?|hsla?)\(\s*\d/.test(code), false, 'raw rgb/hsl literal');
  assert.equal(/Math\.random/.test(code), false, 'random source');
  // Colours only appear inside the original constant initializers and rgbaCss()/FX_TOKENS uses.
  assert.equal((code.match(/fxColors\('/g) || []).length, 8);
  assert.equal((code.match(/typeColor\('/g) || []).length, 4);
});

test('siteRadius / siteSeed / siteDiscovered / relic checks parity with legacy render.js', () => {
  const legacyConsts = renderLines.slice(120, 123).join('\n'); // SITE_DEFAULT_R, SITE_MIN_R, SITE_MAX_R
  const legacyFns = renderLines.slice(2113, 2171).join('\n'); // siteRadius .. relicIsDiscovered
  const legacy = new Function(`${legacyConsts}\n${legacyFns}\nreturn { siteRadius, siteSeed, siteDiscovered, siteIsDiscovered, relicDiscovered, relicIsDiscovered };`)();

  const radiusInputs = [undefined, null, {}, { r: NaN }, { r: Infinity }, { r: -5 }, { r: 0 }, { r: 10 }, { r: 24 }, { r: 48 }, { r: 159.5 }, { r: 160 }, { r: 300 }, { r: '64' }];
  for (const input of radiusInputs) assert.equal(mod.siteRadius(input), legacy.siteRadius(input), `siteRadius(${JSON.stringify(input)})`);

  const seedInputs = [
    [7, 0],
    [0, 4],
    [NaN, 'x'],
    ['', 3],
    ['', NaN],
    ['cave-1', 5],
    ['ruin', undefined],
    [undefined, 9],
    [null, 2],
    [{}, 1],
  ];
  for (const [id, index] of seedInputs) assert.equal(mod.siteSeed(id, index), legacy.siteSeed(id, index), `siteSeed(${String(id)}, ${String(index)})`);

  const discInputs = [
    [undefined, undefined],
    [{ id: 'me', ds: [] }, {}],
    [{ id: 'me', ds: ['a', 1, NaN, null, {}] }, {}],
    [{ id: 'me', ds: new Set(['s1', 2, Infinity]) }, {}],
    [{ id: 'me', disc: ['d1', 3] }, {}],
    [{ id: 'me', ds: null, disc: 'nope' }, {}],
    [{ id: 'me' }, { p: [{ id: 'other', ds: ['x'] }, { id: 'me', ds: ['own', 5, ''] }] }],
    [{ id: 'me' }, { p: [{ id: 'me', disc: new Set([9, 'nine']) }] }],
    [{}, { p: [{ id: undefined, ds: ['anon'] }] }],
    [{ id: 'me' }, { p: [] }],
  ];
  for (const [me, snap] of discInputs) {
    const mine = mod.siteDiscovered(me, snap);
    const old = legacy.siteDiscovered(me, snap);
    assert.ok(mine instanceof Set);
    assert.deepEqual([...mine], [...old], 'siteDiscovered parity');
  }

  const relicInputs = [
    [undefined, undefined],
    [{ id: 'me', rs: [1, 2, NaN, '3', 4] }, {}],
    [{ id: 'me', rs: new Set([10, 11, Infinity]) }, {}],
    [{ id: 'me', relics: [7, 'x', 8] }, {}],
    [{ id: 'me' }, { p: [{ id: 'other', rs: [1] }, { id: 'me', rs: ['y', 12] }] }],
    [{ id: 'me' }, { p: [{ id: 'me', relics: [1] }] }],
    [{ id: 'me', rs: [] }, { p: [{ id: 'me', rs: [5] }] }],
  ];
  for (const [me, snap] of relicInputs) {
    const mine = mod.relicDiscovered(me, snap);
    const old = legacy.relicDiscovered(me, snap);
    assert.ok(mine instanceof Set);
    assert.deepEqual([...mine], [...old], 'relicDiscovered parity');
  }

  const set = new Set(['5', 7]);
  for (const id of [5, '5', 7, '7', 'x', '', NaN]) {
    assert.equal(mod.siteIsDiscovered(set, id), legacy.siteIsDiscovered(set, id), `siteIsDiscovered(${String(id)})`);
    assert.equal(mod.relicIsDiscovered(set, id), legacy.relicIsDiscovered(set, id), `relicIsDiscovered(${String(id)})`);
  }
  for (const empty of [null, undefined, new Set()]) {
    assert.equal(mod.siteIsDiscovered(empty, 5), legacy.siteIsDiscovered(empty, 5));
    assert.equal(mod.relicIsDiscovered(empty, 5), legacy.relicIsDiscovered(empty, 5));
  }
  assert.equal(mod.envAlpha(0.5, 1), 0.5);
  assert.equal(mod.envAlpha(-2, 1), 0);
  assert.equal(mod.envAlpha(2, 1), 1);
  assert.equal(mod.envAlpha(NaN, 0.3), 0.3);
  assert.equal(mod.siteSeed('cave-1', 5), legacy.siteSeed('cave-1', 5));
});

test('moved constants keep their legacy values and frozen shapes', () => {
  assert.equal(mod.TWO_PI, Math.PI * 2);
  assert.equal(mod.SITE_DEFAULT_R, 48);
  assert.equal(mod.SITE_MIN_R, 24);
  assert.equal(mod.SITE_MAX_R, 160);
  assert.equal(mod.SITE_CULL_PAD, 160);
  assert.equal(mod.SITE_DRAW_MAX, 48);
  assert.equal(mod.SITE_LABELS_MAX, 8);
  assert.equal(mod.SITE_FADE_ALPHA, 0.5);
  assert.equal(mod.SITE_PLATE_ALPHA, 0.8);
  assert.deepEqual(mod.SITE_RING_DASH, [12, 7]);
  assert.equal(mod.RELIC_DRAW_MAX, 25);
  assert.deepEqual(Object.keys(mod.ENV_ZONE_STYLE), ['ice', 'fire', 'water', 'grass']);
  assert.deepEqual(Object.keys(mod.SITE_STYLE), ['cave', 'ruin', 'underwater', 'island']);
  assert.equal(Object.isFrozen(mod.ENV_ZONE_STYLE.ice), true);
  assert.equal(Object.isFrozen(mod.SITE_STYLE.cave), true);
  assert.equal(mod.ENV_ZONE_STYLE.fire.innerDash, null);
  assert.equal(mod.ENV_ZONE_STYLE.grass.innerDash, null);
  assert.deepEqual(mod.SITE_STYLE.cave, { label: 'CAVE', fill: mod.SITE_STYLE.cave.fill, glyph: 'arch' });
  assert.deepEqual(mod.SITE_STYLE.underwater.label, 'GROTTO');
});
