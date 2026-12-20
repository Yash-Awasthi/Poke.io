import test from 'node:test';
import assert from 'node:assert/strict';
import feature, { LEAD_TRAITS, traitOf, observe, init, playerTick, snapshot } from '../shared/features/active-field-traits.js';

function human(over = {}) {
  return {
    id: 1,
    x: 100,
    y: 200,
    vx: 100,
    vy: 0,
    ab: 'static',
    item: null,
    lvl: 20,
    dead: false,
    wild: false,
    npc: false,
    bot: false,
    duel: false,
    ...over,
  };
}

function makeWorld(extra = {}) {
  const calls = { ambush: [], treat: [], zone: [], rand: 0 };
  const w = {
    time: 0,
    tile() {
      return 'tall';
    },
    inZone(x, y, z) {
      calls.zone.push([x, y, z]);
      return false;
    },
    ambush(...args) {
      calls.ambush.push(args);
      return { id: 900 };
    },
    dropTreat(...args) {
      calls.treat.push(args);
    },
    rand() {
      calls.rand++;
      return 0.5;
    },
    ...extra,
  };
  return { w, calls };
}

test('lead trait table is frozen, compact, and resolves own keys only', () => {
  assert.equal(feature.id, 'active-field-traits');
  assert.equal(feature.on, true);
  assert.equal(Object.isFrozen(LEAD_TRAITS), true);
  assert.ok(Object.keys(LEAD_TRAITS).length <= 8);
  const expected = {
    static: 'electric',
    'lightning-rod': 'electric',
    'motor-drive': 'electric',
    'flame-body': 'fire',
    'poison-point': 'poison',
    swarm: 'bug',
    'lucky-egg': 'treat',
  };
  for (const [key, id] of Object.entries(expected)) {
    const row = LEAD_TRAITS[key];
    assert.ok(row, key);
    assert.equal(row.id, id, key);
    assert.equal(typeof row.label, 'string', key);
    assert.equal(Object.isFrozen(row), true, key);
    assert.ok(!Object.hasOwn(row, 'types') || Object.isFrozen(row.types), key);
  }
  assert.equal(LEAD_TRAITS['lucky-egg'].treatMul, 1.5);
  assert.deepEqual([...LEAD_TRAITS.static.types], ['electric']);
  assert.equal(traitOf(null), null);
  assert.equal(traitOf(undefined), null);
  assert.equal(traitOf('static'), null);
  for (const bad of ['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__']) {
    assert.equal(traitOf({ ab: bad }), null, `ability ${bad}`);
    assert.equal(traitOf({ item: bad }), null, `item ${bad}`);
  }
  const inherited = Object.create({ static: LEAD_TRAITS.static });
  inherited.ab = 'constructor';
  inherited.item = 'toString';
  assert.equal(traitOf(inherited), null);
  assert.equal(traitOf({ ab: 'unknown', item: 'missing' }), null);
});

test('ability and item resolvers plus pure observe helper', () => {
  const { w } = makeWorld();
  init(w);
  const p = human({ ab: 'static', item: 'leftovers' });
  assert.equal(traitOf(p), LEAD_TRAITS.static);
  assert.equal(observe(w, p), LEAD_TRAITS.static);
  assert.equal(observe(w, null), null);
  assert.equal(traitOf({ ab: 'lightning-rod' }).id, 'electric');
  assert.equal(traitOf({ ab: 'motor-drive' }).id, 'electric');
  assert.equal(traitOf({ ab: 'flame-body' }).id, 'fire');
  assert.equal(traitOf({ ab: 'poison-point' }).id, 'poison');
  assert.equal(traitOf({ ab: 'swarm' }).id, 'bug');
  assert.equal(traitOf({ ab: 'blaze', item: 'lucky-egg' }), LEAD_TRAITS['lucky-egg']);
  assert.equal(traitOf({ ab: 'static', item: 'lucky-egg' }), LEAD_TRAITS.static);
  assert.equal(snapshot(w, p), undefined);
});

