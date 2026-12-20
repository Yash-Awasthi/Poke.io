import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import feature, * as featureNs from '../shared/features/arena-league.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PARENT = path.join(ROOT, 'shared/features/arena-league.js');
const PARTS_DIR = path.join(ROOT, 'shared/features/parts/arena-league');
const PARTS = ['shared.js', 'bracket.js', 'lobby.js', 'snapshot.js'];

function readSources() {
  const out = new Map([['arena-league.js', fs.readFileSync(PARENT, 'utf8')]]);
  for (const name of PARTS) out.set(name, fs.readFileSync(path.join(PARTS_DIR, name), 'utf8'));
  return out;
}

function rangesIn(name, text) {
  const line = text.split(/\r?\n/).find(l => l.includes('@source arena-league.js'));
  const m = line && line.match(/@source\s+arena-league\.js\s+(.+)$/);
  assert.ok(m, `${name} needs @source marker`);
  return m[1]
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(s => {
      const [a, b] = s.split('-').map(Number);
      return [a, Number.isFinite(b) ? b : a];
    });
}

function makeWorld(seed = 77) {
  const calls = { orb: [], gain: [], bond: [] };
  const world = {
    seed,
    mode: 'test',
    over: false,
    players: new Map(),
    fx: [],
    spawnOrb(item, x, y) {
      calls.orb.push([item, x, y]);
    },
    gain(p, n) {
      calls.gain.push([p.id, n]);
    },
    gainBond(p, n) {
      calls.bond.push([p.id, n]);
    },
    lvlChunk() {
      return 100;
    },
  };
  return { world, calls };
}

function addPlayer(world, id, x, extra = {}) {
  const p = { id, name: 'P' + id, x, y: 100, dead: false, wild: false, npc: false, bot: false, lvl: 5 + id, party: [], bd: id, hp: 100, mh: 100, kills: id, item: null, ...extra };
  world.players.set(id, p);
  return p;
}

const send = (world, p, msg) => feature.input(world, p, { f: 'arena-league', ...msg });

function runBracket(seed) {
  const { world, calls } = makeWorld(seed);
  const host = addPlayer(world, 1, 100, { lvl: 12, item: 'fee' });
  addPlayer(world, 2, 120, { lvl: 5, item: 'b' });
  addPlayer(world, 3, 140, { lvl: 7, item: 'c' });
  addPlayer(world, 4, 160, { lvl: 9, item: 'd' });
  feature.init(world);
  send(world, host, { op: 'open', size: 4, fee: 1 });
  for (let id = 2; id <= 4; id++) send(world, world.players.get(id), { op: 'join' });
  return { world, calls, snap: feature.snapshot(world) };
}

test('parent keeps default-only API and hooks', () => {
  assert.deepEqual(Object.keys(featureNs), ['default']);
  assert.equal(feature.id, 'arena-league');
  assert.equal(feature.on, true);
  assert.deepEqual(Object.keys(feature), ['id', 'on', 'init', 'tick', 'input', 'snapshot']);
  for (const k of ['init', 'tick', 'input', 'snapshot']) assert.equal(typeof feature[k], 'function');
});

test('source partition covers original lines 1-449 exactly once', () => {
  const owner = new Array(450).fill(null);
  for (const [name, text] of readSources()) {
    for (const [a, b] of rangesIn(name, text)) {
      assert.ok(a >= 1 && b <= 449 && a <= b, `${name} bad range ${a}-${b}`);
      for (let i = a; i <= b; i++) {
        assert.equal(owner[i], null, `line ${i} duplicated in ${name} and ${owner[i]}`);
        owner[i] = name;
      }
    }
  }
  const missing = [];
  for (let i = 1; i <= 449; i++) if (!owner[i]) missing.push(i);
  // Only the blank separator lines between slices stay unowned.
  assert.deepEqual(missing, [172, 386, 419, 448]);
  assert.equal(owner.filter(Boolean).length, 445);
});

