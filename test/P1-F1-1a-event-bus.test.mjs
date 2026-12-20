import test from 'node:test';
import assert from 'node:assert/strict';
import { PRIORITY, EVENT_NAMES, CATALOGUE, FX_EVENTS, isEventName, eventFromFx, busOf, busOn, busOff, busClear, busHas, busListenerCount, busEmit, busEmitFx } from '../shared/event-bus.js';

test('catalogue has 13 frozen entries in EVENT_NAMES order with flags', () => {
  const expected = ['dmg', 'ko', 'duelEnd', 'spawn', 'catch', 'trade', 'bondGain', 'status', 'levelUp', 'break', 'heal', 'duelStart', 'siteFound'];
  assert.deepEqual([...EVENT_NAMES], expected);
  assert.ok(Object.isFrozen(EVENT_NAMES));
  assert.ok(Object.isFrozen(CATALOGUE));
  assert.deepEqual(Object.keys(CATALOGUE), expected);
  for (let i = 0; i < expected.length; i++) {
    const name = expected[i];
    const c = CATALOGUE[name];
    assert.equal(c.name, name);
    assert.equal(c.order, i);
    assert.ok(Object.isFrozen(c));
    assert.ok(Array.isArray(c.fields));
    assert.ok(Object.isFrozen(c.fields));
    assert.ok(c.source === 'direct' || c.source === 'fx');
    assert.equal(typeof c.relay, 'boolean');
    assert.equal(typeof c.veto, 'boolean');
  }
  assert.equal(CATALOGUE.dmg.source, 'direct');
  assert.equal(CATALOGUE.dmg.relay, true);
  assert.equal(CATALOGUE.dmg.veto, true);
  assert.deepEqual([...CATALOGUE.dmg.fields], ['a', 'q', 'v', 'e', 'c']);
  assert.equal(CATALOGUE.ko.veto, true);
  assert.equal(CATALOGUE.ko.relay, false);
  assert.deepEqual([...CATALOGUE.ko.fields], ['id', 'by', 'wild', 'boss', 'sp']);
  assert.equal(CATALOGUE.spawn.veto, true);
  assert.deepEqual([...CATALOGUE.spawn.fields], ['id', 'round', 'bot']);
  assert.equal(CATALOGUE.bondGain.relay, true);
  assert.equal(CATALOGUE.bondGain.veto, true);
  assert.deepEqual([...CATALOGUE.bondGain.fields], ['id', 'v', 'by', 'reason']);
  assert.equal(CATALOGUE.status.relay, true);
  assert.equal(CATALOGUE.status.veto, true);
  assert.deepEqual([...CATALOGUE.status.fields], ['id', 'ail', 'by']);
  assert.equal(CATALOGUE.heal.relay, true);
  assert.equal(CATALOGUE.heal.veto, true);
  assert.deepEqual([...CATALOGUE.heal.fields], ['id', 'v', 'by', 'kind']);
  for (const name of ['duelEnd', 'catch', 'trade', 'levelUp', 'break', 'duelStart', 'siteFound']) {
    assert.equal(CATALOGUE[name].source, 'fx', name);
  }
  assert.deepEqual(PRIORITY, { first: -100, early: -10, normal: 0, late: 10, last: 100 });
  assert.ok(Object.isFrozen(PRIORITY));
});

test('FX_EVENTS targets are valid and exclude dmg/ko', () => {
  assert.ok(Object.isFrozen(FX_EVENTS));
  assert.equal(FX_EVENTS.dmg, undefined);
  assert.equal(FX_EVENTS.ko, undefined);
  for (const name of Object.values(FX_EVENTS)) {
    assert.ok(isEventName(name), name);
    assert.equal(CATALOGUE[name].source, 'fx', name);
  }
  assert.deepEqual([...Object.keys(FX_EVENTS)].sort(), ['break', 'catch', 'disc', 'duel', 'duelEnd', 'lvl', 'trade']);
});

test('isEventName uses own keys only', () => {
  assert.equal(isEventName('dmg'), true);
  assert.equal(isEventName('siteFound'), true);
  assert.equal(isEventName('__proto__'), false);
  assert.equal(isEventName('constructor'), false);
  assert.equal(isEventName('prototype'), false);
  assert.equal(isEventName('toString'), false);
  assert.equal(isEventName('nope'), false);
  assert.equal(isEventName(''), false);
  assert.equal(isEventName(null), false);
  assert.equal(isEventName(1), false);
});

test('eventFromFx maps fx kinds and returns null without allocation otherwise', () => {
  const cases = {
    duel: 'duelStart',
    duelEnd: 'duelEnd',
    catch: 'catch',
    disc: 'siteFound',
    lvl: 'levelUp',
    break: 'break',
    trade: 'trade',
  };
  for (const [k, name] of Object.entries(cases)) {
    const fx = { k, x: 1 };
    const ev = eventFromFx(fx);
    assert.deepEqual(ev, { name, payload: fx });
    assert.equal(ev.payload, fx);
  }
  for (const k of ['dmg', 'ko', 'txt', 'feed', 'stat', 'boom', '__proto__', 'constructor']) {
    assert.equal(eventFromFx({ k }), null, k);
  }
  assert.equal(eventFromFx(null), null);
  assert.equal(eventFromFx(undefined), null);
  assert.equal(eventFromFx({}), null);
  assert.equal(eventFromFx('duel'), null);
});

