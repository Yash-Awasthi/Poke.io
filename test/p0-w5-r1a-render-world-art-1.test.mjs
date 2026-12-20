// P0-w5 r1a: render-world-art part 1 exports, render.js wiring and behavior checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as mod from '../public/js/render-world-art.js';

const MODULE_URL = new URL('../public/js/render-world-art.js', import.meta.url);
const RENDER_URL = new URL('../public/js/render.js', import.meta.url);
const modSrc = readFileSync(MODULE_URL, 'utf8');
const renderSrc = readFileSync(RENDER_URL, 'utf8');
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

test('exported name list matches the part 1 contract', () => {
  assert.deepEqual(Object.keys(mod).sort(), EXPECTED_EXPORTS);
  assert.equal('default' in mod, false);
});

test('render.js delegates part 1 to the chunk module without duplicate declarations', () => {
  const importBlock = /import\s*\{([^{}]*)\}\s*from\s*'\.\/render-world-art\.js';/.exec(renderSrc);
  assert.ok(importBlock, 'render.js imports ./render-world-art.js');
  const imported = importBlock[1]
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  for (const name of imported) assert.ok(EXPECTED_EXPORTS.includes(name), `render.js imports a part 1 export: ${name}`);
  for (const name of [
    'TWO_PI',
    'SITE_CULL_PAD',
    'SITE_DRAW_MAX',
    'SITE_LABELS_MAX',
    'SITE_PLATE_ALPHA',
    'SITE_STYLE',
    'RELIC_DRAW_MAX',
    'drawEnvZoneFx',
    'siteRadius',
    'siteSeed',
    'siteDiscovered',
    'siteIsDiscovered',
    'relicDiscovered',
    'relicIsDiscovered',
  ]) {
    assert.ok(imported.includes(name), `render.js imports ${name}`);
  }
  // The extracted declarations live only in the chunk module now.
  for (const name of CONST_NAMES) {
    assert.equal(
      renderLines.some(l => new RegExp(`^const ${name}\\b`).test(l)),
      false,
      `render.js no longer declares ${name}`,
    );
  }
  for (const name of FN_NAMES) {
    assert.equal(
      renderLines.some(l => new RegExp(`^function ${name}\\(`).test(l)),
      false,
      `render.js no longer declares ${name}`,
    );
  }
  // Module itself declares only the owned top-level functions and constants.
  const modFnDecls = [...modSrc.matchAll(/^(?:export )?function (\w+)\(/gm)].map(m => m[1]);
  assert.deepEqual(modFnDecls, FN_NAMES);
  const modConstDecls = [...modSrc.matchAll(/^(?:export )?const (\w+)\b/gm)].map(m => m[1]);
  assert.deepEqual(modConstDecls, CONST_NAMES);
});

test('imports are minimal and never reference render.js', () => {
  const imports = [...modSrc.matchAll(/^import \{([^}]+)\} from '([^']+)';$/gm)].map(m => ({
    names: m[1]
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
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

test('siteRadius / siteSeed / siteDiscovered / relic checks behavior', () => {
  const radiusInputs = [
    [undefined, 48],
    [null, 48],
    [{}, 48],
    [{ r: NaN }, 48],
    [{ r: Infinity }, 48],
    [{ r: -5 }, 24],
    [{ r: 0 }, 24],
    [{ r: 10 }, 24],
    [{ r: 24 }, 24],
    [{ r: 48 }, 48],
    [{ r: 159.5 }, 159.5],
    [{ r: 160 }, 160],
    [{ r: 300 }, 160],
    [{ r: '64' }, 48],
  ];
  for (const [input, expected] of radiusInputs) assert.equal(mod.siteRadius(input), expected, `siteRadius(${JSON.stringify(input)})`);

  assert.equal(mod.siteSeed(7, 0), 7);
  assert.equal(mod.siteSeed(NaN, 4), 4);
  assert.equal(mod.siteSeed('', 3), 3);
  assert.equal(mod.siteSeed('', NaN), 0);
  assert.equal(mod.siteSeed('cave-1', 5), mod.siteSeed('cave-1', 5));
  assert.ok(Number.isFinite(mod.siteSeed('cave-1', 5)));
  assert.equal(mod.siteSeed(undefined, 9), 9);
  assert.equal(mod.siteSeed(null, 2), 2);
  assert.equal(mod.siteSeed({}, 1), 1);

  assert.deepEqual([...mod.siteDiscovered({ id: 'me', ds: ['a', 1, NaN, null, {}] }, {})], ['a', 1]);
  assert.deepEqual([...mod.siteDiscovered({ id: 'me', ds: new Set(['s1', 2, Infinity]) }, {})], ['s1', 2]);
  assert.deepEqual([...mod.siteDiscovered({ id: 'me', disc: ['d1', 3] }, {})], ['d1', 3]);
  assert.deepEqual([...mod.siteDiscovered({ id: 'me', ds: null, disc: 'nope' }, {})], []);
  assert.deepEqual(
    [
      ...mod.siteDiscovered(
        { id: 'me' },
        {
          p: [
            { id: 'other', ds: ['x'] },
            { id: 'me', ds: ['own', 5, ''] },
          ],
        },
      ),
    ],
    ['own', 5, ''],
  );
  assert.deepEqual([...mod.siteDiscovered({ id: 'me' }, { p: [{ id: 'me', disc: new Set([9, 'nine']) }] })], [9, 'nine']);
  assert.deepEqual([...mod.siteDiscovered({ id: 'me' }, { p: [] })], []);

  assert.deepEqual([...mod.relicDiscovered({ id: 'me', rs: [1, 2, NaN, '3', 4] }, {})], [1, 2, 4]);
  assert.deepEqual([...mod.relicDiscovered({ id: 'me', rs: new Set([10, 11, Infinity]) }, {})], [10, 11]);
  assert.deepEqual([...mod.relicDiscovered({ id: 'me', relics: [7, 'x', 8] }, {})], [7, 8]);
  assert.deepEqual(
    [
      ...mod.relicDiscovered(
        { id: 'me' },
        {
          p: [
            { id: 'other', rs: [1] },
            { id: 'me', rs: ['y', 12] },
          ],
        },
      ),
    ],
    [12],
  );
  assert.deepEqual([...mod.relicDiscovered({ id: 'me' }, { p: [{ id: 'me', relics: [1] }] })], []);
  assert.deepEqual([...mod.relicDiscovered({ id: 'me', rs: [] }, { p: [{ id: 'me', rs: [5] }] })], []);

  const set = new Set(['5', 7]);
  assert.equal(mod.siteIsDiscovered(set, 5), true);
  assert.equal(mod.siteIsDiscovered(set, '5'), true);
  assert.equal(mod.siteIsDiscovered(set, 7), true);
  assert.equal(mod.siteIsDiscovered(set, '7'), true);
  assert.equal(mod.siteIsDiscovered(set, 'x'), false);
  assert.equal(mod.relicIsDiscovered(set, 7), true);
  assert.equal(mod.relicIsDiscovered(set, '7'), false);
  for (const empty of [null, undefined, new Set()]) {
    assert.equal(mod.siteIsDiscovered(empty, 5), false);
    assert.equal(mod.relicIsDiscovered(empty, 5), false);
  }
  assert.equal(mod.envAlpha(0.5, 1), 0.5);
  assert.equal(mod.envAlpha(-2, 1), 0);
  assert.equal(mod.envAlpha(2, 1), 1);
  assert.equal(mod.envAlpha(NaN, 0.3), 0.3);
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
