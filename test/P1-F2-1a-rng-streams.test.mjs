import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { rng, randomSeed, hashTag, fork, createStreams, streamTags } from '../shared/rng.js';

const ref = seed => {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
};

function loadData() {
  const full = new URL('../data/game.json', import.meta.url);
  const fixture = new URL('./fixtures/game.fixture.json', import.meta.url);
  return JSON.parse(readFileSync(existsSync(full) ? full : fixture, 'utf8'));
}

async function makeWorld(seed) {
  const mod = await import('../shared/sim.js');
  const World = mod.World;
  assert.equal(typeof World, 'function', 'World constructor must be exported');
  return new World(loadData(), {
    seed,
    wilds: 0,
    events: false,
    story: false,
    mapFeatures: false,
    herds: false,
    trainers: false,
    quiet: true,
  });
}

function advance(world, n) {
  for (let i = 0; i < n; i++) {
    world.tick(1 / 60);
    world.rand();
    world.randFor('combat')();
    world.randFor('award')();
    world.randFor('visual')();
  }
}

const digest = world => createHash('sha256').update(JSON.stringify(world.snapshot())).digest('hex');

test('rng keeps the original main-stream LCG sequence and exposes integer state', () => {
  for (const seed of [0, 1, 42, 123456789, 0x7fffffff]) {
    const a = rng(seed);
    const b = ref(seed);
    for (let i = 0; i < 16; i++) assert.equal(a(), b());
  }
  const a = rng(99);
  a();
  a();
  const state = a.state();
  assert.ok(Number.isInteger(state));
  assert.ok(state >= 0 && state <= 0xffffffff);
  const b = rng(7);
  assert.equal(b.restore(state), true);
  assert.equal(b.state(), state);
  assert.equal(b(), a());
  const kept = a.state();
  assert.equal(a.restore(1.5), false);
  assert.equal(a.restore('5'), false);
  assert.equal(a.restore(null), false);
  assert.equal(a.state(), kept);
  assert.ok(Number.isInteger(randomSeed()));
});

test('streamTags are the canonical subsystem list', () => {
  assert.deepEqual([...streamTags], ['combat', 'award', 'ai', 'spawn', 'world', 'progress', 'visual']);
});

test('hashTag is a stable uint32 and fork derives independent streams', () => {
  for (const tag of [...streamTags, 'future-feature']) {
    const h = hashTag(tag);
    assert.ok(Number.isInteger(h) && h >= 0 && h <= 0xffffffff);
    assert.equal(hashTag(tag), h);
    const f = fork(1234, tag);
    assert.equal(f.tag, tag);
    const zeroOnly = fork(0, tag).seed;
    assert.notEqual(zeroOnly, 0);
    assert.equal(f.seed, (1234 ^ h) >>> 0 || f.seed);
    assert.equal(fork(1234, tag).seed, f.seed);
    assert.equal(f.next(), fork(1234, tag).next());
  }
  const c1 = fork(5, 'combat');
  const c2 = fork(5, 'award');
  assert.notEqual(c1.next(), c2.next());
  assert.throws(() => hashTag(''));
  assert.throws(() => hashTag('x'.repeat(33)));
  assert.throws(() => fork(5, 7));
});

test('fork handle state restores exactly and rejects non-integers', () => {
  const h = fork(77, 'ai');
  h.next();
  h.next();
  const st = h.state();
  assert.ok(Number.isInteger(st));
  const expected = [h.next(), h.next()];
  assert.equal(h.restore(st), true);
  assert.deepEqual([h.next(), h.next()], expected);
  const kept = h.state();
  assert.equal(h.restore(2.25), false);
  assert.equal(h.restore(NaN), false);
  assert.equal(h.restore(undefined), false);
  assert.equal(h.state(), kept);
});

test('createStreams lazily caches handles and accepts unknown tags up to 32 chars', () => {
  const streams = createStreams(321);
  assert.deepEqual(streams.tags(), []);
  const c = streams.stream('combat');
  assert.equal(streams.stream('combat'), c);
  assert.deepEqual(streams.tags(), ['combat']);
  const unknown = streams.stream('new-feature');
  assert.equal(unknown.tag, 'new-feature');
  const long32 = 'a'.repeat(32);
  assert.equal(streams.stream(long32).tag, long32);
  assert.throws(() => streams.stream(''));
  assert.throws(() => streams.stream('a'.repeat(33)));
  assert.throws(() => streams.stream(42));
  const other = createStreams(321);
  assert.equal(other.stream('combat').next(), c.next());
});

