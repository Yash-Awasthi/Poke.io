// P3-A-2b damage-preview hooks exact-odds scan option tests.

import test from 'node:test';
import assert from 'node:assert/strict';
import { init, input, snapshot } from '../shared/features/parts/damage-preview/hooks.js';

const PLAIN_A = 'Scout: Foe Lv10 \u2014 a x1 neutral.';
const PLAIN_C = PLAIN_A.replace(' a ', ' c ');
const EXACT_A = 'Scout exact: Foe Lv10 - a hit 100% crit 6% dmg 34-40 KO 0%.';
const EXACT_C = 'Scout exact: Foe Lv10 - c hit 100% crit 6% dmg 51-60 KO 0%.';
const EXACT_E = 'Scout exact: Foe Lv10 - e hit 100% crit 6% dmg 35-41 KO 0%.';
const NONE = 'Scout: no threat in range.';
const BUSY = 'Scout: scanner busy right now.';

function makeWorld(opts = {}) {
  const moves = {
    a: { c: 'physical', pw: 40, acc: 100, t: 'normal' },
    b: { c: 'physical', pw: 40, acc: 100, t: 'normal' },
    c: { c: 'physical', pw: 60, acc: 100, t: 'normal' },
    d: { c: 'physical', pw: 40.5, acc: 100, t: 'normal' },
    e: { c: 'physical', pw: 40.8, acc: 100, t: 'normal' },
  };
  const players = new Map();
  const me = { id: 1, name: 'Me', x: 0, y: 0, hp: 100, team: 1, lvl: 10, moves: opts.movesList || ['a'] };
  const foe = {
    id: 2,
    name: opts.foeName || 'Foe',
    x: 10,
    y: 0,
    hp: opts.foeHp ?? 500,
    mh: 500,
    lvl: opts.foeLvl ?? 10,
    wild: true,
  };
  if (opts.me) Object.assign(me, opts.me);
  if (opts.foe) Object.assign(foe, opts.foe);
  players.set(me.id, me);
  if (!opts.noFoe) players.set(foe.id, foe);
  const world = {
    time: 0,
    mode: 'open',
    players,
    fx: [],
    d: { moves, pokemon: {}, types: {} },
  };
  if (opts.world) Object.assign(world, opts.world);
  return { world, me, foe };
}

function texts(world) {
  return world.fx.filter(e => e && e.k === 'txt').map(e => e.s);
}

function scan(world, me, msg = { f: 'damage-preview', op: 'scan' }) {
  input(world, me, msg);
}

test('legacy scan text and cooldown parity', () => {
  const { world, me } = makeWorld();
  scan(world, me);
  assert.deepEqual(texts(world), [PLAIN_A]);
  assert.deepEqual(world.fx, [{ k: 'txt', id: 1, s: PLAIN_A }]);

  world.time = 0.5;
  scan(world, me, { op: 'scan' });
  assert.deepEqual(texts(world), [PLAIN_A, 'Scout: scanner cooling down (0.5s).']);

  world.time = 1;
  scan(world, me);
  assert.deepEqual(texts(world).slice(-1), [PLAIN_A]);
});

test('busy, no-target, non-human and dead parity', () => {
  for (const patch of [
    { prop: 'over', value: true },
    { prop: 'mode', value: 'br' },
  ]) {
    const { world, me } = makeWorld();
    world[patch.prop] = patch.value;
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), [BUSY]);
  }
  {
    const { world, me } = makeWorld({ me: { duel: true } });
    scan(world, me);
    assert.deepEqual(texts(world), [BUSY]);
  }
  {
    const { world, me } = makeWorld({ noFoe: true });
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), [NONE]);
  }
  for (const extra of [{ dead: true, hp: 0 }, { bot: true }, { wild: true }, { npc: true }, { id: null }]) {
    const { world, me } = makeWorld({ me: extra });
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(world.fx, []);
  }
  {
    const { world, me } = makeWorld();
    delete world.fx;
    assert.doesNotThrow(() => scan(world, me, { op: 'scan', exact: true }));
  }
});

