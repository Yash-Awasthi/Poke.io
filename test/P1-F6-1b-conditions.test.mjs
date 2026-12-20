import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONDITION_VERSION,
  BUILTIN_CONDITIONS,
  HOOK_NAMES,
  defineCondition,
  registerCondition,
  getCondition,
  createConditionSet,
  conditionOrder,
  serializeConditions,
  restoreConditions,
} from '../shared/conditions.js';

test('builtin conditions and hooks are declarative and frozen', () => {
  assert.equal(CONDITION_VERSION, 1);
  assert.deepEqual([...HOOK_NAMES], ['onStart', 'onRestart', 'onTick', 'onEnd', 'onModifyStat']);
  const ids = ['burn', 'poison', 'paralysis', 'freeze', 'sleep', 'tether', 'mark', 'zone-aura'];
  assert.deepEqual(Object.keys(BUILTIN_CONDITIONS).sort(), ids.slice().sort());
  for (const id of ids) {
    const def = BUILTIN_CONDITIONS[id];
    assert.equal(def.id, id);
    assert.equal(def.duration, null);
    assert.equal(def.tickOrder, 0);
    assert.ok(Object.isFrozen(def));
    assert.ok(Object.isFrozen(def.flags));
    for (const hook of HOOK_NAMES) assert.equal(def[hook], undefined);
  }
  for (const id of ids.slice(0, 5)) assert.equal(BUILTIN_CONDITIONS[id].fallback, true);
  assert.equal(BUILTIN_CONDITIONS.tether.fallback, undefined);
  assert.equal(BUILTIN_CONDITIONS.tether.linkedId, 'tether');
  assert.equal(getCondition('burn'), BUILTIN_CONDITIONS.burn);
  assert.equal(getCondition(BUILTIN_CONDITIONS, 'mark'), BUILTIN_CONDITIONS.mark);
  assert.equal(getCondition('missing'), null);
  assert.ok(Object.isFrozen(BUILTIN_CONDITIONS));
});

test('defineCondition validates fields and coded problems', () => {
  assert.equal(defineCondition({}).code, 'CONDITION_ID');
  assert.equal(defineCondition({ id: '   ' }).code, 'CONDITION_ID');
  assert.equal(defineCondition({ id: 'x', duration: -1 }).code, 'CONDITION_DURATION');
  assert.equal(defineCondition({ id: 'x', duration: Infinity }).code, 'CONDITION_DURATION');
  assert.equal(defineCondition({ id: 'x', duration: '2' }).code, 'CONDITION_DURATION');
  assert.equal(defineCondition({ id: 'x', onTick: 5 }).code, 'CONDITION_HOOK');
  assert.equal(defineCondition({ id: 'x', stack: 'nope' }).code, 'CONDITION_STACK');
  assert.equal(defineCondition({ id: 'x', maxStacks: 0 }).code, 'CONDITION_MAX_STACKS');
  assert.equal(defineCondition({ id: 'x', tickOrder: 1.5 }).code, 'CONDITION_TICK_ORDER');
  assert.equal(defineCondition({ id: 'x', flags: [1] }).code, 'CONDITION_FLAGS');
  assert.equal(defineCondition({ id: 'x', linkedId: '' }).code, 'CONDITION_LINKED');
  assert.throws(
    () => defineCondition({ id: 'x', duration: 'bad' }, { strict: true }),
    error => error.code === 'CONDITION_DURATION' && error.field === 'duration',
  );
  const def = defineCondition({
    id: 'custom',
    duration: 0,
    stack: 'stack',
    maxStacks: 3,
    tickOrder: -2,
    flags: ['a'],
    linkedId: 'other',
  });
  assert.ok(Object.isFrozen(def));
  assert.equal(def.duration, null);
  assert.equal(def.stack, 'stack');
  assert.equal(def.maxStacks, 3);
  assert.equal(def.tickOrder, -2);
  assert.equal(def.linkedId, 'other');
  assert.ok(Object.isFrozen(def.flags));
  assert.equal(defineCondition('other', { duration: 4 }).duration, 4);
});

