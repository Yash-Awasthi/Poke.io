import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldConditions } from '../shared/world/conditions.js';
import { BUILTIN_CONDITIONS, defineCondition } from '../shared/conditions.js';
import registry, { init, tick, input, snapshot, registryOf, activeConditions, conditionLines } from '../shared/features/condition-registry.js';
import { busEmit, busListenerCount } from '../shared/event-bus.js';

function baseWorld(opts = {}) {
  return class Base {
    constructor() {
      this.opts = opts;
      this.fx = [];
      Object.defineProperty(this, 'rand', {
        value: () => {
          throw new Error('conditions must not draw world RNG');
        },
        enumerable: false,
      });
    }
  };
}

test('mixin lifecycle, ticking, stat modifier and serializable state', () => {
  const log = [];
  const shield = defineCondition({
    id: 'shield',
    duration: 4,
    stack: 'stack',
    maxStacks: 3,
    onStart(instance) {
      log.push(['start', instance.id]);
    },
    onTick(instance, dt) {
      log.push(['tick', instance.id, dt]);
    },
    onEnd(instance, reason) {
      log.push(['end', instance.id, reason]);
    },
    onModifyStat(instance, stat) {
      return stat === 'def' ? 2 : 0;
    },
  });
  const World = WorldConditions(baseWorld({ conditions: [shield] }));
  const world = new World();
  init(world);
  const p = { id: 7 };
  assert.equal(Object.keys(world).includes('conditionSet'), false);
  assert.equal(Object.getOwnPropertyDescriptor(world, 'conditionSet').enumerable, false);
  assert.equal(world.addCondition({ id: null }, 'shield').c, 'bad-target');
  assert.equal(world.addCondition(p, 'missing').c, 'unknown-condition');
  assert.equal(world.hasCondition(p, 'shield'), false);
  assert.equal(world.tickConditions(1), 0);
  const added = world.addCondition(p, 'shield', { source: 7, duration: 4 });
  assert.equal(added.ok, true);
  assert.equal(added.started, 'onStart');
  assert.ok(added.instance);
  assert.equal(world.hasCondition(7, 'shield'), true);
  assert.equal(world.modifyStatByConditions(p, 'def', 10), 12);
  assert.equal(world.getCondition(p, 'shield').remaining, 4);
  const copies = world.listConditions(p);
  assert.equal(copies.length, 1);
  assert.notEqual(copies[0], added.instance);
  assert.equal(world.tickConditions(1), 1);
  assert.equal(world.getCondition(p, 'shield').remaining, 3);
  const restarted = world.addCondition(p, 'shield');
  assert.equal(restarted.started, 'onRestart');
  assert.equal(restarted.instance.stacks, 2);
  assert.equal(world.removeCondition(p, 'shield', 'cleared'), true);
  assert.equal(world.removeCondition(p, 'shield'), false);
  assert.deepEqual(log.filter(entry => entry[0] === 'end').at(-1), ['end', 'shield', 'cleared']);
  assert.equal(world.conditionState().items.length, 0);

  world.addCondition(p, 'tether', { source: 9, duration: 5 });
  world.tickConditions(1);
  const state = world.conditionState();
  assert.equal(state.v, 1);
  const roundtrip = JSON.parse(JSON.stringify(state));
  const restoredWorld = new World();
  init(restoredWorld);
  assert.equal(restoredWorld.restoreConditions(roundtrip), true);
  assert.equal(restoredWorld.hasCondition(p, 'tether'), true);
  assert.equal(restoredWorld.getCondition(p, 'tether').remaining, 4);
  assert.equal(restoredWorld.restoreConditions({ v: 1, items: 'bad' }), false);
});