test('no trigger while idle, in duel, dead, non-human, blocked, or non-matching', () => {
  const cases = [
    ['idle', { vx: 0, vy: 0 }, {}],
    ['boundary speed', { vx: 80, vy: 0 }, {}],
    ['duel', { duel: true }, {}],
    ['dead', { dead: true }, {}],
    ['bot', { bot: true }, {}],
    ['wild', { wild: true }, {}],
    ['npc', { npc: true }, {}],
    ['non-matching', { ab: 'blaze', item: 'leftovers' }, {}],
    ['zone', {}, { inZone: () => true }],
    ['water tile', {}, { tile: () => 'water' }],
    ['solid tile', {}, { tile: () => ({ solid: true }) }],
    ['missing tile', {}, { tile: undefined }],
  ];
  for (const [name, over, extra] of cases) {
    const { w, calls } = makeWorld(extra);
    init(w);
    const p = human(over);
    for (let t = 0; t <= 40; t++) {
      w.time = t;
      playerTick(w, p, 1);
    }
    assert.equal(calls.ambush.length, 0, `${name}: ambush`);
    assert.equal(calls.treat.length, 0, `${name}: treat`);
    assert.equal(calls.rand, 0, `${name}: rand`);
    assert.equal(snapshot(w, p), undefined, `${name}: snapshot`);
  }
});

test('walking with static triggers electric ambush on cadence with fixed coordinates', () => {
  const { w, calls } = makeWorld();
  init(w);
  const p = human({ id: 7, ab: 'static', lvl: 20 });
  w.time = 0;
  playerTick(w, p, 0.016);
  assert.equal(calls.ambush.length, 0);
  w.time = 7.99;
  playerTick(w, p, 0.016);
  assert.equal(calls.ambush.length, 0);
  w.time = 8;
  playerTick(w, p, 0.016);
  assert.equal(calls.ambush.length, 1);
  assert.equal(calls.ambush[0][0], p);
  assert.deepEqual(calls.ambush[0][1], ['electric']);
  assert.equal(calls.ambush[0][2], 'approaches');
  assert.equal(calls.ambush[0][3], 190);
  assert.equal(calls.ambush[0][4], 200);
  assert.deepEqual(snapshot(w, p), { p: { 7: ['electric', 1] } });
  w.time = 15.99;
  playerTick(w, p, 0.016);
  assert.equal(calls.ambush.length, 1);
  w.time = 16;
  playerTick(w, p, 0.016);
  assert.equal(calls.ambush.length, 2);
  assert.deepEqual(snapshot(w, p), { p: { 7: ['electric', 2] } });
  assert.equal(calls.rand, 0);
  assert.equal(calls.zone.length > 0, true);
  assert.deepEqual(calls.zone[0], [100, 200, 0]);
});

test('cadence clamps at four seconds for high levels and carries partner type', () => {
  const { w, calls } = makeWorld();
  init(w);
  const p = human({ ab: 'flame-body', lvl: 200 });
  w.time = 0;
  playerTick(w, p, 1);
  w.time = 3.99;
  playerTick(w, p, 1);
  assert.equal(calls.ambush.length, 0);
  w.time = 4;
  playerTick(w, p, 1);
  assert.equal(calls.ambush.length, 1);
  assert.deepEqual(calls.ambush[0][1], ['fire']);
  assert.equal(calls.rand, 0);
});

test('lucky-egg drops treats on cadence and snapshot follows current partner', () => {
  const { w, calls } = makeWorld();
  init(w);
  const p = human({ id: 3, ab: null, item: 'lucky-egg', lvl: 0 });
  w.time = 0;
  playerTick(w, p, 1);
  w.time = 8.99;
  playerTick(w, p, 1);
  assert.equal(calls.treat.length, 0);
  assert.deepEqual(snapshot(w, p), { p: { 3: ['treat', 0] } });
  w.time = 9;
  playerTick(w, p, 1);
  assert.equal(calls.treat.length, 1);
  assert.equal(calls.treat[0][0], p);
  assert.equal(calls.treat[0][1], 190);
  assert.equal(calls.treat[0][2], 200);
  assert.equal(calls.ambush.length, 0);
  assert.deepEqual(snapshot(w, null), { p: { 3: ['treat', 1] } });
  p.item = 'leftovers';
  assert.equal(snapshot(w, p), undefined);
  p.ab = 'flame-body';
  assert.deepEqual(snapshot(w, p), { p: { 3: ['fire', 1] } });
  p.vx = 0;
  p.vy = 0;
  w.time = 20;
  playerTick(w, p, 1);
  assert.deepEqual(snapshot(w, null), { p: { 3: ['fire', 1] } });
  assert.equal(calls.ambush.length, 0);
  assert.equal(calls.rand, 0);
});