test('registerCondition copies the table without mutation', () => {
  const next = registerCondition(BUILTIN_CONDITIONS, { id: 'regen', duration: 3, onTick() {} });
  assert.notEqual(next, BUILTIN_CONDITIONS);
  assert.ok(Object.isFrozen(next));
  assert.ok(Object.isFrozen(next.regen));
  assert.equal(next.regen.duration, 3);
  assert.equal(getCondition(next, 'regen').duration, 3);
  assert.equal(getCondition(BUILTIN_CONDITIONS, 'regen'), null);
  assert.equal(registerCondition({}, { id: '', duration: 1 }).code, 'CONDITION_ID');
});

test('add start/restart and refresh/replace/stack modes', () => {
  const events = [];
  const table = {
    refresh: defineCondition({
      id: 'refresh',
      duration: 5,
      onStart(instance, ctx) {
        events.push(['start', instance.id, ctx.tag]);
      },
      onRestart() {
        events.push(['restart', 'refresh']);
      },
    }),
    replace: defineCondition({
      id: 'replace',
      duration: 5,
      stack: 'replace',
      onRestart() {
        events.push(['restart', 'replace']);
      },
    }),
    stack: defineCondition({
      id: 'stack',
      duration: 5,
      stack: 'stack',
      maxStacks: 3,
      onRestart() {
        events.push(['restart', 'stack']);
      },
    }),
  };
  const set = createConditionSet({ table });
  const first = set.add('p1', 'refresh', { source: 's', data: { n: 1 }, ctx: { tag: 't1' } });
  assert.equal(first.ok, true);
  assert.equal(first.started, 'onStart');
  assert.equal(first.instance.elapsed, 0);
  assert.equal(first.instance.remaining, 5);
  assert.deepEqual(first.instance.data, { n: 1 });
  set.tick(2);
  assert.equal(first.instance.elapsed, 2);
  assert.equal(first.instance.remaining, 3);
  const restarted = set.add('p1', 'refresh', { source: 's2' });
  assert.equal(restarted.started, 'onRestart');
  assert.equal(restarted.instance, first.instance);
  assert.equal(restarted.instance.elapsed, 0);
  assert.equal(restarted.instance.remaining, 5);
  assert.equal(restarted.instance.source, 's2');

  set.add('p2', 'replace', { duration: 4 });
  set.tick(1);
  const replaced = set.add('p2', 'replace');
  assert.equal(replaced.started, 'onRestart');
  assert.equal(replaced.instance.elapsed, 1);
  assert.equal(replaced.instance.remaining, 4);

  const stacked = set.add('p3', 'stack');
  assert.equal(stacked.instance.stacks, 1);
  set.add('p3', 'stack');
  assert.equal(stacked.instance.stacks, 2);
  set.add('p3', 'stack');
  set.add('p3', 'stack');
  assert.equal(stacked.instance.stacks, 3);

  assert.deepEqual(events, [
    ['start', 'refresh', 't1'],
    ['restart', 'refresh'],
    ['restart', 'replace'],
    ['restart', 'stack'],
    ['restart', 'stack'],
    ['restart', 'stack'],
  ]);
});

test('tick order, expiry, emit records and remove reasons', () => {
  const log = [];
  const emitted = [];
  const table = {
    slow: defineCondition({
      id: 'slow',
      duration: 2,
      tickOrder: 5,
      onTick(instance, dt, ctx) {
        log.push(['tick', instance.id, instance.target, dt, ctx.k]);
      },
      onEnd(instance, reason) {
        log.push(['end', instance.id, instance.target, reason]);
      },
    }),
    fast: defineCondition({
      id: 'fast',
      duration: 2,
      tickOrder: -1,
      onTick(instance) {
        log.push(['tick', instance.id, instance.target]);
      },
      onEnd(instance, reason) {
        log.push(['end', instance.id, instance.target, reason]);
      },
    }),
  };
  const set = createConditionSet({ table, emit: record => emitted.push(record) });
  set.add('b', 'slow');
  set.add('a', 'slow');
  set.add('z', 'fast');
  set.add('a', 'fast');
  log.length = 0;
  emitted.length = 0;
  assert.equal(set.tick(1, { k: 'x' }), 0);
  assert.deepEqual(
    log.map(entry => `${entry[0]}:${entry[1]}:${entry[2]}`),
    ['tick:fast:a', 'tick:fast:z', 'tick:slow:a', 'tick:slow:b'],
  );
  assert.deepEqual(
    emitted.map(record => `${record.kind}:${record.id}:${record.target}`),
    ['tick:fast:a', 'tick:fast:z', 'tick:slow:a', 'tick:slow:b'],
  );
  assert.equal(set.modifyStat('missing', 'atk', 10), 10);
  assert.equal(set.tick(1, { k: 'y' }), 4);
  assert.equal(set.list().length, 0);
  assert.equal(set.has('a', 'fast'), false);
  assert.ok(log.some(entry => entry[0] === 'end' && entry[3] === 'expired'));

  const removed = createConditionSet({ table });
  removed.add('t', 'slow');
  assert.equal(removed.remove('t', 'slow', 'dispelled'), true);
  assert.equal(removed.remove('t', 'slow'), false);
  assert.deepEqual(
    conditionOrder([
      { id: 'b', target: 1, tickOrder: 1 },
      { id: 'a', target: 2, tickOrder: 0 },
    ]),
    [
      { id: 'a', target: 2, tickOrder: 0 },
      { id: 'b', target: 1, tickOrder: 1 },
    ],
  );
});

