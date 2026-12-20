import test from 'node:test';
import assert from 'node:assert/strict';
import ranch, { RANCH, ranchOf } from '../shared/features/ranch-handoff.js';
import passport, { PASS, passportOf } from '../shared/features/partner-passport.js';
import { busEmit, busListenerCount } from '../shared/event-bus.js';

const MOVES = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9', 'm10'];
const D = { moves: {} };
for (const m of MOVES) D.moves[m] = { name: m };

function mkWorld() {
  return { mode: 'coop', over: false, time: 12, fx: [], d: D, players: new Map(), rand: undefined };
}

function mkPlayer(id, party = [], extra = {}) {
  const p = { id, sp: 'pikachu', bot: false, wild: false, npc: false, dead: false, party, pc: [], x: 0, y: 0, ...extra };
  return p;
}

function mon(sp, lvl, moves, pending) {
  const m = { sp, lvl, moves };
  if (pending !== undefined) m.pending = pending;
  return m;
}

function withNoRng(fn) {
  const orig = Math.random;
  Math.random = () => {
    throw new Error('rng drawn');
  };
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}

// ---------------------------------------------------------------- ranch

test('ranch deposit then take applies pending moves FIFO, drop-oldest when full', () => {
  const w = mkWorld();
  ranch.init(w);
  const active = mon('eevee', 5, ['m1']);
  const bench = mon('pidgey', 7, ['m1', 'm2', 'm3', 'm4'], ['m5', 'm6']);
  const p = mkPlayer(1, [active, bench]);
  withNoRng(() => {
    ranch.input(w, p, { f: 'ranch-handoff', op: 'deposit', idx: 1 });
  });
  assert.equal(p.party.length, 1);
  assert.equal(p.party[0], active);
  assert.deepEqual(ranch.snapshot(w, p), { b: [[1, 'pidgey', 7, 2]] });
  assert.equal(w.fx.length, 1);
  assert.equal(w.fx[0].k, 'txt');
  assert.equal(w.fx[0].id, 1);
  assert.ok(w.fx[0].s.length <= 80);
  assert.match(w.fx[0].s, /^pidgey is staying at the ranch\.$/);
  const held = ranchOf(w, 1);
  assert.deepEqual(held, [['pidgey', 7, 2]]);
  assert.ok(Object.isFrozen(held) && Object.isFrozen(held[0]));
  assert.throws(() => {
    held[0][0] = 'x';
  });
  withNoRng(() => {
    ranch.input(w, p, { f: 'ranch-handoff', op: 'take', idx: 0 });
  });
  assert.deepEqual(p.party, [active, bench]);
  assert.deepEqual(bench.moves, ['m3', 'm4', 'm5', 'm6']);
  assert.equal(w.fx.length, 2);
  assert.ok(w.fx[1].s.length <= 100);
  assert.match(w.fx[1].s, /^pidgey returned from the ranch and learned 2 move\(s\)\.$/);
  assert.equal(ranch.snapshot(w, p), undefined);
  assert.equal(ranchOf(w, 1), null);
  assert.equal(w.rand, undefined);
});

test('ranch duplicate pending move is skipped without consuming a slot', () => {
  const w = mkWorld();
  ranch.init(w);
  const bench = mon('rattata', 3, ['m1', 'm2', 'm3', 'm4'], ['m1', 'm5', 'm5', 'm6']);
  const p = mkPlayer(1, [mon('eevee', 5, ['m1']), bench]);
  ranch.input(w, p, { op: 'deposit', idx: 1 });
  ranch.input(w, p, { op: 'take', idx: 0 });
  assert.deepEqual(bench.moves, ['m3', 'm4', 'm5', 'm6']);
  assert.match(w.fx[1].s, /learned 2 move\(s\)/);
});

test('ranch refuses last mon, active slot, invalid idx and unknown op without state change', () => {
  const w = mkWorld();
  ranch.init(w);
  const solo = mkPlayer(1, [mon('eevee', 5, ['m1'])]);
  ranch.input(w, solo, { op: 'deposit', idx: 1 });
  assert.equal(solo.party.length, 1);
  assert.equal(w.fx.length, 1);
  assert.ok(w.fx[0].s.length <= 80);
  assert.equal(ranch.snapshot(w, solo), undefined);
  const p = mkPlayer(2, [mon('eevee', 5, ['m1']), mon('pidgey', 4, [])]);
  let beforeFx = w.fx.length;
  for (const msg of [{ op: 'deposit', idx: 0 }, { op: 'deposit', idx: 9 }, { op: 'deposit', idx: 1.5 }, { op: 'deposit', idx: '1' }, { op: 'take', idx: 0 }, { op: 'bogus' }]) {
    ranch.input(w, p, msg);
    assert.equal(p.party.length, 2);
    assert.equal(w.fx.length, beforeFx + 1);
    assert.ok(w.fx[w.fx.length - 1].s.length <= 80);
    beforeFx = w.fx.length;
  }
  assert.equal(ranch.snapshot(w, p), undefined);
});