test('world keeps main stream parity, non-enumerable rngStreams, and independent named streams', async () => {
  const seed = 20261220;
  const world = await makeWorld(seed);
  const twin = await makeWorld(seed);
  assert.equal(world.opts.seed, seed);
  assert.equal(Object.keys(world).includes('rngStreams'), false);
  assert.equal(Object.getOwnPropertyDescriptor(world, 'rngStreams').enumerable, false);
  assert.equal(world.rand.state(), world.rngState().main);

  const mainA = world.rand();
  const mainB = twin.rand();
  assert.equal(mainA, mainB);
  const mainState = world.rand.state();
  const refMain = rng(mainState);
  assert.equal(world.rand(), refMain());
  assert.equal(world.rngState().main, refMain.state());

  const combat = world.stream('combat');
  assert.equal(world.stream('combat'), combat);
  combat.next();
  combat.next();
  combat.next();
  assert.equal(world.rngState().streams.combat, combat.state());
  const fresh = await makeWorld(seed);
  const awardA = fresh.randFor('award');
  assert.equal(world.randFor('award')(), awardA());
  assert.equal(world.rngState().streams.combat, combat.state());
  assert.equal(world.rngState().streams.award, world.stream('award').state());
});

test('world roll resolves functions, handles and tag strings without extra draws', async () => {
  const seed = 777;
  const world = await makeWorld(seed);
  const before = world.rngState();
  const beforeJson = JSON.stringify(before);
  const fromFn = world.roll('label', () => 0.25);
  assert.equal(fromFn, 0.25);
  assert.equal(JSON.stringify(world.rngState()), beforeJson);

  const ai = world.stream('ai');
  const aiExpected = rng(ai.state());
  const mainBefore = world.rngState().main;
  const handleVal = world.roll('label', ai);
  assert.equal(handleVal, aiExpected());
  assert.equal(world.stream('ai').state(), aiExpected.state());
  assert.equal(world.rngState().main, mainBefore);

  const progress = rng(world.stream('progress').state());
  const tagVal = world.roll('label', 'progress');
  assert.equal(tagVal, progress());
  assert.equal(world.stream('progress').state(), progress.state());
  assert.equal(world.rngState().main, mainBefore);
});

test('rngState lists only created streams sorted and snapshot exports rng', async () => {
  const world = await makeWorld(55);
  const snap0 = world.snapshot();
  assert.ok(Object.hasOwn(snap0, 'rng'));
  assert.deepEqual(snap0.rng, world.rngState());
  assert.deepEqual(snap0.rng, { main: world.rand.state(), streams: world.rngState().streams });

  world.stream('visual').next();
  world.stream('combat').next();
  world.stream('ai').next();
  const state = world.rngState();
  for (const tag of ['ai', 'combat', 'visual']) assert.ok(Object.hasOwn(state.streams, tag));
  assert.deepEqual(Object.keys(state.streams), [...Object.keys(state.streams)].sort());
  assert.ok(Number.isInteger(state.main));
  assert.deepEqual(world.snapshot().rng, state);
});

test('restoreRngState restores main and streams, creates missing tags, validates input', async () => {
  const seed = 424242;
  const world = await makeWorld(seed);
  const initial = world.rngState();
  assert.equal(world.restoreRngState({ main: 1.5, streams: {} }), false);
  assert.deepEqual(world.rngState(), initial);
  assert.equal(world.restoreRngState({ main: 12, streams: { combat: 'x' } }), false);
  assert.deepEqual(world.rngState(), initial);
  assert.equal(world.restoreRngState(null), false);

  const w1 = await makeWorld(seed);
  advance(w1, 6);
  const state = w1.rngState();
  assert.deepEqual(Object.keys(state.streams).sort(), ['award', 'combat', 'progress', 'visual']);

  const w2 = await makeWorld(seed);
  advance(w2, 6);
  w2.rand();
  w2.stream('combat').next();
  w2.stream('award').next();
  assert.equal(w2.restoreRngState(state), true);
  assert.deepEqual(w2.rngState(), state);
  assert.deepEqual(w2.snapshot().rng, state);

  const w3 = await makeWorld(seed);
  advance(w3, 6);
  assert.deepEqual(w3.rngState(), state);
  assert.equal(digest(w3), digest(w1));

  advance(w1, 4);
  advance(w2, 4);
  assert.deepEqual(w2.rngState(), w1.rngState());
  assert.equal(digest(w2), digest(w1));

  const missing = await makeWorld(seed);
  assert.equal(missing.restoreRngState({ main: 123, streams: { future: 99, combat: 7 } }), true);
  assert.equal(missing.stream('future').state(), 99);
  assert.equal(missing.rand.state(), 123);
  assert.equal(missing.stream('combat').state(), 7);
  assert.equal(missing.stream('future').state(), 99);
  assert.equal(missing.rngState().streams.future, 99);
  assert.ok(Object.keys(missing.rngState().streams).includes('future'));
});
