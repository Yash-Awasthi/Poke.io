import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import feature, { SNATCH, snatchFor, snapshot } from '../shared/features/item-snatch.js';
import { busEmit } from '../shared/event-bus.js';
import { hash32 } from '../shared/chunkgen.js';

function seedFor(aId, qId, n, ok) {
  for (let s = 1; s < 100000; s++) {
    const r = hash32(s, 'snatch', aId, qId, n) / 4294967296;
    if (r < SNATCH.rate === ok) return s;
  }
  throw new Error('no seed found');
}

function seedSequence(aId, qId, pattern) {
  for (let s = 1; s < 200000; s++) {
    let good = true;
    for (let i = 0; i < pattern.length; i++) {
      const r = hash32(s, 'snatch', aId, qId, i + 1) / 4294967296;
      if (r < SNATCH.rate !== pattern[i]) {
        good = false;
        break;
      }
    }
    if (good) return s;
  }
  throw new Error('no sequence seed found');
}

function mkHuman(id, over = {}) {
  return {
    id,
    name: 'Ash',
    bot: false,
    wild: false,
    npc: false,
    dead: false,
    team: 1,
    x: 0,
    y: 0,
    r: 5,
    hp: 50,
    mh: 100,
    item: null,
    ...over,
  };
}

function mkTarget(id, over = {}) {
  return {
    id,
    name: 'Pidgey',
    bot: true,
    wild: true,
    npc: false,
    dead: false,
    team: 2,
    x: 10,
    y: 0,
    r: 5,
    hp: 20,
    mh: 20,
    item: 'leftovers',
    ...over,
  };
}

function makeWorld(seed) {
  const world = {
    seed,
    time: 0,
    players: new Map(),
    fx: [],
    randCalls: 0,
    rand() {
      world.randCalls += 1;
      return 0.5;
    },
  };
  feature.init(world);
  return world;
}

function addPair(world, aOver = {}, qOver = {}) {
  const a = mkHuman('p1', aOver);
  const q = mkTarget('w1', qOver);
  world.players.set(a.id, a);
  world.players.set(q.id, q);
  return { a, q };
}

function hit(world, a, q, v = 100, extra = {}) {
  return busEmit(world, 'dmg', { a: a.id, q: q.id, v, e: 1, c: 0, ...extra });
}

test('module shape and frozen constants', () => {
  assert.equal(feature.id, 'item-snatch');
  assert.equal(feature.on, true);
  assert.equal(typeof feature.init, 'function');
  assert.equal(typeof feature.snapshot, 'function');
  assert.ok(Object.isFrozen(SNATCH));
  assert.deepEqual(
    { ...SNATCH },
    {
      rate: 0.25,
      drain: 0.12,
      contactPad: 14,
      immune: 8,
      minDmg: 1,
      rowCap: 6,
      triesMax: 99,
    },
  );
});

test('trigger: successful human snatch moves item, heals slice, feeds and records', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const world = makeWorld(seed);
  const { a, q } = addPair(world);
  hit(world, a, q, 100);
  assert.equal(q.item, null);
  assert.equal(a.item, 'leftovers');
  assert.equal(a.hp, 62);
  assert.equal(world.fx.length, 1);
  assert.deepEqual(world.fx[0], { k: 'feed', s: "Ash snatched Pidgey's item!" });
  assert.deepEqual(snapshot(world), { p: { p1: [1, 0, 12] }, l: { q: 'w1', item: 'leftovers' } });
  const row = snatchFor(world, 'p1');
  assert.ok(Object.isFrozen(row));
  assert.deepEqual(row, { stole: 1, denied: 0, healed: 12 });
  assert.throws(() => {
    row.stole = 99;
  }, TypeError);
  assert.equal(snatchFor(world, 'p1').stole, 1);
  assert.equal(snatchFor(world, 'nope'), null);
  assert.equal(world.randCalls, 0);
});

