// P2-A-2b: kill-share contribution ledger feature (bus-only, no existing-file edits).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { busOn, busEmit, PRIORITY } from '../shared/event-bus.js';
import killShare, { init, snapshot, shareOf } from '../shared/features/kill-share.js';

function makeWorld() {
  const w = {
    fx: [],
    players: new Map(),
    time: 0,
  };
  w.label = p => (p.boss ? `Legendary ${p.name}` : p.wild ? `Wild ${p.name}` : p.name);
  w.held = p => (p && p.item ? { id: p.item } : {});
  return w;
}

function mon(id, extra = {}) {
  return {
    id,
    name: 'P' + id,
    sp: 'pika',
    bot: false,
    wild: false,
    npc: false,
    dead: false,
    hp: 100,
    mh: 100,
    item: null,
    party: [],
    ...extra,
  };
}

function put(w, ...list) {
  for (const p of list) w.players.set(p.id, p);
  return w;
}

function hit(w, a, q, v) {
  return busEmit(w, 'dmg', { a, q, v, e: 1, c: 0 });
}

function ko(w, id, by, extra = {}) {
  return busEmit(w, 'ko', { id, by, wild: true, boss: false, sp: 'pika', ...extra });
}

function feeds(w) {
  return w.fx.filter(f => f && f.k === 'feed');
}

function near(actual, expected, eps = 0.0011) {
  assert.ok(Math.abs(actual - expected) <= eps, `expected ${actual} near ${expected}`);
}

test('module shape, empty snapshot and no ledger before a KO', () => {
  assert.equal(killShare.id, 'kill-share');
  assert.equal(killShare.on, true);
  assert.equal(typeof killShare.init, 'function');
  assert.equal(typeof killShare.snapshot, 'function');
  assert.equal(typeof shareOf, 'function');
  const w = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  assert.deepEqual(snapshot(w, w.players.get(1)), { p: {}, l: null });
  assert.equal(shareOf(w, 9), null);
  assert.equal(snapshot(null), undefined);
  assert.equal(shareOf(null, 9), null);
  assert.ok(JSON.stringify(snapshot(w, null)).length <= 2048);
});

test('single attacker gets the full share with finisher breakdown and one feed line', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  hit(w, 1, 9, 100);
  ko(w, 9, 1);
  const s = snapshot(w, w.players.get(1));
  assert.deepEqual(s.p[1], [1, 1, 0.2, 0, 0]);
  assert.deepEqual(s.l, { q: 9, total: 100, rows: [[1, 1]] });
  const f = feeds(w);
  assert.equal(f.length, 1);
  assert.equal(f[0].s, 'Hero earned 100% of the KO credit on Wild Foe.');
  assert.ok(f[0].s.length <= 120);
  assert.deepEqual(shareOf(w, 9), { total: 100, rows: [[1, 1]] });
});

test('multi-attacker shares are sorted by share desc then id asc and accumulate hits', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero' }), mon(2, { name: 'Rival' }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  hit(w, 2, 9, 50);
  hit(w, 1, 9, 20);
  hit(w, 1, 9, 30);
  ko(w, 9, 1);
  const s = snapshot(w, null);
  assert.deepEqual(s.p[1], [1, 0.556, 0.111, 0, 0]);
  assert.deepEqual(s.p[2], [0, 0.444, 0, 0, 0]);
  assert.deepEqual(s.l.rows, [
    [1, 0.556],
    [2, 0.444],
  ]);
  assert.equal(s.l.total, 100);

  // Equal contributions with no killer tie-break by player id ascending.
  const w2 = put(makeWorld(), mon(4, { name: 'D' }), mon(2, { name: 'B' }), mon(3, { name: 'C' }), mon(9, { name: 'Foe', wild: true }));
  init(w2);
  hit(w2, 4, 9, 10);
  hit(w2, 4, 9, 10);
  hit(w2, 2, 9, 19.6);
  hit(w2, 3, 9, 20);
  ko(w2, 9, 0);
  assert.deepEqual(snapshot(w2, null).l.rows, [
    [2, 0.333],
    [3, 0.333],
    [4, 0.333],
  ]);
});

test('finisher bonus rewards the final blow only and keeps the pool normalized', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero' }), mon(2, { name: 'Rival' }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  hit(w, 1, 9, 100);
  hit(w, 2, 9, 100);
  ko(w, 9, 2);
  const s = snapshot(w, null);
  assert.equal(s.p[1][2], 0);
  assert.ok(s.p[2][2] > 0);
  assert.ok(s.p[2][1] > s.p[1][1]);
  near(s.p[1][1], 0.444);
  near(s.p[2][1], 0.556);
  near(s.p[1][1] + s.p[2][1], 1, 0.002);
  assert.deepEqual(s.l.rows, [
    [2, 0.556],
    [1, 0.444],
  ]);
});

