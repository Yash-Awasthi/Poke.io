// P2-F-3a egg-gacha tests: fragment contract, tickets, deterministic fork stream, pity, unlock pity, guarantees.
import test from 'node:test';
import assert from 'node:assert/strict';
import eggGacha, { GACHA, gachaFor } from '../shared/features/egg-gacha.js';
import { busEmit } from '../shared/event-bus.js';

const SRC = ['daycare', 'raid', 'quest'];

function makeWorld(seed) {
  const w = {
    seed,
    fx: [],
    players: new Map(),
    randCalls: 0,
    eggsGiven: [],
    full: false,
    pool: {
      common: ['c1', 'c2', 'c3', 'c4', 'c5'],
      uncommon: ['u1', 'u2', 'u3', 'u4', 'u5'],
      rare: ['r1', 'r2', 'r3', 'r4', 'r5'],
    },
    rand() {
      this.randCalls++;
      return 0.5;
    },
    eggPoolFor(p, tier) {
      return (this.pool[tier] || []).slice();
    },
    eggFull(p) {
      return this.full || p.eggsFull === true;
    },
    giveEgg(p, src) {
      this.eggsGiven.push({ id: p.id, src });
      return { src };
    },
  };
  return w;
}

function add(w, id = 'h1', extra = {}) {
  const p = { id, bot: false, ...extra };
  w.players.set(id, p);
  return p;
}

function level(w, id = 'h1', times = 1) {
  for (let i = 0; i < times; i++) busEmit(w, 'levelUp', { k: 'lvl', id });
}

function setup(seed) {
  const w = makeWorld(seed);
  eggGacha.init(w);
  const h = add(w);
  return { w, h };
}

test('fragment exact keys, shape, caps, odds sum 100 and size under 2 KB', () => {
  const { w, h } = setup(42);
  assert.equal(eggGacha.snapshot(w, h), undefined);
  assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 1 }), true);
  const snap = eggGacha.snapshot(w, h);
  assert.deepEqual(Object.keys(snap).sort(), ['b', 'f', 'n', 'o', 'p', 't']);
  assert.equal(snap.t, GACHA.ticketsStart - 1);
  assert.equal(snap.n, 10);
  assert.equal(snap.p.length, 3);
  assert.deepEqual(
    snap.p.map(r => r[0]),
    [0, 1, 2],
  );
  for (const r of snap.p) {
    assert.equal(r.length, 3);
    assert.ok(Number.isInteger(r[1]) && r[1] >= 0);
    assert.ok(Number.isInteger(r[2]) && r[2] > 0);
  }
  assert.deepEqual(
    snap.o.map(r => r[0]),
    [0, 1, 2],
  );
  for (const r of snap.o) {
    assert.ok(Number.isInteger(r[1]) && r[1] >= 0 && r[1] <= 100);
  }
  assert.equal(
    snap.o.reduce((s, r) => s + r[1], 0),
    100,
  );
  assert.equal(snap.b.length, 1);
  assert.equal(snap.b[0].length, 3);
  assert.ok(Number.isInteger(snap.b[0][0]) && snap.b[0][0] >= 0 && snap.b[0][0] <= 2);
  assert.equal(typeof snap.b[0][1], 'string');
  assert.ok(snap.b[0][2] === 0 || snap.b[0][2] === 1);
  assert.deepEqual(
    snap.f.map(x => typeof x),
    ['number', 'number', 'number'],
  );
  assert.ok(snap.f.every(x => x === 0 || x === 1));
  assert.ok(Buffer.byteLength(JSON.stringify(snap)) <= 2048);
  assert.ok(Object.isFrozen(snap) && Object.isFrozen(snap.p) && Object.isFrozen(snap.o));
});

