import test from 'node:test';
import assert from 'node:assert/strict';
import * as defer from '../shared/features/evo-defer.js';
import * as rites from '../shared/features/evo-rites.js';

function mkWorld(opts = {}) {
  return {
    opts,
    time: 1000,
    fx: [],
    evolves: [],
    evolve(p, to) {
      this.evolves.push([p.id, to]);
      this.fx.push({ k: 'evo', id: p.id, sp: to });
      p.sp = to;
    },
  };
}

function mkPlayer(over = {}) {
  return {
    id: 1,
    name: 'Ash',
    sp: 'monA',
    lvl: 16,
    bd: 0,
    party: [],
    bot: false,
    wild: false,
    npc: false,
    dead: false,
    temp: false,
    ...over,
  };
}

function levelUpLike(w, p, evo) {
  let held = false;
  if (evo && typeof w.featureHoldEvo === 'function') {
    try {
      held = w.featureHoldEvo(p, evo) === true;
    } catch {
      held = false;
    }
  }
  if (evo && !held) w.evolve(p, evo.to);
  w.fx.push({ k: 'lvl', id: p.id });
  return held;
}

test('off/absent levelUp parity with fake featureHoldEvo seam', () => {
  const w0 = mkWorld();
  defer.init(w0);
  assert.equal(typeof w0.featureHoldEvo, 'function');
  const p0 = mkPlayer();
  const evo = { to: 'monB', lvl: 16 };
  assert.equal(levelUpLike(w0, p0, evo), false);
  assert.equal(p0.sp, 'monB');
  assert.deepEqual(
    w0.fx.map(f => f.k),
    ['evo', 'lvl'],
  );
  assert.equal(defer.snapshot(w0), undefined);
  assert.equal(w0.evolves.length, 1);

  const w1 = mkWorld({ evoDefer: false });
  w1.featureHoldEvo = () => true;
  defer.init(w1);
  const p1 = mkPlayer();
  assert.equal(levelUpLike(w1, p1, evo), true);
  assert.equal(p1.sp, 'monA');
  assert.deepEqual(
    w1.fx.map(f => f.k),
    ['lvl'],
  );
  assert.equal(w1.evolves.length, 0);
  assert.equal(defer.snapshot(w1), undefined);
});

test('ownHold gates: living humans only, valid evo target, pending once', () => {
  const w = mkWorld({ evoDefer: true });
  defer.init(w);
  const evo = { to: 'monB', lvl: 16 };
  for (const over of [{ bot: true }, { wild: true }, { npc: true }, { dead: true }, { temp: true }]) {
    assert.equal(w.featureHoldEvo(mkPlayer(over), evo), false);
  }
  const p = mkPlayer();
  assert.equal(w.featureHoldEvo(p, { to: 42 }), false);
  assert.equal(w.featureHoldEvo(p, null), false);
  assert.equal(w.featureHoldEvo(p, evo), true);
  assert.deepEqual(defer.pendingEvo(w, p.id), { to: 'monB', sp: 'monA', lvl: 16 });
  assert.equal(w.fx.filter(f => f.k === 'feed').length, 1);
  assert.equal(defer.snapshot(w).p['1'][0], 1);
  assert.equal(defer.snapshot(w).p['1'][3], 1);
  assert.equal(w.featureHoldEvo(p, evo), false);
  assert.equal(w.fx.filter(f => f.k === 'feed').length, 1);
  assert.equal(defer.snapshot(w).p['1'][3], 1);
});

test('defer keeps species and re-offers next level; evolve performs once by choice', () => {
  const w = mkWorld({ evoDefer: true });
  defer.init(w);
  const p = mkPlayer({ id: 7, name: 'Mira', sp: 'monA', lvl: 16, hp: 11 });
  const evo = { to: 'monB', lvl: 16 };
  assert.equal(w.featureHoldEvo(p, evo), true);
  defer.input(w, p, { f: 'evo-defer', op: 'defer' });
  assert.equal(p.sp, 'monA');
  assert.equal(p.lvl, 16);
  assert.equal(defer.pendingEvo(w, 7), null);
  assert.equal(defer.snapshot(w).p['7'][0], 0);
  assert.equal(defer.snapshot(w).p['7'][3], 1);
  assert.equal(w.evolves.length, 0);
  assert.equal(w.fx.filter(f => f.k === 'evo').length, 0);
  const txts = w.fx.filter(f => f.k === 'txt');
  assert.equal(txts.length, 1);
  assert.ok(txts[0].s.length <= 80);
  defer.input(w, p, { f: 'evo-defer', op: 'defer' });
  assert.equal(w.fx.filter(f => f.k === 'txt').length, 1);
  p.lvl = 17;
  assert.equal(w.featureHoldEvo(p, evo), true);
  assert.equal(defer.snapshot(w).p['7'][3], 2);
  defer.input(w, p, { f: 'evo-defer', op: 'evolve' });
  assert.equal(w.evolves.length, 1);
  assert.deepEqual(w.evolves[0], [7, 'monB']);
  assert.equal(p.sp, 'monB');
  assert.equal(defer.pendingEvo(w, 7), null);
  const txts2 = w.fx.filter(f => f.k === 'txt');
  assert.equal(txts2.length, 2);
  assert.ok(txts2[1].s.length <= 80);
  defer.input(w, p, { f: 'evo-defer', op: 'evolve' });
  assert.equal(w.evolves.length, 1);
  assert.equal(w.fx.filter(f => f.k === 'txt').length, 2);
});

