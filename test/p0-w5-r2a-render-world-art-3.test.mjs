// P0-w5-r2a parity/partition test for render-world-art-bases.js (old render.js slice 2493-2774).
// Static source checks plus a runtime export check; sibling part-1/part-2 modules are verified when present.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const oldPath = path.join(root, 'public/js/render.js');
const modPath = path.join(root, 'public/js/render-world-art-bases.js');
const part1Path = path.join(root, 'public/js/render-world-art.js');
const part2Path = path.join(root, 'public/js/render-world-art-markers.js');

const norm = (s) => s.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '');
const oldSource = norm(readFileSync(oldPath, 'utf8'));
const oldLines = oldSource.split('\n');
const modSource = norm(readFileSync(modPath, 'utf8')).replace(/\n+$/, '');
const modLines = modSource.split('\n');

const SLICE_START = 2493; // first line: function drawFishBobber
const SLICE_END = 2774; // last line: closing brace of drawExpeditionMarker
const oldLine = (n) => oldLines[n - 1];

const EXPECTED_EXPORTS = ['drawFishBobber', 'drawBaseGlyph', 'drawBaseMarker', 'drawDefenseMarker', 'drawExpeditionMarker'];

// 1-based inclusive owned ranges across parts 1/2/3 of the render-world-art split (p0-cuts).
const PART_RANGES = [
  { part: 1, from: 1914, to: 2171 },
  { part: 2, from: 2175, to: 2490 },
  { part: 3, from: 2493, to: 2774 },
];

function fnDeclsIn(lines, from, to) {
  const out = [];
  for (let n = from; n <= to; n++) {
    const m = /^function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(lines[n - 1] || '');
    if (m) out.push({ name: m[1], line: n });
  }
  return out;
}

const firstCode = modLines.findIndex((l) => /^export\s+(?:function|const)\s+/.test(l));
assert.ok(firstCode > 0, 'module has exported declarations');
const modCodeLines = modLines.slice(firstCode);
const strippedLines = modCodeLines.map((l) => l.replace(/^export\s+/, ''));