test('bench slice applies only when the killer has a living party member', () => {
  const w = put(
    makeWorld(),
    mon(1, {
      name: 'Hero',
      party: [
        { fainted: false, hp: 5 },
        { fainted: true, hp: 0 },
      ],
    }),
    mon(9, { name: 'Foe', wild: true }),
  );
  init(w);
  hit(w, 1, 9, 100);
  ko(w, 9, 1);
  const s = snapshot(w, null);
  assert.deepEqual(s.p[1], [1, 1, 0.17, 0.15, 0]);
  assert.equal(feeds(w)[0].s, 'Hero earned 100% of the KO credit on Wild Foe.');

  // Fainted or zero-hp party members give no bench slice.
  const w2 = put(
    makeWorld(),
    mon(1, {
      name: 'Hero',
      party: [
        { fainted: true, hp: 0 },
        { fainted: false, hp: 0 },
      ],
    }),
    mon(9, { name: 'Foe', wild: true }),
  );
  init(w2);
  hit(w2, 1, 9, 100);
  ko(w2, 9, 1);
  assert.deepEqual(snapshot(w2, null).p[1], [1, 1, 0.2, 0, 0]);
});

test('item slice applies only when the killer holds an item (item field or held lookup)', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero', item: 'leftovers' }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  hit(w, 1, 9, 100);
  ko(w, 9, 1);
  assert.deepEqual(snapshot(w, null).p[1], [1, 1, 0.18, 0, 0.1]);

  const w2 = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  init(w2);
  w2.held = k => (k.id === 1 ? { id: 'berry' } : {});
  hit(w2, 1, 9, 100);
  ko(w2, 9, 1);
  assert.deepEqual(snapshot(w2, null).p[1], [1, 1, 0.18, 0, 0.1]);

  const w3 = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  init(w3);
  hit(w3, 1, 9, 100);
  ko(w3, 9, 1);
  assert.deepEqual(snapshot(w3, null).p[1], [1, 1, 0.2, 0, 0]);
});

test('bench and item slices together normalize the split to 100%', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero', item: 'berry', party: [{ fainted: false, hp: 3 }] }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  hit(w, 1, 9, 100);
  ko(w, 9, 1);
  const row = snapshot(w, null).p[1];
  assert.deepEqual(row, [1, 1, 0.15, 0.15, 0.1]);
  near(row[1] + row[2] + row[3] + row[4], 1.4, 0.002);
});

