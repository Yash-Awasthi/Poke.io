import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as ns from '../shared/features/run-nodes.js';
import hooks from '../shared/features/parts/run-nodes/hooks.js';
import { ROOMS } from '../shared/features/parts/run-nodes/path.js';

const feature = ns.default;
const part = n => readFileSync(new URL(`../shared/features/parts/run-nodes/${n}.js`, import.meta.url), 'utf8');
const decls = s => [...s.matchAll(/^(?:export\s+)?(?:function|const|let)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);
const world = (seed, mode = 'pve') => ({ seed, mode, fx: [], players: new Map(), gain() {}, gainBond() {}, spawnOrb() {}, lvlChunk: () => 1 });
const add = (w, p) => (w.players.set(p.id, p), p);
const last = w => w.fx[w.fx.length - 1].s;

test('parts partition module, imports acyclic, parent thin default', () => {
  const groups = {
    path: ['RUN', 'ROOMS', 'roomName', 'inspectText', 'MSG', 'isObj', 'hash32', 'clampInt', 'offerFor', 'chunkFor'],
    state: ['S', 'blankState', 'stateOf', 'stateIf', 'ready', 'say', 'feed', 'payExp', 'payBond', 'resetActive', 'startNode', 'completeRun', 'clearNode'],
    hooks: ['init', 'input', 'onEvent', 'playerTick', 'snapshot'],
  };
  const src = Object.fromEntries(Object.keys(groups).map(g => [g, part(g)]));
  const seen = new Set();
  for (const [g, names] of Object.entries(groups)) {
    assert.deepEqual(decls(src[g]).sort(), [...names].sort());
    for (const n of names) (assert.ok(!seen.has(n), n), seen.add(n));
  }
  assert.doesNotMatch(src.path, /\bfrom\s+['"]/);
  assert.match(src.state, /from\s+'\.\/path\.js'/);
  assert.match(src.hooks, /from\s+'\.\/path\.js'/);
  assert.match(src.hooks, /from\s+'\.\/state\.js'/);
  assert.doesNotMatch(src.path + src.state + src.hooks, /run-nodes\.js/);
  assert.deepEqual(Object.keys(ns), ['default']);
  assert.equal(feature.id, 'run-nodes');
  assert.equal(feature.on, true);
  for (const k of ['init', 'input', 'onEvent', 'playerTick', 'snapshot']) assert.equal(feature[k], hooks[k]);
});

test('start/choose guards, choose index and snapshot rows', () => {
  const w = world(7);
  const p = add(w, { id: 1, name: 'Ash', x: 10, y: 20 });
  feature.init(w);
  feature.input(w, p, { op: 'start' });
  let snap = feature.snapshot(w);
  assert.deepEqual(Object.keys(snap), ['r']);
  const r0 = snap.r[0];
  assert.equal(r0.length, 10);
  assert.deepEqual([r0[0], r0[1], r0[2], r0[3], r0[6], r0[7], r0[8], r0[9]], [1, 3, 0, -1, 0, 0, 0, 0]);
  const [a, b] = r0.slice(4, 6);
  assert.ok([0, 1, 2, 3].includes(a) && [0, 1, 2, 3].includes(b) && a !== b);
  assert.equal(last(w), `Choose a room: [0] ${ROOMS[a].n} or [1] ${ROOMS[b].n}`);
  const w2 = world(7);
  feature.init(w2);
  feature.input(w2, add(w2, { id: 1 }), { op: 'start' });
  assert.deepEqual(feature.snapshot(w2), snap);
  for (const bad of [{ op: 'choose', i: 2 }, { op: 'choose', i: -1 }, { op: 'choose', i: '0' }, { op: 'choose', i: 0.5 }, { op: 'choose' }]) {
    feature.input(w, p, bad);
    assert.equal(last(w), 'Pick room 0 or 1.');
    assert.deepEqual(feature.snapshot(w), snap);
  }
  feature.input(w, p, { op: 'start' });
  assert.equal(last(w), 'A run is already active; finish or abandon it first.');
  for (const x of [{ op: 9 }, null, { op: 'nope' }]) feature.input(w, p, x);
  assert.equal(last(w), 'A run is already active; finish or abandon it first.');
  feature.input(w, p, { op: 'choose', i: 1 });
  assert.deepEqual(feature.snapshot(w).r[0], [1, 1, 0, b, -1, -1, 0, ROOMS[b].need, 0, 0]);
  feature.input(w, p, { op: 'inspect' });
  assert.equal(last(w), `Depth 1/5: ${ROOMS[b].n} 0/${ROOMS[b].need} (${ROOMS[b].desc})`);
  const ev = b === 0 ? { k: 'ko', by: 1, w: 1 } : b === 1 ? { k: 'pick', id: 1 } : b === 2 ? { k: 'disc', id: 1 } : { k: 'catch', id: 1 };
  feature.onEvent(w, ev);
  const after = feature.snapshot(w).r[0];
  if (ROOMS[b].need === 1) assert.ok(after[2] === 1 || after[1] === 3);
  else assert.equal(after[6], 1);
});

test('abandon, busy guard and undefined snapshot branches', () => {
  for (const x of [null, 42, {}, { players: new Map() }]) assert.equal(feature.snapshot(x), undefined);
  const w = world(3);
  const p = add(w, { id: 2, name: 'Misty' });
  feature.init(w);
  feature.input(w, p, { op: 'inspect' });
  assert.equal(last(w), 'Idle. Wins 0, fails 0.');
  feature.input(w, p, { op: 'abandon' });
  assert.equal(last(w), 'No active run.');
  feature.input(w, p, { op: 'start' });
  feature.input(w, p, { op: 'abandon' });
  assert.equal(last(w), 'Misty abandoned the run.');
  assert.equal(feature.snapshot(w), undefined);
  const br = world(3, 'br');
  const bp = add(br, { id: 2 });
  feature.init(br);
  feature.input(br, bp, { op: 'start' });
  assert.equal(last(br), 'Run unavailable right now.');
  assert.equal(feature.snapshot(br), undefined);
});

test('snapshot caps at RUN.rowCap 16, sorts by id and prunes missing players', () => {
  const w = world(11);
  feature.init(w);
  for (let id = 1; id <= 20; id++) feature.input(w, add(w, { id }), { op: 'start' });
  let snap = feature.snapshot(w);
  assert.equal(snap.r.length, 16);
  assert.deepEqual(
    snap.r.map(r => r[0]),
    Array.from({ length: 16 }, (_, i) => i + 1),
  );
  for (const r of snap.r) (assert.equal(r.length, 10), assert.equal(r[1], 3), assert.equal(r[3], -1));
  w.players.delete(5);
  snap = feature.snapshot(w);
  assert.equal(snap.r.length, 16);
  assert.deepEqual(
    snap.r.map(r => r[0]),
    [1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
  );
});
