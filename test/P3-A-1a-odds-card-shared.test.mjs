import test from 'node:test';
import assert from 'node:assert/strict';
import oddsMod, { ODDS, oddsFor, oddsForPlayer, init, tick, playerTick, input, snapshot } from '../shared/features/odds-card.js';
import { init as hitInit, traceFor } from '../shared/features/hit-explain.js';
import { busEmit } from '../shared/event-bus.js';

function mkWorld() {
  const players = new Map();
  const moves = {
    ember: { t: 'fire', c: 'special', pw: 60, acc: 100 },
    watergun: { t: 'water', c: 'special', pw: 60, acc: 100 },
    thunder: { t: 'electric', c: 'special', pw: 60, acc: 70 },
    growl: { t: 'normal', c: 'status', acc: 100 },
    slash: { t: 'normal', c: 'physical', pw: 50, hc: true },
    zap: { t: 'electric', c: 'special', pw: 0, acc: 100 },
    ['z'.repeat(30)]: { t: 'supercalifragilistic', c: 'special', pw: 40, acc: 100 },
  };
  const d = {
    moves,
    types: {
      fire: { grass: 2, water: 0.5, fire: 0.5 },
      water: { fire: 2, grass: 0.5, water: 0.5 },
      electric: { water: 2, ground: 0 },
    },
    species: { 1: { t: ['fire'] }, 2: { t: ['water'] }, 3: { t: ['normal'] }, 4: { t: ['ground'] } },
    pokemon: { 1: { t: ['fire'] }, 2: { t: ['grass'] }, 3: { t: ['water'] }, 4: { t: ['ground'] }, 5: { t: ['normal'] } },
  };
  return { players, time: 5, d, fx: [] };
}

function mkP(id, opts = {}) {
  return {
    id,
    x: 0,
    y: 0,
    hp: 100,
    mh: 100,
    lvl: 50,
    sp: 3,
    team: 'a',
    moves: ['ember', 'watergun', 'thunder', 'growl'],
    use: 0,
    ...opts,
  };
}

function mkWild(id, opts = {}) {
  return { id, x: 5, y: 0, hp: 170, mh: 300, lvl: 50, sp: 2, wild: true, team: null, ...opts };
}

function setup(attOpts = {}, tgtOpts = {}) {
  const w = mkWorld();
  const a = mkP(1, attOpts);
  const q = mkWild(201, tgtOpts);
  w.players.set(a.id, a);
  w.players.set(q.id, q);
  return { w, a, q };
}

test('module shape and frozen ODDS', () => {
  assert.equal(oddsMod.id, 'odds-card');
  assert.equal(oddsMod.on, true);
  assert.ok(Object.isFrozen(ODDS));
  assert.deepEqual(ODDS, {
    slots: 4,
    rowMax: 8,
    cap: 6,
    rollMin: 0.85,
    rollMax: 1.0,
    critMul: 1.5,
    minDamage: 1,
  });
});

test('status move yields zero damage fields and status rows', () => {
  const { w } = setup({ moves: ['growl', 'ember', 'thunder', 'slash'] });
  const r = oddsFor(w, 1, 201, 0);
  assert.equal(r.kind, 0);
  assert.equal(r.min, 0);
  assert.equal(r.max, 0);
  assert.equal(r.ko, 0);
  assert.equal(r.crit, 0);
  assert.equal(r.hit, 100);
  assert.deepEqual(r.rows[0], ['status', 100]);
  assert.ok(r.rows.length <= ODDS.rowMax);
});

test('super-effective STAB case matches exact deterministic values', () => {
  const { w } = setup({ sp: 1 });
  const r = oddsFor(w, 1, 201, 0);
  assert.equal(r.slot, 0);
  assert.equal(r.mv, 'ember');
  assert.equal(r.ty, 'fire');
  assert.equal(r.kind, 2);
  assert.equal(r.pw, 60);
  assert.equal(r.eff, 2);
  assert.equal(r.hit, 100);
  assert.equal(r.crit, 6.25);
  assert.equal(r.min, 153);
  assert.equal(r.max, 180);
  assert.equal(r.ko, 39.29);
  assert.deepEqual(
    r.rows.map(x => x[0]),
    ['hit', 'crit', 'eff', 'min', 'max', 'ko', 'critDmg'],
  );
  assert.deepEqual(r.rows[6], ['critDmg', 270]);
  for (const row of r.rows) assert.ok(Number.isFinite(row[1]));
});