test('exact true emits exact sentence once and never legacy line', () => {
  const { world, me } = makeWorld();
  scan(world, me, { f: 'damage-preview', op: 'scan', exact: true });
  assert.deepEqual(texts(world), [EXACT_A]);
  assert.equal(world.fx.length, 1);
});

test('exact true picks highest max then min then lowest slot', () => {
  {
    const { world, me } = makeWorld({ movesList: ['a', 'c'] });
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), [EXACT_C]);
  }
  {
    const { world, me } = makeWorld({ movesList: ['a', 'b'] });
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), [EXACT_A]);
  }
  {
    const { world, me } = makeWorld({ movesList: ['c', 'a'] });
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), [EXACT_C]);
  }
  {
    const { world, me } = makeWorld({ movesList: ['d', 'e'] });
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), [EXACT_E]);
  }
  {
    const { world, me } = makeWorld({ movesList: ['e', 'd'] });
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), [EXACT_E]);
  }
});

test('exact true reports KO percent from best row', () => {
  const { world, me } = makeWorld({ movesList: ['c'], foeHp: 30 });
  scan(world, me, { op: 'scan', exact: true });
  assert.deepEqual(texts(world), ['Scout exact: Foe Lv10 - c hit 100% crit 6% dmg 51-60 KO 100%.']);
});

test('exact true falls back to one legacy line when odds are empty', () => {
  for (const movesList of [['missing'], []]) {
    const { world, me } = makeWorld({ movesList });
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), ['Scout: Foe Lv10 \u2014 no move x1 neutral.']);
    assert.equal(world.fx.length, 1);
  }
  {
    const { world, me } = makeWorld();
    me.moves = null;
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), ['Scout: Foe Lv10 \u2014 no move x1 neutral.']);
  }
});

test('only exact === true triggers exact path', () => {
  for (const exact of ['true', 1, {}, [], false, null, undefined, 0]) {
    const msg = { f: 'damage-preview', op: 'scan' };
    if (exact !== undefined) msg.exact = exact;
    const { world, me } = makeWorld();
    scan(world, me, msg);
    assert.deepEqual(texts(world), [PLAIN_A]);
  }
});

test('cooldown is shared across plain and exact modes', () => {
  {
    const { world, me } = makeWorld();
    scan(world, me, { op: 'scan', exact: true });
    world.time = 0.5;
    scan(world, me);
    assert.deepEqual(texts(world), [EXACT_A, 'Scout: scanner cooling down (0.5s).']);
    world.time = 1.5;
    scan(world, me);
    assert.deepEqual(texts(world), [EXACT_A, 'Scout: scanner cooling down (0.5s).', PLAIN_A]);
  }
  {
    const { world, me } = makeWorld();
    scan(world, me);
    world.time = 0.5;
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world), [PLAIN_A, 'Scout: scanner cooling down (0.5s).']);
    world.time = 1;
    scan(world, me, { op: 'scan', exact: true });
    assert.deepEqual(texts(world).slice(-1), [EXACT_A]);
  }
});

test('failed no-target scan still consumes shared cooldown in both modes', () => {
  for (const firstExact of [false, true]) {
    const { world, me, foe } = makeWorld({ noFoe: true });
    scan(world, me, { op: 'scan', exact: firstExact });
    assert.deepEqual(texts(world), [NONE]);
    world.players.set(foe.id, foe);
    world.time = 0.5;
    scan(world, me, { op: 'scan', exact: !firstExact });
    assert.deepEqual(texts(world), [NONE, 'Scout: scanner cooling down (0.5s).']);
  }
});

test('busy check runs before cooldown and does not consume it', () => {
  const { world, me } = makeWorld();
  world.over = true;
  scan(world, me, { op: 'scan', exact: true });
  assert.deepEqual(texts(world), [BUSY]);
  world.over = false;
  scan(world, me, { op: 'scan', exact: true });
  assert.deepEqual(texts(world), [BUSY, EXACT_A]);
});

