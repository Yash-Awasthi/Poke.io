import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as da from '../shared/features/delayed-attacks.js';
import { busEmit } from '../shared/event-bus.js';

const DELAY = da.DELAY;

function makeWorld(opts = {}) {
  const calls = [];
  let draws = 0;
  const world = {
    time: 0,
    opts,
    players: new Map(),
    fx: [],
    d: {
      moves: {
        quake: { c: 'physical', t: 'ground' },
        wave: { c: 'special', t: 'water' },
        stone: { c: 'physical', t: 'rock' },
        gust: { c: 'special', t: 'flying' },
        fire: { c: 'special', t: 'fire' },
        growl: { c: 'status', t: 'ground' },
      },
    },
    moveType(_p, m) {
      return m.t;
    },
    useMove(p, slot) {
      draws++;
      calls.push({ self: this, p, slot, argc: arguments.length });
      return 'orig:' + p.id + ':' + slot;
    },
  };
  world.calls = calls;
  world.draws = () => draws;
  return world;
}

function makePlayer(id, moves = ['quake'], cd = [0, 0, 0, 0]) {
  return { id, x: id * 10, y: id * 5, aim: 0.5, r: 10, moves, cd, dead: false, npc: false, wild: false, bot: false, temp: false };
}

function add(world, p) {
  world.players.set(p.id, p);
  return p;
}

function enable(world, p) {
  da.input(world, p, { f: 'delayed-attacks', op: 'on' });
}

test('off parity: default wrapper delegates exact args/return and exposes no snapshot', () => {
  const w = makeWorld();
  da.init(w);
  const p = add(w, makePlayer(1));
  const other = { tag: 'other-this' };
  assert.equal(w.useMove.call(other, p, 0), 'orig:1:0');
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].self, other);
  assert.equal(w.calls[0].p, p);
  assert.equal(w.calls[0].slot, 0);
  assert.equal(w.calls[0].argc, 2);
  assert.equal(w.fx.length, 0);
  assert.equal(da.pendingFor(w, 1), null);
  assert.equal(da.snapshot(w), undefined);
});

test('enable schedules, locks the slot, and releases once in numeric id order', () => {
  const w = makeWorld();
  da.init(w);
  const a = add(w, makePlayer(3));
  const b = add(w, makePlayer(7));
  enable(w, a);
  assert.equal(w.useMove(b, 0), undefined);
  assert.equal(w.useMove(a, 0), undefined);
  assert.equal(w.calls.length, 0);
  assert.equal(b.cd[0], DELAY.lock);
  assert.equal(a.cd[0], DELAY.lock);
  const pend = da.pendingFor(w, 3);
  assert.ok(pend && Object.isFrozen(pend));
  assert.deepEqual({ mv: pend.mv, ty: pend.ty, total: pend.total }, { mv: 'quake', ty: 'ground', total: DELAY.windup });
  assert.equal(pend.left, DELAY.windup);
  const snap = da.snapshot(w);
  assert.equal(snap.on, 1);
  assert.deepEqual(Object.keys(snap.p), ['3', '7']);
  assert.equal(snap.m.length, 2);
  w.time = DELAY.windup - 0.01;
  da.tick(w, 0.5);
  assert.equal(w.calls.length, 0);
  assert.equal(w.fx.length, 0);
  w.time = DELAY.windup;
  da.tick(w, 0.01);
  assert.deepEqual(
    w.calls.map(c => c.p.id),
    [3, 7],
  );
  assert.deepEqual(
    w.calls.map(c => c.slot),
    [0, 0],
  );
  assert.ok(w.calls.every(c => c.argc === 2));
  assert.equal(w.fx.filter(f => f.k === 'delayed').length, 2);
  assert.deepEqual(
    w.fx.filter(f => f.k === 'delayed').map(f => f.id),
    [3, 7],
  );
  assert.equal(da.pendingFor(w, 3), null);
  assert.equal(da.pendingFor(w, 7), null);
  w.time = 5;
  da.tick(w, 1);
  assert.equal(w.calls.length, 2);
  assert.equal(da.snapshot(w).p['3'][2], 0);
});