test('feature init installs non-enumerable fallback methods without mixin', () => {
  class Plain {
    constructor(opts) {
      this.opts = opts || {};
      this.fx = [];
    }
  }
  const world = new Plain();
  const before = Object.keys(world);
  init(world);
  const names = ['addCondition', 'removeCondition', 'hasCondition', 'getCondition', 'listConditions', 'tickConditions', 'modifyStatByConditions', 'conditionState', 'restoreConditions'];
  for (const name of names) {
    const desc = Object.getOwnPropertyDescriptor(world, name);
    assert.ok(desc, `${name} installed`);
    assert.equal(desc.enumerable, false);
    assert.equal(typeof desc.value, 'function');
  }
  assert.deepEqual(Object.keys(world), before);
  assert.equal(world.getCondition(3, 'tether'), null);
  assert.equal(world.addCondition(3, 'tether', { duration: 2 }).ok, true);
  assert.equal(world.hasCondition(3, 'tether'), true);
  assert.equal(world.listConditions(3).length, 1);
  assert.equal(world.tickConditions(1), 1);
  assert.equal(world.removeCondition(3, 'tether'), true);
  assert.equal(world.hasCondition(3, 'tether'), false);
  assert.equal(world.conditionState().items.length, 0);
  assert.equal(world.restoreConditions({ v: 1, items: [] }), true);
});

test('registry table caps custom definitions and never auto-applies fallback ailments', () => {
  const defs = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, duration: 2 }));
  class Plain {
    constructor() {
      this.opts = { conditions: defs };
      this.fx = [];
    }
  }
  const world = new Plain();
  init(world);
  const info = registryOf(world);
  assert.ok(info.tableIds.length <= 32);
  assert.ok(info.tableIds.includes('tether'));
  assert.ok(info.tableIds.includes('c0'));
  assert.equal(info.active, 0);
  assert.equal(activeConditions(world, { id: 5 }).length, 0);
  assert.equal(snapshot(world, { id: 5 }), undefined);
  for (const id of ['burn', 'poison', 'paralysis', 'freeze', 'sleep']) {
    assert.equal(BUILTIN_CONDITIONS[id].fallback, true);
    assert.equal(world.hasCondition(5, id), false);
  }
});

test('input applies, clamps, clears and reports unknown requests', () => {
  const World = WorldConditions(baseWorld());
  const world = new World();
  init(world);
  const p = { id: 5 };
  assert.equal(snapshot(world, p), undefined);
  assert.equal(registryOf(world).active, 0);
  input(world, p, { f: 'condition-registry', op: 'apply', id: 'tether', dur: 4 });
  assert.deepEqual(world.fx.at(-1), { k: 'txt', id: 5, s: 'Condition: tether started' });
  assert.deepEqual(snapshot(world, p), { rows: [['tether', 4, 1, 5]], n: 1 });
  assert.ok(JSON.stringify(snapshot(world, p)).length <= 2048);
  assert.deepEqual(conditionLines(world, p), ['tether 4s']);
  assert.equal(tick(world, 1), 1);
  assert.deepEqual(snapshot(world, p).rows, [['tether', 3, 1, 5]]);
  assert.equal(registryOf(world).active, 1);
  input(world, p, { f: 'condition-registry', op: 'apply', id: 'mark', dur: 100 });
  assert.equal(snapshot(world, p).rows.find(row => row[0] === 'mark')[1], 30);
  input(world, p, { f: 'condition-registry', op: 'apply', id: 'burn', dur: 3 });
  assert.equal(world.fx.at(-1).s, 'Condition: unknown');
  input(world, p, { f: 'condition-registry', op: 'apply', id: 'zone-aura', target: 6 });
  assert.equal(world.fx.at(-1).s, 'Condition: unknown');
  input(world, p, { f: 'condition-registry', op: 'apply', id: 'mark', dur: 'bad' });
  assert.equal(world.fx.at(-1).s, 'Condition: unknown');
  assert.equal(snapshot(world, p).n, 2);
  input(world, p, { f: 'condition-registry', op: 'clear', id: 'mark' });
  assert.equal(world.fx.at(-1).s, 'Condition: mark cleared');
  assert.equal(snapshot(world, p).n, 1);
  input(world, p, { f: 'condition-registry', op: 'nope' });
  assert.equal(world.fx.at(-1).s, 'Condition: unknown');
  input(world, p, { f: 'condition-registry', op: 'clear' });
  assert.equal(world.hasCondition(p, 'tether'), false);
  assert.equal(snapshot(world, p), undefined);

  class Debug {
    constructor() {
      this.opts = { conditionsDebug: true };
      this.fx = [];
    }
  }
  const debug = new Debug();
  init(debug);
  assert.deepEqual(snapshot(debug, { id: 1 }), { rows: [], n: 0 });
  assert.equal(registry.id, 'condition-registry');
});