test('bot-only KO records nothing and pushes no feed line', () => {
  const w = put(makeWorld(), mon(1, { name: 'BotA', bot: true }), mon(2, { name: 'BotB', bot: true }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  hit(w, 1, 9, 80);
  hit(w, 2, 9, 20);
  ko(w, 9, 2);
  assert.deepEqual(snapshot(w, null), { p: {}, l: null });
  assert.equal(feeds(w).length, 0);
  assert.equal(shareOf(w, 9), null);
});

test('an earlier veto on ko prevents finalization; hits survive until a later KO', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  hit(w, 1, 9, 100);
  const off = busOn(w, 'ko', () => false, { priority: PRIORITY.normal });
  const res = ko(w, 9, 1);
  assert.equal(res.vetoed, true);
  assert.deepEqual(snapshot(w, null), { p: {}, l: null });
  assert.equal(shareOf(w, 9), null);
  off();
  ko(w, 9, 1);
  assert.deepEqual(snapshot(w, null).p[1], [1, 1, 0.2, 0, 0]);
  assert.equal(feeds(w).length, 1);
});

test('exactly one feed line per human-credited KO, capped at 120 chars', () => {
  const w = put(makeWorld(), mon(1, { name: 'A'.repeat(90) }), mon(2, { name: 'B'.repeat(90) }), mon(9, { name: 'C'.repeat(90), wild: true }), mon(10, { name: 'Boss', boss: true }));
  init(w);
  hit(w, 1, 9, 60);
  hit(w, 2, 9, 40);
  ko(w, 9, 1);
  assert.equal(feeds(w).length, 1);
  assert.ok(feeds(w)[0].s.length <= 120);
  // Duplicate dmg/ko for the finalized target are ignored.
  hit(w, 2, 9, 50);
  ko(w, 9, 2);
  assert.equal(feeds(w).length, 1);
  assert.deepEqual(snapshot(w, null).l.rows, [
    [1, 0.652],
    [2, 0.348],
  ]);
  // A second KO pushes its own single line.
  hit(w, 1, 10, 100);
  ko(w, 10, 1, { wild: false, boss: true });
  assert.equal(feeds(w).length, 2);
  assert.match(feeds(w)[1].s, /earned 100% of the KO credit on Legendary Boss\./);
});

test('no world.rand calls and no clock/RNG tokens in the feature source', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  let calls = 0;
  w.rand = () => {
    calls++;
    return 0.5;
  };
  init(w);
  hit(w, 1, 9, 100);
  ko(w, 9, 1);
  snapshot(w, null);
  shareOf(w, 9);
  assert.equal(calls, 0);
  const src = fs.readFileSync(new URL('../shared/features/kill-share.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random|Date\.now|new Date|world\.rand/.test(src), false);
});

test('snapshot caps 6 humans sorted by id and stays under 2 KB', () => {
  const w = makeWorld();
  init(w);
  for (let i = 1; i <= 8; i++) {
    put(w, mon(i, { name: 'H' + i }));
    put(w, mon(100 + i, { name: 'T' + i, wild: true }));
    hit(w, i, 100 + i, 10 + i);
    ko(w, 100 + i, i);
  }
  const s = snapshot(w, null);
  assert.deepEqual(Object.keys(s.p), ['1', '2', '3', '4', '5', '6']);
  assert.equal(s.p[7], undefined);
  assert.equal(s.p[8], undefined);
  assert.deepEqual(s.p[1], [1, 1, 0.2, 0, 0]);
  assert.ok(JSON.stringify(s).length <= 2048);
});

test('two worlds keep isolated state and listeners', () => {
  const w1 = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  const w2 = put(makeWorld(), mon(1, { name: 'Other' }), mon(9, { name: 'Foe', wild: true }));
  init(w1);
  init(w2);
  hit(w1, 1, 9, 100);
  ko(w1, 9, 1);
  assert.deepEqual(snapshot(w1, null).p[1], [1, 1, 0.2, 0, 0]);
  assert.deepEqual(snapshot(w2, null), { p: {}, l: null });
  assert.equal(shareOf(w2, 9), null);
  assert.equal(feeds(w2).length, 0);
});

test('shareOf returns a freshly frozen copy', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  hit(w, 1, 9, 100);
  ko(w, 9, 1);
  const a = shareOf(w, 9);
  assert.equal(Object.isFrozen(a), true);
  assert.equal(Object.isFrozen(a.rows), true);
  assert.equal(Object.isFrozen(a.rows[0]), true);
  assert.throws(() => {
    a.total = 1;
  });
  assert.throws(() => {
    a.rows.push([2, 0.5]);
  });
  assert.throws(() => {
    a.rows[0][1] = 0;
  });
  const b = shareOf(w, 9);
  assert.notEqual(a, b);
  assert.deepEqual(b, { total: 100, rows: [[1, 1]] });
  assert.deepEqual(snapshot(w, null).l, { q: 9, total: 100, rows: [[1, 1]] });
});

test('invalid payloads, self-hits, unknown ids and zero contributors are ignored', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero' }), mon(2, { name: 'Rival' }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  busEmit(w, 'dmg', null);
  busEmit(w, 'dmg', { a: 1, q: 1, v: 50 });
  busEmit(w, 'dmg', { a: 77, q: 9, v: 50 });
  busEmit(w, 'dmg', { a: 1, q: 88, v: 50 });
  busEmit(w, 'dmg', { a: 1, q: 9, v: 0 });
  busEmit(w, 'dmg', { a: 1, q: 9, v: -5 });
  busEmit(w, 'dmg', { a: 1, q: 9, v: NaN });
  busEmit(w, 'dmg', { a: 1, q: 9, v: Infinity });
  busEmit(w, 'ko', null);
  hit(w, 1, 9, 100);
  hit(w, 2, 9, 0.4);
  ko(w, 9, 1);
  const s = snapshot(w, null);
  assert.equal(s.p[2], undefined);
  assert.deepEqual(s.l, { q: 9, total: 100, rows: [[1, 1]] });

  // Damage that rounds to zero is a zero contributor: the target is finalized with no ledger row.
  const w2 = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  init(w2);
  hit(w2, 1, 9, 0.4);
  ko(w2, 9, 1);
  assert.deepEqual(snapshot(w2, null), { p: {}, l: null });
  assert.equal(shareOf(w2, 9), null);
  hit(w2, 1, 9, 50);
  ko(w2, 9, 1);
  assert.deepEqual(snapshot(w2, null), { p: {}, l: null });
});

test('finalized target state is pruned only after the entity is gone for 30s of world.time', () => {
  const w = put(makeWorld(), mon(1, { name: 'Hero' }), mon(9, { name: 'Foe', wild: true }));
  init(w);
  hit(w, 1, 9, 100);
  ko(w, 9, 1);
  assert.ok(shareOf(w, 9));
  w.time = 29;
  snapshot(w, null);
  assert.ok(shareOf(w, 9));
  w.players.delete(9);
  snapshot(w, null);
  assert.ok(shareOf(w, 9));
  w.time = 30;
  snapshot(w, null);
  assert.equal(shareOf(w, 9), null);
  assert.deepEqual(snapshot(w, null).p[1], [1, 1, 0.2, 0, 0]);
});

test('last rows cap at 4 while shareOf keeps all human contributors', () => {
  const w = makeWorld();
  init(w);
  put(w, mon(9, { name: 'Foe', wild: true }));
  for (let i = 1; i <= 6; i++) {
    put(w, mon(i, { name: 'H' + i }));
    hit(w, i, 9, i * 10);
  }
  ko(w, 9, 6);
  const s = snapshot(w, null);
  assert.equal(s.l.rows.length, 4);
  assert.deepEqual(
    s.l.rows.map(r => r[0]),
    [6, 5, 4, 3],
  );
  const all = shareOf(w, 9);
  assert.equal(all.rows.length, 6);
  assert.deepEqual(
    all.rows.map(r => r[0]),
    [6, 5, 4, 3, 2, 1],
  );
  near(
    all.rows.reduce((sum, r) => sum + r[1], 0),
    1,
    0.003,
  );
});
