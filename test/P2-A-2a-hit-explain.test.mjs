import test from 'node:test';
import assert from 'node:assert/strict';
import { busEmit, busOn, PRIORITY } from '../shared/event-bus.js';
import hitExplain, { TRACE_VERSION, init, snapshot, traceFor, traceRow } from '../shared/features/hit-explain.js';
import client, { onSnapshot as clientSnapshot, drawHud as clientDrawHud } from '../public/js/features/hit-explain.js';

function human(id, extra = {}) {
  return { id, wild: false, npc: false, bot: false, dead: false, ...extra };
}

function makeWorld(people, time = 10) {
  const players = new Map();
  for (const p of people) players.set(p.id, p);
  return { time, players };
}

function hit(world, a, q, v, tr, extra = {}) {
  const payload = { a, q, v, e: 1, c: 0, ...extra };
  if (tr !== undefined) payload.tr = tr;
  return busEmit(world, 'dmg', payload);
}

function mockCtx() {
  const texts = [];
  const rects = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    save() {},
    restore() {},
    fillRect(x, y, w, h) {
      rects.push([x, y, w, h]);
    },
    strokeRect() {},
    fillText(s, x, y) {
      texts.push({ s: String(s), x, y });
    },
  };
  return { ctx, texts, rects };
}

test('hit-explain shared module shape and version', () => {
  assert.equal(TRACE_VERSION, 1);
  assert.equal(hitExplain.id, 'hit-explain');
  assert.equal(hitExplain.on, true);
  assert.equal(typeof hitExplain.init, 'function');
  assert.equal(typeof hitExplain.snapshot, 'function');
});

test('payload without tr produces no trace and no snapshot change', () => {
  const world = makeWorld([human(1)]);
  init(world);
  assert.equal(traceFor(world, 5), null);
  assert.equal(snapshot(world, null), undefined);

  hit(world, 1, 5, 10, undefined);
  assert.equal(traceFor(world, 5), null);
  assert.equal(traceRow(world, 5).length, 0);
  assert.equal(snapshot(world, null), undefined);

  hit(world, 1, 5, 10, []);
  assert.equal(traceFor(world, 5), null);
  assert.equal(snapshot(world, null), undefined);

  hit(world, 1, 5, 10, [['bad', NaN], ['x', 'nope'], 'junk']);
  assert.equal(traceFor(world, 5), null);
  assert.equal(snapshot(world, null), undefined);
});

test('traceFor returns frozen copied rows in payload order, capped and rounded', () => {
  const world = makeWorld([human(1)], 12.5);
  init(world);
  const tr = [];
  for (let i = 0; i < 14; i++) tr.push([`r${i}`, i + 0.123456]);
  tr.splice(2, 0, ['bad', NaN], ['y', Infinity], 'junk');

  const res = hit(world, 1, 42, 17, tr, { e: 2, c: 1 });
  assert.equal(res.vetoed, false);
  assert.equal(res.payload.tr.length, 17);

  const t = traceFor(world, 42);
  assert.ok(t);
  assert.deepEqual(Object.keys(t).sort(), ['a', 'at', 'c', 'e', 'q', 'rows', 'v']);
  assert.equal(t.v, 17);
  assert.equal(t.e, 2);
  assert.equal(t.c, 1);
  assert.equal(t.a, 1);
  assert.equal(t.q, 42);
  assert.equal(t.at, 12.5);
  assert.equal(t.rows.length, 12);
  assert.deepEqual(t.rows[0], ['r0', 0.1235]);
  assert.deepEqual(t.rows[1], ['r1', 1.1235]);
  assert.deepEqual(t.rows[2], ['r2', 2.1235]);
  assert.equal(
    t.rows.some(r => r[0] === 'r12' || r[0] === 'r13'),
    false,
  );

  assert.ok(Object.isFrozen(t));
  assert.ok(Object.isFrozen(t.rows));
  assert.ok(Object.isFrozen(t.rows[0]));

  const t2 = traceFor(world, '42');
  assert.notEqual(t, t2);
  assert.notEqual(t.rows, t2.rows);
  assert.notEqual(t.rows[0], t2.rows[0]);
  assert.deepEqual(t2.rows, t.rows);
  assert.throws(() => {
    t.rows[0][1] = 99;
  }, TypeError);
  assert.throws(() => {
    t.v = 0;
  }, TypeError);
  assert.equal(traceFor(world, 42).rows[0][1], 0.1235);

  assert.deepEqual(traceRow(world, 42), t.rows);
  assert.deepEqual(traceRow(world, 999), []);
  assert.equal(traceFor(world, 999), null);
  assert.equal(traceFor(world, null), null);
  assert.equal(traceFor(world, {}), null);
  assert.equal(traceFor(null, 42), null);

  hit(world, 1, 43, 3, [['stab', 1.5]], { c: 0 });
  assert.equal(traceFor(world, 43).c, 0);
});

