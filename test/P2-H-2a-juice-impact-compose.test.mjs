import test from 'node:test';
import assert from 'node:assert/strict';
import { impactOnEvent, impactDurationFor } from '../shared/features/parts/juice-pack/impact.js';
import * as stop from '../shared/features/impact-stop.js';
import * as juice from '../shared/features/juice-pack.js';

const isObject = v => (typeof v === 'object' && v !== null) || typeof v === 'function';
const ON = () => ({ hs: true, kb: true });
const KB_OFF = () => ({ hs: true, kb: false });

function mkWorld(opts) {
  const players = new Map();
  const world = {
    players,
    time: 0,
    opts: opts || {},
    randCalls: 0,
    rand() {
      this.randCalls++;
      return 0.5;
    },
  };
  return world;
}

function mkActors(world, qOver, aOver) {
  const a = { id: 'a', x: 0, y: 0, kg: 4, dead: false, ...aOver };
  const q = { id: 'q', x: 100, y: 0, kg: 4, dead: false, ...qOver };
  world.players.set('a', a);
  world.players.set('q', q);
  return { a, q };
}

function dmgEv(extra) {
  return { k: 'dmg', id: 'q', by: 'a', q: 'q', a: 'a', v: 10, e: 1, c: 0, ...extra };
}

test('impactDurationFor returns 0.065 for qualifying hits and 0 otherwise', () => {
  assert.equal(impactDurationFor(dmgEv({ c: 1 })), 0.065);
  assert.equal(impactDurationFor(dmgEv({ e: 2 })), 0.065);
  assert.ok(Number.isFinite(impactDurationFor(dmgEv({ c: 1 }))));
  assert.ok(impactDurationFor(dmgEv({ c: 1 })) <= stop.STOP.max);
  assert.equal(impactDurationFor(dmgEv({ c: 0, e: 1 })), 0);
  assert.equal(impactDurationFor(dmgEv({ c: 1, v: 0 })), 0);
  assert.equal(impactDurationFor({ k: 'break' }), 0);
  assert.equal(impactDurationFor(null), 0);
  assert.equal(impactDurationFor(undefined), 0);
});

test('legacy absent impact-stop: crit applies old 0.065/0.05 stun and kb exact', () => {
  const w = mkWorld();
  const { a, q } = mkActors(w);
  impactOnEvent(w, dmgEv({ c: 1 }), ON, isObject);
  assert.equal(q.stun, 0.065);
  assert.equal(a.stun, 0.05);
  assert.equal(q.kx, 98);
  assert.equal(q.ky, 0);
  assert.equal(w.randCalls, 0);
});

test('legacy absent impact-stop: super-effective applies same old stun and kb', () => {
  const w = mkWorld();
  const { a, q } = mkActors(w);
  impactOnEvent(w, dmgEv({ e: 2 }), ON, isObject);
  assert.equal(q.stun, 0.065);
  assert.equal(a.stun, 0.05);
  assert.equal(q.kx, 98);
  assert.equal(q.ky, 0);
});

test('legacy stun preserves existing stronger stun', () => {
  const w = mkWorld();
  const { a, q } = mkActors(w, { stun: 0.2 }, { stun: 0.15 });
  impactOnEvent(w, dmgEv({ c: 1 }), ON, isObject);
  assert.equal(q.stun, 0.2);
  assert.equal(a.stun, 0.15);
});

test('legacy dead attacker gets no attacker stun and no kb', () => {
  const w = mkWorld();
  const { a, q } = mkActors(w, {}, { dead: true });
  impactOnEvent(w, dmgEv({ c: 1 }), ON, isObject);
  assert.equal(q.stun, 0.065);
  assert.equal(a.stun, undefined);
  assert.equal(q.kx, undefined);
  assert.equal(q.ky, undefined);
});

test('hs false disables stun branch but keeps kb exact', () => {
  const w = mkWorld();
  const { a, q } = mkActors(w);
  impactOnEvent(w, dmgEv({ c: 1 }), () => ({ hs: false, kb: true }), isObject);
  assert.equal(q.stun, undefined);
  assert.equal(a.stun, undefined);
  assert.equal(q.kx, 98);
  assert.equal(q.ky, 0);
});