test('ranch refuses closed world and non-human players', () => {
  const w = mkWorld();
  w.mode = 'br';
  ranch.init(w);
  const p = mkPlayer(1, [mon('eevee', 5), mon('pidgey', 4)]);
  ranch.input(w, p, { op: 'deposit', idx: 1 });
  assert.equal(p.party.length, 2);
  w.mode = 'coop';
  w.over = true;
  const fx = w.fx.length;
  ranch.input(w, p, { op: 'deposit', idx: 1 });
  assert.equal(p.party.length, 2);
  assert.equal(w.fx.length, fx + 1);
  w.over = false;
  const bot = mkPlayer(2, [mon('eevee', 5), mon('pidgey', 4)], { bot: true });
  ranch.input(w, bot, { op: 'deposit', idx: 1 });
  assert.equal(bot.party.length, 2);
});

test('ranch queue capped at queueMax and box capped at boxMax', () => {
  const w = mkWorld();
  ranch.init(w);
  const p = mkPlayer(1, [mon('eevee', 5, ['m1']), mon('pidgey', 4, [], MOVES)]);
  ranch.input(w, p, { op: 'deposit', idx: 1 });
  assert.deepEqual(ranch.snapshot(w, p), { b: [[1, 'pidgey', 4, RANCH.queueMax]] });
  ranch.input(w, p, { op: 'take', idx: 0 });
  assert.deepEqual(p.party[1].moves, ['m5', 'm6', 'm7', 'm8']);
  assert.match(w.fx[1].s, /learned 8 move\(s\)/);
  for (let i = 0; i < RANCH.boxMax; i++) {
    p.party.push(mon('mon' + i, i + 1, ['m1']));
    ranch.input(w, p, { op: 'deposit', idx: 1 });
  }
  p.party.push(mon('extra', 9, ['m1']));
  assert.equal(p.party.length, 3);
  const fx = w.fx.length;
  ranch.input(w, p, { op: 'deposit', idx: 1 });
  assert.equal(p.party.length, 3);
  assert.equal(w.fx.length, fx + 1);
  assert.match(w.fx[fx].s, /full/);
  assert.equal(ranchOf(w, 1).length, RANCH.boxMax);
});

test('ranch take refuses when party is full and keeps the box entry', () => {
  const w = mkWorld();
  ranch.init(w);
  const p = mkPlayer(1, [mon('eevee', 5), mon('pidgey', 4, [], ['m5'])]);
  ranch.input(w, p, { op: 'deposit', idx: 1 });
  p.party.push(mon('bulbasaur', 5));
  assert.equal(p.party.length, 2);
  const fx = w.fx.length;
  ranch.input(w, p, { op: 'take', idx: 0 });
  assert.equal(p.party.length, 2);
  assert.equal(w.fx.length, fx + 1);
  assert.ok(w.fx[fx].s.length <= 80);
  assert.equal(ranchOf(w, 1).length, 1);
  p.party.pop();
  ranch.input(w, p, { op: 'take', idx: 0 });
  assert.equal(p.party.length, 2);
  assert.equal(p.party[1].sp, 'pidgey');
  assert.deepEqual(p.party[1].moves, ['m5']);
});

test('ranch snapshot sorts by player id then box index and caps rows', () => {
  const w = mkWorld();
  ranch.init(w);
  const a = mkPlayer(2, [mon('eevee', 5)]);
  const b = mkPlayer(1, [mon('eevee', 5)]);
  for (let i = 0; i < 4; i++) {
    a.party.push(mon('a' + i, 1 + i, ['m1']));
    ranch.input(w, a, { op: 'deposit', idx: 1 });
    if (i < 3) {
      b.party.push(mon('b' + i, 2 + i, ['m1']));
      ranch.input(w, b, { op: 'deposit', idx: 1 });
    }
  }
  const snap = ranch.snapshot(w, a);
  assert.equal(snap.b.length, RANCH.rowCap);
  assert.deepEqual(
    snap.b.map(r => r[0]),
    [1, 1, 1, 2, 2, 2],
  );
  assert.deepEqual(
    snap.b.map(r => r[1]),
    ['b0', 'b1', 'b2', 'a0', 'a1', 'a2'],
  );
  assert.ok(JSON.stringify(snap).length <= 2048);
  assert.ok(!('ranch-handoff' in w));
});