test('busOf is a lazy per-world record off the world object', () => {
  assert.equal(busOf(null), null);
  assert.equal(busOf(undefined), null);
  assert.equal(busOf(42), null);
  assert.equal(busOf('w'), null);
  const world = {};
  const bus = busOf(world);
  assert.equal(typeof bus, 'object');
  assert.equal(busOf(world), bus);
  assert.deepEqual(Object.keys(world), []);
  assert.equal(Object.getOwnPropertyNames(world).length, 0);
});

test('no-op default returns the same payload with vetoed false and no world writes', () => {
  let randCalls = 0;
  const world = {
    rand() {
      randCalls++;
      return 0;
    },
  };
  const keysBefore = Object.keys(world).slice();
  const payload = { a: 1, q: 2, v: 3, e: 4, c: 5 };
  const r = busEmit(world, 'dmg', payload);
  assert.equal(r.name, 'dmg');
  assert.equal(r.vetoed, false);
  assert.equal(r.payload, payload);
  assert.equal(busEmit(world, 'unknown', payload).payload, payload);
  assert.equal(busEmit(world, 'unknown', payload).vetoed, false);
  assert.equal(busEmit(null, 'dmg', payload).payload, payload);
  assert.equal(busEmit(null, 'dmg', payload).vetoed, false);
  assert.equal(busEmitFx(world, { k: 'txt' }), null);
  assert.equal(busEmitFx(world, { k: 'dmg' }), null);
  assert.equal(busEmitFx(world, { k: 'ko' }), null);
  assert.deepEqual(Object.keys(world), keysBefore);
  assert.equal(randCalls, 0);
});

test('listeners run by priority then registration sequence', () => {
  const world = {};
  const seen = [];
  busOn(world, 'dmg', () => seen.push('late'), { priority: PRIORITY.late });
  busOn(world, 'dmg', () => seen.push('first'), { priority: PRIORITY.first });
  busOn(world, 'dmg', () => seen.push('normal-1'));
  busOn(world, 'dmg', () => seen.push('early'), { priority: PRIORITY.early });
  busOn(world, 'dmg', () => seen.push('normal-2'), { priority: PRIORITY.normal });
  busOn(world, 'dmg', () => seen.push('last'), { priority: PRIORITY.last });
  busEmit(world, 'dmg', {});
  assert.deepEqual(seen, ['first', 'early', 'normal-1', 'normal-2', 'late', 'last']);
});

test('relay chain replaces payload without mutating the original', () => {
  const world = {};
  const original = { id: 'p1', v: 10 };
  const seen = [];
  busOn(world, 'heal', p => {
    seen.push(p.v);
    return { ...p, v: p.v + 5 };
  });
  busOn(world, 'heal', p => {
    seen.push(p.v);
    return { ...p, v: p.v * 2 };
  });
  busOn(world, 'heal', p => {
    seen.push(p.v);
    return true;
  });
  const r = busEmit(world, 'heal', original);
  assert.deepEqual(seen, [10, 15, 30]);
  assert.equal(r.vetoed, false);
  assert.equal(r.payload.v, 30);
  assert.equal(original.v, 10);
});

test('veto short-circuits the chain; true and undefined continue unchanged', () => {
  const world = {};
  const calls = [];
  busOn(world, 'dmg', p => {
    calls.push('a');
    return true;
  });
  busOn(world, 'dmg', p => {
    calls.push('b');
    return false;
  });
  busOn(world, 'dmg', () => {
    calls.push('c');
  });
  const payload = { v: 7 };
  const r = busEmit(world, 'dmg', payload);
  assert.deepEqual(calls, ['a', 'b']);
  assert.equal(r.vetoed, true);
  assert.equal(r.payload, payload);
});

test('once listener is removed before it runs', () => {
  const world = {};
  let calls = 0;
  let countInside = -1;
  busOn(
    world,
    'ko',
    () => {
      calls++;
      countInside = busListenerCount(world, 'ko');
    },
    { once: true },
  );
  assert.equal(busHas(world, 'ko'), true);
  busEmit(world, 'ko', { id: 'x' });
  assert.equal(calls, 1);
  assert.equal(countInside, 0);
  assert.equal(busHas(world, 'ko'), false);
  busEmit(world, 'ko', { id: 'x' });
  assert.equal(calls, 1);
});