test('modifyStat sums deterministically and contains handler errors', () => {
  const seen = [];
  const table = {
    a: defineCondition({
      id: 'a',
      tickOrder: 2,
      onModifyStat(instance, stat, value, ctx) {
        seen.push([instance.id, stat, value, ctx.n]);
        return 1;
      },
    }),
    b: defineCondition({
      id: 'b',
      tickOrder: 1,
      onModifyStat() {
        return 2;
      },
    }),
    boom: defineCondition({
      id: 'boom',
      onModifyStat() {
        throw new Error('bad');
      },
      onEnd(instance, reason) {
        seen.push(['end', instance.id, reason]);
      },
    }),
  };
  const set = createConditionSet({ table });
  assert.equal(set.modifyStat('p', 'atk', 10), 10);
  set.add('p', 'a');
  set.add('p', 'b');
  set.add('p', 'boom');
  assert.equal(set.modifyStat('p', 'atk', 10, { n: 7 }), 13);
  assert.equal(set.has('p', 'boom'), false);
  assert.deepEqual(seen, [
    ['end', 'boom', 'error'],
    ['a', 'atk', 10, 7],
  ]);
});

test('linked pairs mirror and end symmetrically', () => {
  const starts = [];
  const ends = [];
  const table = {
    tether: defineCondition({
      id: 'tether',
      duration: 2,
      linkedId: 'tether',
      onStart(instance) {
        starts.push([instance.target, instance.id, instance.source]);
      },
      onEnd(instance, reason) {
        ends.push([instance.target, instance.id, reason]);
      },
    }),
  };
  const set = createConditionSet({ table });
  const added = set.add('victim', 'tether', { source: 'caster', linkedTarget: 'caster' });
  assert.equal(added.ok, true);
  const primary = set.get('victim', 'tether');
  const pair = set.get('caster', 'tether');
  assert.ok(primary && pair);
  assert.equal(primary.linked, true);
  assert.equal(pair.linked, true);
  assert.equal(primary.source, 'caster');
  assert.equal(pair.source, 'victim');
  assert.deepEqual(starts, [
    ['victim', 'tether', 'caster'],
    ['caster', 'tether', 'victim'],
  ]);
  assert.equal(set.remove('caster', 'tether', 'broken'), true);
  assert.equal(set.has('victim', 'tether'), false);
  assert.equal(set.has('caster', 'tether'), false);
  assert.deepEqual(ends, [
    ['caster', 'tether', 'broken'],
    ['victim', 'tether', 'broken'],
  ]);
  ends.length = 0;
  set.add('v2', 'tether', { source: 'c2', linkedTarget: 'c2' });
  assert.equal(set.tick(2), 2);
  assert.equal(set.list().length, 0);
  assert.equal(ends.length, 2);
  assert.ok(ends.every(entry => entry[2] === 'expired'));
});

