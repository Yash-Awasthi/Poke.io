// P0-w5-r1b parity/partition test for render-world-art-markers.js (old render.js slice 2175-2490).
// Static source checks only: the sibling part-1 module (render-world-art.js) may land separately.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const renderPath = path.join(root, 'public/js/render.js');
const modPath = path.join(root, 'public/js/render-world-art-markers.js');
const part1Path = path.join(root, 'public/js/render-world-art.js');
const norm = (s) => s.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '');
const renderSource = norm(readFileSync(renderPath, 'utf8'));
const modSource = norm(readFileSync(modPath, 'utf8')).replace(/\n+$/, '');
const modLines = modSource.split('\n');

const EXPECTED_EXPORTS = [
  'drawRelicMarker',
  'drawRelicMapMarker',
  'drawRelicMiniMarker',
  'drawSiteMarker',
  'ASSIST_DASH',
  'drawAssistMark',
  'emitSparks',
  'drawRaceGate',
];

const firstCode = modLines.findIndex((l) => /^export\s+(?:function|const)\s+/.test(l));
assert.ok(firstCode > 0, 'module has exported declarations');
const modCodeLines = modLines.slice(firstCode);
const strippedLines = modCodeLines.map((l) => l.replace(/^export\s+/, ''));

test('render.js delegates part 2 to the chunk module without duplicate declarations', () => {
  const importBlock = /import\s*\{([^{}]*)\}\s*from\s*'\.\/render-world-art-markers\.js';/.exec(renderSource);
  assert.ok(importBlock, 'render.js imports ./render-world-art-markers.js');
  const imported = importBlock[1]
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const name of EXPECTED_EXPORTS.filter((n) => n !== 'ASSIST_DASH')) {
    assert.ok(imported.includes(name), `render.js imports ${name}`);
  }
  for (const name of EXPECTED_EXPORTS.filter((n) => n !== 'ASSIST_DASH')) {
    assert.equal(new RegExp(`^function ${name}\\(`, 'm').test(renderSource), false, `render.js no longer declares ${name}`);
  }
  // ASSIST_DASH lives only in the chunk module.
  assert.equal(/^\s*(?:export\s+)?const ASSIST_DASH\b/m.test(renderSource), false, 'ASSIST_DASH stays in render-world-art-markers.js');
  // module declares these 7 functions + ASSIST_DASH, no other top-level declarations
  const fnNames = [...modSource.matchAll(/^export\s+function\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  assert.deepEqual(fnNames, EXPECTED_EXPORTS.filter((n) => n !== 'ASSIST_DASH'));
  const topConsts = [...modSource.matchAll(/^export\s+const\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  assert.deepEqual(topConsts, ['ASSIST_DASH']);
  assert.ok(!modSource.includes('function drawFishBobber'), 'part 3 fish bobber not in part 2 module');
  assert.ok(!modSource.includes('const SITE_FADE_ALPHA'), 'part 1 constant not redefined in part 2');
  assert.ok(!modSource.includes('const TWO_PI'), 'TWO_PI comes from part 1');
});

test('exported name list matches and only named exports exist', () => {
  const names = [...modSource.matchAll(/^export\s+(?:function|const)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  assert.deepEqual(names, EXPECTED_EXPORTS);
  assert.ok(!/\bexport\s+default\b/.test(modSource), 'no default export');
  assert.ok(!/\bclass\b/.test(modSource), 'no class');
  assert.ok(!/\bfactory\b/i.test(modSource), 'no factory');
});

test('module body has no stray top-level statements and keeps the extracted markers', () => {
  // no stray top-level statements outside imports/exports/comments/closers
  for (const line of modLines) {
    if (!line || /^\s/.test(line)) continue;
    assert.match(line, /^(?:\/\/|import\b|export\s+(?:function|const)\b|\})/, `unexpected top-level line: ${line}`);
  }
  for (const comment of [
    '// BR-STORY-S2: world-map relic diamond',
    '// BR-STORY-S2: local-minimap relic pip',
    '// BR-EXPLORE: world-space site marker',
    '// Thin keyed ring around a partner-assisted projectile; static under reduced motion.',
  ]) {
    assert.ok(modSource.includes(comment), `extracted comment kept: ${comment}`);
  }
});

test('ASSIST_DASH is frozen [5, 4]', () => {
  const m = modSource.match(/^export const ASSIST_DASH = (.+);$/m);
  assert.ok(m, 'ASSIST_DASH declaration present');
  const value = new Function(`return (${m[1]});`)();
  assert.deepEqual([...value], [5, 4]);
  assert.ok(Object.isFrozen(value), 'ASSIST_DASH frozen');
});

test('no raw colour literals in module', () => {
  const code = modCodeLines.join('\n');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(code), 'no hex colour literals');
  assert.ok(!/\b(?:rgb|rgba|hsl|hsla)\s*\(/.test(code), 'no functional colour literals');
  assert.ok(!/\b(?:white|black|red|green|blue|gold|yellow|purple)\b\s*['"]/i.test(code), 'no named colour literals');
});

test('imports only part 1 and existing owner modules, never render.js', () => {
  const imports = [...modSource.matchAll(/^import\s+(.+?)\s+from\s+['"]([^'"]+)['"];?$/gm)].map((m) => ({
    clause: m[1].trim(),
    spec: m[2],
  }));
  const specs = imports.map((i) => i.spec).sort();
  assert.deepEqual(specs, ['./art/fx.js', './fx-theme.js', './render-world-art.js', './tokens.js']);
  for (const { spec } of imports) {
    assert.ok(!/render\.js$/.test(spec) || spec === './render-world-art.js', `must not import render.js: ${spec}`);
    assert.ok(spec === './render-world-art.js' || existsSync(path.join(root, 'public/js', spec)), `missing module ${spec}`);
  }
  const bySpec = Object.fromEntries(imports.map((i) => [i.spec, i.clause]));
  assert.equal(bySpec['./tokens.js'], '{ OUTLINE, rgba as rgbaCss }');
  assert.equal(bySpec['./fx-theme.js'], '{ FX_TOKENS }');
  assert.equal(bySpec['./art/fx.js'], '{ ring as fxRing }');
  assert.equal(bySpec['./render-world-art.js'], '{ TWO_PI, SITE_FADE_ALPHA, SITE_RING_DASH }');
  // every imported binding is referenced by the body; every free helper comes from an import
  const body = modCodeLines.join('\n');
  for (const name of ['OUTLINE', 'rgbaCss', 'FX_TOKENS', 'fxRing', 'TWO_PI', 'SITE_FADE_ALPHA', 'SITE_RING_DASH']) {
    assert.ok(new RegExp(`\\b${name}\\b`).test(body), `imported binding used: ${name}`);
  }
  assert.ok(!/\brng\b/.test(body), 'rng not needed in this slice');
  assert.ok(!/\bdrawZoneRing\b/.test(body), 'drawZoneRing not needed in this slice');
});

test('part 1 exports the constants this module imports (when part 1 is present)', () => {
  if (!existsSync(part1Path)) return; // sibling leaf may not have landed yet
  const p1 = norm(readFileSync(part1Path, 'utf8'));
  for (const name of ['TWO_PI', 'SITE_FADE_ALPHA', 'SITE_RING_DASH']) {
    assert.match(p1, new RegExp(`^export\\s+(?:const|function)\\s+${name}\\b`, 'm'), `part 1 exports ${name}`);
  }
});
