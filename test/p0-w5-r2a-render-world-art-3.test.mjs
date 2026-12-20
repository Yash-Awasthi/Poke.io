// P0-w5-r2a parity/partition test for render-world-art-bases.js (old render.js slice 2493-2774).
// Static source checks plus a runtime export check; sibling part-1/part-2 modules are verified when present.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const renderPath = path.join(root, 'public/js/render.js');
const modPath = path.join(root, 'public/js/render-world-art-bases.js');
const part1Path = path.join(root, 'public/js/render-world-art.js');
const part2Path = path.join(root, 'public/js/render-world-art-markers.js');

const norm = s => s.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '');
const renderSource = norm(readFileSync(renderPath, 'utf8'));
const renderLines = renderSource.split('\n');
const modSource = norm(readFileSync(modPath, 'utf8')).replace(/\n+$/, '');
const modLines = modSource.split('\n');

const EXPECTED_EXPORTS = ['drawFishBobber', 'drawBaseGlyph', 'drawBaseMarker', 'drawDefenseMarker', 'drawExpeditionMarker'];
const RENDERED_EXPORTS = ['drawFishBobber', 'drawBaseMarker', 'drawDefenseMarker', 'drawExpeditionMarker'];

function fnDeclsIn(lines, from, to) {
  const out = [];
  for (let n = from; n <= to; n++) {
    const m = /^(?:export\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(lines[n - 1] || '');
    if (m) out.push({ name: m[1], line: n });
  }
  return out;
}

const firstCode = modLines.findIndex(l => /^export\s+(?:function|const)\s+/.test(l));
assert.ok(firstCode > 0, 'module has exported declarations');
const modCodeLines = modLines.slice(firstCode);
const strippedLines = modCodeLines.map(l => l.replace(/^export\s+/, ''));

test('render.js delegates part 3 to the chunk module without duplicate declarations', () => {
  const importBlock = /import\s*\{([^{}]*)\}\s*from\s*'\.\/render-world-art-bases\.js';/.exec(renderSource);
  assert.ok(importBlock, 'render.js imports ./render-world-art-bases.js');
  const imported = importBlock[1]
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  assert.deepEqual(imported, RENDERED_EXPORTS);
  for (const name of EXPECTED_EXPORTS) {
    assert.equal(
      renderLines.some(l => new RegExp(`^function ${name}\\(`).test(l)),
      false,
      `render.js no longer declares ${name}`,
    );
  }
  // module declares these 5 functions and no other top-level declarations
  const modFns = fnDeclsIn(modLines, 1, modLines.length);
  assert.deepEqual(
    modFns.map(f => f.name),
    EXPECTED_EXPORTS,
  );
  assert.ok(!/^(?:export\s+)?(?:const|let|var|class)\s/m.test(modSource), 'part 3 module has no top-level const/let/var/class');
  assert.ok(!modSource.includes('function drawRaceGate'), 'part 2 race gate not in part 3 module');
});

test('render.js imports all three world-art chunks and declares no top-level functions', () => {
  for (const spec of ['./render-world-art.js', './render-world-art-markers.js', './render-world-art-bases.js']) {
    assert.ok(renderSource.includes(`from '${spec}'`), `render.js imports ${spec}`);
  }
  assert.deepEqual(fnDeclsIn(renderLines, 1, renderLines.length), [], 'world-art functions live in chunk modules only');
  // All chunk modules exist and are importable.
  for (const p of [part1Path, part2Path, modPath]) assert.ok(existsSync(p), `missing module ${path.basename(p)}`);
  // Chunk exports are disjoint across the three parts.
  const names = [];
  for (const p of [part1Path, part2Path, modPath]) {
    const src = norm(readFileSync(p, 'utf8'));
    names.push(...[...src.matchAll(/^export\s+(?:function|const)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]));
  }
  assert.equal(new Set(names).size, names.length, 'no export owned twice');
  for (const name of EXPECTED_EXPORTS) assert.ok(names.includes(name), `union exports ${name}`);
});

test('exported name list matches and only named exports exist', () => {
  const names = [...modSource.matchAll(/^export\s+(?:function|const)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
  assert.deepEqual(names, EXPECTED_EXPORTS);
  assert.ok(!/\bexport\s+default\b/.test(modSource), 'no default export');
  assert.ok(!/\bclass\b/.test(modSource), 'no class');
  assert.ok(!/\bfactory\b/i.test(modSource), 'no factory');
});

test('module body has no stray top-level statements and no new RNG calls', () => {
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(modSource.replace(/\/\/[^\n]*/g, '')), false, 'no hex colour literals');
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
  const imports = [...modSource.matchAll(/^import\s+(.+?)\s+from\s+['"]([^'"]+)['"];?$/gm)].map(m => ({
    clause: m[1].trim(),
    spec: m[2],
  }));
  const specs = imports.map(i => i.spec).sort();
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
