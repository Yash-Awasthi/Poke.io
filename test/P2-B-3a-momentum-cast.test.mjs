import test from 'node:test';
import assert from 'node:assert/strict';
import mod, { MOM, momentumFor } from '../shared/features/momentum-cast.js';
import { busEmit, busListenerCount } from '../shared/event-bus.js';

function player(id, extra = {}) {
  return { id, x: 0, y: 0, face: 0, hp: 100, maxHp: 100, dead: false, bot: false, wild: false, npc: false, ...extra };
}

function makeWorld(list = []) {
  const w = { time: 0, opts: {}, players: new Map(), fx: [] };
  for (const p of list) w.players.set(p.id, p);
  return w;
}

function cast(world, id, mv, kind = 'melee') {
  mod.onEvent(world, { k: 'cast', id, slot: 0, mv, ty: 'normal', kind, c: 0, cd: 1, x: 0, y: 0, a: 0, r: 10 });
}

function hit(world, a, q, v, extra = {}) {
  return busEmit(world, 'dmg', { a, q, v, e: 0, c: 0, ...extra });
}

test('same-move casts build ramp to cap 3 and scale outgoing damage', () => {
  const w = makeWorld([player(1), player(2)]);
  mod.init(w);
  assert.equal(busListenerCount(w, 'dmg'), 1);
  mod.init(w);
  assert.equal(busListenerCount(w, 'dmg'), 1);

  cast(w, 1, 'ember-lash', 'beam');
  assert.deepEqual(momentumFor(w, 1).ramp, 0);
  const base = hit(w, 1, 2, 100);
  assert.equal(base.payload.v, 100);
  assert.equal(base.payload.tr, undefined);

  cast(w, 1, 'ember-lash', 'beam');
  assert.equal(momentumFor(w, 1).ramp, 1);
  cast(w, 1, 'ember-lash', 'beam');
  cast(w, 1, 'ember-lash', 'beam');
  cast(w, 1, 'ember-lash', 'beam');
  const row = momentumFor(w, 1);
  assert.equal(row.ramp, 3);
  assert.equal(row.casts, 5);
  assert.equal(row.mv, 'ember-lash');

  const out = hit(w, 1, 2, 100);
  assert.notEqual(out.payload, undefined);
  assert.equal(out.payload.v, 118);
  assert.deepEqual(out.payload.tr, [['momentum', 1.18]]);
  assert.equal(out.payload.q, 2);
});

test('rounding and minimum of 1 on scaled damage', () => {
  const w = makeWorld([player(1), player(2)]);
  mod.init(w);
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  assert.equal(hit(w, 1, 2, 101).payload.v, 113); // 101 * 1.12 = 113.12
  assert.equal(hit(w, 1, 2, 1).payload.v, 1);
  assert.equal(hit(w, 1, 2, 3).payload.v, 3); // 3.36 rounds down to 3
  assert.equal(hit(w, 1, 2, 7).payload.v, 8); // 7.84 rounds to 8
});

test('payload and trace array are never mutated; trace keeps last 12 rows', () => {
  const w = makeWorld([player(1), player(2)]);
  mod.init(w);
  for (let i = 0; i < 3; i++) cast(w, 1, 'rush-in', 'rush');
  const tr = [
    ['recast', 1.2],
    ['tempo', 1.05],
  ];
  const snapshot = tr.map(r => r.slice());
  const payload = { a: 1, q: 2, v: 50, e: 0, c: 0, tr };
  const out = busEmit(w, 'dmg', payload).payload;
  assert.notEqual(out, payload);
  assert.equal(payload.v, 50);
  assert.deepEqual(tr, snapshot);
  assert.deepEqual(out.tr, [
    ['recast', 1.2],
    ['tempo', 1.05],
    ['momentum', 1.12],
  ]);

  const longTr = [];
  for (let i = 0; i < MOM.traceMax; i++) longTr.push(['r' + i, 1]);
  const before = longTr.slice();
  const out2 = hit(w, 1, 2, 10, { tr: longTr }).payload;
  assert.equal(out2.tr.length, MOM.traceMax);
  assert.equal(longTr.length, MOM.traceMax);
  assert.deepEqual(longTr, before);
  assert.equal(out2.tr[MOM.traceMax - 1][0], 'momentum');
  assert.equal(out2.tr[0][0], 'r1');
});