test('expiry and bus cleanup end conditions once with the proper reason', () => {
  const log = [];
  const mark = defineCondition({
    id: 'mark',
    duration: 5,
    onEnd(instance, reason) {
      log.push([instance.target, reason]);
    },
  });
  const World = WorldConditions(baseWorld({ conditions: [mark] }));
  const world = new World();
  init(world);
  assert.equal(busListenerCount(world, 'duelEnd'), 1);
  assert.equal(busListenerCount(world, 'ko'), 1);
  assert.equal(busListenerCount(world, 'duelStart'), 1);
  init(world);
  assert.equal(busListenerCount(world, 'ko'), 1);
  const p1 = { id: 1 };
  const p2 = { id: 2 };
  world.addCondition(p1, 'mark', { duration: 5 });
  busEmit(world, 'ko', { id: 1, by: 2, wild: false, boss: false, sp: 0 });
  assert.equal(world.hasCondition(p1, 'mark'), false);
  assert.deepEqual(log.at(-1), [1, 'ko']);
  busEmit(world, 'ko', { id: { bad: true } });
  world.addCondition(p2, 'mark', { duration: 5 });
  busEmit(world, 'duelEnd', { k: 'duelEnd', id: 2, by: 2 });
  assert.equal(world.hasCondition(p2, 'mark'), false);
  assert.deepEqual(log.at(-1), [2, 'duelEnd']);
  world.addCondition(p1, 'tether', { duration: 5 });
  world.addCondition(p1, 'mark', { duration: 5 });
  world.addCondition(p1, 'burn');
  world.addCondition(p2, 'mark', { duration: 5 });
  busEmit(world, 'duelStart', { k: 'duel', a: 1, id: 1, to: 2, other: 2, w: 2 });
  assert.equal(world.hasCondition(p1, 'tether'), false);
  assert.equal(world.hasCondition(p1, 'mark'), false);
  assert.equal(world.hasCondition(p2, 'mark'), false);
  assert.equal(world.hasCondition(p1, 'burn'), true);
  assert.ok(log.some(entry => entry[1] === 'duelStart'));
  assert.equal(world.removeCondition(p1, 'burn'), true);
  world.addCondition(p1, 'mark', { duration: 2 });
  assert.equal(world.tickConditions(1), 1);
  assert.equal(world.hasCondition(p1, 'mark'), true);
  assert.equal(world.tickConditions(2), 1);
  assert.equal(world.hasCondition(p1, 'mark'), false);
  assert.deepEqual(log.at(-1), [1, 'expired']);
});

test('empty condition set is identity and adds no world state', () => {
  const World = WorldConditions(baseWorld());
  const world = new World();
  const p = { id: 1 };
  assert.equal(world.tickConditions(1), 0);
  assert.equal(world.modifyStatByConditions(p, 'atk', 42), 42);
  assert.equal(world.removeCondition(p, 'tether'), false);
  assert.equal(world.hasCondition(p, 'tether'), false);
  assert.equal(world.getCondition(p, 'tether'), null);
  assert.deepEqual(world.listConditions(p), []);
  assert.equal(world.conditionState(), null);
  assert.equal(world.restoreConditions({ v: 1, items: [] }), true);
  assert.equal(world.restoreConditions(null), false);
  assert.equal(Object.prototype.hasOwnProperty.call(world, 'conditionSet'), false);
  assert.equal(tick(world, 1), 0);
  assert.equal(snapshot(world, p), undefined);
  init(world);
  assert.equal(Object.getOwnPropertyDescriptor(world, 'conditionSet').enumerable, false);
  assert.equal(snapshot(world, p), undefined);
});
