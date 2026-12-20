import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as parent from '../shared/features/biome-native.js';
import * as lookup from '../shared/features/parts/biome-native/lookup.js';
import * as hooks from '../shared/features/parts/biome-native/hooks.js';
import { BIOMES } from '../shared/biomes.js';

const src = rel => readFileSync(new URL(rel, import.meta.url), 'utf8');
const P = '../shared/features/parts/biome-native/';
const declared = s => [...s.matchAll(/^(?:export\s+)?(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)].map(m => m[1]);

function typedBiome() {
  for (let i = 0; i < 256; i++) {
    const b = BIOMES[i];
    if (b && Array.isArray(b.types) && b.types.length) return { id: i, biome: b };
  }
  throw new Error('no typed biome fixture');
}

function makeWorld(biomeId, type) {
  const players = new Map();
  const fx = [];
  const p = { id: 'p1', name: 'Ash', x: 5, y: 6, lvl: 7, rf: 0 };
  players.set('p1', p);
  const world = {
    seed: 'seed-1',
    time: 100,
    fx,
    players,
    starters: [101, 102],
    d: { pokemon: { 101: { t: [type] }, 102: { t: ['__other__'] } }, species: {} },
    biomeAt: () => biomeId,
    nearSpot: () => [10, 20],
    spName: w => 'Mon-' + w.sp,
    addPlayer: (name, sp, opts) => {
      const w = { id: 'wild-' + sp, wild: true, sp, ...opts };
      players.set(w.id, w);
      return w;
    },
  };
  return { world, p, fx };
}

test('old ranges partition into lookup and hooks declarations', () => {
  const lk = declared(src(P + 'lookup.js'));
  const hk = declared(src(P + 'hooks.js'));
  const expectLookup = ['NATIVE', 'biomeIdAt', 'labelOf', 'speciesOf', 'isNative', 'speciesTypesFor', 'playerById'];
  const expectHooks = [
    'STATES',
    'isObject',
    'worldState',
    'stateKey',
    'stateOf',
    'peekState',
    'nowOf',
    'isHuman',
    'hasCoords',
    'emit',
    'pushTxt',
    'init',
    'playerTick',
    'lureSpot',
    'input',
    'snapshot',
    'onEvent',
  ];
  assert.deepEqual([...lk].sort(), [...expectLookup].sort());
  assert.deepEqual([...hk].sort(), [...expectHooks].sort());
  for (const n of lk) assert.ok(!hk.includes(n), `${n} duplicated in hooks`);
  const hsrc = src(P + 'hooks.js');
  assert.match(hsrc, /from '\.\/lookup\.js'/);
  assert.doesNotMatch(hsrc, /biome-native\.js/);
  assert.doesNotMatch(src(P + 'lookup.js'), /biome-native\.js/);
  assert.doesNotMatch(src('../shared/features/biome-native.js'), /new WeakMap|function\s/);
});

test('parent re-exports exactly 3 named exports and keeps default shape', () => {
  assert.deepEqual(
    Object.keys(parent)
      .filter(k => k !== 'default')
      .sort(),
    ['NATIVE', 'isNative', 'speciesOf'],
  );
  assert.equal(parent.NATIVE, lookup.NATIVE);
  assert.equal(parent.speciesOf, lookup.speciesOf);
  assert.equal(parent.isNative, lookup.isNative);
  const def = parent.default;
  assert.deepEqual(Object.keys(def), ['id', 'on', 'init', 'playerTick', 'input', 'snapshot', 'onEvent']);
  assert.equal(def.id, 'biome-native');
  assert.equal(def.on, true);
  for (const k of ['init', 'playerTick', 'input', 'snapshot', 'onEvent']) assert.equal(def[k], hooks[k], `${k} parity`);
});

test('speciesOf and isNative parity on fixtures', () => {
  const { id, biome } = typedBiome();
  const world = {
    biomeAt: (x, y) => (x === 5 && y === 6 ? id : -1),
    d: { pokemon: { 101: { t: biome.types.slice() }, 102: { t: [] } }, species: { 9: { base: 101 } } },
  };
  assert.deepEqual(parent.speciesOf(world, { sp: 101 }), lookup.speciesOf(world, { sp: 101 }));
  assert.deepEqual(parent.speciesOf(world, { sp: 9 }), lookup.speciesOf(world, { sp: 9 }));
  assert.deepEqual(parent.speciesOf(world, { sp: 404 }), []);
  const hit = parent.isNative(world, 5, 6, [biome.types[0]]);
  assert.equal(hit.hit, true);
  assert.equal(hit.biome, biome);
  assert.deepEqual(hit, lookup.isNative(world, 5, 6, [biome.types[0]]));
  const miss = parent.isNative(world, 5, 6, ['__nope__']);
  assert.equal(miss.hit, false);
  assert.deepEqual(miss, lookup.isNative(world, 5, 6, ['__nope__']));
  assert.deepEqual(parent.isNative(world, 0, 0, [biome.types[0]]), { biome: undefined, hit: false });
});

test('lure trigger emits feed then txt and recharges', () => {
  const { id, biome } = typedBiome();
  const { world, p, fx } = makeWorld(id, biome.types[0]);
  assert.equal(parent.default.input(world, p, { f: 'biome-native', act: 'other' }), undefined);
  assert.equal(fx.length, 0);
  parent.default.input(world, p, { f: 'biome-native', act: 'lure' });
  assert.equal(fx.length, 2);
  assert.deepEqual(
    fx.map(e => e.k),
    ['feed', 'txt'],
  );
  assert.equal(fx[1].s, 'Native lure!');
  assert.equal(fx[1].id, 'p1');
  assert.equal(fx[0].s, 'Ash lured a native Mon-101!');
  const wild = world.players.get('wild-101');
  assert.equal(wild.aggro, 'p1');
  assert.equal(wild.aggroT, parent.NATIVE.aggroT);
  fx.length = 0;
  parent.default.input(world, p, { f: 'biome-native', act: 'lure' });
  assert.equal(fx.length, 1);
  assert.equal(fx[0].s, 'Lure recharging (25s)');
});

test('snapshot returns { v } with row order, cap 6 and missing-world shape', () => {
  const { id, biome } = typedBiome();
  const { world, p } = makeWorld(id, biome.types[0]);
  assert.deepEqual(parent.default.snapshot(null, p), { v: {} });
  parent.default.input(world, p, { f: 'biome-native', act: 'lure' });
  const snap = parent.default.snapshot(world, p);
  assert.deepEqual(Object.keys(snap), ['v']);
  assert.deepEqual(Object.keys(snap.v.p1), ['b', 't', 'n', 'c']);
  assert.equal(snap.v.p1.b, id);
  assert.deepEqual(snap.v.p1.t, biome.types.slice(0, 3));
  assert.equal(snap.v.p1.n, 0);
  assert.equal(snap.v.p1.c, 25);
  for (let i = 2; i <= 9; i++) world.players.set('p' + i, { id: 'p' + i, name: 'H' + i, x: 1, y: 2 });
  const capped = parent.default.snapshot(world, p);
  assert.deepEqual(Object.keys(capped.v), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
});

test('native sighting increments counter and preserves text order', () => {
  const { id, biome } = typedBiome();
  const { world, p, fx } = makeWorld(id, biome.types[0]);
  world.players.delete('p1');
  p.id = 7;
  world.players.set(7, p);
  world.d.species = { 77: { base: 101 } };
  parent.default.onEvent(world, { k: 'ko', w: 1, by: 7, sp: 77 });
  assert.deepEqual(
    fx.map(e => e.k),
    ['feed', 'txt'],
  );
  assert.equal(fx[0].s, 'Ash made a native sighting in ' + biome.n + '! (1)');
  assert.equal(fx[1].s, 'Native sighting!');
  assert.equal(fx[1].id, 7);
  assert.equal(parent.default.snapshot(world, p).v[7].n, 1);
  fx.length = 0;
  parent.default.onEvent(world, { k: 'ko', w: 0, by: 7, sp: 77 });
  parent.default.onEvent(world, { k: 'ko', w: 1, by: 999, sp: 77 });
  assert.equal(fx.length, 0);
});