test('evolve overrides evo-rites hold in both init orders; defer clears without evolve', () => {
  const evo = { to: 'monB', lvl: 16 };
  for (const deferFirst of [true, false]) {
    const w = mkWorld({ evoDefer: true, evoRites: true });
    if (deferFirst) {
      defer.init(w);
      rites.init(w);
    } else {
      rites.init(w);
      defer.init(w);
    }
    const p = mkPlayer({ id: 2, name: 'Rin', bd: 0, party: [] });
    assert.equal(w.featureHoldEvo(p, evo), true);
    assert.equal(w.featureHoldEvo(p, evo), true);
    assert.equal(w.fx.filter(f => f.k === 'feed').length, 1);
    assert.equal(defer.snapshot(w).p['2'][0], 1);
    defer.input(w, p, { f: 'evo-defer', op: 'evolve' });
    assert.equal(w.evolves.length, 1);
    assert.equal(p.sp, 'monB');
    assert.equal(defer.pendingEvo(w, 2), null);
  }
  for (const deferFirst of [true, false]) {
    const w = mkWorld({ evoDefer: true, evoRites: true });
    if (deferFirst) {
      defer.init(w);
      rites.init(w);
    } else {
      rites.init(w);
      defer.init(w);
    }
    const p = mkPlayer({ id: 3, name: 'Sora', bd: 10, party: [{}] });
    assert.equal(w.featureHoldEvo(p, evo), true);
    defer.input(w, p, { f: 'evo-defer', op: 'defer' });
    assert.equal(w.evolves.length, 0);
    assert.equal(w.fx.filter(f => f.k === 'evo').length, 0);
    assert.equal(p.sp, 'monA');
    assert.equal(p.bd, 10);
    assert.deepEqual(p.party, [{}]);
    assert.equal(defer.pendingEvo(w, 3), null);
  }
});

test('off parity with evo-rites in both init orders', () => {
  const evo = { to: 'monB', lvl: 16 };
  for (const deferFirst of [true, false]) {
    for (const unmet of [true, false]) {
      const w = mkWorld({ evoDefer: false, evoRites: true });
      if (deferFirst) {
        defer.init(w);
        rites.init(w);
      } else {
        rites.init(w);
        defer.init(w);
      }
      const p = unmet ? mkPlayer({ id: 5, bd: 0, party: [] }) : mkPlayer({ id: 5, bd: 30, party: [{}, {}] });
      assert.equal(w.featureHoldEvo(p, evo), unmet);
      assert.equal(defer.snapshot(w), undefined);
      assert.equal(w.fx.length, 0);
      assert.equal(w.evolves.length, 0);
    }
  }
});

test('stale pending cleared on species change, death and temp', () => {
  const w = mkWorld({ evoDefer: true });
  defer.init(w);
  const evo = { to: 'monB', lvl: 16 };
  const p = mkPlayer({ id: 9 });
  assert.equal(w.featureHoldEvo(p, evo), true);
  p.sp = 'monC';
  defer.playerTick(w, p, 1);
  assert.equal(defer.pendingEvo(w, 9), null);
  p.sp = 'monA';
  assert.equal(w.featureHoldEvo(p, evo), true);
  p.dead = true;
  defer.playerTick(w, p, 1);
  assert.equal(defer.pendingEvo(w, 9), null);
  p.dead = false;
  assert.equal(w.featureHoldEvo(p, evo), true);
  p.temp = true;
  defer.playerTick(w, p, 1);
  assert.equal(defer.pendingEvo(w, 9), null);
  p.temp = false;
  assert.equal(w.featureHoldEvo(p, evo), true);
  p.sp = 'monZ';
  defer.input(w, p, { f: 'evo-defer', op: 'evolve' });
  assert.equal(w.evolves.length, 0);
  assert.equal(defer.pendingEvo(w, 9), null);
});

