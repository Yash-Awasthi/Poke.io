import test from 'node:test';
import assert from 'node:assert/strict';
import feature, { SINK_NAMES, SINK_LIMIT, NOOP_SINK, createCollector, sinksOf, withSinks, trace, roll, tickCount } from '../shared/features/observe-sinks.js';
import { rng } from '../shared/rng.js';

function makeWorld(players = []) {
  const world = {
    players: new Map(players.map(p => [p.id, p])),
    state: { hp: 100, turn: 0 },
  };
  return world;
}

function digest(v) {
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

test('constants and NOOP_SINK are frozen null objects', () => {
  assert.deepEqual(SINK_NAMES, ['trace', 'roll', 'tick']);
  assert.ok(Object.isFrozen(SINK_NAMES));
  assert.deepEqual({ ...SINK_LIMIT }, { trace: 32, roll: 16, tick: 1, labelMax: 24, valueMax: 1000, strMax: 32 });
  assert.ok(Object.isFrozen(SINK_LIMIT));
  assert.ok(Object.isFrozen(NOOP_SINK));
  for (const name of SINK_NAMES) assert.equal(typeof NOOP_SINK[name], 'function');
  assert.equal(NOOP_SINK.trace('dm', 1, 2), undefined);
  assert.equal(NOOP_SINK.roll('crit', 50), undefined);
  assert.equal(NOOP_SINK.tick(3), undefined);
  assert.equal(NOOP_SINK.clear(), undefined);
  assert.equal(NOOP_SINK.snapshot(), null);
});

test('off by default: sinksOf and forwarding helpers are free no-ops', () => {
  assert.equal(sinksOf(null), NOOP_SINK);
  assert.equal(sinksOf(undefined), NOOP_SINK);
  assert.equal(sinksOf(7), NOOP_SINK);
  assert.equal(sinksOf('w'), NOOP_SINK);
  const frozen = Object.freeze({});
  assert.equal(sinksOf(frozen), NOOP_SINK);
  assert.equal(trace(frozen, 'dmg', 10, 2), undefined);
  assert.equal(roll(frozen, 'crit', 50), undefined);
  assert.equal(tickCount(frozen, 1), undefined);
  assert.deepEqual(Object.keys(frozen), []);
  const world = makeWorld();
  assert.equal(feature.snapshot(world, null), undefined);
  feature.init(world);
  feature.tick(world, 16);
  assert.equal(feature.snapshot(world, null), undefined);
  assert.deepEqual(world.state, { hp: 100, turn: 0 });
});

test('createCollector bounds rings, clamps fields and snapshots compactly', () => {
  const c = createCollector();
  assert.equal(Object.isFrozen(c), false);
  assert.equal(c.snapshot(), null);
  for (let i = 0; i < 40; i++) c.trace(i % 2 ? 'dmg' : 'bogus', i, 'v' + i);
  c.trace('other', 'x'.repeat(50), Infinity);
  c.trace('other', NaN, 7.9);
  const s = c.snapshot();
  assert.ok(Object.isFrozen(s));
  assert.ok(Object.isFrozen(s.r));
  assert.ok(Object.isFrozen(s.x));
  assert.ok(Object.isFrozen(s.c));
  assert.ok(Object.isFrozen(s.x[0]));
  assert.equal(s.x.length, 32);
  assert.deepEqual(s.x[0], [6, 10, 'v10']);
  assert.deepEqual(s.x[1], [0, 11, 'v11']);
  assert.deepEqual(s.x[29], [0, 39, 'v39']);
  assert.deepEqual(s.x[30], [6, 'x'.repeat(32), 0]);
  assert.deepEqual(s.x[31], [6, 0, 7]);
  const tail = createCollector({ trace: 4 });
  tail.trace('other', 'x'.repeat(50), Infinity);
  tail.trace('other', NaN, 7.9);
  tail.trace('dmg', 3, 4);
  tail.trace('ko', -2, 0);
  const t = tail.snapshot();
  assert.equal(t.x.length, 4);
  assert.deepEqual(t.x[0], [6, 'x'.repeat(32), 0]);
  assert.deepEqual(t.x[1], [6, 0, 7]);
  assert.deepEqual(t.x[2], [0, 3, 4]);
  assert.deepEqual(t.x[3], [1, -2, 0]);
  assert.deepEqual(t.c, [0, 4, 0]);
  const kinds = ['dmg', 'ko', 'cast', 'status', 'duel', 'spawn', 'other', 'nope'];
  const kc = createCollector();
  for (const k of kinds) kc.trace(k, 1, 1);
  assert.deepEqual(
    kc.snapshot().x.map(r => r[0]),
    [0, 1, 2, 3, 4, 5, 6, 6],
  );
});

test('collector rolls, label counts, ticks, clear and limits', () => {
  const c = createCollector({ roll: 3 });
  c.roll('b', 1500);
  c.roll('a', -5);
  c.roll('a', 33.9);
  c.roll('c', 'bad');
  c.roll('d', 1);
  const s = c.snapshot();
  assert.equal(s.r.length, 4);
  assert.deepEqual(s.r, [
    ['a', 2],
    ['b', 1],
    ['c', 1],
    ['d', 1],
  ]);
  assert.deepEqual(s.c, [3, 0, 0]);
  const many = createCollector();
  for (let i = 0; i < 20; i++) many.roll('L' + String(i).padStart(2, '0'), i);
  const ms = many.snapshot();
  assert.equal(ms.r.length, 8);
  assert.deepEqual(
    ms.r.map(r => r[0]),
    ['L00', 'L01', 'L02', 'L03', 'L04', 'L05', 'L06', 'L07'],
  );
  assert.equal(ms.c[0], 16);
  const one = createCollector();
  one.roll('z'.repeat(40), 1000);
  one.roll('', 12);
  const os = one.snapshot();
  assert.deepEqual(os.r, [
    ['roll', 1],
    ['z'.repeat(24), 1],
  ]);
  const tc = createCollector();
  tc.tick();
  tc.tick(4);
  assert.equal(tc.snapshot().t, 5);
  tc.tick(NaN);
  tc.tick(2e9);
  assert.equal(tc.snapshot().t, 1e9);
  tc.clear();
  assert.equal(tc.snapshot(), null);
  const zero = createCollector({ trace: 0, roll: 0 });
  zero.trace('dmg', 1, 2);
  zero.roll('x', 5);
  const zs = zero.snapshot();
  assert.deepEqual(zs.x, []);
  assert.equal(zs.t, 0);
  assert.deepEqual(zs.r, [['x', 1]]);
});

test('withSinks binds, restores, nests and survives throws', () => {
  const world = makeWorld();
  assert.equal(sinksOf(world), NOOP_SINK);
  const seen = [];
  const a = {
    trace(k, x, y) {
      seen.push(['a', k, x, y]);
    },
    roll(l, v) {
      seen.push(['a', l, v]);
    },
    tick(n) {
      seen.push(['a', n]);
    },
  };
  const b = createCollector();
  const before = Object.keys(world);
  const ret = withSinks(world, a, () => {
    assert.equal(sinksOf(world), a);
    trace(world, 'dmg', 3, 4);
    roll(world, 'crit', 9);
    tickCount(world, 2);
    withSinks(world, b, () => {
      assert.equal(sinksOf(world), b);
      trace(world, 'ko', 1, 1);
    });
    assert.equal(sinksOf(world), a);
    return 42;
  });
  assert.equal(ret, 42);
  assert.equal(sinksOf(world), NOOP_SINK);
  assert.deepEqual(seen, [
    ['a', 'dmg', 3, 4],
    ['a', 'crit', 9],
    ['a', 2],
  ]);
  assert.equal(b.snapshot().x.length, 1);
  assert.throws(
    () =>
      withSinks(world, a, () => {
        throw new Error('boom');
      }),
    /boom/,
  );
  assert.equal(sinksOf(world), NOOP_SINK);
  withSinks(world, {}, () => assert.equal(sinksOf(world), NOOP_SINK));
  withSinks(world, null, () => assert.equal(sinksOf(world), NOOP_SINK));
  assert.equal(
    withSinks(5, a, () => 7),
    7,
  );
  assert.deepEqual(Object.keys(world), before);
  assert.deepEqual(Object.keys(a), ['trace', 'roll', 'tick']);
});

test('feature input guards, toggle cap, clear, tick and snapshot shape', () => {
  assert.equal(feature.id, 'observe-sinks');
  assert.equal(feature.on, true);
  assert.equal(feature.onEvent, undefined);
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  const d = { id: 'd' };
  const e = { id: 'e' };
  const bot = { id: 'bot', bot: true };
  const wild = { id: 'wild', wild: true };
  const npc = { id: 'npc', npc: true };
  const dead = { id: 'dead', dead: true };
  const world = makeWorld([a, b, c, d, e, bot, wild, npc, dead]);
  feature.init(world);
  feature.input(world, { id: 'a' }, { op: 'on' });
  feature.input(world, bot, { op: 'on' });
  feature.input(world, wild, { op: 'on' });
  feature.input(world, npc, { op: 'on' });
  feature.input(world, dead, { op: 'on' });
  feature.input(world, null, { op: 'on' });
  feature.input(world, a, null);
  feature.input(world, a, { op: 'bogus' });
  feature.input(world, a);
  feature.input({}, a, { op: 'on' });
  feature.input(null, a, { op: 'on' });
  assert.equal(feature.snapshot(world, null), undefined);
  feature.input(world, a, { f: 'observe-sinks', op: 'on' });
  let frag = feature.snapshot(world, a);
  assert.deepEqual(Object.keys(frag), ['a']);
  assert.deepEqual(frag.a, [2, null]);
  feature.tick(world, 16);
  trace(world, 'dmg', 12, 3);
  roll(world, 'acc', 85);
  frag = feature.snapshot(world, a);
  assert.equal(frag.a[0], 2);
  const snap = frag.a[1];
  assert.equal(snap.t, 1);
  assert.deepEqual(snap.x, [[0, 12, 3]]);
  assert.deepEqual(snap.r, [['acc', 1]]);
  assert.deepEqual(snap.c, [1, 1, 1]);
  feature.input(world, a, { op: 'clear' });
  assert.deepEqual(feature.snapshot(world, a).a, [2, null]);
  feature.input(world, a, { op: 'off' });
  assert.equal(feature.snapshot(world, a), undefined);
  feature.input(world, a, { op: 'on' });
  feature.input(world, b, { op: 'on' });
  feature.input(world, c, { op: 'on' });
  feature.input(world, d, { op: 'on' });
  feature.input(world, e, { op: 'on' });
  assert.deepEqual(Object.keys(feature.snapshot(world, null)), ['a', 'b']);
  feature.input(world, a, { op: 'off' });
  feature.input(world, b, { op: 'off' });
  feature.input(world, c, { op: 'off' });
  assert.deepEqual(Object.keys(feature.snapshot(world, null)), ['d']);
  feature.input(world, d, { op: 'off' });
  assert.equal(feature.snapshot(world, null), undefined);
  feature.init(world);
  feature.input(world, a, { op: 'on' });
  a.dead = true;
  assert.equal(feature.snapshot(world, null), undefined);
});

test('feature tick only counts when enabled and fragment stays bounded', () => {
  const world = makeWorld([{ id: 'p1' }, { id: 'p2' }, { id: 'p3' }]);
  const sink = createCollector();
  feature.init(world);
  withSinks(world, sink, () => {
    feature.tick(world, 16);
    tickCount(world, 1);
  });
  assert.equal(sink.snapshot().t, 1);
  assert.equal(feature.snapshot(world, null), undefined);
  feature.init(world);
  withSinks(world, sink, () => {
    sink.clear();
    feature.tick(world, 16);
  });
  assert.equal(sink.snapshot(), null);
  const p1 = world.players.get('p1');
  const p2 = world.players.get('p2');
  const p3 = world.players.get('p3');
  feature.input(world, p1, { op: 'on' });
  feature.input(world, p2, { op: 'on' });
  feature.input(world, p3, { op: 'on' });
  for (let i = 0; i < 60; i++) {
    trace(world, 'cast', 'A'.repeat(32), 'B'.repeat(32));
    roll(world, 'L'.repeat(24), 999);
    tickCount(world, 50);
  }
  const frag = feature.snapshot(world, null);
  assert.deepEqual(Object.keys(frag), ['p1', 'p2']);
  assert.ok(Buffer.byteLength(JSON.stringify(frag)) <= 1800, 'fragment exceeds 1800 bytes');
  assert.ok(frag.p1[1].x.length <= 32);
  assert.equal(frag.p1[0], 2);
});

test('seeded scenario parity: sinks off vs bound collector vs player enabled', () => {
  function scenario(mode) {
    const world = makeWorld([{ id: 'p1' }, { id: 'p2' }]);
    delete world.state;
    const base = rng(987654321);
    let draws = 0;
    const counted = () => {
      draws++;
      return base();
    };
    world.rand = counted;
    const state = { hp: 120, turn: 0, log: [] };
    const extra = createCollector();
    const run = () => {
      feature.init(world);
      if (mode === 'player') feature.input(world, world.players.get('p1'), { op: 'on' });
      for (let i = 0; i < 25; i++) {
        feature.tick(world, 16);
        const d = Math.floor(world.rand() * 50);
        state.hp = Math.max(0, state.hp - d);
        state.turn++;
        state.log.push(d);
        trace(world, 'dmg', d, i);
        roll(world, 'damage-roll', d);
        tickCount(world, 1);
      }
      return {
        state: JSON.parse(JSON.stringify(state)),
        draws,
        rand: base.state(),
        frag: feature.snapshot(world, null),
      };
    };
    const out = mode === 'bound' ? withSinks(world, extra, run) : run();
    return { out, extra };
  }
  const off = scenario('off');
  const bound = scenario('bound');
  const player = scenario('player');
  assert.equal(off.out.frag, undefined);
  assert.equal(digest(off.out.state), digest(bound.out.state));
  assert.equal(digest(off.out.state), digest(player.out.state));
  assert.equal(off.out.draws, bound.out.draws);
  assert.equal(off.out.draws, player.out.draws);
  assert.equal(off.out.rand, bound.out.rand);
  assert.equal(off.out.rand, player.out.rand);
  assert.ok(bound.extra.snapshot() !== null);
  assert.equal(bound.extra.snapshot().t, 25);
  assert.equal(player.out.frag.p1[0], 2);
  assert.equal(player.out.frag.p1[1].t, 50);
  assert.equal(player.out.frag.p2, undefined);
});

test('module never draws from world.rand', () => {
  const p = { id: 'p' };
  const world = makeWorld([p]);
  let draws = 0;
  world.rand = () => {
    draws++;
    return 0.5;
  };
  sinksOf(world);
  trace(world, 'dmg', 1, 2);
  roll(world, 'crit', 50);
  tickCount(world, 1);
  withSinks(world, createCollector(), () => {
    trace(world, 'dmg', 1, 2);
    roll(world, 'crit', 50);
    tickCount(world, 1);
  });
  feature.init(world);
  feature.tick(world, 16);
  feature.input(world, p, { op: 'on' });
  feature.tick(world, 16);
  trace(world, 'ko', 1, 0);
  roll(world, 'x', 1);
  feature.snapshot(world, p);
  feature.input(world, p, { op: 'clear' });
  feature.input(world, p, { op: 'off' });
  feature.snapshot(world, p);
  assert.equal(draws, 0);
});
