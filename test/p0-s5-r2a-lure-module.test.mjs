import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import lure from '../shared/features/lure-module.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PARENT = 'shared/features/lure-module.js';
const SHARED = 'shared/features/parts/lure-module/shared.js';
const POOL = 'shared/features/parts/lure-module/pool.js';
const RUNTIME = 'shared/features/parts/lure-module/runtime.js';

function src(rel) {
  return readFileSync(path.join(ROOT, rel), 'utf8');
}

function lines(rel) {
  return src(rel).split(/\r?\n/);
}

test('old 1-379 line partition has no gaps or overlaps', () => {
  const ranges = [
    [1, 4, PARENT],
    [5, 7, RUNTIME],
    [8, 103, SHARED],
    [104, 126, POOL],
    [127, 379, RUNTIME],
  ];
  const covered = [];
  for (const [from, to, rel] of ranges) {
    assert.ok(lines(rel).length > 0, rel + ' exists');
    for (let n = from; n <= to; n++) covered.push(n);
  }
  assert.equal(covered.length, 379);
  assert.deepEqual(
    covered,
    Array.from({ length: 379 }, (_, i) => i + 1),
  );

  const anchors = [
    [PARENT, ["id: 'lure-module'", 'export default {']],
    [RUNTIME, ["from '../../../worldevents.js'", 'function spawnLureWild', 'export function snapshot']],
    [SHARED, ['const KINDS', 'function kindIndex']],
    [POOL, ['function poolFor']],
  ];
  for (const [rel, needles] of anchors) {
    const text = src(rel);
    for (const needle of needles) assert.ok(text.includes(needle), rel + ' has ' + needle);
  }
});

test('DAG: parent imports runtime only, parts never import parent', () => {
  const parent = src(PARENT);
  assert.equal((parent.match(/^import .*$/gm) || []).length, 1);
  assert.ok(parent.includes("from './parts/lure-module/runtime.js'"));
  assert.ok(!src(SHARED).includes('import '));
  assert.ok(src(POOL).includes('./shared.js'));
  assert.ok(src(RUNTIME).includes("from './shared.js'"));
  assert.ok(src(RUNTIME).includes("from './pool.js'"));
  for (const rel of [SHARED, POOL, RUNTIME]) {
    assert.ok(!src(rel).includes('lure-module.js'), rel + ' does not import parent');
  }
});

test('parent has 0 named exports and default id/on/hooks list', () => {
  const parent = src(PARENT);
  assert.equal([...parent.matchAll(/^export\s+(?!default\b)/gm)].length, 0);
  assert.equal(lure.id, 'lure-module');
  assert.equal(lure.on, true);
  assert.deepEqual(Object.keys(lure), ['id', 'on', 'init', 'tick', 'playerTick', 'input', 'snapshot']);
  for (const name of ['init', 'tick', 'playerTick', 'input', 'snapshot']) {
    assert.equal(typeof lure[name], 'function', name);
  }
});

test('input guard rejects wrong msg.f and unsupported ops', () => {
  const world = { fx: [], players: new Map() };
  const p = { id: 'p1', x: 100, y: 100 };
  world.players.set(p.id, p);
  lure.init(world);
  assert.doesNotThrow(() => lure.input(world, p, null));
  assert.doesNotThrow(() => lure.input(world, p, { f: 'other', op: 'light', kind: 'normal' }));
  assert.doesNotThrow(() => lure.input(world, p, { f: 'lure-module', op: 'bogus', kind: 'normal' }));
  assert.deepEqual(world.fx, []);
  assert.equal(lure.snapshot(world, p), undefined);
});

test('light and inspect keep text order and snapshot row shape', () => {
  const world = { fx: [], players: new Map() };
  const p = { id: 'p1', x: 100, y: 100 };
  world.players.set(p.id, p);
  lure.init(world);
  lure.input(world, p, { f: 'lure-module', op: 'light', kind: 'frost' });
  lure.input(world, p, { f: 'lure-module', op: 'inspect' });
  assert.equal(world.fx[0].s, 'Lit Frost Lure! Wilds will approach for 90s.');
  assert.equal(world.fx[1].s, 'Lures: 0/3 charges (next in 600 px), Frost Lure burning 90s left, 0 drawn.');
  const snap = lure.snapshot(world, p);
  assert.deepEqual(Object.keys(snap), ['a']);
  assert.deepEqual(snap.a, [['p1', 3, 90, 0, 0]]);
});

test('snapshot caps rows at SNAP_CAP 16', () => {
  const world = { fx: [], players: new Map() };
  const players = [];
  for (let i = 0; i < 17; i++) {
    const p = { id: 'p' + i, x: 100 + i, y: 100, lvl: 5 };
    players.push(p);
    world.players.set(p.id, p);
  }
  lure.init(world);
  for (const p of players) {
    lure.input(world, p, { f: 'lure-module', op: 'light', kind: 'normal' });
  }
  assert.equal(world.fx.length, 17);
  const snap = lure.snapshot(world, players[0]);
  assert.deepEqual(Object.keys(snap), ['a']);
  assert.equal(snap.a.length, 16);
  assert.deepEqual(snap.a[0], ['p0', 0, 90, 0, 0]);
  assert.deepEqual(snap.a[15], ['p15', 0, 90, 0, 0]);
  assert.equal(
    snap.a.every(row => Array.isArray(row) && row.length === 5),
    true,
  );
});

test('snapshot undefined without world/rows/players or wanted rows', () => {
  assert.equal(lure.snapshot(null, null), undefined);
  assert.equal(lure.snapshot({ players: new Map() }, { id: 'x' }), undefined);

  const noPlayers = {};
  lure.init(noPlayers);
  assert.equal(lure.snapshot(noPlayers, { id: 'p1' }), undefined);

  const world = { fx: [], players: new Map() };
  const p = { id: 'p1', x: 100, y: 100 };
  world.players.set(p.id, p);
  lure.init(world);
  assert.equal(lure.snapshot(world, p), undefined);
  lure.input(world, p, { f: 'lure-module', op: 'light', kind: 'mossy' });
  world.players.delete(p.id);
  assert.equal(lure.snapshot(world, p), undefined);
  lure.tick(world, 16);
  assert.equal(lure.snapshot(world, p), undefined);
});