test('chained holder OR, throwing prev safe, init idempotent restores prev', () => {
  const evo = { to: 'monB', lvl: 16 };
  const w = mkWorld({ evoDefer: true });
  w.featureHoldEvo = () => {
    throw new Error('boom');
  };
  defer.init(w);
  const p = mkPlayer();
  assert.equal(w.featureHoldEvo(p, evo), true);
  assert.equal(w.featureHoldEvo(p, evo), false);
  assert.equal(w.featureHoldEvo(mkPlayer({ bot: true }), evo), false);

  const w2 = mkWorld({ evoDefer: false });
  let seen = 0;
  w2.featureHoldEvo = (pp, ev) => {
    seen++;
    return ev && ev.to === 'monB';
  };
  defer.init(w2);
  assert.equal(w2.featureHoldEvo(mkPlayer(), evo), true);
  assert.equal(seen, 1);

  let calls = 0;
  const w3 = mkWorld({ evoDefer: false });
  w3.featureHoldEvo = () => {
    calls++;
    return false;
  };
  defer.init(w3);
  defer.init(w3);
  defer.init(w3);
  assert.equal(typeof w3.featureHoldEvo, 'function');
  assert.equal(w3.featureHoldEvo(mkPlayer(), evo), false);
  assert.equal(calls, 1);
});

test('snapshot cap, numeric order, truncation, size and undefined when off/no rows', () => {
  const wOff = mkWorld();
  defer.init(wOff);
  assert.equal(defer.snapshot(wOff), undefined);

  const w = mkWorld({ evoDefer: true, time: 55 });
  defer.init(w);
  const longTo = 'species_' + 'x'.repeat(40);
  for (const id of [10, 2, 5, 1, 7, 3]) {
    const p = mkPlayer({ id, lvl: 12 });
    assert.equal(w.featureHoldEvo(p, { to: longTo, lvl: 12 }), true);
    if (id === 1 || id === 2 || id === 5) defer.input(w, p, { f: 'evo-defer', op: 'defer' });
  }
  const snap = defer.snapshot(w);
  assert.equal(snap.on, 1);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '5']);
  assert.equal(snap.p['3'][0], 1);
  assert.equal(snap.p['3'][1].length, 32);
  assert.equal(snap.p['3'][1], longTo.slice(0, 32));
  assert.equal(snap.p['3'][2], 12);
  assert.equal(snap.p['3'][3], 1);
  assert.equal(snap.p['1'][0], 0);
  assert.equal(snap.p['1'][1], '');
  assert.equal(snap.p['1'][2], 0);
  assert.ok(Buffer.byteLength(JSON.stringify(snap), 'utf8') <= 2048);

  const wCap = mkWorld({ evoDefer: true });
  defer.init(wCap);
  for (let id = 1; id <= 4; id++) {
    assert.equal(wCap.featureHoldEvo(mkPlayer({ id }), { to: 't' }), true);
  }
  assert.equal(wCap.featureHoldEvo(mkPlayer({ id: 5 }), { to: 't' }), false);

  defer.input(w, mkPlayer({ id: 1 }), { f: 'evo-defer', op: 'off' });
  const offSnap = defer.snapshot(w);
  assert.equal(offSnap.on, 0);
  assert.equal(offSnap.p['3'][0], 0);
  assert.equal(offSnap.p['3'][1], '');
});

test('pendingEvo frozen copy, toggle on/off, two worlds isolated, no RNG/Date/DOM', () => {
  const w = mkWorld({ evoDefer: false });
  let randTouched = 0;
  Object.defineProperty(w, 'rand', {
    get() {
      randTouched++;
      throw new Error('no rand');
    },
  });
  defer.init(w);
  const evo = { to: 'monB', lvl: 16 };
  const p = mkPlayer({ id: 4, name: 'Ari' });
  assert.equal(w.featureHoldEvo(p, evo), false);
  defer.input(w, p, { f: 'evo-defer', op: 'on' });
  assert.equal(defer.pendingEvo(w, 4), null);
  assert.equal(w.fx.filter(f => f.k === 'txt').length, 1);
  assert.equal(w.featureHoldEvo(p, evo), true);
  const copy = defer.pendingEvo(w, 4);
  assert.ok(Object.isFrozen(copy));
  assert.deepEqual(copy, { to: 'monB', sp: 'monA', lvl: 16 });
  assert.equal('at' in copy, false);
  assert.throws(() => {
    copy.to = 'x';
  });
  defer.input(w, p, { f: 'evo-defer', op: 'off' });
  assert.equal(w.featureHoldEvo(p, evo), false);
  assert.equal(defer.snapshot(w).on, 0);
  assert.equal(w.fx.filter(f => f.k === 'txt').length, 2);

  const wB = mkWorld({ evoDefer: true });
  defer.init(wB);
  assert.equal(defer.snapshot(wB), undefined);
  assert.equal(wB.featureHoldEvo(mkPlayer({ id: 4 }), evo), true);
  assert.equal(defer.pendingEvo(w, 4), null);
  assert.equal(defer.pendingEvo(wB, 4).to, 'monB');
  assert.ok(w.fx.slice(-1)[0].s.length <= 120);
  assert.equal(randTouched, 0);
});
