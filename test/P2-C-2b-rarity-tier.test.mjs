import test from 'node:test';
import assert from 'node:assert/strict';
import shared, { RARITY, rarityFor, snapshot } from '../shared/features/rarity-tier.js';
import { hash01 } from '../shared/chunkgen.js';
import { BOND } from '../shared/friendship.js';

function speciesDB() {
  return {
    a: { base: 'a', evo: [{ to: 'b', lvl: 5 }] },
    b: { base: 'b', evo: [{ to: 'c', lvl: 10 }] },
    c: { base: 'c', evo: [] },
    x: { base: 'x', evo: [] },
    gate: { base: 'gate', evo: [{ to: 'c', lvl: 90 }] },
  };
}

function makeWorld(seed = 1) {
  const w = {
    seed,
    d: { species: speciesDB() },
    players: new Map(),
    draws: 0,
    calls: 0,
    recalcCalls: 0,
    wildSeq: 0,
    lastArgs: null,
    rand() {
      this.draws++;
      return 0.5;
    },
    formFor(sp, rf) {
      return rf ? `${sp}-${rf}` : sp;
    },
    startMoves(form) {
      return ['move:' + form];
    },
    recalc(p) {
      this.recalcCalls++;
      p.recalcCount = (p.recalcCount || 0) + 1;
    },
    maxDepth(sp) {
      const row = this.d.species[sp];
      const e = row && row.evo;
      return Array.isArray(e) && e.length ? 1 + Math.max(...e.map(x => this.maxDepth(x.to))) : 0;
    },
    spawnTiered(p, lvlShift = 0) {
      this.calls++;
      this.lastArgs = [p, lvlShift, this];
      this.thisOk = this === w;
      this.rand();
      this.rand();
      return p;
    },
  };
  return w;
}

function addHuman(w, id, extra = {}) {
  const h = { id, sp: 'a', lvl: 20, hp: 20, mh: 100, bd: 0, dead: false, bot: false, wild: false, ...extra };
  w.players.set(id, h);
  return h;
}

function spawnWild(w, sp = 'a', lvl = 100, extra = {}, lvlShift) {
  const wild = { id: 'w' + ++w.wildSeq, sp, form: sp, moves: ['old'], mh: 5, lvl, wild: true, bot: false, dead: false, ...extra };
  w.players.set(wild.id, wild);
  const ret = lvlShift === undefined ? w.spawnTiered(wild) : w.spawnTiered(wild, lvlShift);
  assert.equal(ret, wild);
  return wild;
}

function findSeed(pred, limit = 200000) {
  for (let s = 1; s <= limit; s++) if (pred(s)) return s;
  throw new Error('seed not found');
}

const hitSeed = (id = 1, sp = 'a', n = 0) => findSeed(s => hash01(s, id, n, sp) < RARITY.luckBase);
const missSeed = (id = 1, sp = 'a', n = 0) => findSeed(s => hash01(s, id, n, sp) >= RARITY.luckBase);

test('module shape and frozen RARITY constants', () => {
  assert.equal(shared.id, 'rarity-tier');
  assert.equal(shared.on, true);
  assert.equal(typeof shared.init, 'function');
  assert.equal(typeof shared.snapshot, 'function');
  assert.equal(Object.isFrozen(RARITY), true);
  assert.deepEqual(RARITY, { luckBase: 0.06, luckItem: 0.04, luckBond: 0.03, pityMax: 8, maxDepthUp: 2, rowCap: 6 });
});

test('init wraps spawnTiered once per world and preserves this, args and return', () => {
  const w = makeWorld(1);
  const raw = w.spawnTiered;
  shared.init(w);
  const wrapped = w.spawnTiered;
  assert.notEqual(wrapped, raw);
  shared.init(w);
  assert.equal(w.spawnTiered, wrapped, 'no double wrap on repeated init');
  const wild = { id: 'w1', sp: 'a', form: 'a', moves: [], mh: 0, lvl: 100, wild: true, bot: false, dead: false };
  w.players.set('w1', wild);
  const ret = w.spawnTiered(wild, -2);
  assert.equal(ret, wild);
  assert.equal(w.calls, 1, 'original called once, not twice');
  assert.equal(w.thisOk, true);
  assert.equal(w.lastArgs[0], wild);
  assert.equal(w.lastArgs[1], -2);
});