test('malformed messages and missing player never throw or emit', () => {
  const { world, me } = makeWorld();
  for (const msg of [null, undefined, {}, { op: 'x' }, { f: 'other' }, 'scan', 42]) {
    assert.doesNotThrow(() => input(world, me, msg));
  }
  assert.doesNotThrow(() => input(world, null, { op: 'scan', exact: true }));
  assert.doesNotThrow(() => input(null, me, { op: 'scan', exact: true }));
  assert.deepEqual(world.fx, []);
});

test('unknown extra message keys are ignored and exact still runs once', () => {
  const { world, me } = makeWorld();
  scan(world, me, { f: 'damage-preview', op: 'scan', exact: true, extra: { x: 1 }, slot: 3 });
  assert.deepEqual(texts(world), [EXACT_A]);
});

test('exact scan never reads world.rand and does not draw RNG', () => {
  for (const exact of [false, true]) {
    const { world, me } = makeWorld();
    let reads = 0;
    Object.defineProperty(world, 'rand', {
      configurable: true,
      get() {
        reads++;
        throw new Error('rand read');
      },
    });
    assert.doesNotThrow(() => scan(world, me, { op: 'scan', exact }));
    assert.equal(reads, 0);
    assert.deepEqual(texts(world), [exact ? EXACT_A : PLAIN_A]);
  }
});

test('two worlds keep cooldown state isolated', () => {
  const a = makeWorld();
  const b = makeWorld();
  scan(a.world, a.me, { op: 'scan', exact: true });
  scan(b.world, b.me, { op: 'scan', exact: true });
  assert.deepEqual(texts(a.world), [EXACT_A]);
  assert.deepEqual(texts(b.world), [EXACT_A]);
  b.world.time = 0.25;
  scan(b.world, b.me, { op: 'scan', exact: true });
  assert.deepEqual(texts(b.world), [EXACT_A, 'Scout: scanner cooling down (0.8s).']);
  assert.deepEqual(texts(a.world), [EXACT_A]);
});

test('init resets cooldown without touching snapshot shape', () => {
  const { world, me } = makeWorld();
  scan(world, me, { op: 'scan', exact: true });
  world.time = 0.25;
  scan(world, me, { op: 'scan', exact: true });
  assert.equal(world.fx.length, 2);
  init(world);
  scan(world, me, { op: 'scan', exact: true });
  assert.equal(world.fx.length, 3);
  assert.deepEqual(texts(world).slice(-1), [EXACT_A]);
});

test('snapshot keys and world/player fields unchanged by exact scan', () => {
  const { world, me, foe } = makeWorld();
  const beforeSnap = snapshot(world);
  const worldKeys = Object.keys(world);
  const meKeys = Object.keys(me);
  const foeKeys = Object.keys(foe);
  assert.deepEqual(Object.keys(beforeSnap), ['P']);
  scan(world, me, { op: 'scan', exact: true });
  const afterSnap = snapshot(world);
  assert.deepEqual(afterSnap, beforeSnap);
  assert.deepEqual(Object.keys(afterSnap), Object.keys(beforeSnap));
  assert.deepEqual(Object.keys(world), worldKeys);
  assert.deepEqual(Object.keys(me), meKeys);
  assert.deepEqual(Object.keys(foe), foeKeys);
  assert.equal(beforeSnap.P.length, 1);
  assert.equal(beforeSnap.P[0].pid, 1);
});

test('frozen world, players and moves survive both scan modes', () => {
  const { world, me, foe } = makeWorld({ movesList: ['a', 'c'] });
  for (const m of Object.values(world.d.moves)) Object.freeze(m);
  Object.freeze(world.d.moves);
  Object.freeze(me.moves);
  Object.freeze(me);
  Object.freeze(foe);
  Object.freeze(world);
  assert.doesNotThrow(() => scan(world, me, { op: 'scan', exact: true }));
  assert.deepEqual(texts(world), [EXACT_C]);
  init(world);
  assert.doesNotThrow(() => scan(world, me, { op: 'scan' }));
  assert.deepEqual(texts(world), [EXACT_C, PLAIN_C]);
});