test('contact boundary and invalid hit values', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const atEdge = makeWorld(seed);
  const p1 = addPair(atEdge, {}, { x: 24 });
  hit(atEdge, p1.a, p1.q, 100);
  assert.equal(p1.a.item, 'leftovers');

  const beyond = makeWorld(seed);
  const p2 = addPair(beyond, {}, { x: 24.01 });
  hit(beyond, p2.a, p2.q, 100);
  assert.equal(p2.a.item, null);
  assert.equal(p2.q.item, 'leftovers');
  assert.equal(snapshot(beyond), undefined);
  assert.equal(beyond.fx.length, 0);

  const bad = makeWorld(seed);
  const p3 = addPair(bad);
  hit(bad, p3.a, p3.q, 0);
  hit(bad, p3.a, p3.q, NaN);
  hit(bad, p3.a, p3.q, Infinity);
  assert.equal(p3.q.item, 'leftovers');
  assert.equal(snapshot(bad), undefined);
});

test('skips missing item, held item, non-human and same-team attackers', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const noItem = makeWorld(seed);
  const p0 = addPair(noItem, {}, { item: null });
  hit(noItem, p0.a, p0.q, 100);
  assert.equal(p0.a.item, null);
  assert.equal(snapshot(noItem), undefined);

  const held = makeWorld(seed);
  const pH = addPair(held, { item: 'leftovers' });
  hit(held, pH.a, pH.q, 100);
  assert.equal(pH.a.item, 'leftovers');
  assert.equal(pH.q.item, 'leftovers');
  assert.equal(snapshot(held), undefined);

  for (const over of [{ bot: true }, { wild: true }, { npc: true }]) {
    const w = makeWorld(seed);
    const p = addPair(w, over);
    hit(w, p.a, p.q, 100);
    assert.equal(p.a.item, null);
    assert.equal(p.q.item, 'leftovers');
    assert.equal(snapshot(w), undefined);
  }

  const same = makeWorld(seed);
  const pS = addPair(same, { team: 3 }, { team: 3 });
  hit(same, pS.a, pS.q, 100);
  assert.equal(pS.q.item, 'leftovers');
  assert.equal(snapshot(same), undefined);
});

test('dead attacker skips; dead target with item can still be snatched once', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const deadA = makeWorld(seed);
  const pA = addPair(deadA, { dead: true });
  hit(deadA, pA.a, pA.q, 100);
  assert.equal(pA.q.item, 'leftovers');
  assert.equal(snapshot(deadA), undefined);

  const deadQ = makeWorld(seed);
  const pQ = addPair(deadQ, {}, { dead: true });
  hit(deadQ, pQ.a, pQ.q, 100);
  assert.equal(pQ.a.item, 'leftovers');
  assert.equal(pQ.q.item, null);
  assert.equal(pQ.a.hp, 62);
  pQ.q.item = 'leftovers';
  pQ.a.item = null;
  hit(deadQ, pQ.a, pQ.q, 100);
  assert.equal(pQ.q.item, 'leftovers');
  assert.equal(snatchFor(deadQ, 'p1').stole, 1);
  assert.equal(snatchFor(deadQ, 'p1').denied, 1);
});

test('deterministic try sequence, denied on miss, reset on success', () => {
  const seed = seedSequence('p1', 'w1', [false, true]);
  const world = makeWorld(seed);
  const { a, q } = addPair(world);
  hit(world, a, q, 100);
  assert.equal(a.item, null);
  assert.equal(q.item, 'leftovers');
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 0, denied: 1, healed: 0 });
  assert.equal(world.fx.length, 0);
  hit(world, a, q, 100);
  assert.equal(a.item, 'leftovers');
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 1, denied: 1, healed: 12 });

  q.item = 'leftovers';
  a.item = null;
  a.hp = 50;
  world.time += SNATCH.immune;
  hit(world, a, q, 100);
  assert.equal(a.item, null);
  assert.equal(snatchFor(world, 'p1').denied, 2);
  hit(world, a, q, 100);
  assert.equal(a.item, 'leftovers');
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 2, denied: 2, healed: 24 });
  assert.equal(SNATCH.triesMax, 99);
});