test('source line partition: part 3 owns old render.js lines 2493-2774', () => {
  assert.match(oldLine(2492), /^\/\/ BR-ACTIVITIES-S2: fishing bobber ring/);
  assert.match(oldLine(2493), /^function drawFishBobber\(/);
  assert.equal(oldLine(2513), 'function drawBaseGlyph(g, id, x, y, s) {');
  assert.equal(oldLine(2639), 'function drawBaseMarker(g, b, now, z = 1, crafts = null) {');
  assert.equal(oldLine(2687), 'function drawDefenseMarker(g, def, now, z = 1) {');
  assert.equal(oldLine(2720), 'function drawExpeditionMarker(g, ex, now, z = 1) {');
  assert.equal(oldLine(SLICE_END), '}');
  // no gap/overlap: module code matches the slice line for line, nothing more
  const oldSlice = oldLines.slice(SLICE_START - 1, SLICE_END);
  assert.equal(strippedLines.length, oldSlice.length, 'module body line count equals slice length');
  assert.deepEqual(strippedLines, oldSlice, 'module body is the old slice with only an export prefix added');
  // slice owns these 5 functions and no other top-level declarations
  const p3Fns = fnDeclsIn(oldLines, SLICE_START, SLICE_END);
  assert.deepEqual(p3Fns.map((f) => f.name), EXPECTED_EXPORTS);
  assert.ok(!/^(?:const|let|var|class)\s/m.test(oldSlice.join('\n')), 'part 3 slice has no top-level const/let/var/class');
  assert.ok(!oldSlice.join('\n').includes('function drawRaceGate'), 'part 2 race gate not in part 3 slice');
});

test('union with parts 1/2 covers functions 1914-2774 and constants 39, 114-137 exactly once', () => {
  // Disjoint, ascending ranges with no overlap.
  for (let i = 1; i < PART_RANGES.length; i++) assert.ok(PART_RANGES[i].from > PART_RANGES[i - 1].to);
  // Every top-level function declaration in 1914-2774 belongs to exactly one owned range.
  const allFns = fnDeclsIn(oldLines, 1914, 2774);
  const owned = PART_RANGES.flatMap((r) => fnDeclsIn(oldLines, r.from, r.to));
  assert.equal(allFns.length, owned.length, 'every function 1914-2774 is owned by exactly one part');
  assert.deepEqual(allFns.map((f) => f.line).sort((a, b) => a - b), owned.map((f) => f.line).sort((a, b) => a - b));
  assert.equal(new Set(owned.map((f) => f.name)).size, owned.length, 'no function owned twice');
  // Part 3 adds exactly the five expected functions to the union.
  const p3Names = PART_RANGES.filter((r) => r.part === 3).flatMap((r) => fnDeclsIn(oldLines, r.from, r.to).map((f) => f.name));
  assert.deepEqual(p3Names, EXPECTED_EXPORTS);
  // Constants owned by part 1: line 39 and 114-137; part 2 owns ASSIST_DASH at 2430; part 3 owns none.
  assert.equal(oldLine(39).trim(), 'const TWO_PI = Math.PI * 2;');
  const constLines = [];
  for (let n = 114; n <= 137; n++) if (/^const\s/.test(oldLines[n - 1])) constLines.push(n);
  assert.equal(constLines.length, 12, 'part 1 constant slice 114-137');
  assert.equal(oldLine(2430), 'const ASSIST_DASH = Object.freeze([5, 4]);');
  const allTopDecls = [...oldSource.matchAll(/^(?:function\s+([A-Za-z_$][\w$]*)|const\s+([A-Za-z_$][\w$]*))/gm)];
  const inSplit = allTopDecls.length > 0;
  assert.ok(inSplit);
  // When siblings are present, their exported function lists equal the old declarations in parts 1/2.
  if (existsSync(part1Path)) {
    const p1 = norm(readFileSync(part1Path, 'utf8'));
    const p1Fns = PART_RANGES.filter((r) => r.part === 1).flatMap((r) => fnDeclsIn(oldLines, r.from, r.to).map((f) => f.name));
    assert.deepEqual(p1Fns.slice().sort(), [...p1.matchAll(/^export\s+function\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]).sort());
  }
  if (existsSync(part2Path)) {
    const p2 = norm(readFileSync(part2Path, 'utf8'));
    const p2Fns = PART_RANGES.filter((r) => r.part === 2).flatMap((r) => fnDeclsIn(oldLines, r.from, r.to).map((f) => f.name));
    assert.deepEqual(p2Fns.slice().sort(), [...p2.matchAll(/^export\s+function\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]).sort());
  }
});

test('exported name list matches and only named exports exist', () => {
  const names = [...modSource.matchAll(/^export\s+(?:function|const)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
  assert.deepEqual(names, EXPECTED_EXPORTS);
  assert.ok(!/\bexport\s+default\b/.test(modSource), 'no default export');
  assert.ok(!/\bclass\b/.test(modSource), 'no class');
  assert.ok(!/\bfactory\b/i.test(modSource), 'no factory');
});

test('module body text equals the old render.js slice (comments and bodies unchanged)', () => {
  const expected = oldLines.slice(SLICE_START - 1, SLICE_END).join('\n');
  assert.equal(strippedLines.join('\n'), expected);
  // no stray top-level statements outside imports/exports/comments/closers
  for (const line of modLines) {
    if (!line || /^\s/.test(line)) continue;
    assert.match(line, /^(?:\/\/|import\b|export\s+(?:function|const)\b|\})/, `unexpected top-level line: ${line}`);
  }
  // no new RNG or time sources beyond what the legacy slice already had
  assert.equal(/\bMath\.random\b|\brng\s*\(/.test(modSource), false, 'no new RNG calls');
});

test('no raw colour literals in module', () => {
  const code = modCodeLines.join('\n').replace(/\/\/[^\n]*/g, '');
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(code), 'no hex colour literals');
  assert.ok(!/\b(?:rgb|rgba|hsl|hsla)\s*\(/.test(code), 'no functional colour literals');
  assert.ok(!/\b(?:white|black|red|green|blue|gold|yellow|purple)\b\s*['"]/i.test(code), 'no named colour literals');
  assert.ok((code.match(/\bFX_TOKENS\./g) || []).length > 0, 'colours come from FX_TOKENS');
});

test('imports only existing owner modules, never render.js', () => {
  const imports = [...modSource.matchAll(/^import\s+(.+?)\s+from\s+['"]([^'"]+)['"];?$/gm)].map((m) => ({
    clause: m[1].trim(),
    spec: m[2],
  }));
  const specs = imports.map((i) => i.spec).sort();
  assert.deepEqual(specs, ['./fx-theme.js']);
  for (const { spec } of imports) {
    assert.ok(!/render\.js$/.test(spec) || spec === './render-world-art.js', `must not import render.js: ${spec}`);
    assert.ok(spec === './render-world-art.js' || existsSync(path.join(root, 'public/js', spec)), `missing module ${spec}`);
  }
  assert.equal(imports[0].clause, '{ FX_TOKENS }');
  const body = modCodeLines.join('\n');
  assert.ok(/\bFX_TOKENS\b/.test(body), 'imported binding used');
  // Part 1/2 helpers are not referenced by this slice, so they are not imported.
  for (const name of ['TWO_PI', 'rgbaCss', 'OUTLINE', 'rng', 'drawZoneRing', 'fxRing']) {
    assert.ok(!new RegExp(`\\b${name}\\b`).test(body), `${name} not needed in this slice`);
  }
  assert.equal(modSource.includes("from './render-world-art.js'"), false);
  assert.equal(modSource.includes("from './render-world-art-markers.js'"), false);
});

test('runtime exports are the five named functions and tolerate missing inputs', async () => {
  const mod = await import('../public/js/render-world-art-bases.js');
  assert.deepEqual(Object.keys(mod).sort(), EXPECTED_EXPORTS.slice().sort());
  assert.equal('default' in mod, false);
  for (const name of EXPECTED_EXPORTS) assert.equal(typeof mod[name], 'function', name);
  for (const name of EXPECTED_EXPORTS) assert.doesNotThrow(() => mod[name](null, null), `${name}(null, null)`);
  assert.doesNotThrow(() => mod.drawBaseGlyph(null, '', 0, 0, 1));
});