test('neutral, resisted and immune effectiveness', () => {
  const neutral = setup({ sp: 3 }, { sp: 5, hp: 500 });
  const rn = oddsFor(neutral.w, 1, 201, 0);
  assert.equal(rn.eff, 1);
  assert.equal(rn.min, 51);
  assert.equal(rn.max, 60);

  const resisted = setup({ sp: 3 }, { sp: 3, hp: 500 });
  const rr = oddsFor(resisted.w, 1, 201, 0);
  assert.equal(rr.eff, 0.5);
  assert.equal(rr.min, 26);
  assert.equal(rr.max, 30);

  const immune = setup({ sp: 3 }, { sp: 4, hp: 500 });
  const ri = oddsFor(immune.w, 1, 201, 2);
  assert.equal(ri.eff, 0);
  assert.equal(ri.hit, 70);
  assert.equal(ri.min, 1);
  assert.equal(ri.max, 1);
  assert.equal(ri.ko, 0);
});

test('STAB and level difference scale damage', () => {
  const noStab = setup({ sp: 3 }, { sp: 5, hp: 500 });
  const n = oddsFor(noStab.w, 1, 201, 0);
  const stab = setup({ sp: 1 }, { sp: 5, hp: 500 });
  const s = oddsFor(stab.w, 1, 201, 0);
  assert.equal(s.min, 77);
  assert.equal(s.max, 90);
  assert.ok(s.max > n.max);

  const hi = setup({ lvl: 70 }, { sp: 5, hp: 500, lvl: 50 });
  const lv = oddsFor(hi.w, 1, 201, 0);
  assert.equal(lv.min, 55);
  assert.equal(lv.max, 65);
});

test('crit variants, accuracy, truncation, power-zero status path', () => {
  const hc = setup({ moves: ['slash'] }, { sp: 5, hp: 500 });
  assert.equal(oddsFor(hc.w, 1, 201, 0).crit, 25);
  const boosted = setup({ crit: 1 }, { sp: 5, hp: 500 });
  assert.equal(oddsFor(boosted.w, 1, 201, 0).crit, 10);
  const p0 = setup({ moves: ['zap'] }, { sp: 5, hp: 500 });
  const r0 = oddsFor(p0.w, 1, 201, 0);
  assert.equal(r0.min, 0);
  assert.equal(r0.max, 0);
  assert.equal(r0.crit, 0);
  assert.equal(r0.rows[0][0], 'status');

  const long = setup({ moves: ['z'.repeat(30)], sp: 3 }, { sp: 5, hp: 500 });
  const rl = oddsFor(long.w, 1, 201, 0);
  assert.equal(rl.mv.length, 24);
  assert.equal(rl.ty.length, 10);
});

test('oddsFor returns null on invalid world/entities/slot/move', () => {
  const { w, a, q } = setup({ moves: ['ember'] });
  assert.equal(oddsFor(null, 1, 201, 0), null);
  assert.equal(oddsFor({}, 1, 201, 0), null);
  assert.equal(oddsFor(w, 999, 201, 0), null);
  assert.equal(oddsFor(w, 1, 999, 0), null);
  for (const bad of [-1, 4, 1.5, '0', null, NaN]) assert.equal(oddsFor(w, 1, 201, bad), null);
  assert.equal(oddsFor(w, 1, 201, 3), null);
  a.moves[0] = 'nope';
  assert.equal(oddsFor(w, 1, 201, 0), null);
  a.moves[0] = 'ember';
  a.dead = true;
  assert.equal(oddsFor(w, 1, 201, 0), null);
  a.dead = false;
  q.hp = 0;
  assert.equal(oddsFor(w, 1, 201, 0), null);
});