test('tick handler errors end only the failing condition', () => {
  const ended = [];
  const table = {
    badTick: defineCondition({
      id: 'badTick',
      duration: 5,
      onTick() {
        throw new Error('boom');
      },
      onEnd(instance, reason) {
        ended.push([instance.id, reason]);
      },
    }),
    good: defineCondition({
      id: 'good',
      duration: 5,
      onTick(instance) {
        ended.push(['tick', instance.id]);
      },
    }),
  };
  const set = createConditionSet({ table });
  set.add('p', 'badTick');
  set.add('p', 'good');
  assert.equal(set.tick(1), 1);
  assert.equal(set.has('p', 'badTick'), false);
  assert.equal(set.has('p', 'good'), true);
  assert.deepEqual(ended, [
    ['badTick', 'error'],
    ['tick', 'good'],
  ]);
  const badStart = createConditionSet({
    table: {
      x: defineCondition({
        id: 'x',
        onStart() {
          throw new Error('nope');
        },
        onEnd(instance, reason) {
          ended.push([instance.id, reason]);
        },
      }),
    },
  });
  const attempt = badStart.add('t', 'x');
  assert.equal(attempt.ok, false);
  assert.equal(attempt.started, 'onStart');
  assert.equal(badStart.has('t', 'x'), false);
  assert.deepEqual(ended.at(-1), ['x', 'error']);
});

test('serialize/restore roundtrip is exact and rejects malformed state', () => {
  let starts = 0;
  const table = {
    burn: defineCondition({
      id: 'burn',
      duration: 10,
      tickOrder: 2,
      onStart() {
        starts += 1;
      },
    }),
    aura: defineCondition({ id: 'aura', duration: null, flags: ['zone'] }),
  };
  const set = createConditionSet({ table });
  set.add('p', 'burn', { source: 's', data: { a: [1, 2] } });
  set.add(2, 'aura', { source: null });
  set.tick(2);
  assert.equal(starts, 1);
  const snapshot = set.serialize();
  assert.deepEqual(snapshot, serializeConditions(set));
  assert.equal(snapshot.v, 1);
  assert.deepEqual(
    snapshot.items.map(item => [item.id, item.target]),
    [
      ['aura', 2],
      ['burn', 'p'],
    ],
  );
  assert.deepEqual(JSON.parse(JSON.stringify(snapshot)), snapshot);

  const restored = createConditionSet({ table });
  assert.equal(restoreConditions(restored, JSON.parse(JSON.stringify(snapshot))), true);
  assert.equal(starts, 1);
  const burn = restored.get('p', 'burn');
  assert.equal(burn.elapsed, 2);
  assert.equal(burn.remaining, 8);
  assert.equal(burn.source, 's');
  assert.deepEqual(burn.data, { a: [1, 2] });
  assert.equal(restored.get(2, 'aura').remaining, null);
  assert.deepEqual(
    restored.list().map(item => [item.id, item.target]),
    [
      ['aura', 2],
      ['burn', 'p'],
    ],
  );

  assert.equal(restored.restore({ v: 2, items: [] }), false);
  assert.equal(restored.restore({ v: 1, items: 'bad' }), false);
  assert.equal(restored.restore({ v: 1, items: [{ id: 'burn' }] }), false);
  assert.equal(
    restored.restore({
      v: 1,
      items: [{ id: 'unknown', target: 'p', source: null, elapsed: 0, remaining: null, stacks: 1, data: null, tickOrder: 0 }],
    }),
    false,
  );
  assert.equal(restored.has('p', 'burn'), true);

  assert.equal(restored.clear(), 2);
  assert.equal(restored.list().length, 0);
  assert.deepEqual(restored.serialize(), { v: 1, items: [] });
});

test('empty set is a complete no-op', () => {
  const records = [];
  const set = createConditionSet({ emit: record => records.push(record) });
  assert.equal(set.tick(1), 0);
  assert.equal(set.modifyStat('nobody', 'atk', 42), 42);
  assert.equal(set.remove('nobody', 'burn'), false);
  assert.equal(set.has('nobody', 'burn'), false);
  assert.equal(set.get('nobody', 'burn'), null);
  assert.deepEqual(set.list(), []);
  assert.equal(set.clear(), 0);
  assert.deepEqual(records, []);
  const empty = createConditionSet({ table: {} });
  assert.equal(empty.add('p', 'burn').ok, false);
  assert.equal(empty.add('', 'burn').ok, false);
});