test('ranch worlds and init are isolated', () => {
  const w1 = mkWorld();
  const w2 = mkWorld();
  ranch.init(w1);
  ranch.init(w2);
  const p = mkPlayer(1, [mon('eevee', 5), mon('pidgey', 4, [], ['m5'])]);
  ranch.input(w1, p, { op: 'deposit', idx: 1 });
  assert.equal(ranchOf(w1, 1).length, 1);
  assert.equal(ranchOf(w2, 1), null);
  assert.equal(ranch.snapshot(w2, p), undefined);
  ranch.init(w1);
  assert.equal(ranchOf(w1, 1), null);
  assert.equal(ranch.snapshot(w1, p), undefined);
});

// ------------------------------------------------------------- passport

function addPlayers(w, list) {
  for (const p of list) w.players.set(p.id, p);
}

test('passport records catch fx for living humans only', () => {
  const w = mkWorld();
  passport.init(w);
  const human = mkPlayer(1);
  addPlayers(w, [human, mkPlayer(2, [], { bot: true }), mkPlayer(3, [], { npc: true }), mkPlayer(4, [], { wild: true }), mkPlayer(5, [], { dead: true })]);
  assert.equal(passport.snapshot(w, human), undefined);
  withNoRng(() => {
    passport.onEvent(w, { k: 'catch', id: 1, sp: 'pidgey' });
    passport.onEvent(w, { k: 'catch', id: 2, sp: 'pidgey' });
    passport.onEvent(w, { k: 'catch', id: 3, sp: 'pidgey' });
    passport.onEvent(w, { k: 'catch', id: 4, sp: 'pidgey' });
    passport.onEvent(w, { k: 'catch', id: 5, sp: 'pidgey' });
    passport.onEvent(w, { k: 'lvl', id: 1, sp: 'pidgey' });
    passport.onEvent(w, { k: 'catch', id: 1 });
  });
  assert.deepEqual(passport.snapshot(w, human), { p: { 1: [1, 1, 0] } });
  const pv = passportOf(w, 1);
  assert.deepEqual(pv, { total: 1, distinct: 1, bond: 0, stamps: [['pidgey', 1, 0, 0]] });
  assert.ok(Object.isFrozen(pv) && Object.isFrozen(pv.stamps) && Object.isFrozen(pv.stamps[0]));
  assert.equal(passportOf(w, 2), null);
  assert.equal(w.rand, undefined);
});

test('passport ko observer credits human attacker, falls back to victim species, never vetoes', () => {
  const w = mkWorld();
  passport.init(w);
  const human = mkPlayer(1);
  const victim = mkPlayer(9, [], { wild: true, sp: 'caterpie' });
  addPlayers(w, [human, mkPlayer(2, [], { bot: true }), victim]);
  assert.equal(busListenerCount(w, 'ko'), 1);
  assert.equal(busListenerCount(w, 'bondGain'), 1);
  const payload = Object.freeze({ id: 9, by: 1, wild: true, boss: false, sp: 'rattata' });
  const res = busEmit(w, 'ko', payload);
  assert.equal(res.vetoed, false);
  assert.equal(res.payload, payload);
  assert.deepEqual(payload, { id: 9, by: 1, wild: true, boss: false, sp: 'rattata' });
  busEmit(w, 'ko', { id: 9, by: 2, wild: true, boss: false, sp: 'rattata' });
  busEmit(w, 'ko', { id: 9, by: 0, wild: true, boss: false, sp: 'rattata' });
  busEmit(w, 'ko', { id: 9, by: 1, wild: true, boss: false });
  assert.deepEqual(passportOf(w, 1), {
    total: 2,
    distinct: 2,
    bond: 0,
    stamps: [
      ['rattata', 0, 1, 0],
      ['caterpie', 0, 1, 0],
    ],
  });
  assert.deepEqual(passport.snapshot(w, human), { p: { 1: [2, 2, 0] } });
});