test('shared owns WeakMap and helpers; parts never import parent', () => {
  const sources = readSources();
  const shared = sources.get('shared.js');
  assert.equal((shared.match(/new WeakMap\(\)/g) || []).length, 1);
  assert.match(shared, /export const S = new WeakMap\(\)/);
  for (const helper of ['function boardRow', 'function pushTxt', 'function pushFx', 'function pushFeed', 'function notify', 'function refundPool']) {
    const owners = [...sources].filter(([, text]) => text.includes(helper)).map(([name]) => name);
    assert.deepEqual(owners, ['shared.js'], helper + ' must have one owner');
  }
  for (const [name, text] of sources) {
    if (name === 'shared.js') continue;
    assert.equal((text.match(/new WeakMap\(\)/g) || []).length, 0, `${name} duplicates state`);
    if (name === 'arena-league.js') continue;
    assert.match(text, /from '\.\/shared\.js'/);
    assert.ok(!/from\s+['"][^'"]*arena-league\.js['"]/.test(text), `${name} imports parent`);
  }
  assert.match(sources.get('bracket.js'), /export function resolve\(/);
  assert.match(sources.get('lobby.js'), /export function openArena\(/);
  assert.match(sources.get('snapshot.js'), /export function snapshot\(/);
});

test('open, join, leave, fee refunds and snapshot shape', () => {
  const { world, calls } = makeWorld(11);
  const host = addPlayer(world, 1, 100, { item: 'gem' });
  const p2 = addPlayer(world, 2, 150, { item: 'orb' });
  addPlayer(world, 3, 200);
  feature.init(world);
  assert.equal(feature.snapshot(null), undefined);
  assert.equal(feature.snapshot({}), undefined);
  const e = () => feature.snapshot(world).e;
  let snap = feature.snapshot(world);
  assert.deepEqual(Object.keys(snap), ['e', 'b', 'r', 'h']);
  assert.deepEqual([snap.e, snap.b, snap.r, snap.h], [null, [], null, []]);

  send(world, host, { op: 'open', size: 4, fee: 1 });
  assert.equal(host.item, null);
  assert.deepEqual(e(), [1, 4, 1, 1, 30, [1], 1]);
  send(world, p2, { op: 'join' });
  assert.equal(p2.item, null);
  assert.deepEqual(e(), [1, 4, 1, 1, 30, [1, 2], 2]);
  send(world, p2, { op: 'leave' });
  assert.deepEqual(calls.orb.pop(), ['orb', 174, 100]);
  assert.deepEqual(e(), [1, 4, 1, 1, 30, [1], 1]);
  send(world, host, { op: 'leave' });
  assert.deepEqual(calls.orb.pop(), ['gem', 100, 100]);
  assert.ok(world.hostCd > 0);
  snap = feature.snapshot(world);
  assert.equal(snap.e, null);
});

test('seeded bracket pays champion, sorts board and records history', () => {
  const { world, calls, snap } = runBracket(77);
  assert.deepEqual(snap, runBracket(77).snap);
  assert.equal(snap.e, null);
  assert.equal(snap.h.length, 1);
  assert.deepEqual(snap.h, [snap.r]);
  assert.equal(snap.b.length, 4);
  const [seq, size, champId, runnerId] = snap.r;
  assert.deepEqual([seq, size], [1, 4]);
  assert.notEqual(champId, runnerId);
  const sorted = [...snap.b].sort((a, b) => b[3] - a[3] || b[2] - a[2] || a[0] - b[0]);
  assert.deepEqual(snap.b, sorted);
  const row = id => snap.b.find(r => r[0] === id);
  assert.deepEqual(row(champId), [champId, 1, 1, 3]);
  assert.deepEqual(row(runnerId), [runnerId, 1, 0, 1]);
  for (const id of [1, 2, 3, 4]) {
    if (id !== champId && id !== runnerId) assert.deepEqual(row(id), [id, 1, 0, 0]);
  }
  assert.deepEqual(calls.gain, [[champId, 800]]);
  assert.ok(calls.bond.some(x => x[0] === champId && x[1] === 4));
  assert.ok(calls.bond.some(x => x[0] === runnerId && x[1] === 2));
  assert.equal(calls.orb.length, 4);
  assert.ok(world.hostCd > 0);
});

test('history keeps only the last four tournaments', () => {
  const { world } = makeWorld(99);
  const host = addPlayer(world, 1, 100);
  const players = [host, addPlayer(world, 2, 110), addPlayer(world, 3, 120), addPlayer(world, 4, 130)];
  feature.init(world);
  for (let n = 0; n < 5; n++) {
    world.hostCd = 0;
    send(world, host, { op: 'open', size: 4, fee: 0 });
    for (const p of players.slice(1)) send(world, p, { op: 'join' });
    assert.equal(feature.snapshot(world).r[0], n + 1);
  }
  const snap = feature.snapshot(world);
  assert.deepEqual(
    snap.h.map(row => row[0]),
    [2, 3, 4, 5],
  );
  assert.deepEqual(snap.r, snap.h[snap.h.length - 1]);
  assert.ok(snap.b.every(row => row[1] === 5));
});