test('non-matching casts delegate unchanged with no pending state', () => {
  const w = makeWorld();
  da.init(w);
  const human = add(w, makePlayer(1));
  enable(w, human);
  const cases = [
    [add(w, makePlayer(2, ['fire'])), 0],
    [add(w, makePlayer(3, ['growl'])), 0],
    [add(w, Object.assign(makePlayer(4), { bot: true })), 0],
    [add(w, Object.assign(makePlayer(5), { npc: true })), 0],
    [add(w, Object.assign(makePlayer(6), { wild: true })), 0],
    [add(w, Object.assign(makePlayer(7), { temp: true })), 0],
    [add(w, Object.assign(makePlayer(8), { dead: true })), 0],
    [add(w, makePlayer(9, ['quake'], [0.5, 0, 0, 0])), 0],
    [add(w, makePlayer(10, ['quake'], [0, 0, 0, 0])), 3],
    [add(w, makePlayer(11, ['nope'])), 0],
  ];
  for (const [p, slot] of cases) {
    assert.equal(w.useMove(p, slot), 'orig:' + p.id + ':' + slot);
    assert.equal(da.pendingFor(w, p.id), null);
  }
  assert.equal(w.calls.length, cases.length);
  assert.equal(
    w.calls.every(c => c.argc === 2),
    true,
  );
  const two = add(w, makePlayer(12, ['quake', 'wave']));
  assert.equal(w.useMove(two, 0), undefined);
  const before = w.calls.length;
  assert.equal(w.useMove(two, 1), 'orig:12:1');
  assert.equal(w.calls.length, before + 1);
  assert.equal(da.pendingFor(w, 12).mv, 'quake');
});

test('lock is non-negative and clamps cleanly', () => {
  const w = makeWorld();
  da.init(w);
  const p = add(w, makePlayer(1, ['quake'], [-3, 0, 0, 0]));
  enable(w, p);
  w.useMove(p, 0);
  assert.equal(p.cd[0], DELAY.lock);
  p.cd[0] = 0.2;
  const payload = { a: 2, q: 1, v: 4 };
  const res = busEmit(w, 'dmg', payload);
  assert.equal(res.vetoed, false);
  assert.equal(res.payload, payload);
  assert.equal(p.cd[0], 0.2);
  w.time = 3;
  da.tick(w, 0.1);
  assert.equal(w.calls.length, 0);
  assert.equal(p.cd[0], 0.2);
});

test('a positive hit during wind-up cancels once with a short lock and one text', () => {
  const w = makeWorld();
  da.init(w);
  const p = add(w, makePlayer(1));
  const other = add(w, makePlayer(2));
  enable(w, p);
  w.useMove(p, 0);
  busEmit(w, 'dmg', { a: 2, q: 2, v: 9 });
  busEmit(w, 'dmg', { a: 2, q: 1, v: 0 });
  busEmit(w, 'dmg', { a: 2, q: 1, v: -5 });
  assert.ok(da.pendingFor(w, 1));
  busEmit(w, 'dmg', { a: 2, q: 1, v: 9 });
  assert.equal(da.pendingFor(w, 1), null);
  assert.equal(da.pendingFor(w, other.id), null);
  assert.ok(p.cd[0] <= DELAY.hitCancel && p.cd[0] >= 0);
  const txts = w.fx.filter(f => f.k === 'txt');
  assert.equal(txts.length, 1);
  assert.equal(txts[0].id, 1);
  const snap = da.snapshot(w);
  assert.equal(snap.p['1'][4], 1);
  assert.equal(snap.p['1'][2], 0);
  assert.equal(snap.m.length, 0);
  busEmit(w, 'dmg', { a: 2, q: 1, v: 9 });
  assert.equal(w.fx.filter(f => f.k === 'txt').length, 1);
  w.time = DELAY.windup + 1;
  da.tick(w, 0.1);
  assert.equal(w.calls.length, 0);
});

test('death or disconnect drops pending without release', () => {
  const w = makeWorld();
  da.init(w);
  const dead = add(w, makePlayer(1));
  const gone = add(w, makePlayer(2));
  enable(w, dead);
  w.useMove(dead, 0);
  w.useMove(gone, 0);
  dead.dead = true;
  w.players.delete(2);
  w.time = DELAY.windup + 1;
  da.tick(w, 0.1);
  assert.equal(w.calls.length, 0);
  assert.equal(da.pendingFor(w, 1), null);
  assert.equal(da.pendingFor(w, 2), null);
  assert.equal(w.fx.filter(f => f.k === 'delayed').length, 0);
  assert.equal(dead.cd[0], 0);
  assert.equal(gone.cd[0], 0);
});

test('toggling off mid-pending cancels cleanly and bypasses the wrapper afterwards', () => {
  const w = makeWorld();
  da.init(w);
  const p = add(w, makePlayer(1));
  const bot = add(w, Object.assign(makePlayer(2), { bot: true }));
  enable(w, p);
  w.useMove(p, 0);
  da.input(w, bot, { f: 'delayed-attacks', op: 'off' });
  assert.ok(da.pendingFor(w, 1));
  da.input(w, p, { f: 'delayed-attacks', op: 'off' });
  assert.equal(da.pendingFor(w, 1), null);
  assert.equal(p.cd[0], 0);
  assert.equal(da.snapshot(w).on, 0);
  assert.equal(da.snapshot(w).p['1'][2], 0);
  w.time = DELAY.windup + 1;
  da.tick(w, 0.1);
  assert.equal(w.calls.length, 0);
  assert.equal(w.useMove(p, 0), 'orig:1:0');
  assert.equal(w.calls.length, 1);
  da.input(w, p, { f: 'delayed-attacks', op: 'on' });
  assert.equal(w.useMove(p, 0), undefined);
  assert.ok(da.pendingFor(w, 1));
});