test('standing still, dueling, or dying keeps count and snapshot unchanged', () => {
  const { w, calls } = makeWorld();
  init(w);
  const p = human({ id: 2, ab: 'static', lvl: 20 });
  w.time = 0;
  playerTick(w, p, 1);
  w.time = 8;
  playerTick(w, p, 1);
  assert.equal(calls.ambush.length, 1);
  const before = snapshot(w, p);
  p.vx = 0;
  p.vy = 0;
  w.time = 50;
  playerTick(w, p, 1);
  playerTick(w, p, 1);
  assert.equal(calls.ambush.length, 1);
  assert.deepEqual(snapshot(w, p), before);
  p.vx = 100;
  p.duel = true;
  w.time = 60;
  playerTick(w, p, 1);
  assert.equal(calls.ambush.length, 1);
  assert.deepEqual(snapshot(w, p), before);
  p.duel = false;
  p.dead = true;
  w.time = 70;
  playerTick(w, p, 1);
  assert.equal(calls.ambush.length, 1);
  assert.equal(snapshot(w, p), undefined);
  assert.equal(calls.rand, 0);
});

test('snapshot sorts numeric ids, caps four rows and count 999, stays under 2 KB', () => {
  const { w, calls } = makeWorld();
  init(w);
  const players = [10, 2, 30, 4, 50, 6].map(id => human({ id, ab: 'static', lvl: 0 }));
  w.time = 0;
  for (const p of players) playerTick(w, p, 1);
  w.time = 9;
  for (const p of players) playerTick(w, p, 1);
  assert.equal(calls.ambush.length, 6);
  const snap = snapshot(w, null);
  assert.deepEqual(Object.keys(snap.p), ['2', '4', '6', '10']);
  assert.deepEqual(snap.p['2'], ['electric', 1]);
  assert.equal(snap.p['30'], undefined);
  assert.equal(snap.p['50'], undefined);
  assert.ok(Buffer.byteLength(JSON.stringify(snap), 'utf8') <= 2048);

  const { w: w2 } = makeWorld({ ambush() {} });
  init(w2);
  const q = human({ id: 1, ab: 'static', lvl: 100 });
  w2.time = 0;
  playerTick(w2, q, 1);
  for (let i = 1; i <= 1005; i++) {
    w2.time = i * 4;
    playerTick(w2, q, 1);
  }
  assert.deepEqual(snapshot(w2, q), { p: { 1: ['electric', 999] } });
});

test('missing ambush or dropTreat hooks skip silently with no direct RNG', () => {
  const { w, calls } = makeWorld({ ambush: undefined, dropTreat: undefined });
  init(w);
  const p = human({ id: 1, ab: 'static', lvl: 20 });
  for (let t = 0; t <= 40; t++) {
    w.time = t;
    assert.doesNotThrow(() => playerTick(w, p, 1));
  }
  assert.equal(calls.rand, 0);
  assert.equal(snapshot(w, p).p['1'][1], 0);

  const { w: w2, calls: c2 } = makeWorld({ dropTreat: undefined });
  init(w2);
  const q = human({ id: 2, ab: null, item: 'lucky-egg', lvl: 20 });
  for (let t = 0; t <= 40; t++) {
    w2.time = t;
    playerTick(w2, q, 1);
  }
  assert.equal(c2.treat.length, 0);
  assert.equal(c2.ambush.length, 0);
  assert.equal(c2.rand, 0);
  assert.equal(snapshot(w2, q).p['2'][1], 0);
});

test('worlds stay isolated and the feature adds no own keys to world or player', () => {
  const a = makeWorld();
  const b = makeWorld();
  init(a.w);
  init(b.w);
  const p = human({ id: 5, ab: 'static', lvl: 20 });
  const wKeys = Object.keys(a.w).sort();
  const pKeys = Object.keys(p).sort();
  a.w.time = 0;
  playerTick(a.w, p, 1);
  a.w.time = 8;
  playerTick(a.w, p, 1);
  assert.equal(a.calls.ambush.length, 1);
  assert.equal(snapshot(b.w, p), undefined);
  assert.deepEqual(snapshot(a.w, p), { p: { 5: ['electric', 1] } });
  b.w.time = 0;
  playerTick(b.w, p, 1);
  b.w.time = 8;
  playerTick(b.w, p, 1);
  assert.equal(b.calls.ambush.length, 1);
  assert.deepEqual(snapshot(b.w, p), { p: { 5: ['electric', 1] } });
  assert.deepEqual(Object.keys(a.w).sort(), wKeys);
  assert.deepEqual(Object.keys(p).sort(), pKeys);
  init(a.w);
  assert.equal(snapshot(a.w, p), undefined);
  assert.deepEqual(snapshot(b.w, p), { p: { 5: ['electric', 1] } });
});