test('immunity window blocks until world.time reaches the window end', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const world = makeWorld(seed);
  const { a, q } = addPair(world);
  hit(world, a, q, 100);
  assert.equal(a.item, 'leftovers');
  assert.equal(world.fx.length, 1);

  q.item = 'leftovers';
  a.item = null;
  a.hp = 50;
  world.time = 7.999;
  hit(world, a, q, 100);
  assert.equal(a.item, null);
  assert.equal(q.item, 'leftovers');
  assert.equal(a.hp, 50);
  assert.equal(world.fx.length, 1);
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 1, denied: 1, healed: 12 });

  world.time = 8;
  hit(world, a, q, 100);
  assert.equal(a.item, 'leftovers');
  assert.equal(q.item, null);
  assert.equal(a.hp, 62);
  assert.equal(world.fx.length, 2);
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 2, denied: 1, healed: 24 });
});

test('drain clamps to max HP and skips when max HP is invalid', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const clamp = makeWorld(seed);
  const p1 = addPair(clamp, { hp: 99, mh: 100 });
  hit(clamp, p1.a, p1.q, 1000);
  assert.equal(p1.a.hp, 100);
  assert.deepEqual(snatchFor(clamp, 'p1'), { stole: 1, denied: 0, healed: 1 });

  const noMh = makeWorld(seed);
  const p2 = addPair(noMh, { hp: 40, mh: undefined });
  hit(noMh, p2.a, p2.q, 100);
  assert.equal(p2.a.item, 'leftovers');
  assert.equal(p2.a.hp, 40);
  assert.deepEqual(snatchFor(noMh, 'p1'), { stole: 1, denied: 0, healed: 0 });

  const minimum = makeWorld(seed);
  const p3 = addPair(minimum, { hp: 10, mh: 100 });
  hit(minimum, p3.a, p3.q, 1);
  assert.equal(p3.a.hp, 11);
  assert.deepEqual(snatchFor(minimum, 'p1'), { stole: 1, denied: 0, healed: 1 });
});

test('feed line is capped at 120 chars and only emitted on success', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const world = makeWorld(seed);
  const a = mkHuman('p1', { name: 'A'.repeat(150) });
  const q = mkTarget('w1', { name: 'B'.repeat(150) });
  world.players.set(a.id, a);
  world.players.set(q.id, q);
  hit(world, a, q, 100);
  assert.equal(world.fx.length, 1);
  assert.equal(world.fx[0].k, 'feed');
  assert.ok(world.fx[0].s.length <= 120);

  const named = makeWorld(seedFor('p1', 'w1', 1, true));
  const pn = addPair(named);
  hit(named, pn.a, pn.q, 100);
  assert.ok(named.fx[0].s.includes("'"));

  const missSeed = seedFor('p1', 'w1', 1, false);
  const miss = makeWorld(missSeed);
  const pair = addPair(miss);
  hit(miss, pair.a, pair.q, 100);
  assert.equal(miss.fx.length, 0);
});

test('damage payload is not mutated and emit is not vetoed', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const world = makeWorld(seed);
  const { a, q } = addPair(world);
  const payload = { a: 'p1', q: 'w1', v: 100, e: 2, c: 1, tr: ['roll'] };
  const before = JSON.stringify(payload);
  const res = busEmit(world, 'dmg', payload);
  assert.equal(JSON.stringify(payload), before);
  assert.equal(payload.v, 100);
  assert.equal(res.vetoed, false);
  assert.equal(a.item, 'leftovers');
  assert.equal(q.item, null);
});

test('ko clears target immunity, tries and the ko entity row', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const world = makeWorld(seed);
  const { a, q } = addPair(world);
  hit(world, a, q, 100);
  q.item = 'leftovers';
  a.item = null;
  world.time = 1;
  busEmit(world, 'ko', { id: 'w1', by: 'p1', wild: true, boss: false, sp: 0 });
  hit(world, a, q, 100);
  assert.equal(a.item, 'leftovers');
  assert.equal(q.item, null);
  assert.equal(snatchFor(world, 'p1').stole, 2);

  busEmit(world, 'ko', { id: 'p1', by: 'w1', wild: false, boss: false, sp: 0 });
  assert.equal(snatchFor(world, 'p1'), null);
});

