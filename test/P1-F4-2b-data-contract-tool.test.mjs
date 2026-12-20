import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDataFile, manifestLine, runDataContract } from '../tools/data-contract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(ROOT, 'tools');
const FIXTURE = path.join(ROOT, 'test', 'fixtures', 'game.fixture.json');
const run = (script, args = [], env = {}) =>
  spawnSync(process.execPath, [path.join(TOOLS, script), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
const withTemp = (name, text, fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeio-contract-'));
  const file = path.join(dir, name);
  if (text !== null) fs.writeFileSync(file, text);
  try {
    fn({ dir, file });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};
const badData = {
  pokemon: {
    bad: {
      id: 'x',
      sp: '',
      t: ['missing-type'],
      s: [1],
      m: [[101, 'nope']],
      img: -1,
      shiny: 1,
      bk: 1,
      bks: 1,
      h: 0,
      w: 1,
      ab: [['nope', -1]],
    },
  },
  moves: {},
  types: {},
  growth: {},
  abilities: {},
};
const problemKey = p => [p.path, p.code, p.rule, p.id, p.message].join('\0');

test('clean fixture passes data contract with deterministic manifest line', () => {
  const loaded = loadDataFile(FIXTURE);
  assert.equal(loaded.ok, true, loaded.error);
  assert.equal(loaded.error, null);
  const report = runDataContract(loaded.data);
  assert.equal(report.ok, true);
  assert.deepEqual(report.problems, []);
  assert.match(report.manifest.v, /^[0-9a-f]{12}$/);
  assert.equal(report.line, `data-contract: ok ${report.manifest.v}`);
  const again = runDataContract(loaded.data);
  assert.deepEqual(again.manifest, report.manifest);
  assert.equal(manifestLine(again.manifest), manifestLine(report.manifest));
  assert.match(manifestLine(report.manifest), new RegExp(`^data-contract: ${report.manifest.v} pokemon=\\d+ species=\\d+ moves=\\d+ types=\\d+ growth=\\d+ abilities=\\d+$`));
});

test('malformed data reports sorted coded problems and summary line', () => {
  const report = runDataContract(badData);
  assert.equal(report.ok, false);
  assert.ok(report.problems.length > 0);
  assert.equal(report.line, `data-contract: ${report.problems.length} problem(s)`);
  const keys = report.problems.map(problemKey);
  assert.deepEqual(keys, [...keys].sort());
  const codes = new Set(report.problems.map(p => p.code));
  assert.ok(codes.has('DATA_BAD_TYPE'));
  assert.ok(codes.has('DATA_BAD_RANGE'));
  assert.ok(codes.has('DATA_BAD_REF'));
  for (const p of report.problems) {
    assert.match(p.code, /^DATA_[A-Z_]+$/);
    assert.equal(typeof p.path, 'string');
    assert.equal(typeof p.rule, 'string');
  }
});

test('loadDataFile reports missing and invalid JSON without throwing', () => {
  const missing = loadDataFile(path.join(ROOT, 'test', 'fixtures', '__missing__.json'));
  assert.equal(missing.ok, false);
  assert.equal(missing.data, null);
  assert.match(missing.error, /cannot read/i);
  withTemp('broken.json', '{not json', ({ file }) => {
    const invalid = loadDataFile(file);
    assert.equal(invalid.ok, false);
    assert.equal(invalid.data, null);
    assert.match(invalid.error, /invalid JSON/i);
    assert.equal(invalid.error.trim().split(/\r?\n/).length, 1);
  });
});

test('CLI prints manifest version and JSON report for a clean fixture', () => {
  const plain = run('data-contract.mjs', ['--data', FIXTURE]);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, /^data-contract: ok [0-9a-f]{12}\r?\n$/);
  const json = run('data-contract.mjs', ['--data', FIXTURE, '--json']);
  assert.equal(json.status, 0, json.stderr);
  const parsed = JSON.parse(json.stdout);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.problems, []);
  assert.match(parsed.manifest.v, /^[0-9a-f]{12}$/);
  assert.equal(plain.stdout.trim(), `data-contract: ok ${parsed.manifest.v}`);
  const manifest = run('data-contract.mjs', ['--data', FIXTURE, '--manifest']);
  assert.equal(manifest.status, 0, manifest.stderr);
  assert.match(manifest.stdout, new RegExp(`^data-contract: ${parsed.manifest.v} pokemon=\\d+ species=\\d+`));
});

test('CLI exits 1 with coded paths for malformed and unreadable data', () => {
  withTemp('bad.json', JSON.stringify(badData), ({ dir, file }) => {
    const plain = run('data-contract.mjs', ['--data', file]);
    assert.equal(plain.status, 1);
    assert.match(plain.stdout, /^DATA_[A-Z_]+: \S+: .+ \[[a-z.-]+\]\r?\n/m);
    assert.match(plain.stdout, /data-contract: \d+ problem\(s\)\r?\n$/);
    const json = run('data-contract.mjs', ['--data', file, '--json']);
    assert.equal(json.status, 1);
    const parsed = JSON.parse(json.stdout);
    assert.equal(parsed.ok, false);
    assert.ok(parsed.problems.length > 0);
    const keys = parsed.problems.map(problemKey);
    assert.deepEqual(keys, [...keys].sort());
    const missing = run('data-contract.mjs', ['--data', path.join(dir, 'missing.json')]);
    assert.equal(missing.status, 1);
    assert.equal(missing.stdout, '');
    assert.match(missing.stderr, /^data-contract: .+\r?\n$/);
    assert.equal(missing.stderr.trim().split(/\r?\n/).length, 1);
  });
  withTemp('broken.json', '{oops', ({ file }) => {
    const invalid = run('data-contract.mjs', ['--data', file]);
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /invalid JSON/i);
  });
});

test('check.mjs default output stays identical to sequential syntax gate', () => {
  const parallel = run('check.mjs');
  const sequential = run('check.mjs', ['--sequential']);
  assert.equal(parallel.status, 0, parallel.stderr);
  assert.equal(sequential.status, 0, sequential.stderr);
  assert.equal(parallel.stdout, sequential.stdout);
  assert.equal(parallel.stderr, sequential.stderr);
  assert.match(parallel.stdout, /^syntax: \d+ files parse\r?\n$/);
});

test('check.mjs runs data contract only when requested', () => {
  const fixture = run('check.mjs', ['--data', '--data-file', FIXTURE]);
  assert.equal(fixture.status, 0, fixture.stderr);
  assert.match(fixture.stdout, /^syntax: \d+ files parse\r?\ndata-contract: ok [0-9a-f]{12}\r?\n$/);
  const viaEnv = run('check.mjs', ['--data-file=' + FIXTURE], { CHECK_DATA: '1' });
  assert.equal(viaEnv.status, 0, viaEnv.stderr);
  assert.match(viaEnv.stdout, /^syntax: \d+ files parse\r?\ndata-contract: ok [0-9a-f]{12}\r?\n$/);
  withTemp('bad.json', JSON.stringify(badData), ({ dir, file }) => {
    const bad = run('check.mjs', ['--data', '--data-file', file]);
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /^syntax: \d+ files parse\r?\nDATA_/);
    assert.match(bad.stdout, /data-contract: \d+ problem\(s\)\r?\n$/);
    const missing = run('check.mjs', ['--data', '--data-file', path.join(dir, 'missing.json')]);
    assert.equal(missing.status, 1);
    assert.match(missing.stdout, /^syntax: \d+ files parse\r?\n$/);
    assert.match(missing.stderr, /^data-contract: .+\r?\n$/);
  });
});