test('result is frozen and pure across repeated calls', () => {
  const { w, a, q } = setup();
  const before = JSON.stringify({ w: w.d, a, q });
  const r1 = oddsFor(w, 1, 201, 0);
  const r2 = oddsFor(w, 1, 201, 0);
  assert.ok(Object.isFrozen(r1));
  assert.ok(Object.isFrozen(r1.rows));
  assert.ok(Object.isFrozen(r1.rows[0]));
  assert.deepEqual(r1, r2);
  assert.throws(() => {
    r1.min = 0;
  }, TypeError);
  assert.deepEqual(JSON.parse(JSON.stringify({ w: w.d, a, q })), JSON.parse(before));
});

test('traceFor factor is consumed read-only when attacker matches', () => {
  const { w, a, q } = setup({ sp: 3 }, { sp: 5, hp: 500 });
  q.id = 201;
  init(w);
  hitInit(w);
  const base = oddsFor(w, 1, 201, 0);
  assert.equal(base.min, 51);
  assert.equal(base.max, 60);

  busEmit(w, 'dmg', { a: 2, q: 201, v: 10, e: 1, tr: [['roll', 0.5]] });
  const other = oddsFor(w, 1, 201, 0);
  assert.equal(other.min, 51);
  assert.equal(other.max, 60);

  busEmit(w, 'dmg', {
    a: 1,
    q: 201,
    v: 10,
    e: 1,
    tr: [
      ['pow', 1.1],
      ['roll', 0.9],
    ],
  });
  const withTrace = oddsFor(w, 1, 201, 0);
  assert.equal(withTrace.min, 46);
  assert.equal(withTrace.max, 54);
  const tr = traceFor(w, 201);
  assert.equal(tr.a, 1);
  assert.deepEqual(
    tr.rows.map(x => x[0]),
    ['pow', 'roll'],
  );
  assert.deepEqual(tr.rows[1], ['roll', 0.9]);
  assert.ok(Object.isFrozen(tr.rows));
});

test('pin/clear input validation and immediate row update', () => {
  const w = mkWorld();
  const a = mkP(1, { moves: ['ember', 'watergun', 'thunder', 'growl'], use: 0 });
  const t1 = mkWild(201, { x: 10, sp: 2 });
  const t2 = mkWild(202, { x: 20, sp: 3, hp: 100 });
  w.players.set(1, a);
  w.players.set(201, t1);
  w.players.set(202, t2);
  init(w);
  playerTick(w, a, 0);
  let snap = snapshot(w, a);
  assert.deepEqual(snap.p['1'], [0, 201, 100, 6, 102, 120, 0]);

  input(w, a, { op: 'pin', target: 202, slot: 1 });
  snap = snapshot(w, a);
  assert.deepEqual(snap.p['1'], [1, 202, 100, 6, 26, 30, 0]);

  input(w, a, { op: 'pin', target: 999, slot: 0 });
  input(w, a, { op: 'pin', target: 202, slot: 4 });
  input(w, a, { op: 'pin', target: 202, slot: 1.5 });
  input(w, a, { op: 'bogus' });
  snap = snapshot(w, a);
  assert.deepEqual(snap.p['1'], [1, 202, 100, 6, 26, 30, 0]);

  a.use = 2;
  input(w, a, { op: 'clear' });
  snap = snapshot(w, a);
  assert.deepEqual(snap.p['1'], [2, 201, 70, 6, 51, 60, 0]);
});

test('oddsForPlayer uses pin or nearest target and current slot', () => {
  const w = mkWorld();
  const a = mkP(1, { use: 1 });
  const t1 = mkWild(201, { x: 10, sp: 2 });
  const t2 = mkWild(202, { x: 20, sp: 3, hp: 100 });
  w.players.set(1, a);
  w.players.set(201, t1);
  w.players.set(202, t2);
  init(w);
  const near = oddsForPlayer(w, a);
  assert.equal(near.slot, 1);
  assert.equal(near.mv, 'watergun');
  assert.equal(near.eff, 0.5);

  const pinned = oddsForPlayer(w, a);
  assert.ok(pinned);
  a.oddsPin = { targetId: 202, slot: 0 };
  const pinRow = oddsForPlayer(w, a);
  assert.equal(pinRow.slot, 0);
  assert.equal(pinRow.eff, 0.5);
});