test('passport bondGain accumulates bondStep stamps with remainder and bond sum', () => {
  const w = mkWorld();
  passport.init(w);
  const human = mkPlayer(1, [], { sp: 'eevee' });
  addPlayers(w, [human, mkPlayer(2, [], { bot: true })]);
  busEmit(w, 'bondGain', { id: 1, v: 6, by: 1, reason: 'ko' });
  assert.deepEqual(passportOf(w, 1).stamps, [['eevee', 0, 0, 0]]);
  assert.equal(passportOf(w, 1).bond, 6);
  busEmit(w, 'bondGain', { id: 1, v: 6, by: 1, reason: 'ko' });
  assert.deepEqual(passportOf(w, 1).stamps, [['eevee', 0, 0, 1]]);
  assert.equal(passportOf(w, 1).bond, 12);
  busEmit(w, 'bondGain', { id: 1, v: 25, by: 1, reason: 'ko' });
  assert.deepEqual(passportOf(w, 1), { total: 3, distinct: 1, bond: 37, stamps: [['eevee', 0, 0, 3]] });
  for (const bad of [
    { id: 2, v: 10, by: 2, reason: 'ko' },
    { id: 1, v: 0, by: 1, reason: 'ko' },
    { id: 1, v: -5, by: 1, reason: 'ko' },
    { id: 1, v: NaN, by: 1, reason: 'ko' },
  ]) {
    busEmit(w, 'bondGain', bad);
  }
  assert.deepEqual(passport.snapshot(w, human), { p: { 1: [3, 1, 37] } });
  assert.equal(PASS.bondStep, 10);
});

test('passport species cap drops oldest, per-species counters cap and row cap sorts ids', () => {
  const w = mkWorld();
  passport.init(w);
  const human = mkPlayer(1, [], { sp: 'eevee' });
  addPlayers(w, [human]);
  for (let i = 0; i < PASS.speciesCap + 6; i++) passport.onEvent(w, { k: 'catch', id: 1, sp: 'sp' + i });
  let pv = passportOf(w, 1);
  assert.equal(pv.stamps.length, PASS.speciesCap);
  assert.equal(pv.distinct, PASS.speciesCap);
  assert.equal(pv.stamps[0][0], 'sp6');
  assert.equal(pv.stamps[pv.stamps.length - 1][0], 'sp' + (PASS.speciesCap + 5));
  assert.equal(pv.total, PASS.speciesCap + 6);
  for (let i = 0; i < 1005; i++) passport.onEvent(w, { k: 'catch', id: 1, sp: 'sp6' });
  pv = passportOf(w, 1);
  assert.equal(pv.stamps[0][1], 999);
  assert.ok(JSON.stringify(passport.snapshot(w, human)).length <= 2048);
  for (let id = 2; id <= 8; id++) {
    addPlayers(w, [mkPlayer(id, [], { sp: 'eevee' })]);
    passport.onEvent(w, { k: 'catch', id, sp: 'sp' + id });
  }
  const snap = passport.snapshot(w, human);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '5', '6']);
  assert.ok(JSON.stringify(snap).length <= 2048);
  const w2 = mkWorld();
  passport.init(w2);
  assert.equal(passport.snapshot(w2, human), undefined);
  assert.equal(passportOf(w2, 1), null);
  passport.init(w);
  assert.equal(passport.snapshot(w, human), undefined);
});

test('passport refuses closed world and keeps two worlds isolated', () => {
  const w1 = mkWorld();
  const w2 = mkWorld();
  passport.init(w1);
  passport.init(w2);
  const human = mkPlayer(1, [], { sp: 'eevee' });
  addPlayers(w1, [human]);
  addPlayers(w2, [mkPlayer(1, [], { sp: 'eevee' })]);
  w1.over = true;
  passport.onEvent(w1, { k: 'catch', id: 1, sp: 'pidgey' });
  busEmit(w1, 'ko', { id: 9, by: 1, wild: true, boss: false, sp: 'pidgey' });
  assert.equal(passport.snapshot(w1, human), undefined);
  w1.over = false;
  passport.onEvent(w1, { k: 'catch', id: 1, sp: 'pidgey' });
  assert.equal(passport.snapshot(w2, human), undefined);
  assert.equal(passportOf(w2, 1), null);
  assert.deepEqual(passport.snapshot(w1, human), { p: { 1: [1, 1, 0] } });
  assert.ok(!('partner-passport' in w1) && !('partner-passport' in w2));
});