test('late listener reads relayed payload without mutating or relaying', () => {
  const world = makeWorld([human(1)], 7);
  init(world);

  const original = Object.freeze({
    a: 1,
    q: 9,
    v: 5,
    e: 1,
    c: 0,
    tr: Object.freeze([Object.freeze(['pow', 1.2])]),
  });
  const relayed = Object.freeze({
    a: 1,
    q: 9,
    v: 22,
    e: 2.5,
    c: 1,
    tr: Object.freeze([Object.freeze(['stab', 1.5]), Object.freeze(['eff', 2])]),
  });

  let earlySaw = null;
  let lastSaw = null;
  const offEarly = busOn(
    world,
    'dmg',
    payload => {
      earlySaw = payload;
      return relayed;
    },
    { priority: PRIORITY.early },
  );
  busOn(
    world,
    'dmg',
    payload => {
      lastSaw = payload;
    },
    { priority: PRIORITY.last },
  );

  const res = busEmit(world, 'dmg', original);
  assert.equal(res.vetoed, false);
  assert.equal(res.payload, relayed);
  assert.equal(earlySaw, original);
  assert.equal(lastSaw, relayed);
  assert.equal(original.v, 5);
  assert.equal(original.tr.length, 1);

  const t = traceFor(world, 9);
  assert.ok(t);
  assert.equal(t.v, 22);
  assert.equal(t.e, 2.5);
  assert.equal(t.c, 1);
  assert.equal(t.at, 7);
  assert.deepEqual(t.rows, [
    ['stab', 1.5],
    ['eff', 2],
  ]);

  // Once the relay listener is gone, a fresh hit replaces the stored trace.
  offEarly();
  hit(world, 1, 9, 30, [['take', 0.5]]);
  assert.equal(traceFor(world, 9).v, 30);
  assert.deepEqual(traceFor(world, 9).rows, [['take', 0.5]]);
});

test('snapshot caps living humans in numeric id order and clips rows', () => {
  const world = makeWorld([
    human(10),
    human(2),
    human(7),
    human(3),
    human(8),
    human(1),
    human(12),
    human(9, { dead: true }),
    human(4, { bot: true }),
    human(5, { wild: true }),
    human(6, { npc: true }),
  ]);
  init(world);
  assert.deepEqual(Object.keys(world), ['time', 'players']);

  for (const id of [10, 2, 7, 3, 8, 1, 12]) {
    hit(
      world,
      id,
      900,
      id * 10,
      [
        ['stab', 1.5],
        ['pow', id],
      ],
      { e: 2, c: id % 2 },
    );
  }
  for (const id of [9, 4, 5, 6]) {
    hit(world, id, 901, 999, [['pow', 3]]);
  }

  const snap = snapshot(world, { id: 1 });
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '7', '8', '10']);
  assert.deepEqual(snap.p['1'], [
    10,
    2,
    1,
    [
      ['stab', 1.5],
      ['pow', 1],
    ],
  ]);
  assert.deepEqual(snap.p['2'], [
    20,
    2,
    0,
    [
      ['stab', 1.5],
      ['pow', 2],
    ],
  ]);
  assert.equal('12' in snap.p, false);
  assert.equal('9' in snap.p, false);
  assert.equal('4' in snap.p, false);
  assert.equal('5' in snap.p, false);
  assert.equal('6' in snap.p, false);

  // Last hit per attacker drives the snapshot; traceFor keeps per-target history.
  hit(world, 2, 201, 100, [['first', 2]]);
  hit(world, 2, 202, 200, [['second', 3]]);
  assert.equal(snapshot(world, null).p['2'][0], 200);
  assert.deepEqual(snapshot(world, null).p['2'][3], [['second', 3]]);
  assert.equal(traceFor(world, 201).v, 100);
  assert.equal(traceFor(world, 202).v, 200);

  // Row cap and label clipping keep the fragment small.
  const many = [];
  for (let i = 0; i < 14; i++) many.push([`longLabelName-${i}-padding`, 1.2345]);
  hit(world, 1, 300, 5, many);
  const clipped = snapshot(world, null);
  assert.equal(clipped.p['1'][3].length, 12);
  for (const r of clipped.p['1'][3]) assert.ok(r[0].length <= 12);
  assert.deepEqual(clipped.p['1'][3][0], [many[0][0].slice(0, 12), 1.2345]);

  const big = makeWorld([human(1), human(2), human(3), human(4), human(5), human(6)]);
  init(big);
  for (let id = 1; id <= 6; id++) hit(big, id, 700, 999, many);
  const size = JSON.stringify(snapshot(big, null)).length;
  assert.ok(size <= 2048, `snapshot fragment was ${size} bytes`);

  assert.equal(snapshot(makeWorld([human(1)]), null), undefined);
  assert.equal(snapshot(null, null), undefined);
  assert.equal(snapshot({}, null), undefined);
});