test('wild spawn rolls for lowest living human, deterministic hash, and upgrades one step', () => {
  const seed = hitSeed(2, 'a', 0);
  const w = makeWorld(seed);
  shared.init(w);
  addHuman(w, 5);
  addHuman(w, 2);
  const wild = spawnWild(w, 'a', 100);
  assert.equal(wild.sp, 'b', 'pity 0 upgrades exactly one depth step');
  assert.equal(wild.form, 'b');
  assert.deepEqual(wild.moves, ['move:b']);
  assert.equal(wild.mh, 0);
  assert.equal(w.recalcCalls, 1);
  assert.deepEqual(snapshot(w), { p: { 2: [0, 6, 1] } });
  assert.deepEqual(rarityFor(w, 2), { pity: 0, luck: 0.06, rares: 1, n: 1 });
  assert.equal(rarityFor(w, 5), null);
  assert.equal(rarityFor(w, 2).pity, 0);
});

test('same seed, id and counter produce identical outcomes across worlds', () => {
  const seed = findSeed(s => hash01(s, 1, 0, 'a') >= 0.06 && hash01(s, 1, 1, 'a') < 0.06);
  const run = () => {
    const w = makeWorld(seed);
    shared.init(w);
    addHuman(w, 1);
    const a = spawnWild(w, 'a', 100);
    const b = spawnWild(w, 'a', 100);
    return { a: a.sp, b: b.sp, row: rarityFor(w, 1), snap: snapshot(w) };
  };
  const x = run();
  const y = run();
  assert.deepEqual(x, y);
  assert.equal(x.a, 'a', 'first roll misses');
  assert.equal(x.b, 'c', 'second roll hits at pity 1 and advances two depths');
  assert.equal(x.row.n, 2);
  assert.equal(x.row.rares, 1);
});

test('held item and friendly bond raise luck and the hit chance', () => {
  const flatSeed = findSeed(s => [1, 2, 3, 4].every(id => hash01(s, id, 0, 'a') >= 0.13));
  const w = makeWorld(flatSeed);
  shared.init(w);
  for (const [id, extra, want] of [
    [1, { item: 'lucky-egg' }, 10],
    [2, { bd: BOND.friendly }, 9],
    [3, { item: 'orb', bd: BOND.friendly }, 13],
    [4, { bd: BOND.friendly - 1 }, 6],
  ]) {
    addHuman(w, id, extra);
  }
  for (const h of w.players.values()) {
    const saved = w.players;
    w.players = new Map([[h.id, h]]);
    spawnWild(w, 'a', 100);
    w.players = saved;
  }
  assert.deepEqual(snapshot(w).p, { 1: [1, 10, 0], 2: [1, 9, 0], 3: [1, 13, 0], 4: [1, 6, 0] });

  const edge = findSeed(s => {
    const r = hash01(s, 1, 0, 'a');
    return r >= 0.06 && r < 0.1;
  });
  const plain = makeWorld(edge);
  shared.init(plain);
  addHuman(plain, 1);
  assert.equal(spawnWild(plain, 'a', 100).sp, 'a', 'base luck misses at the edge seed');
  const lucky = makeWorld(edge);
  shared.init(lucky);
  addHuman(lucky, 1, { item: 'lucky-egg' });
  assert.equal(spawnWild(lucky, 'a', 100).sp, 'b', 'held item luck hits the same seed');
});

test('every miss raises pity and pityMax guarantees a rare result', () => {
  const seed = findSeed(s => {
    for (let n = 0; n < 8; n++) if (hash01(s, 1, n, 'a') < 0.06) return false;
    return true;
  });
  const w = makeWorld(seed);
  shared.init(w);
  addHuman(w, 1);
  for (let i = 1; i <= 8; i++) {
    const wild = spawnWild(w, 'a', 100);
    assert.equal(wild.sp, 'a');
    assert.deepEqual(rarityFor(w, 1), { pity: i, luck: 0.06, rares: 0, n: i });
  }
  assert.deepEqual(snapshot(w).p['1'], [8, 6, 0]);
  const guaranteed = spawnWild(w, 'a', 100);
  assert.equal(guaranteed.sp, 'c', 'pity > 0 advances two depths, maxDepth 2 allows c');
  assert.deepEqual(rarityFor(w, 1), { pity: 0, luck: 0.06, rares: 1, n: 9 });
  assert.deepEqual(snapshot(w).p['1'], [0, 6, 1]);
});

