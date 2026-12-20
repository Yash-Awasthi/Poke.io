import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { counted, sumWindow } from '../tools/loc-rate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(ROOT, 'tools');
const run = (script, args = []) => spawnSync(process.execPath, [path.join(TOOLS, script), ...args], { cwd: ROOT, encoding: 'utf8' });
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pokeio-p0t2a-'));
const rec = (message, rows) => `\x1eabc123\x1f${message}\x1d` + rows.map(r => r.join('\t')).join('\n') + '\n';

test('check.mjs parallel output matches --sequential byte for byte', () => {
  const seq = run('check.mjs', ['--sequential']);
  const par = run('check.mjs');
  assert.equal(seq.status, 0, seq.stderr);
  assert.equal(par.status, 0, par.stderr);
  assert.equal(par.stdout, seq.stdout);
  assert.equal(par.stderr, seq.stderr);
  assert.match(seq.stdout, /^syntax: \d+ files parse\r?\n$/);
});

test('api-map.mjs writes hooks, sections and filtered Exports to --out', () => {
  const dir = tmpDir();
  try {
    const out = path.join(dir, 'nested', 'api.md');
    const r = run('api-map.mjs', ['--out', out, '--sections', 'shared,client,server,tools']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^api-map: \d+ files -> /);
    const text = fs.readFileSync(out, 'utf8');
    for (const hook of ['id', 'onSnapshot(state, f)', 'onEvent(state, ev)', 'drawWorld(ctx, cam, state)', 'drawHud(ctx, state)', 'keys', 'panel']) {
      assert.ok(text.includes(`  ${hook},`), `missing client hook ${hook}`);
    }
    assert.ok(text.includes('featureOnSnapshot(state, f)'));
    assert.ok(text.includes('featureOnEvent(world, ev)'));
    let last = -1;
    for (const heading of ['### shared/', '### public/js/', '### server/', '### tools/']) {
      const at = text.indexOf(heading);
      assert.ok(at > last, `section order ${heading}`);
      last = at;
    }
    assert.ok(text.includes('- `server.mjs`'));
    assert.ok(text.includes('- `tools/check.mjs`'));
    const exportsText = text.slice(text.indexOf('## Exports'));
    assert.ok(!/`[^`]*\/features\/parts\//.test(exportsText), 'parts leaked into Exports');
    assert.ok(!/`[^`]*features\/(?:_.*|[^/`]*\.part)\.js`/.test(exportsText), 'helper leaked into Exports');
    assert.ok(!exportsText.includes('features/index.js'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('api-map.mjs keeps part files in shape inference but hides them from Exports', () => {
  const dir = tmpDir();
  try {
    fs.mkdirSync(path.join(dir, 'tools'), { recursive: true });
    fs.copyFileSync(path.join(TOOLS, 'api-map.mjs'), path.join(dir, 'tools', 'api-map.mjs'));
    fs.copyFileSync(path.join(TOOLS, 'feature-files.mjs'), path.join(dir, 'tools', 'feature-files.mjs'));
    const features = path.join(dir, 'shared', 'features');
    fs.mkdirSync(path.join(features, 'parts'), { recursive: true });
    fs.writeFileSync(path.join(features, 'parts', 'core.js'), 'export function addPlayer(p) { p.partOnlyField = 1; }\n');
    fs.writeFileSync(path.join(features, 'registry.js'), 'export function featureTick(world, dt) {}\n');
    fs.writeFileSync(path.join(features, '_helper.js'), 'export function helper() {}\n');
    fs.writeFileSync(path.join(features, 'x.part.js'), 'export function partHelper() {}\n');
    fs.writeFileSync(path.join(features, 'index.js'), 'export default 1;\n');
    fs.writeFileSync(path.join(features, 'demo.js'), 'export default { id: "demo" };\n');
    const out = path.join(dir, 'out', 'api.md');
    const r = spawnSync(process.execPath, [path.join(dir, 'tools', 'api-map.mjs'), '--out', out], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    const text = fs.readFileSync(out, 'utf8');
    assert.ok(text.includes('partOnlyField'), 'shape inference did not read part code');
    const exportsText = text.slice(text.indexOf('## Exports'));
    assert.ok(exportsText.includes('- `shared/features/registry.js`'));
    assert.ok(exportsText.includes('- `shared/features/demo.js`'));
    assert.ok(!exportsText.includes('parts/'));
    assert.ok(!exportsText.includes('_helper.js'));
    assert.ok(!exportsText.includes('x.part.js'));
    assert.ok(!exportsText.includes('features/index.js'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loc-rate counted() applies path rules', () => {
  assert.equal(counted('shared/features/parts/core.js'), true);
  assert.equal(counted('server/room.mjs'), true);
  assert.equal(counted('public/js/main.js'), true);
  assert.equal(counted('shared/features/index.js'), false);
  assert.equal(counted('public/js/features/index.js'), false);
  assert.equal(counted('test/x.test.mjs'), false);
  assert.equal(counted('data/game.json'), false);
  assert.equal(counted('shared/README.md'), false);
  assert.equal(counted('tools/check.mjs'), false);
});

test('loc-rate sumWindow nets across paths and window, exempts refactor commits', () => {
  const normal = rec('feat: add things', [
    ['10', '0', 'shared/new.js'],
    ['0', '4', 'server/room.mjs'],
    ['3', '0', 'shared/features/parts/core.js'],
    ['5', '0', 'test/x.test.mjs'],
  ]);
  const refactor = rec('[refactor] move feature core', [
    ['100', '0', 'shared/features/parts/moved.js'],
    ['0', '100', 'shared/features/core.js'],
  ]);
  const refactorColon = rec('refactor: split module', [
    ['50', '0', 'public/js/new.js'],
    ['0', '50', 'public/js/old.js'],
  ]);
  assert.deepEqual(sumWindow(normal), { lines: 9, exemptedCommits: 0 });
  assert.deepEqual(sumWindow(normal + refactor + refactorColon), { lines: 9, exemptedCommits: 2 });
  assert.deepEqual(sumWindow(refactor, true), { lines: 0, exemptedCommits: 0 });
  const shrink = rec('chore: remove dead code', [
    ['2', '0', 'shared/new.js'],
    ['0', '20', 'shared/old.js'],
  ]);
  assert.deepEqual(sumWindow(normal + shrink), { lines: 0, exemptedCommits: 0 });
});

test('loc-rate.mjs prints text and --json shapes', () => {
  const text = run('loc-rate.mjs');
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout.trim(), /^10m: \d+ \([\d.]+\/min\) \| 30m: \d+ \([\d.]+\/min\) \| 120m: \d+ \([\d.]+\/min\)$/);
  const json = run('loc-rate.mjs', ['--json']);
  assert.equal(json.status, 0, json.stderr);
  const data = JSON.parse(json.stdout);
  assert.deepEqual(Object.keys(data.windows), ['10', '30', '120']);
  for (const key of ['10', '30', '120']) {
    assert.equal(typeof data.windows[key].lines, 'number');
    assert.ok(data.windows[key].lines >= 0);
    assert.equal(typeof data.windows[key].perMin, 'number');
  }
  assert.equal(typeof data.exemptedCommits, 'number');
  const inc = run('loc-rate.mjs', ['--json', '--include-refactor']);
  assert.equal(inc.status, 0, inc.stderr);
  assert.equal(typeof JSON.parse(inc.stdout).exemptedCommits, 'number');
});