test('ticket start, levelUp grant, cap 99, human-only and isolation', () => {
  const w = makeWorld(7);
  eggGacha.init(w);
  const h = add(w);
  add(w, 'bot1', { bot: true });
  add(w, 'dead1', { dead: true });
  add(w, 'npc1', { npc: true });
  add(w, 'wild1', { wild: true });
  level(w, 'bot1', 5);
  level(w, 'dead1', 5);
  level(w, 'npc1', 5);
  level(w, 'wild1', 5);
  assert.equal(gachaFor(w, 'bot1'), null);
  assert.equal(gachaFor(w, 'dead1'), null);
  assert.equal(gachaFor(w, 'h1'), null);
  level(w, 'h1', 1);
  assert.equal(gachaFor(w, 'h1').tickets, GACHA.ticketsStart + GACHA.ticketPerLevel);
  level(w, 'h1', 150);
  assert.equal(gachaFor(w, 'h1').tickets, GACHA.ticketCap);

  const a = setup(11);
  const b = setup(11);
  level(a.w, 'h1', 96);
  assert.equal(eggGacha.input(a.w, a.h, { f: 'egg-gacha', op: 'pull', n: 10 }), true);
  assert.equal(eggGacha.snapshot(b.w, b.h), undefined);
  assert.equal(gachaFor(b.w, 'h1'), null);
  assert.equal(b.w.fx.length, 0);
  assert.equal(a.w.fx.length, 1);
  level(b.w, 'h1', 2);
  assert.equal(gachaFor(b.w, 'h1').tickets, 5);
  assert.equal(eggGacha.input(b.w, b.h, { f: 'egg-gacha', op: 'pull', n: 1 }), true);
  assert.equal(gachaFor(b.w, 'h1').total, 1);
  assert.equal(gachaFor(a.w, 'h1').total, 10);
});

test('pull sizes 1/5/10 spend tickets, record batch, grant eggs through giveEgg and push txt', () => {
  for (const n of GACHA.sizes) {
    const { w, h } = setup(100 + n);
    level(w, 'h1', 96);
    assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n }), true);
    const g = gachaFor(w, 'h1');
    assert.equal(g.tickets, 99 - n);
    assert.equal(g.total, n);
    const snap = eggGacha.snapshot(w, h);
    assert.equal(snap.t, 99 - n);
    assert.equal(snap.b.length, n);
    assert.equal(w.eggsGiven.length, n);
    for (let i = 0; i < n; i++) {
      assert.equal(w.eggsGiven[i].id, 'h1');
      assert.equal(w.eggsGiven[i].src, SRC[snap.b[i][0]]);
    }
    assert.equal(w.fx.length, 1);
    assert.equal(w.fx[0].k, 'txt');
    assert.equal(w.fx[0].id, 'h1');
    assert.equal(w.fx[0].s, `Gacha: pulled ${n} egg(s).`);
    assert.ok(w.fx[0].s.length <= 120);
  }
});

test('invalid pulls are refused with state unchanged', () => {
  const { w, h } = setup(5);
  assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 5 }), false);
  assert.equal(eggGacha.snapshot(w, h), undefined);
  level(w, 'h1', 1);
  assert.equal(gachaFor(w, 'h1').tickets, 4);
  for (const n of [0, 2, 3, 4, 11, -1, 1.5, NaN, '1', null, undefined]) {
    assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n }), false, `n=${String(n)}`);
  }
  assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'buy', n: 1 }), false);
  assert.equal(eggGacha.input(w, h, { f: 'other', op: 'pull', n: 1 }), false);
  assert.equal(eggGacha.input(w, h, null), false);
  assert.equal(eggGacha.input(w, add(w, 'bot', { bot: true }), { f: 'egg-gacha', op: 'pull', n: 1 }), false);
  assert.equal(gachaFor(w, 'h1').tickets, 4);
  assert.equal(gachaFor(w, 'h1').total, 0);
  assert.equal(w.eggsGiven.length, 0);
  assert.equal(w.fx.length, 0);
  assert.equal(eggGacha.snapshot(w, h).b.length, 0);
});

test('forked stream is deterministic across two worlds with the same seed', () => {
  const a = setup(1234);
  const b = setup(1234);
  level(a.w, 'h1', 96);
  level(b.w, 'h1', 96);
  for (const n of [10, 5, 1]) {
    assert.equal(eggGacha.input(a.w, a.h, { f: 'egg-gacha', op: 'pull', n }), true);
    assert.equal(eggGacha.input(b.w, b.h, { f: 'egg-gacha', op: 'pull', n }), true);
    assert.deepEqual(eggGacha.snapshot(a.w, a.h), eggGacha.snapshot(b.w, b.h));
    assert.deepEqual(gachaFor(a.w, 'h1'), gachaFor(b.w, 'h1'));
    assert.deepEqual(a.w.eggsGiven, b.w.eggsGiven);
  }
});