test('unsubscribe, busOff, busClear, count and has', () => {
  const world = {};
  const fnA = () => {};
  const fnB = () => {};
  const subA = busOn(world, 'dmg', fnA);
  const subA2 = busOn(world, 'dmg', fnA);
  busOn(world, 'dmg', fnB);
  busOn(world, 'heal', fnA);
  assert.equal(busListenerCount(world, 'dmg'), 3);
  assert.equal(busListenerCount(world, 'heal'), 1);
  assert.equal(busHas(world, 'dmg'), true);
  assert.equal(busHas(world, 'ko'), false);
  subA();
  subA();
  assert.equal(busListenerCount(world, 'dmg'), 2);
  assert.equal(busOff(world, 'dmg', fnA), true);
  assert.equal(busOff(world, 'dmg', fnA), false);
  assert.equal(busListenerCount(world, 'dmg'), 1);
  subA2();
  assert.equal(busListenerCount(world, 'dmg'), 1);
  busClear(world);
  assert.equal(busListenerCount(world, 'dmg'), 0);
  assert.equal(busListenerCount(world, 'heal'), 0);
  assert.equal(busHas(world, 'dmg'), false);
  assert.equal(busOff(world, 'dmg', fnB), false);
  const noop = busOn(world, 'nope', fnA);
  assert.equal(typeof noop, 'function');
  noop();
  busOn(world, 'dmg', 'not-a-function');
  assert.equal(busListenerCount(world, 'dmg'), 0);
  assert.equal(busListenerCount(null, 'dmg'), 0);
  assert.equal(busListenerCount(world, '__proto__'), 0);
  assert.equal(busHas(world, '__proto__'), false);
});

test('a throwing listener is dropped and later listeners still run', () => {
  const world = {};
  const calls = [];
  const thrower = () => {
    calls.push('throw');
    throw new Error('boom');
  };
  busOn(world, 'status', thrower, { priority: -1 });
  busOn(world, 'status', p => {
    calls.push('after');
    return { ...p, seen: true };
  });
  const r = busEmit(world, 'status', { id: 'p', ail: 'brn', by: 'x' });
  assert.deepEqual(calls, ['throw', 'after']);
  assert.equal(r.vetoed, false);
  assert.equal(r.payload.seen, true);
  assert.equal(busListenerCount(world, 'status'), 1);
  busEmit(world, 'status', {});
  assert.deepEqual(calls, ['throw', 'after', 'after']);
});

test('two worlds keep isolated listener lists', () => {
  const w1 = {};
  const w2 = {};
  const seen = [];
  busOn(w1, 'dmg', () => seen.push('w1'));
  busEmit(w1, 'dmg', {});
  busEmit(w2, 'dmg', {});
  assert.deepEqual(seen, ['w1']);
  assert.equal(busHas(w1, 'dmg'), true);
  assert.equal(busHas(w2, 'dmg'), false);
  busClear(w1);
  assert.equal(busHas(w1, 'dmg'), false);
});

test('re-entrant emit sees the live list while the outer emit keeps its snapshot', () => {
  const world = {};
  const order = [];
  let nestedResult = null;
  busOn(world, 'dmg', () => {
    order.push('outer-a');
    busOn(world, 'dmg', () => order.push('added'));
    nestedResult = busEmit(world, 'heal', { v: 1 });
    order.push('outer-a-end');
  });
  busOn(world, 'heal', p => {
    order.push('nested-heal');
    return { ...p, healed: true };
  });
  busOn(world, 'dmg', () => {
    order.push('outer-b');
  });
  busEmit(world, 'dmg', {});
  assert.deepEqual(order, ['outer-a', 'nested-heal', 'outer-a-end', 'outer-b']);
  assert.equal(nestedResult.vetoed, false);
  assert.equal(nestedResult.payload.healed, true);
  assert.equal(busListenerCount(world, 'dmg'), 3);
  order.length = 0;
  busEmit(world, 'dmg', {});
  assert.deepEqual(order, ['outer-a', 'nested-heal', 'outer-a-end', 'outer-b', 'added']);
});

test('busEmitFx maps fx payloads and passes listeners the fx object', () => {
  const world = {};
  const fx = { k: 'lvl', x: 3, y: 4 };
  let got = null;
  busOn(world, 'levelUp', p => {
    got = p;
  });
  const r = busEmitFx(world, fx);
  assert.equal(got, fx);
  assert.equal(r.name, 'levelUp');
  assert.equal(r.vetoed, false);
  assert.equal(r.payload, fx);
  assert.equal(busEmitFx(world, { k: 'trade', a: 1 }).name, 'trade');
  assert.equal(busEmitFx(world, { k: 'dmg' }), null);
});

test('bus operations never draw world.rand and never add world keys', () => {
  let randCalls = 0;
  const world = {
    seed: 7,
    rand() {
      randCalls++;
      return 0.5;
    },
  };
  const keysBefore = Object.keys(world).slice();
  const sub = busOn(world, 'dmg', p => p);
  busOn(world, 'dmg', p => ({ ...p, v: 1 }), { once: true });
  busEmit(world, 'dmg', { a: 1, q: 1, v: 2, e: 1, c: 1 });
  busEmitFx(world, { k: 'catch' });
  busEmitFx(world, { k: 'ko' });
  busHas(world, 'dmg');
  busListenerCount(world, 'dmg');
  busOff(world, 'dmg', () => {});
  sub();
  busClear(world);
  assert.equal(randCalls, 0);
  assert.deepEqual(Object.keys(world), keysBefore);
  assert.equal(world.seed, 7);
});