test('a throwing original at release is caught and drops pending', () => {
  const w = makeWorld();
  let attempts = 0;
  w.useMove = function () {
    attempts++;
    throw new Error('boom');
  };
  da.init(w);
  const p = add(w, makePlayer(1));
  enable(w, p);
  w.useMove(p, 0);
  w.time = DELAY.windup;
  assert.doesNotThrow(() => da.tick(w, 0.01));
  assert.equal(attempts, 1);
  assert.equal(da.pendingFor(w, 1), null);
  assert.equal(p.cd[0], 0);
});

test('deferred cast draws the same RNG count as an immediate cast', () => {
  const immediate = makeWorld();
  da.init(immediate);
  const p1 = add(immediate, makePlayer(1));
  immediate.useMove(p1, 0);
  const delayed = makeWorld();
  da.init(delayed);
  const p2 = add(delayed, makePlayer(1));
  enable(delayed, p2);
  delayed.useMove(p2, 0);
  assert.equal(delayed.draws(), 0);
  delayed.time = DELAY.windup + 0.5;
  da.tick(delayed, 0.01);
  assert.equal(delayed.draws(), immediate.draws());
  assert.equal(delayed.calls.length, immediate.calls.length);
  assert.equal(delayed.calls[0].slot, immediate.calls[0].slot);
  assert.equal(delayed.calls[0].argc, 2);
});

test('snapshot caps, sorts, stays bounded and row vectors are shaped', () => {
  const w = makeWorld();
  da.init(w);
  const players = [];
  for (let id = 10; id >= 1; id--) {
    const p = add(w, makePlayer(id));
    p.x = id * 10;
    players.push(p);
  }
  enable(w, players[0]);
  for (const p of players) w.useMove(p, 0);
  const snap = da.snapshot(w);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '6']);
  assert.equal(snap.m.length, DELAY.markerCap);
  assert.deepEqual(
    snap.m.map(m => m[0]),
    [10, 20, 30, 40, 50, 60, 70, 80],
  );
  for (const row of Object.values(snap.p)) {
    assert.equal(row.length, 5);
    assert.equal(row[2], 11);
    assert.ok(row[3] <= 100 && row[3] >= 0);
    assert.equal(row[4], 0);
  }
  for (const m of snap.m) {
    assert.equal(m.length, 5);
    assert.ok(m[2] >= 0 && m[2] <= 3);
    assert.ok(m[3] >= 0 && m[3] <= 11);
    assert.ok(m[4] >= 0 && m[4] <= 100);
  }
  assert.ok(JSON.stringify(snap).length <= 2048);
  assert.equal(snap.m[0][2], DELAY.types.indexOf('ground'));
});

test('pendingFor is a frozen copy and two worlds stay isolated', () => {
  const w1 = makeWorld({ delayedAttacks: true });
  const w2 = makeWorld();
  da.init(w1);
  da.init(w2);
  const p1 = add(w1, makePlayer(1));
  const p2 = add(w2, makePlayer(1));
  assert.ok(da.pendingFor(w1, 1) === null);
  w1.useMove(p1, 0);
  w2.useMove(p2, 0);
  assert.equal(w2.calls.length, 1);
  const pend = da.pendingFor(w1, 1);
  assert.ok(pend && Object.isFrozen(pend));
  assert.throws(() => {
    'use strict';
    pend.left = 99;
  });
  assert.notEqual(pend.left, 99);
  w2.time = 10;
  da.tick(w2, 0.1);
  assert.ok(da.pendingFor(w1, 1));
  assert.equal(da.snapshot(w2), undefined);
  assert.equal(da.snapshot(w1).on, 1);
});

test('re-init restores the old wrapper and does not double wrap', () => {
  const w = makeWorld();
  da.init(w);
  da.init(w);
  const p = add(w, makePlayer(1));
  enable(w, p);
  assert.equal(w.useMove(p, 0), undefined);
  w.time = DELAY.windup;
  da.tick(w, 0.01);
  assert.equal(w.calls.length, 1);
  assert.equal(w.calls[0].argc, 2);
  assert.equal(da.pendingFor(w, 1), null);
});

test('source has no clocks or timers', () => {
  const src = readFileSync(new URL('../shared/features/delayed-attacks.js', import.meta.url), 'utf8');
  assert.equal(/\b(Date|setTimeout|setInterval|performance)\b/.test(src), false);
});