test('pity increments, resets, boosts odds and sets featured flags', () => {
  let seenBoost1 = false;
  let seenBoost2 = false;
  outer: for (let seed = 1; seed <= 80; seed++) {
    const { w, h } = setup(seed);
    level(w, 'h1', 96);
    let prev1 = 0;
    let prev2 = 0;
    for (let i = 0; i < 99; i++) {
      if (!eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 1 })) break;
      const snap = eggGacha.snapshot(w, h);
      const tier = snap.b[snap.b.length - 1][0];
      const p1 = snap.p[1][1];
      const p2 = snap.p[2][1];
      if (tier === 0) {
        assert.equal(p1, prev1 + 1);
        assert.equal(p2, prev2 + 1);
      } else if (tier === 1) {
        assert.equal(p1, 0);
        assert.equal(p2, prev2 + 1);
      } else {
        assert.equal(p1, 0);
        assert.equal(p2, 0);
      }
      assert.equal(
        snap.o.reduce((s, r) => s + r[1], 0),
        100,
      );
      assert.ok(snap.o.every(r => Number.isInteger(r[1])));
      assert.equal(snap.f[0], 0);
      assert.equal(snap.f[1], p1 >= GACHA.pity.uncommon ? 1 : 0);
      assert.equal(snap.f[2], p2 >= GACHA.pity.rare ? 1 : 0);
      if (p1 >= GACHA.pity.uncommon) {
        assert.ok(snap.o[1][1] > 25);
        seenBoost1 = true;
      }
      if (p2 >= GACHA.pity.rare) {
        assert.ok(snap.o[2][1] > 5);
        seenBoost2 = true;
      }
      prev1 = p1;
      prev2 = p2;
    }
    if (seenBoost1 && seenBoost2) break outer;
  }
  assert.ok(seenBoost1, 'uncommon pity boost observed');
  assert.ok(seenBoost2, 'rare pity boost observed');
});

test('unlock pity forces a new species after ten duplicates', () => {
  const w = makeWorld(9);
  eggGacha.init(w);
  const h = add(w);
  w.pool.common = ['a'];
  w.pool.uncommon = ['a'];
  w.pool.rare = ['a'];
  level(w, 'h1', 20);
  for (let i = 0; i < 11; i++) {
    assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 1 }), true);
    const snap = eggGacha.snapshot(w, h);
    assert.equal(snap.b[snap.b.length - 1][1], 'a');
  }
  assert.deepEqual(gachaFor(w, 'h1').unlocked, ['a']);
  w.pool.common = ['a', 'b'];
  w.pool.uncommon = ['a', 'b'];
  w.pool.rare = ['a', 'b'];
  assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 1 }), true);
  const snap = eggGacha.snapshot(w, h);
  assert.equal(snap.b[snap.b.length - 1][1], 'b');
  assert.deepEqual(gachaFor(w, 'h1').unlocked, ['a', 'b']);
});

test('ten-pull guarantees at least one rare by upgrading the last egg', () => {
  let checked = false;
  for (let seed = 1; seed <= 60; seed++) {
    const a = setup(seed);
    const b = setup(seed);
    level(a.w, 'h1', 96);
    level(b.w, 'h1', 96);
    assert.equal(eggGacha.input(a.w, a.h, { f: 'egg-gacha', op: 'pull', n: 10 }), true);
    for (let i = 0; i < 10; i++) {
      assert.equal(eggGacha.input(b.w, b.h, { f: 'egg-gacha', op: 'pull', n: 1 }), true);
    }
    const ba = eggGacha.snapshot(a.w, a.h).b;
    const bb = eggGacha.snapshot(b.w, b.h).b;
    assert.equal(ba.length, 10);
    assert.equal(bb.length, 10);
    assert.deepEqual(ba.slice(0, 9), bb.slice(0, 9));
    if (!bb.some(r => r[0] === 2)) {
      assert.equal(ba[9][0], 2);
      assert.ok(a.w.pool.rare.includes(ba[9][1]));
      checked = true;
      break;
    }
    assert.deepEqual(ba, bb);
  }
  assert.ok(checked, 'found a ten-pull without a natural rare');
});