test('snapshot sorts numeric id asc, caps at 6, returns int rows', () => {
  const w = mkWorld();
  const wild = mkWild(900, { x: 10, y: 0, hp: 200, sp: 5 });
  w.players.set(900, wild);
  const ids = [5, 2, 7, 1, 3, 4, 6];
  for (let i = 0; i < ids.length; i++) {
    const p = mkP(ids[i], { x: 0, y: i, sp: 3 });
    w.players.set(p.id, p);
  }
  init(w);
  for (const id of ids) playerTick(w, w.players.get(id), 0);
  const snap = snapshot(w, w.players.get(1));
  assert.ok(snap && snap.p);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '6']);
  for (const key of Object.keys(snap.p)) {
    const row = snap.p[key];
    assert.equal(row.length, 7);
    assert.equal(row[0], 0);
    assert.equal(row[1], 900);
    for (const v of row) assert.ok(Number.isFinite(v));
    assert.ok(row[2] >= 0 && row[2] <= 100 && Number.isInteger(row[2]));
    assert.ok(row[3] >= 0 && row[3] <= 100 && Number.isInteger(row[3]));
    assert.ok(row[4] >= 0 && Number.isInteger(row[4]));
    assert.ok(row[5] >= row[4] && Number.isInteger(row[5]));
    assert.ok(row[6] >= 0 && row[6] <= 100 && Number.isInteger(row[6]));
  }
  assert.equal(snapshot(mkWorld(), null), undefined);
});

test('tick prunes dead pins and dead player rows', () => {
  const w = mkWorld();
  const a = mkP(1);
  const t1 = mkWild(201, { x: 10, sp: 2 });
  const t2 = mkWild(202, { x: 20, sp: 3 });
  w.players.set(1, a);
  w.players.set(201, t1);
  w.players.set(202, t2);
  init(w);
  input(w, a, { op: 'pin', target: 202, slot: 0 });
  t2.hp = 0;
  tick(w, 0);
  playerTick(w, a, 0);
  const snap = snapshot(w, a);
  assert.equal(snap.p['1'][1], 201);
  a.hp = 0;
  tick(w, 0);
  assert.equal(snapshot(w, a), undefined);
});

test('two worlds are isolated and no world own keys are added', () => {
  const wa = mkWorld();
  const wb = mkWorld();
  const a = mkP(1);
  const q = mkWild(201);
  const b1 = mkP(1);
  const bq = mkWild(201);
  wa.players.set(1, a);
  wa.players.set(201, q);
  wb.players.set(1, b1);
  wb.players.set(201, bq);
  const keysBefore = Object.keys(wa).sort();
  init(wa);
  init(wb);
  playerTick(wa, a, 0);
  assert.ok(snapshot(wa, a));
  assert.equal(snapshot(wb, b1), undefined);
  assert.deepEqual(Object.keys(wa).sort(), keysBefore);
  assert.ok(!Object.prototype.hasOwnProperty.call(wa, 'odds-card'));
  assert.equal(wa.fx.length, 0);
});

test('zero RNG/Date/clock reads and zero fx output', () => {
  const { w, a, q } = setup();
  Object.defineProperty(w, 'rand', {
    enumerable: true,
    configurable: true,
    get() {
      throw new Error('rand read');
    },
  });
  const origRandom = Math.random;
  const origDate = Date.now;
  const origPerf = globalThis.performance && globalThis.performance.now;
  const keysBefore = Object.keys(w).sort();
  Math.random = () => {
    throw new Error('rng');
  };
  Date.now = () => {
    throw new Error('clock');
  };
  if (globalThis.performance) {
    globalThis.performance.now = () => {
      throw new Error('perf');
    };
  }
  try {
    init(w);
    const r = oddsFor(w, 1, 201, 0);
    assert.ok(r && Number.isFinite(r.max));
    playerTick(w, a, 0);
    input(w, a, { op: 'pin', target: 201, slot: 0 });
    oddsForPlayer(w, a);
    tick(w, 0);
    const snap = snapshot(w, a);
    assert.ok(snap && snap.p['1']);
    assert.equal(q.hp, 170);
  } finally {
    Math.random = origRandom;
    Date.now = origDate;
    if (globalThis.performance) globalThis.performance.now = origPerf;
  }
  assert.deepEqual(Object.keys(w).sort(), keysBefore);
  assert.equal(w.fx.length, 0);
});