test('no eligible evolution counts as a miss and pity caps at pityMax', () => {
  const seed = hitSeed(1, 'x', 0);
  const w = makeWorld(seed);
  shared.init(w);
  addHuman(w, 1);
  const wild = spawnWild(w, 'x', 100);
  assert.equal(wild.sp, 'x');
  assert.deepEqual(rarityFor(w, 1), { pity: 1, luck: 0.06, rares: 0, n: 1 });
  for (let i = 0; i < 12; i++) spawnWild(w, 'x', 100);
  assert.equal(rarityFor(w, 1).pity, RARITY.pityMax, 'pity never exceeds pityMax');
  assert.equal(snapshot(w).p['1'][0], 8);

  const gate = makeWorld(hitSeed(1, 'gate', 0));
  shared.init(gate);
  addHuman(gate, 1);
  const low = spawnWild(gate, 'gate', 5);
  assert.equal(low.sp, 'gate', 'evolution level gate blocks low level wild');
  assert.deepEqual(rarityFor(gate, 1), { pity: 1, luck: 0.06, rares: 0, n: 1 });
});

test('re-skin updates fields without mutating species data and keeps regional form lookup', () => {
  const w = makeWorld(hitSeed(1, 'a', 0));
  shared.init(w);
  addHuman(w, 1);
  const before = JSON.stringify(w.d.species);
  const wild = spawnWild(w, 'a', 100, { rf: 'alola' });
  assert.equal(wild.sp, 'b');
  assert.equal(wild.form, 'b-alola');
  assert.deepEqual(wild.moves, ['move:b-alola']);
  assert.equal(wild.mh, 0);
  assert.equal(w.recalcCalls, 1);
  assert.equal(wild.recalcCount, 1);
  assert.equal(JSON.stringify(w.d.species), before, 'species rows untouched');
});

test('malformed re-skin data catches, keeps original entity and reverts state', () => {
  const w = makeWorld(hitSeed(1, 'a', 0));
  shared.init(w);
  addHuman(w, 1);
  w.startMoves = () => {
    throw new Error('bad moves data');
  };
  const wild = spawnWild(w, 'a', 100);
  assert.equal(wild.sp, 'a');
  assert.equal(wild.form, 'a');
  assert.deepEqual(wild.moves, ['old']);
  assert.equal(wild.mh, 5);
  assert.equal(rarityFor(w, 1), null);
  assert.equal(snapshot(w), undefined);

  const w2 = makeWorld(hitSeed(1, 'a', 0));
  shared.init(w2);
  addHuman(w2, 1);
  let threw = false;
  w2.recalc = () => {
    if (!threw) {
      threw = true;
      throw new Error('recalc boom');
    }
  };
  const kept = spawnWild(w2, 'a', 100);
  assert.equal(kept.sp, 'a');
  assert.equal(kept.form, 'a');
  assert.deepEqual(kept.moves, ['old']);
  assert.equal(kept.mh, 5);
  assert.equal(rarityFor(w2, 1), null);
});

test('bots, non-wild spawns and worlds without humans skip state', () => {
  const w = makeWorld(hitSeed(1, 'a', 0));
  shared.init(w);
  addHuman(w, 1);
  const bot = { id: 'b1', sp: 'a', lvl: 100, wild: false, bot: true, dead: false };
  w.players.set('b1', bot);
  assert.equal(w.spawnTiered(bot), bot);
  const wildBot = { id: 'wb', sp: 'a', lvl: 100, wild: true, bot: true, dead: false };
  w.players.set('wb', wildBot);
  assert.equal(w.spawnTiered(wildBot), wildBot);
  const human = w.players.get(1);
  assert.equal(w.spawnTiered(human), human);
  assert.equal(snapshot(w), undefined);
  assert.equal(rarityFor(w, 1), null);

  const empty = makeWorld(hitSeed(1, 'a', 0));
  shared.init(empty);
  const wild = { id: 'w1', sp: 'a', form: 'a', moves: [], mh: 0, lvl: 100, wild: true, bot: false, dead: false };
  empty.players.set('w1', wild);
  assert.equal(empty.spawnTiered(wild), wild);
  assert.equal(snapshot(empty), undefined);
});