test('shiny roll is recorded only as a batch marker', () => {
  let shinies = 0;
  for (let seed = 1; seed <= 40 && shinies === 0; seed++) {
    const { w, h } = setup(seed * 131 + 3);
    level(w, 'h1', 96);
    for (let i = 0; i < 9; i++) {
      assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 10 }), true);
    }
    const snap = eggGacha.snapshot(w, h);
    for (const row of snap.b) {
      assert.ok(row[2] === 0 || row[2] === 1);
      shinies += row[2];
    }
    for (const g of w.eggsGiven) assert.deepEqual(Object.keys(g).sort(), ['id', 'src']);
  }
  assert.ok(shinies > 0, 'observed at least one shiny marker');
});

test('full pouch skips giveEgg but still spends tickets and records batch; missing giveEgg is safe', () => {
  const full = setup(21);
  full.w.full = true;
  level(full.w, 'h1', 96);
  assert.equal(eggGacha.input(full.w, full.h, { f: 'egg-gacha', op: 'pull', n: 5 }), true);
  assert.equal(full.w.eggsGiven.length, 0);
  assert.equal(gachaFor(full.w, 'h1').tickets, 94);
  assert.equal(eggGacha.snapshot(full.w, full.h).b.length, 5);
  assert.equal(full.w.fx[0].s, 'Gacha: pulled 5 egg(s).');

  const noGive = setup(22);
  delete noGive.w.giveEgg;
  assert.equal(eggGacha.input(noGive.w, noGive.h, { f: 'egg-gacha', op: 'pull', n: 1 }), true);
  assert.equal(eggGacha.snapshot(noGive.w, noGive.h).b.length, 1);
});

test('bot/npc/wild/dead snapshots stay undefined', () => {
  const w = makeWorld(31);
  eggGacha.init(w);
  const h = add(w);
  eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 1 });
  for (const [id, extra] of [
    ['b', { bot: true }],
    ['n', { npc: true }],
    ['w', { wild: true }],
    ['d', { dead: true }],
  ]) {
    const p = add(w, id, extra);
    assert.equal(eggGacha.snapshot(w, p), undefined);
    assert.equal(eggGacha.input(w, p, { f: 'egg-gacha', op: 'pull', n: 1 }), false);
  }
  assert.equal(eggGacha.snapshot(w, null), undefined);
});

test('gachaFor returns frozen copy or null and no own world keys are added', () => {
  const w = makeWorld(41);
  const keysBefore = Reflect.ownKeys(w).length;
  eggGacha.init(w);
  const h = add(w);
  assert.equal(gachaFor(w, 'h1'), null);
  assert.equal(gachaFor(w, 'missing'), null);
  assert.equal(gachaFor(null, 'h1'), null);
  eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 1 });
  const g = gachaFor(w, 'h1');
  assert.ok(Object.isFrozen(g));
  assert.ok(Object.isFrozen(g.misses));
  assert.ok(Object.isFrozen(g.unlocked));
  assert.deepEqual(Object.keys(g).sort(), ['misses', 'tickets', 'total', 'unlocked']);
  assert.equal(Reflect.ownKeys(w).length, keysBefore);
  assert.equal('egg-gacha' in w, false);
});

test('no world.rand, Math.random or Date draws during init, input and snapshot', () => {
  const origRandom = Math.random;
  const origNow = Date.now;
  let randomCalls = 0;
  let dateCalls = 0;
  Math.random = () => {
    randomCalls++;
    return 0.25;
  };
  Date.now = () => {
    dateCalls++;
    return 0;
  };
  try {
    const { w, h } = setup(77);
    level(w, 'h1', 96);
    assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 10 }), true);
    assert.equal(eggGacha.input(w, h, { f: 'egg-gacha', op: 'pull', n: 5 }), true);
    eggGacha.snapshot(w, h);
    gachaFor(w, 'h1');
    assert.equal(w.randCalls, 0);
    assert.equal(randomCalls, 0);
    assert.equal(dateCalls, 0);
  } finally {
    Math.random = origRandom;
    Date.now = origNow;
  }
});