test('optional itemSnatch hook true refuses without changing item or HP', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const world = makeWorld(seed);
  const { a, q } = addPair(world);
  world.abilityHooks = {
    hasHook(target, name) {
      return name === 'itemSnatch' && target === q;
    },
  };
  hit(world, a, q, 100);
  assert.equal(a.item, null);
  assert.equal(q.item, 'leftovers');
  assert.equal(a.hp, 50);
  assert.equal(world.fx.length, 0);
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 0, denied: 1, healed: 0 });

  delete world.abilityHooks;
  hit(world, a, q, 100);
  assert.equal(a.item, 'leftovers');
  assert.deepEqual(snatchFor(world, 'p1'), { stole: 1, denied: 1, healed: 12 });

  const falseSeed = seedFor('p1', 'w1', 1, true);
  const allow = makeWorld(falseSeed);
  const pair = addPair(allow);
  allow.hasHook = () => false;
  hit(allow, pair.a, pair.q, 100);
  assert.equal(pair.a.item, 'leftovers');
});

test('snapshot caps at 6 humans sorted by id, stays small, and is stable', () => {
  const empty = makeWorld(1);
  assert.equal(snapshot(empty), undefined);

  let seed = 8;
  for (; seed < 10000; seed++) {
    let all = true;
    for (let i = 1; i <= 8 && all; i++) {
      let hitOnce = false;
      for (let n = 1; n <= SNATCH.triesMax; n++) {
        if (hash32(seed, 'snatch', `p${i}`, 'w1', n) / 4294967296 < SNATCH.rate) {
          hitOnce = true;
          break;
        }
      }
      if (!hitOnce) all = false;
    }
    if (all) break;
  }
  const world = makeWorld(seed);
  const q = mkTarget('w1');
  world.players.set(q.id, q);
  for (let i = 1; i <= 8; i++) {
    const a = mkHuman(`p${i}`);
    world.players.set(a.id, a);
    q.item = 'leftovers';
    world.time = i * 9;
    let tries = 0;
    while (a.item == null && tries < 99) {
      hit(world, a, q, 100);
      tries += 1;
    }
    assert.equal(a.item, 'leftovers');
    assert.equal(q.item, null);
  }
  const snap = snapshot(world);
  assert.deepEqual(Object.keys(snap.p), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
  assert.deepEqual(snap.l, { q: 'w1', item: 'leftovers' });
  assert.ok(JSON.stringify(snap).length <= 2048);
  assert.deepEqual(snapshot(world), snap);
  assert.ok(snatchFor(world, 'p7'));
  assert.ok(snatchFor(world, 'p8'));
});

test('two worlds keep separate rows, immunity and last records', () => {
  const seed = seedFor('p1', 'w1', 1, true);
  const w1 = makeWorld(seed);
  const w2 = makeWorld(seed);
  const p1 = addPair(w1);
  const p2 = addPair(w2);
  hit(w1, p1.a, p1.q, 100);
  assert.ok(snatchFor(w1, 'p1'));
  assert.equal(snatchFor(w2, 'p1'), null);
  assert.equal(snapshot(w2), undefined);
  assert.equal(p2.a.item, null);
  assert.equal(p2.q.item, 'leftovers');
  assert.equal(w2.fx.length, 0);
  hit(w2, p2.a, p2.q, 100);
  assert.equal(p2.a.item, 'leftovers');
  assert.equal(snapshot(w2).l.item, 'leftovers');
  assert.equal(snatchFor(w1, 'p1').stole, 1);
  assert.equal(snatchFor(w2, 'p1').stole, 1);
});

test('source uses no external randomness or clock', () => {
  const src = readFileSync(new URL('../shared/features/item-snatch.js', import.meta.url), 'utf8');
  assert.equal(/\bMath\.random\b|\bDate\b|\bworld\.rand\b/.test(src), false);
});