test('world.rand draw count is unchanged by the rarity wrapper', () => {
  for (const seed of [hitSeed(1, 'a', 0), missSeed(1, 'a', 0)]) {
    const w = makeWorld(seed);
    shared.init(w);
    addHuman(w, 1);
    spawnWild(w, 'a', 100);
    spawnWild(w, 'a', 100);
    assert.equal(w.calls, 2);
    assert.equal(w.draws, 4, 'exactly the original two draws per spawnTiered call');
  }
});

test('explicit human anchor argument is used when original returns a separate wild', () => {
  const w = makeWorld(hitSeed(9, 'a', 0));
  const out = { id: 'w9', sp: 'a', form: 'a', moves: [], mh: 0, lvl: 100, wild: true, bot: false, dead: false };
  w.out = out;
  w.spawnTiered = function (p, lvlShift = 0) {
    this.calls++;
    this.lastArgs = [p, lvlShift];
    return this.out;
  };
  shared.init(w);
  const other = addHuman(w, 1);
  const human = addHuman(w, 9);
  assert.equal(w.spawnTiered(human), out);
  assert.equal(rarityFor(w, 9).n, 1);
  assert.equal(rarityFor(w, 1), null);
  assert.equal(out.sp, 'b');
  assert.ok(other.id === 1);
});

test('snapshot caps at rowCap, sorts numeric ids ascending and is bounded', () => {
  const w = makeWorld(missSeed(99));
  shared.init(w);
  assert.equal(snapshot(w), undefined);
  assert.equal(rarityFor(w, 1), null);
  const ids = [10, 2, 7, 1, 9, 3, 8, 4];
  for (const id of ids) {
    const h = addHuman(w, id);
    const saved = w.players;
    w.players = new Map([[id, h]]);
    const wild = spawnWild(w, 'a', 100);
    w.players = saved;
    wild.id = 'gone' + id;
  }
  const snap = snapshot(w);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4', '7', '8']);
  assert.equal(Object.keys(snap.p).length, RARITY.rowCap);
  for (const row of Object.values(snap.p)) {
    assert.equal(row.length, 3);
    assert.ok(Number.isInteger(row[0]) && row[0] >= 0 && row[0] <= 8);
    assert.ok(Number.isInteger(row[1]) && row[1] >= 0 && row[1] <= 100);
    assert.ok(Number.isInteger(row[2]) && row[2] >= 0 && row[2] <= 999);
  }
  const frozen = rarityFor(w, 1);
  assert.equal(Object.isFrozen(frozen), true);
  assert.throws(() => {
    frozen.pity = 99;
  });
  assert.equal(rarityFor(w, 1).pity, frozen.pity, 'returned copy does not alias live row');
});

test('two worlds are isolated and init resets state without rewrapping', () => {
  const seed = hitSeed(1, 'a', 0);
  const w1 = makeWorld(seed);
  const w2 = makeWorld(seed);
  shared.init(w1);
  shared.init(w2);
  addHuman(w1, 1);
  addHuman(w2, 1);
  spawnWild(w1, 'a', 100);
  assert.ok(snapshot(w1));
  assert.equal(snapshot(w2), undefined);
  assert.equal(rarityFor(w2, 1), null);
  const wrapped = w1.spawnTiered;
  shared.init(w1);
  assert.equal(w1.spawnTiered, wrapped);
  assert.equal(snapshot(w1), undefined);
  assert.equal(rarityFor(w1, 1), null);
  spawnWild(w1, 'a', 100);
  assert.equal(w1.calls, 2, 'still one original call per spawn after reset');
  assert.ok(snapshot(w1));
});
