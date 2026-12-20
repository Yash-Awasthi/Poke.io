import test from 'node:test';
import assert from 'node:assert/strict';
import * as mod from '../shared/features/auto-swap.js';
import feature, { SWAP, MSG, init, input, playerTick, snapshot } from '../shared/features/auto-swap.js';

const RANGES = {
  parent: [
    [1, 4],
    [346, 347],
  ],
  shared: [[5, 131]],
  pick: [
    [132, 179],
    [180, 180],
    [188, 192],
    [240, 247],
    [248, 273],
  ],
  panel: [
    [181, 187],
    [193, 239],
  ],
  snapshot: [[274, 345]],
};

function makeWorld() {
  const players = new Map();
  const p = {
    id: 1,
    hp: 20,
    mh: 100,
    bot: false,
    wild: false,
    npc: false,
    party: [
      { hp: 20, mh: 100 },
      { hp: 90, mh: 100 },
    ],
    sp: 0,
    swapCd: 0,
  };
  players.set(p.id, p);
  const fx = [];
  const world = {
    players,
    fx,
    swapTo(pl, idx) {
      pl.sp = idx;
      return true;
    },
  };
  return { world, p, fx };
}

test('range partition 1-347 with synthetic gaps in pick', () => {
  const seen = new Set();
  for (const ranges of Object.values(RANGES)) {
    for (const [a, b] of ranges) {
      for (let i = a; i <= b; i++) {
        assert.ok(!seen.has(i), `overlap ${i}`);
        seen.add(i);
      }
    }
  }
  assert.equal(seen.size, 347);
  for (let i = 1; i <= 347; i++) assert.ok(seen.has(i), `gap ${i}`);
  assert.deepEqual(
    RANGES.pick.filter(([a]) => a === 180 || a === 240),
    [
      [180, 180],
      [240, 247],
    ],
  );
});

test('parent export surface and default shell', () => {
  assert.deepEqual(
    Object.keys(mod)
      .filter(k => k !== 'default')
      .sort(),
    ['MSG', 'SWAP', 'bestCounter', 'init', 'input', 'playerTick', 'snapshot'],
  );
  assert.equal(feature.id, 'auto-swap');
  assert.equal(feature.on, true);
  for (const hook of ['init', 'input', 'playerTick', 'snapshot']) {
    assert.equal(typeof feature[hook], 'function');
    assert.equal(feature[hook], mod[hook]);
  }
});

test('op guard and snapshot undefined branch', () => {
  const { world, p, fx } = makeWorld();
  init(world);
  assert.equal(snapshot(world), undefined);
  assert.equal(snapshot(null), undefined);
  assert.equal(snapshot({}), undefined);
  input(world, p, { op: 'bogus' });
  input(world, p, null);
  assert.equal(fx.length, 0);
  assert.equal(snapshot(world), undefined);
});

test('toggle/inspect, low-HP auto-swap, snapshot order and row cap', () => {
  const { world, p, fx } = makeWorld();
  init(world);
  input(world, p, { op: 'on' });
  assert.equal(fx.at(-1).s, MSG.on());
  input(world, p, { op: 'inspect' });
  assert.equal(fx.at(-1).s, 'Auto-swap: ON - 0 swap(s) this session.');
  playerTick(world, p, 0.1);
  assert.equal(p.sp, 1);
  assert.equal(fx.at(-1).s, 'Auto-swap: Partner steps in!');
  const snap = snapshot(world);
  assert.deepEqual(Object.keys(snap), ['r', 'b']);
  assert.deepEqual(snap, { r: [[1, 1, 1, 20]], b: 0 });
  input(world, p, { op: 'toggle' });
  assert.equal(fx.at(-1).s, MSG.off());
  assert.deepEqual(snapshot(world), { r: [[1, 0, 1, 20]], b: 0 });
  assert.equal(SWAP.rowCap, 16);
  const players = new Map();
  const capWorld = { players, fx: [] };
  init(capWorld);
  for (let i = 1; i <= 18; i++) {
    const h = { id: i, hp: 50, mh: 100, bot: false, wild: false, npc: false, party: [] };
    players.set(i, h);
    input(capWorld, h, { op: 'on' });
  }
  const capped = snapshot(capWorld);
  assert.deepEqual(Object.keys(capped), ['r', 'b']);
  assert.equal(capped.r.length, SWAP.rowCap);
  assert.deepEqual(capped.r[0], [1, 1, 0, 50]);
  assert.deepEqual(capped.r[15], [16, 1, 0, 50]);
});