test('casting a different move resets ramp to 0', () => {
  const w = makeWorld([player(1), player(2)]);
  mod.init(w);
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  assert.equal(momentumFor(w, 1).ramp, 2);
  cast(w, 1, 'kick');
  assert.equal(momentumFor(w, 1).ramp, 0);
  assert.equal(momentumFor(w, 1).mv, 'kick');
  assert.equal(momentumFor(w, 1).casts, 4);
  const out = hit(w, 1, 2, 100);
  assert.equal(out.payload.v, 100);
  assert.equal(out.payload.tr, undefined);
});

test('incoming hit resets the owner ramp without touching v', () => {
  const w = makeWorld([player(1), player(2), player(3), player(4)]);
  mod.init(w);
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  cast(w, 2, 'jab');
  cast(w, 2, 'jab');
  const incoming = { a: 3, q: 1, v: 40, e: 0, c: 0 };
  const res = busEmit(w, 'dmg', incoming);
  assert.equal(res.payload, incoming);
  assert.equal(res.payload.v, 40);
  assert.equal(momentumFor(w, 1).ramp, 0);
  assert.equal(momentumFor(w, 2).ramp, 1);
  const after = hit(w, 1, 2, 100);
  assert.equal(after.payload.v, 100);
  assert.equal(momentumFor(w, 2).ramp, 0); // being hit as a target also resets owner 2
  // outgoing hit from a ramp owner to an unrecorded target is still scaled
  cast(w, 2, 'jab');
  assert.equal(hit(w, 2, 4, 100).payload.v, 106);
});

test('self-hits and invalid/zero damage are ignored', () => {
  const w = makeWorld([player(1), player(2)]);
  mod.init(w);
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  hit(w, 1, 1, 50);
  assert.equal(momentumFor(w, 1).ramp, 2);
  for (const v of [0, -5, NaN, Infinity]) {
    const p = { a: 1, q: 2, v, e: 0, c: 0 };
    assert.equal(busEmit(w, 'dmg', p).payload, p);
  }
  assert.equal(momentumFor(w, 1).ramp, 2);
});

test('window expiry resets ramp via tick, cast and damage relay', () => {
  const w = makeWorld([player(1), player(2)]);
  mod.init(w);
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  assert.equal(momentumFor(w, 1).ramp, 1);
  w.time = 4.7;
  mod.tick(w, 0.1);
  assert.equal(momentumFor(w, 1).ramp, 0);
  assert.equal(momentumFor(w, 1).casts, 2);

  // same move after expiry restarts the ramp at 0
  cast(w, 1, 'jab');
  assert.equal(momentumFor(w, 1).ramp, 0);
  cast(w, 1, 'jab');
  assert.equal(momentumFor(w, 1).ramp, 1);

  // damage relay decays an expired ramp without scaling
  w.time = 4.7 + MOM.window + 0.1;
  const out = hit(w, 1, 2, 100);
  assert.equal(out.payload.v, 100);
  assert.equal(momentumFor(w, 1).ramp, 0);
});

test('kind filter ignores non-momentum move kinds', () => {
  const w = makeWorld([player(1), player(2), player(3), player(4), player(5)]);
  mod.init(w);
  for (const kind of ['aoe', 'quake', 'buff', '', null]) {
    for (let i = 0; i < 4; i++) cast(w, 1, 'wave', kind);
  }
  assert.equal(momentumFor(w, 1), null);
  assert.equal(mod.snapshot(w, null), undefined);
  for (const kind of MOM.kinds) {
    const id = 2 + MOM.kinds.indexOf(kind);
    cast(w, id, 'm', kind);
    cast(w, id, 'm', kind);
    assert.equal(momentumFor(w, id).ramp, 1, kind);
  }
});

test('non-human and dead casters are never recorded', () => {
  const bots = [player(1, { bot: true }), player(2, { wild: true }), player(3, { npc: true }), player(4, { dead: true })];
  const w = makeWorld([...bots, player(5)]);
  mod.init(w);
  for (const p of bots) {
    cast(w, p.id, 'jab');
    cast(w, p.id, 'jab');
    assert.equal(momentumFor(w, p.id), null);
  }
  assert.equal(mod.snapshot(w, null), undefined);
  const p = { a: 1, q: 5, v: 100, e: 0, c: 0 };
  assert.equal(busEmit(w, 'dmg', p).payload, p);
});