test('two worlds stay isolated and init clears the previous record', () => {
  const w1 = makeWorld([human(1)]);
  const w2 = makeWorld([human(2)]);
  init(w1);
  init(w2);

  hit(w1, 1, 50, 11, [['stab', 1.5]]);
  hit(w2, 2, 50, 22, [['take', 0.5]]);

  assert.equal(traceFor(w1, 50).v, 11);
  assert.equal(traceFor(w2, 50).v, 22);
  assert.deepEqual(Object.keys(snapshot(w1, null).p), ['1']);
  assert.deepEqual(Object.keys(snapshot(w2, null).p), ['2']);

  init(w1);
  assert.equal(traceFor(w1, 50), null);
  assert.equal(snapshot(w1, null), undefined);
  assert.equal(traceFor(w2, 50).v, 22);
  assert.deepEqual(Object.keys(w2), ['time', 'players']);
  assert.doesNotThrow(() => init(null));
});

test('client hooks are null/empty safe and never throw or send', () => {
  assert.equal(client.id, 'hit-explain');
  assert.equal(client.on, true);
  assert.equal(client.panel, null);
  assert.equal('keys' in client, false);
  assert.equal(typeof client.onSnapshot, 'function');
  assert.equal(typeof client.drawHud, 'function');

  const m = mockCtx();
  assert.doesNotThrow(() => {
    clientSnapshot(null, null);
    clientSnapshot(undefined, {});
    clientSnapshot({}, null);
    clientSnapshot({ id: 3 }, {});
    clientDrawHud(null, null);
    clientDrawHud(m.ctx, null);
    clientDrawHud(m.ctx, undefined);
    clientDrawHud({}, {});
    clientDrawHud(m.ctx, {});
    clientDrawHud(m.ctx, { id: 3, W: 800, H: 600, f: {} });
    clientDrawHud(m.ctx, { id: 3, W: 800, H: 600, f: { 'hit-explain': {} } });
    clientDrawHud(m.ctx, { id: 3, W: 800, H: 600, f: { 'hit-explain': { p: {} } } });
    clientDrawHud(m.ctx, { id: 'toString', W: 800, H: 600, f: { 'hit-explain': { p: {} } } });
    clientDrawHud(m.ctx, { id: 7, W: 800, H: 600, f: { 'hit-explain': { p: { 7: [1, 1, 5, []] } } } });
  });
  assert.equal(m.texts.length, 0);
});

test('client drawHud renders own hit rows capped at six with 12-char labels', () => {
  const long = 'abcdefghijklmnopqrst';
  const rows = [
    ['stab', 1.5],
    [long, 0.25],
    ['pow', 1.3],
    ['take', 0.5],
    ['crit', 1.5],
    ['roll', 0.9123],
    ['combo', 1.25],
    ['extra', 2],
  ];
  let sent = 0;
  const state = {
    id: 7,
    W: 800,
    H: 600,
    f: { 'hit-explain': { p: { 7: [17, 2, 1, rows] } } },
    send() {
      sent++;
    },
  };

  const parsed = clientSnapshot(state, state.f);
  assert.ok(parsed);
  assert.equal(parsed.rows.length, 6);

  const m = mockCtx();
  clientDrawHud(m.ctx, state);
  assert.equal(sent, 0);
  assert.equal(m.texts.length, 7);
  assert.equal(m.texts[0].s, 'HIT 17 x2 CRIT');
  assert.equal(m.texts[1].s, 'stab x1.5');
  assert.equal(m.texts[2].s, 'abcdefghijkl x0.25');
  assert.equal(m.texts[2].s.includes('abcdefghijklm'), false);
  assert.equal(m.texts[6].s, 'roll x0.912');
  assert.equal(
    m.texts.some(t => t.s.includes('combo') || t.s.includes('extra')),
    false,
  );
  for (const t of m.texts.slice(1)) {
    const label = t.s.split(' x')[0];
    assert.ok(label.length <= 12);
  }
  assert.equal(m.rects.length, 1);
  assert.equal(m.rects[0][0], 12);
  assert.equal(m.rects[0][2], 210);

  // drawHud also works without onSnapshot for a fresh state object.
  const direct = {
    id: 7,
    W: 800,
    H: 600,
    f: { 'hit-explain': { p: { 7: [17, 2, 0, [['stab', 1.5]]] } } },
  };
  const m2 = mockCtx();
  clientDrawHud(m2.ctx, direct);
  assert.equal(m2.texts.length, 2);
  assert.equal(m2.texts[0].s, 'HIT 17 x2');

  // Missing own key or malformed row is a no-op.
  const other = {
    id: 8,
    W: 800,
    H: 600,
    f: { 'hit-explain': { p: { 7: [17, 2, 1, rows] } } },
  };
  const m3 = mockCtx();
  clientDrawHud(m3.ctx, other);
  assert.equal(m3.texts.length, 0);

  const malformed = {
    id: 7,
    W: 800,
    H: 600,
    f: { 'hit-explain': { p: { 7: [17, 2, 'yes', [['stab', 1.5]]] } } },
  };
  const m4 = mockCtx();
  clientDrawHud(m4.ctx, malformed);
  assert.equal(m4.texts.length, 0);
});
