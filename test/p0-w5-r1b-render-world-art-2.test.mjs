// P0-w5-r1b parity/partition test for render-world-art-markers.js (old render.js slice 2175-2490).
// Static source checks only: the sibling part-1 module (render-world-art.js) may land separately.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const oldPath = path.join(root, 'public/js/render.js');
const modPath = path.join(root, 'public/js/render-world-art-markers.js');
const part1Path = path.join(root, 'public/js/render-world-art.js');

const norm = (s) => s.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '');
const oldLines = norm(readFileSync(oldPath, 'utf8')).split('\n');
const modSource = norm(readFileSync(modPath, 'utf8')).replace(/\n+$/, '');
const modLines = modSource.split('\n');

const SLICE_START = 2175; // first line: function drawRelicMarker
const SLICE_END = 2490; // last line: closing brace of drawRaceGate
const oldLine = (n) => oldLines[n - 1];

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

test('source line partition: part 2 owns old render.js lines 2175-2490 (ASSIST_DASH included)', () => {
  assert.equal(oldLine(2175), 'function drawRelicMarker(g, x, y, r, { z = 1, now = 0, animate = false, seen = false } = {}) {');
  assert.equal(oldLine(2430), 'const ASSIST_DASH = Object.freeze([5, 4]);');
  assert.equal(oldLine(2490), '}');
  // part 1 side of the cut: preceding doc comment + constants live before 2175, not in the module
  assert.match(oldLine(2173), /^\/\/ BR-STORY-S2: world-space relic marker/);
  assert.match(oldLine(2174), /^\/\/ \(gold hidden, heal green/);
  // part 3 side of the cut: fish bobber (2493) is outside the module
  assert.equal(oldLine(2491), '');
  assert.match(oldLine(2492), /^\/\/ BR-ACTIVITIES-S2: fishing bobber ring/);
  assert.match(oldLine(2493), /^function drawFishBobber\(/);
  // no gap/overlap: module code matches the slice line for line, nothing more
  const oldSlice = oldLines.slice(SLICE_START - 1, SLICE_END);
  assert.equal(strippedLines.length, oldSlice.length, 'module body line count equals slice length');
  assert.deepEqual(strippedLines, oldSlice, 'module body is the old slice with only an export prefix added');
  // slice owns these 7 functions + ASSIST_DASH, no other top-level declarations
  const section = oldLines.slice(SLICE_START - 1, SLICE_END).join('\n');
  const fnNames = [...section.matchAll(/^function\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  assert.deepEqual(fnNames, EXPECTED_EXPORTS.filter((n) => n !== 'ASSIST_DASH'));
  assert.ok(!section.includes('function drawFishBobber'), 'part 3 fish bobber not in part 2 slice');
  assert.ok(!section.includes('const SITE_FADE_ALPHA'), 'part 1 constant not redefined in part 2');
  assert.ok(!section.includes('const TWO_PI'), 'TWO_PI comes from part 1');
});

test('exported name list matches and only named exports exist', () => {
  const names = [...modSource.matchAll(/^export\s+(?:function|const)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  assert.deepEqual(names, EXPECTED_EXPORTS);
  assert.ok(!/\bexport\s+default\b/.test(modSource), 'no default export');
  assert.ok(!/\bclass\b/.test(modSource), 'no class');
  assert.ok(!/\bfactory\b/i.test(modSource), 'no factory');
});

test('module body text equals the old render.js slice (comments and bodies unchanged)', () => {
  const expected = oldLines.slice(SLICE_START - 1, SLICE_END).map((l) => l).join('\n');
  assert.equal(strippedLines.join('\n'), expected);
  // no stray top-level statements outside imports/exports/comments/closers
  for (const line of modLines) {
    if (!line || /^\s/.test(line)) continue;
    assert.match(line, /^(?:\/\/|import\b|export\s+(?:function|const)\b|\})/, `unexpected top-level line: ${line}`);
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