test('off toggle bypasses relay and events, holds rows, fragment reports on 0', () => {
  const w = makeWorld([player(1), player(2)]);
  mod.init(w);
  assert.equal(mod.snapshot(w, null), undefined);
  mod.input(w, null, { op: 'off' });
  assert.equal(mod.snapshot(w, null), undefined);
  mod.input(w, null, { op: 'on' });
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  cast(w, 1, 'jab');
  mod.input(w, null, { op: 'off' });
  assert.equal(w.opts.momentumCast, false);
  const frag = mod.snapshot(w, null);
  assert.equal(frag.on, 0);
  assert.deepEqual(frag.p['1'], ['jab', 2, 112, 45]);

  const p = { a: 1, q: 2, v: 100, e: 0, c: 0 };
  assert.equal(busEmit(w, 'dmg', p).payload, p);
  w.time = 10;
  cast(w, 1, 'jab');
  mod.tick(w, 0.1);
  assert.equal(momentumFor(w, 1).ramp, 2);
  assert.equal(momentumFor(w, 1).casts, 3);

  w.time = 0;
  mod.input(w, null, { op: 'on' });
  assert.equal(mod.snapshot(w, null).on, 1);
  assert.equal(hit(w, 1, 2, 100).payload.v, 112);
});

test('snapshot caps at 6 rows sorted by numeric id ascending and stays small', () => {
  const list = [];
  for (let id = 8; id >= 1; id--) list.push(player(id));
  const w = makeWorld(list);
  mod.init(w);
  for (const p of list) {
    cast(w, p.id, 'jab');
    cast(w, p.id, 'jab');
  }
  const frag = mod.snapshot(w, null);
  assert.deepEqual(Object.keys(frag.p), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(frag.p['1'], ['jab', 1, 106, 45]);
  assert.equal(frag.on, 1);
  assert.ok(JSON.stringify(frag).length <= 2048);
  w.time = 1.5;
  assert.deepEqual(mod.snapshot(w, null).p['1'], ['jab', 1, 106, 30]);
  assert.equal(mod.snapshot(w, null).p['7'], undefined);
});

test('momentumFor returns a frozen copy and null when absent', () => {
  const w = makeWorld([player(1, { id: 1 })]);
  mod.init(w);
  assert.equal(momentumFor(w, 1), null);
  assert.equal(momentumFor(w, 99), null);
  assert.equal(momentumFor(null, 1), null);
  cast(w, 1, 'hello-world-this-move-name-is-far-too-long', 'cone');
  const row = momentumFor(w, 1);
  assert.ok(Object.isFrozen(row));
  assert.equal(row.mv.length, 24);
  assert.equal(row.mv, 'hello-world-this-move-na');
  assert.equal(row.ramp, 0);
  assert.throws(() => {
    row.ramp = 3;
  }, TypeError);
  assert.equal(momentumFor(w, 1).ramp, 0);
  cast(w, 1, row.mv, 'cone');
  assert.equal(momentumFor(w, 1).ramp, 1);
});

test('two worlds are isolated and no world key is added', () => {
  const a = makeWorld([player(1), player(2)]);
  const b = makeWorld([player(1), player(2)]);
  const keysBefore = Object.keys(a).slice();
  mod.init(a);
  mod.init(b);
  assert.deepEqual(Object.keys(a), keysBefore);
  // identical ids must use id-only map keys, so player 1 in world b gets its own row
  cast(b, 1, 'jab');
  cast(a, 1, 'jab');
  cast(a, 1, 'jab');
  cast(a, 1, 'jab');
  cast(a, 1, 'jab');
  assert.equal(momentumFor(a, 1).ramp, 3);
  assert.equal(momentumFor(b, 1).ramp, 0);
  assert.equal(mod.snapshot(b, null).p['1'][1], 0);
  const pb = { a: 1, q: 2, v: 100, e: 0, c: 0 };
  assert.equal(busEmit(b, 'dmg', pb).payload, pb);
  assert.equal(hit(a, 1, 2, 100).payload.v, 118);
});

test('no RNG, clock or DOM use during casts, ticks, snapshots and hits', () => {
  const origRandom = Math.random;
  const origNow = Date.now;
  let bad = 0;
  Math.random = () => {
    bad++;
    return 0;
  };
  Date.now = () => {
    bad++;
    return 0;
  };
  try {
    const w = makeWorld([player(1), player(2)]);
    let draws = 0;
    w.rand = () => {
      draws++;
      return 0.5;
    };
    mod.init(w);
    cast(w, 1, 'jab');
    cast(w, 1, 'jab');
    cast(w, 1, 'jab');
    w.time = 0.5;
    mod.tick(w, 0.016);
    mod.snapshot(w, null);
    momentumFor(w, 1);
    hit(w, 1, 2, 100);
    hit(w, 2, 1, 100);
    assert.equal(bad, 0);
    assert.equal(draws, 0);
  } finally {
    Math.random = origRandom;
    Date.now = origNow;
  }
});
