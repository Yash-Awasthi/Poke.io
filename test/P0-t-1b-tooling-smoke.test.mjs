import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { FRAGMENT_LIMIT, TOTAL_LIMIT, checkFragments, filterModules, jsonFragmentBytes } from '../tools/smoke-features.mjs';
import { filterClientModules } from '../tools/smoke-client-features.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runTool(name) {
  return spawnSync(process.execPath, [path.join(ROOT, 'tools', name)], {
    cwd: ROOT,
    encoding: 'utf8',
    timeout: 120000,
  });
}

test('filterModules skips declared-off modules and reports their ids', () => {
  const on = { id: 'active' };
  const off = { id: 'disabled', on: false };
  const res = filterModules([on, off]);
  assert.deepEqual(res.enabled, [on]);
  assert.deepEqual(res.declaredOff, ['disabled']);
  assert.deepEqual(res.duplicates, []);
  assert.deepEqual(res.invalid, []);
});

test('filterModules reports duplicate ids at every position and keeps first enabled', () => {
  const first = { id: 'dup', tag: 'first' };
  const second = { id: 'dup', tag: 'second' };
  const off = { id: 'dup', on: false };
  const res = filterModules([first, second, off]);
  assert.equal(res.enabled.length, 1);
  assert.equal(res.enabled[0], first);
  assert.deepEqual(res.declaredOff, ['dup']);
  assert.deepEqual(res.duplicates, [{ id: 'dup', positions: [0, 1, 2] }]);

  const enabledOnly = filterModules([first, second]);
  assert.deepEqual(enabledOnly.duplicates, [{ id: 'dup', positions: [0, 1] }]);
  assert.match(JSON.stringify(enabledOnly.duplicates), /0[\s\S]*1/);
});

test('filterModules collects all invalid raw entries before giving up', () => {
  const res = filterModules([null, 42, [], { id: 5 }, { id: '' }, { id: '__proto__' }, { id: 'constructor' }, { id: 'prototype' }, { id: 'ok' }]);
  assert.equal(res.enabled.length, 1);
  assert.equal(res.enabled[0].id, 'ok');
  assert.equal(res.invalid.length, 8);
  assert.ok(res.invalid.every(reason => typeof reason === 'string'));
  assert.ok(res.invalid.some(reason => reason.includes('__proto__')));
  assert.ok(res.invalid.some(reason => reason.includes('constructor')));
  assert.ok(res.invalid.some(reason => reason.includes('prototype')));
});

test('filterModules fails non-array and zero-module indexes', () => {
  for (const bad of [null, undefined, {}, 'x', 1, []]) {
    const res = filterModules(bad);
    assert.equal(res.enabled.length, 0);
    assert.equal(res.declaredOff.length, 0);
    assert.ok(res.invalid.length > 0, `expected invalid result for ${String(bad)}`);
  }
  assert.match(filterModules(null).invalid[0], /not an array/);
  assert.match(filterModules([]).invalid[0], /empty/);
});

test('fragment budgets enforce UTF-8 per-fragment cap and total cap', () => {
  assert.equal(FRAGMENT_LIMIT, 2048);
  assert.equal(TOTAL_LIMIT, 16384);
  const max = 'x'.repeat(FRAGMENT_LIMIT - 2);
  assert.equal(jsonFragmentBytes(max), FRAGMENT_LIMIT);
  assert.equal(jsonFragmentBytes('é'), 4);

  const eight = {};
  for (let i = 0; i < 8; i++) eight['m' + i] = max;
  const ok = checkFragments(eight, 'snap.f', TOTAL_LIMIT);
  assert.deepEqual(ok.failures, []);
  assert.equal(ok.total, TOTAL_LIMIT);
  assert.equal(ok.max, FRAGMENT_LIMIT);

  const nine = { ...eight, m8: max };
  const over = checkFragments(nine, 'snap.f', TOTAL_LIMIT);
  assert.ok(over.total > TOTAL_LIMIT);
  assert.ok(over.failures.some(failure => failure.includes('total')));

  const single = checkFragments({ big: 'x'.repeat(FRAGMENT_LIMIT - 1) }, 'snap.f', TOTAL_LIMIT);
  assert.equal(single.failures.length, 1);
  assert.match(single.failures[0], /2049 bytes/);

  const loop = {};
  loop.self = loop;
  const bad = checkFragments({ big: 1n, undef: undefined, loop }, 'snap.f', TOTAL_LIMIT);
  assert.equal(bad.failures.length, 3);
  assert.ok(bad.failures.every(failure => failure.includes('not JSON-serializable')));
});

test('filterClientModules skips off modules and reports duplicates', () => {
  const first = { id: 'panel', tag: 'first' };
  const second = { id: 'panel', tag: 'second' };
  const res = filterClientModules([first, second, { id: 'old', on: false }]);
  assert.deepEqual(res.enabled, [first]);
  assert.deepEqual(res.declaredOff, ['old']);
  assert.deepEqual(res.duplicates, [{ id: 'panel', positions: [0, 1] }]);
  assert.deepEqual(res.invalid, []);
  assert.ok(filterClientModules([]).invalid.length > 0);
  assert.ok(filterClientModules(null).invalid.length > 0);
});

test('smoke-features CLI passes on the repo with machine-readable fields', () => {
  const res = runTool('smoke-features.mjs');
  assert.equal(res.error, undefined);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const lines = res.stdout.trim().split(/\r?\n/);
  assert.match(lines[0], /^features smoke: \d+ modules ok$/);
  assert.match(res.stdout, /^declared-off: \d+ \[[^\]]*\]$/m);
  assert.match(res.stdout, /^runtime-off: 0 \[\]$/m);
  assert.match(res.stdout, /^duplicates: 0 \[\]$/m);
  assert.match(res.stdout, /^max fragment: \d+ bytes$/m);
  assert.match(res.stdout, /^total fragments: \d+ bytes$/m);
  assert.ok(Number(lines[0].match(/\d+/)[0]) > 0);
  assert.ok(Number(res.stdout.match(/^max fragment: (\d+) bytes$/m)[1]) <= FRAGMENT_LIMIT);
  assert.ok(Number(res.stdout.match(/^total fragments: (\d+) bytes$/m)[1]) <= TOTAL_LIMIT);
});

test('smoke-client-features CLI passes on the repo with machine-readable fields', () => {
  const res = runTool('smoke-client-features.mjs');
  assert.equal(res.error, undefined);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const lines = res.stdout.trim().split(/\r?\n/);
  assert.match(lines[0], /^client features smoke: \d+ modules ok$/);
  assert.match(res.stdout, /^declared-off: \d+ \[[^\]]*\]$/m);
  assert.match(res.stdout, /^duplicates: 0 \[\]$/m);
  assert.match(res.stdout, /^fails: 0 \[\]$/m);
  assert.ok(Number(lines[0].match(/\d+/)[0]) > 0);
});