test('kb false keeps stun branch with no knockback', () => {
  const w = mkWorld();
  const { a, q } = mkActors(w);
  impactOnEvent(w, dmgEv({ c: 1 }), () => ({ hs: true, kb: false }), isObject);
  assert.equal(q.stun, 0.065);
  assert.equal(a.stun, 0.05);
  assert.equal(q.kx, undefined);
  assert.equal(q.ky, undefined);
});

test('non-dmg, zero value and non-qualifying hits are no-ops', () => {
  const w = mkWorld();
  const { a, q } = mkActors(w);
  impactOnEvent(w, { k: 'txt', id: 'q' }, ON, isObject);
  impactOnEvent(w, dmgEv({ c: 1, v: 0 }), ON, isObject);
  impactOnEvent(w, dmgEv({ c: 2, e: 1 }), ON, isObject);
  impactOnEvent(w, null, ON, isObject);
  assert.equal(q.stun, undefined);
  assert.equal(a.stun, undefined);
  assert.equal(q.kx, undefined);
  assert.equal(q.ky, undefined);
});

test('dead target is a no-op and never requests a freeze', () => {
  const w = mkWorld();
  stop.default.init(w);
  const { a, q } = mkActors(w, { dead: true });
  impactOnEvent(w, dmgEv({ c: 1 }), ON, isObject);
  assert.equal(q.stun, undefined);
  assert.equal(a.stun, undefined);
  assert.equal(q.kx, undefined);
  const s = stop.impactStopState(w);
  assert.equal(s.count, 0);
  assert.equal(s.left, 0);
});

test('composed mode: one juice request, zero stun, kb exact', () => {
  const w = mkWorld();
  stop.default.init(w);
  const { a, q } = mkActors(w);
  const ev = dmgEv({ c: 1 });
  impactOnEvent(w, ev, ON, isObject);
  assert.equal(q.stun, undefined);
  assert.equal(a.stun, undefined);
  assert.equal(q.kx, 98);
  assert.equal(q.ky, 0);
  const s = stop.impactStopState(w);
  assert.equal(s.count, 1);
  assert.equal(s.left, 0.065);
  assert.equal(s.mode, 'compose');
  assert.equal(w.randCalls, 0);
});

test('composed mode sets no extra own keys when kb is off', () => {
  const w = mkWorld();
  stop.default.init(w);
  const { a, q } = mkActors(w);
  const wKeys = Object.keys(w).sort();
  const qKeys = Object.keys(q).sort();
  const aKeys = Object.keys(a).sort();
  impactOnEvent(w, dmgEv({ c: 1 }), KB_OFF, isObject);
  assert.deepEqual(Object.keys(w).sort(), wKeys);
  assert.deepEqual(Object.keys(q).sort(), qKeys);
  assert.deepEqual(Object.keys(a).sort(), aKeys);
  assert.equal(stop.impactStopState(w).count, 1);
});

test('dedupe with impact-stop onEvent: crit counts once, max duration not sum', () => {
  for (const order of ['juice-first', 'stop-first']) {
    const w = mkWorld();
    stop.default.init(w);
    const { a, q } = mkActors(w);
    const ev = dmgEv({ c: 1 });
    if (order === 'juice-first') {
      impactOnEvent(w, ev, ON, isObject);
      stop.default.onEvent(w, ev);
    } else {
      stop.default.onEvent(w, ev);
      impactOnEvent(w, ev, ON, isObject);
    }
    const s = stop.impactStopState(w);
    assert.equal(s.count, 1, order);
    assert.equal(s.left, 0.065, order);
    assert.equal(q.stun, undefined, order);
    assert.equal(a.stun, undefined, order);
    assert.equal(q.kx, 98, order);
  }
});

test('dedupe with impact-stop onEvent: super-effective keeps heavier 0.075 once', () => {
  const w = mkWorld();
  stop.default.init(w);
  const { a, q } = mkActors(w);
  const ev = dmgEv({ e: 2 });
  impactOnEvent(w, ev, ON, isObject);
  stop.default.onEvent(w, ev);
  const s = stop.impactStopState(w);
  assert.equal(s.count, 1);
  assert.equal(s.left, 0.075);
  assert.equal(q.stun, undefined);
  assert.equal(a.stun, undefined);
});

test('replace mode: juice request ignored, no stun, no freeze, kb exact', () => {
  const w = mkWorld();
  stop.default.init(w);
  stop.default.input(w, { id: 'h' }, { op: 'set', mode: 'replace' });
  const { a, q } = mkActors(w);
  impactOnEvent(w, dmgEv({ c: 1 }), ON, isObject);
  assert.equal(q.stun, undefined);
  assert.equal(a.stun, undefined);
  assert.equal(q.kx, 98);
  const s = stop.impactStopState(w);
  assert.equal(s.mode, 'replace');
  assert.equal(s.count, 0);
  assert.equal(s.left, 0);
});

test('off mode via opts: legacy stun runs and no freeze recorded', () => {
  const w = mkWorld({ impactStop: false });
  stop.default.init(w);
  const { a, q } = mkActors(w);
  impactOnEvent(w, dmgEv({ c: 1 }), ON, isObject);
  assert.equal(q.stun, 0.065);
  assert.equal(a.stun, 0.05);
  assert.equal(q.kx, 98);
  const s = stop.impactStopState(w);
  assert.equal(s.on, false);
  assert.equal(s.count, 0);
  assert.equal(s.left, 0);
});

test('off mode via input set returns to legacy stun behavior', () => {
  const w = mkWorld();
  stop.default.init(w);
  stop.default.input(w, { id: 'h' }, { op: 'set', on: false });
  const { a, q } = mkActors(w);
  impactOnEvent(w, dmgEv({ e: 2 }), ON, isObject);
  assert.equal(q.stun, 0.065);
  assert.equal(a.stun, 0.05);
  assert.equal(stop.impactStopState(w).count, 0);
});

test('two worlds are isolated', () => {
  const w1 = mkWorld();
  stop.default.init(w1);
  const p1 = mkActors(w1);
  const w2 = mkWorld();
  const p2 = mkActors(w2);
  const ev = dmgEv({ c: 1 });
  impactOnEvent(w1, ev, ON, isObject);
  impactOnEvent(w2, ev, ON, isObject);
  assert.equal(p1.q.stun, undefined);
  assert.equal(p1.a.stun, undefined);
  assert.equal(stop.impactStopState(w1).count, 1);
  assert.equal(stop.impactStopState(w2), undefined);
  assert.equal(p2.q.stun, 0.065);
  assert.equal(p2.a.stun, 0.05);
  assert.equal(p2.q.kx, 98);
});

test('world.rand is never called in legacy or composed mode', () => {
  const legacy = mkWorld();
  mkActors(legacy);
  for (let i = 0; i < 5; i++) impactOnEvent(legacy, dmgEv({ c: 1 }), ON, isObject);
  assert.equal(legacy.randCalls, 0);

  const composed = mkWorld();
  stop.default.init(composed);
  mkActors(composed);
  for (let i = 0; i < 5; i++) impactOnEvent(composed, dmgEv({ e: 2 }), ON, isObject);
  assert.equal(composed.randCalls, 0);
});

test('juice-pack glue: opt hs false disables hit stop through input, kb remains', () => {
  const w = mkWorld();
  juice.init(w);
  const { a, q } = mkActors(w);
  juice.input(w, { id: 'h' }, { f: 'juice-pack', op: 'set', hs: false });
  assert.deepEqual(juice.snapshot(w).s, [0, 1, 1, 1]);
  juice.onEvent(w, dmgEv({ c: 1 }));
  assert.equal(q.stun, undefined);
  assert.equal(a.stun, undefined);
  assert.equal(q.kx, 98);
});

test('juice-pack glue: default hs composes through module onEvent', () => {
  const w = mkWorld();
  juice.init(w);
  stop.default.init(w);
  const { a, q } = mkActors(w);
  assert.deepEqual(juice.snapshot(w).s, [1, 1, 1, 1]);
  juice.onEvent(w, dmgEv({ e: 2 }));
  assert.equal(q.stun, undefined);
  assert.equal(a.stun, undefined);
  assert.equal(q.kx, 98);
  assert.equal(stop.impactStopState(w).count, 1);
});

test('juice-pack glue: default hs legacy stun when impact-stop never initialized', () => {
  const w = mkWorld();
  juice.init(w);
  const { a, q } = mkActors(w);
  juice.onEvent(w, dmgEv({ c: 1 }));
  assert.equal(q.stun, 0.065);
  assert.equal(a.stun, 0.05);
});
