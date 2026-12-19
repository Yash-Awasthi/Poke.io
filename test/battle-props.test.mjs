// Battle correctness properties (T7 R3): seeded property checks for the
// RNG-correct damage roll, accuracy bounds, action ordering comparator laws,
// damage event validation and the live battle-props registry feature.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import feature, {
  damageRoll,
  accuracyHit,
  orderActions,
  checkDamageEvent,
  clamp01,
} from '../shared/features/battle-props.js';
import { calcDamage, typeMul, CRIT } from '../shared/rules.js';
import { World } from '../shared/sim.js';

const FULL_DATA_URL = new URL('../data/game.json', import.meta.url);
const FIXTURE_URL = new URL('./fixtures/game.fixture.json', import.meta.url);
const fullDataPath = process.env.POKEIO_TEST_FULL_DATA ?? FULL_DATA_URL;
const hasFullData = fs.existsSync(fullDataPath);
const hasFixture = fs.existsSync(FIXTURE_URL);

let data = null;
if (hasFullData || hasFixture) {
  try {
    data = JSON.parse(fs.readFileSync(hasFullData ? fullDataPath : FIXTURE_URL, 'utf8'));
  } catch {
    data = null;
  }
}

// Deterministic xorshift32 PRNG: seeds are nonzero integers, output uint32.
function makeRng(seed) {
  let s = (seed >>> 0) || 0x9e3779b9;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
}
const unit = rng => rng() / 4294967296;
const pickInt = (rng, lo, hi) => lo + Math.floor(unit(rng) * (hi - lo + 1));
const pickFloat = (rng, lo, hi) => lo + unit(rng) * (hi - lo);
const round3 = v => Math.round(v * 1000) / 1000;

test('damageRoll equals calcDamage with the 0.85..1.0 roll factor', () => {
  const rng = makeRng(0x1a2b3c4d);
  for (let i = 0; i < 300; i++) {
    const lvl = pickInt(rng, 1, 100);
    const power = pickInt(rng, 0, 250);
    const atk = pickInt(rng, 20, 300);
    const def = pickInt(rng, 20, 300);
    const mul = round3(pickFloat(rng, 0.1, 4));
    const roll = round3(unit(rng));
    const factor = 0.85 + 0.15 * clamp01(roll);
    const got = damageRoll(lvl, power, atk, def, mul, roll);
    const want = calcDamage(lvl, power, atk, def, mul * factor);
    assert.equal(got, want, `tuple ${i}`);
    assert.ok(Number.isInteger(got) && got >= 1, `integer >= 1 at tuple ${i}`);
  }
  assert.equal(damageRoll(50, 80, 100, 80, 1.5), damageRoll(50, 80, 100, 80, 1.5, 0.85));
});

test('damageRoll bounds, monotonicity and input clamping', () => {
  const rng = makeRng(0x5f3759df);
  for (let i = 0; i < 300; i++) {
    const lvl = pickInt(rng, 1, 100);
    const power = pickInt(rng, 0, 240);
    const atk = pickInt(rng, 20, 290);
    const def = pickInt(rng, 20, 290);
    const mul = round3(pickFloat(rng, 0.1, 4));
    const roll = round3(unit(rng));
    const base = damageRoll(lvl, power, atk, def, mul, roll);
    assert.ok(damageRoll(lvl, power, atk, def, mul, 0.85) <= damageRoll(lvl, power, atk, def, mul, 1), `roll monotone ${i}`);
    assert.ok(damageRoll(lvl, power + 10, atk, def, mul, roll) >= base, `power monotone ${i}`);
    assert.ok(damageRoll(lvl, power, atk + 10, def, mul, roll) >= base, `atk monotone ${i}`);
    assert.ok(damageRoll(lvl, power, atk, def + 10, mul, roll) <= base, `def monotone ${i}`);
    assert.equal(damageRoll(lvl, power, atk, def, 0, roll), calcDamage(lvl, power, atk, def, 0));
    assert.equal(damageRoll(lvl, power, atk, def, 0, roll), 1);
    assert.equal(damageRoll(lvl, power, atk, def, mul, -1), damageRoll(lvl, power, atk, def, mul, 0));
    assert.equal(damageRoll(lvl, power, atk, def, mul, 2), damageRoll(lvl, power, atk, def, mul, 1));
  }
  // Sanitization: level clamps to 1..100, power floors at 0, bad inputs fall back.
  assert.equal(damageRoll(0, 50, 50, 50, 1, 0.5), damageRoll(1, 50, 50, 50, 1, 0.5));
  assert.equal(damageRoll(1000, 50, 50, 50, 1, 0.5), damageRoll(100, 50, 50, 50, 1, 0.5));
  assert.equal(damageRoll(50, -20, 50, 50, 1, 0.5), damageRoll(50, 0, 50, 50, 1, 0.5));
  assert.equal(damageRoll(NaN, NaN, NaN, NaN, NaN, NaN), calcDamage(5, 50, 50, 50, 0.85));
});

test('accuracyHit bounds, monotonicity and hit rate', () => {
  const rng = makeRng(0x2545f491);
  for (let i = 0; i < 300; i++) {
    const acc = round3(pickFloat(rng, -10, 150));
    const roll = round3(unit(rng) * 0.999);
    const hit = accuracyHit(acc, roll);
    if (acc <= 0) assert.equal(hit, true, `acc <= 0 hits (${i})`);
    else if (acc >= 100) assert.equal(hit, true, `acc >= 100 hits (${i})`);
    else assert.equal(hit, roll * 100 < acc, `strict compare (${i})`);
  }
  // Monotone in acc for a fixed roll.
  for (let i = 0; i < 300; i++) {
    const roll = round3(unit(rng) * 0.999);
    // acc <= 0 always hits by contract, so monotonicity applies to positive acc.
    const a = round3(pickFloat(rng, 0.001, 150));
    const b = Math.min(150, Math.max(-10, a + pickInt(rng, 0, 40)));
    if (accuracyHit(a, roll)) assert.equal(accuracyHit(b, roll), true, `acc monotone hit ${i}`);
    if (!accuracyHit(b, roll)) assert.equal(accuracyHit(a, roll), false, `acc monotone miss ${i}`);
  }
  // Anti-monotone in roll for a fixed accuracy.
  for (let i = 0; i < 300; i++) {
    const acc = round3(pickFloat(rng, 1, 99.9));
    const r1 = round3(unit(rng) * 0.999);
    const r2 = Math.min(0.999, r1 + round3(unit(rng) * 0.5));
    if (accuracyHit(acc, r2)) assert.equal(accuracyHit(acc, r1), true, `roll monotone hit ${i}`);
    if (!accuracyHit(acc, r1)) assert.equal(accuracyHit(acc, r2), false, `roll monotone miss ${i}`);
  }
  // Strict '<' at roll = 1, clamping outside [0, 1], and default roll = 0.5.
  assert.equal(accuracyHit(100, 0.999), true);
  assert.equal(accuracyHit(100, 1), false);
  assert.equal(accuracyHit(50, -1), accuracyHit(50, 0));
  assert.equal(accuracyHit(50, 5), accuracyHit(50, 1));
  assert.equal(accuracyHit(60), accuracyHit(60, 0.5));
  assert.equal(accuracyHit(0, 0.999), true);
  // Hit rate over a uniform 1000-roll grid matches acc / 100 within 0.05.
  for (let acc = 1; acc <= 99; acc += 7) {
    let hits = 0;
    for (let i = 0; i < 1000; i++) if (accuracyHit(acc, i / 1000)) hits++;
    assert.ok(Math.abs(hits / 1000 - acc / 100) <= 0.05, `grid acc ${acc}: ${hits / 1000}`);
  }
  // Hit rate over 1000 PRNG rolls matches acc / 100 within 0.05.
  const rng2 = makeRng(0x7f4a7c15);
  for (const acc of [10, 25, 50, 75, 95]) {
    let hits = 0;
    for (let i = 0; i < 1000; i++) if (accuracyHit(acc, unit(rng2))) hits++;
    assert.ok(Math.abs(hits / 1000 - acc / 100) <= 0.05, `random acc ${acc}: ${hits / 1000}`);
  }
});

const cmpActions = (a, b) =>
  (b.prio ?? 0) - (a.prio ?? 0) ||
  (b.speed ?? 0) - (a.speed ?? 0) ||
  (a.seq ?? 0) - (b.seq ?? 0) ||
  String(a.id).localeCompare(String(b.id));

function randomActions(rng, n, tag) {
  const list = [];
  for (let j = 0; j < n; j++) {
    list.push({
      prio: pickInt(rng, -1, 3),
      speed: pickInt(rng, 10, 200),
      seq: pickInt(rng, 0, 20),
      id: 'act_' + tag + '_' + j + '_' + rng().toString(36),
    });
  }
  return list;
}

test('orderActions is a deterministic permutation obeying comparator laws', () => {
  const rng = makeRng(0x0badf00d);
  for (let i = 0; i < 200; i++) {
    const list = randomActions(rng, pickInt(rng, 5, 20), i);
    const before = list.map(x => ({ ...x }));
    const out = orderActions(list);
    assert.equal(out.length, list.length, `length ${i}`);
    assert.notEqual(out, list, `new array ${i}`);
    assert.deepEqual(list, before, `input unchanged ${i}`);
    assert.deepEqual(out.map(x => x.id).sort(), list.map(x => x.id).sort(), `permutation ${i}`);
    for (let k = 0; k + 1 < out.length; k++) {
      assert.ok(cmpActions(out[k], out[k + 1]) <= 0, `sorted pair ${k} in list ${i}`);
    }
    // Antisymmetry on adjacent pairs.
    for (let k = 0; k + 1 < out.length; k++) {
      const ab = cmpActions(out[k], out[k + 1]);
      const ba = cmpActions(out[k + 1], out[k]);
      if (ab < 0) assert.ok(ba > 0, `antisymmetry ${i}`);
      else assert.equal(ba, 0, `tie symmetry ${i}`);
    }
    // Transitivity on random triples drawn from the input.
    for (let t = 0; t < 20; t++) {
      const a = list[pickInt(rng, 0, list.length - 1)];
      const b = list[pickInt(rng, 0, list.length - 1)];
      const c = list[pickInt(rng, 0, list.length - 1)];
      if (cmpActions(a, b) <= 0 && cmpActions(b, c) <= 0) {
        assert.ok(cmpActions(a, c) <= 0, `transitive triple in list ${i}`);
      }
    }
    assert.deepEqual(orderActions(out), out, `idempotent ${i}`);
  }
});

test('orderActions defaults missing keys and breaks ties by seq then id', () => {
  const list = [
    { id: 'slow', prio: 0, speed: 50, seq: 1 },
    { id: 'fast', prio: 0, speed: 100, seq: 2 },
    { id: 'first', prio: 2, speed: 10, seq: 3 },
    { id: 'tieB', prio: 0, speed: 50, seq: 1 },
    { id: 'tieA', prio: 0, speed: 50, seq: 1 },
    { id: 'miss' },
  ];
  assert.deepEqual(
    orderActions(list).map(x => x.id),
    ['first', 'fast', 'slow', 'tieA', 'tieB', 'miss'],
  );
  assert.deepEqual(orderActions([{}, { prio: 1, id: 'p' }]).map(x => x.id ?? 'blank'), ['p', 'blank']);
  assert.deepEqual(orderActions([]), []);
  assert.deepEqual(
    orderActions([
      { id: 'b', prio: 1, speed: 1, seq: 2 },
      { id: 'a', prio: 1, speed: 1, seq: 1 },
    ]).map(x => x.id),
    ['a', 'b'],
  );
});

test('checkDamageEvent accepts legal damage fx and rejects malformed ones', () => {
  assert.equal(checkDamageEvent({ k: 'dmg', v: 10, e: 1, c: 0 }), null);
  assert.equal(checkDamageEvent({ k: 'dmg', v: 0, e: 0, c: 0 }), null);
  assert.equal(checkDamageEvent({ k: 'dmg', v: 10, e: 8 }), null);
  assert.equal(checkDamageEvent({ k: 'dmg', v: 10, e: 2, c: 1 }), null);
  assert.equal(checkDamageEvent({ k: 'dmg', v: 15, e: 1, c: 0 }, 10), null);
  assert.equal(checkDamageEvent({ k: 'dmg', v: 10, e: 1, c: 0 }, 10), null);
  assert.equal(checkDamageEvent({ k: 'dmg', v: 1000, e: 1, c: 0 }, 0), null);
  assert.equal(checkDamageEvent({ k: 'dmg', v: 1000, e: 1, c: 0 }, Infinity), null);
  assert.equal(checkDamageEvent({ k: 'dmg', v: 1000, e: 1, c: 0 }), null);
  const bad = [
    [null, 'ev'],
    [undefined, 'ev'],
    [{}, 'ev'],
    [{ k: 'txt', v: 1, e: 1 }, 'ev'],
    [{ k: 'dmg', e: 1 }, 'v'],
    [{ k: 'dmg', v: -1, e: 1 }, 'v'],
    [{ k: 'dmg', v: 1.5, e: 1 }, 'v'],
    [{ k: 'dmg', v: NaN, e: 1 }, 'v'],
    [{ k: 'dmg', v: Infinity, e: 1 }, 'v'],
    [{ k: 'dmg', v: '10', e: 1 }, 'v'],
    [{ k: 'dmg', v: 10, e: -1 }, 'e'],
    [{ k: 'dmg', v: 10, e: 99 }, 'e'],
    [{ k: 'dmg', v: 10, e: NaN }, 'e'],
    [{ k: 'dmg', v: 10 }, 'e'],
    [{ k: 'dmg', v: 10, e: 1, c: 2 }, 'c'],
    [{ k: 'dmg', v: 10, e: 1, c: -1 }, 'c'],
    [{ k: 'dmg', v: 10, e: 1, c: '1' }, 'c'],
    [{ k: 'dmg', v: 10, e: 1, c: null }, 'c'],
    [{ k: 'dmg', v: 16, e: 1, c: 0 }, 'cap'],
  ];
  for (const [ev, want] of bad) {
    const got = checkDamageEvent(ev, want === 'cap' ? 10 : Infinity);
    assert.equal(typeof got, 'string', `reason for ${JSON.stringify(ev)}`);
    assert.ok(got.length > 0);
    assert.equal(got, want, `reason ${want} for ${JSON.stringify(ev)}`);
  }
});

test('crit flags and chart multipliers are legal damage encodings', () => {
  for (const p of CRIT) {
    assert.ok(Number.isFinite(p) && p > 0 && p <= 1, `crit prob ${p}`);
    assert.equal(checkDamageEvent({ k: 'dmg', v: 1, e: 1, c: p > 0.5 ? 1 : 0 }), null);
  }
  if (data && data.types && typeof data.types === 'object') {
    const types = Object.keys(data.types).slice(0, 6);
    for (const atk of types) {
      for (const def of types) {
        const e = typeMul(data.types, atk, [def]);
        assert.equal(checkDamageEvent({ k: 'dmg', v: 1, e, c: 0 }), null, `${atk}->${def} e=${e}`);
      }
    }
  }
});

test('battle-props feature validates live damage events', t => {
  assert.equal(feature.id, 'battle-props');
  assert.equal(feature.on, true);
  assert.equal(typeof feature.onEvent, 'function');
  assert.equal(typeof feature.snapshot, 'function');

  // A bare world with no players map still works (no attacker txt, no target cap).
  const bare = { fx: [] };
  feature.onEvent(bare, { k: 'dmg', id: 1, by: 2, v: 12, e: 2, c: 1 });
  assert.deepEqual(feature.snapshot(bare), { n: 1, bad: 0, last: [12, 2, 1] });

  if (!data) {
    t.skip('no game data available');
    return;
  }
  let world = null;
  try {
    world = new World(data, { seed: 1, wilds: 0 });
  } catch {
    world = null;
  }
  if (!world || !(world.players instanceof Map) || !Array.isArray(world.fx)) {
    world = { players: new Map(), fx: [] };
  }
  const players = world.players;
  players.set(1, { id: 1, mh: 50, hp: 50 });
  players.set(2, { id: 2, mh: 60, hp: 60 });

  feature.onEvent(world, { k: 'feed', s: 'smoke' });
  assert.equal(feature.snapshot(world), undefined);
  assert.equal(feature.snapshot({}, null), undefined);

  const valid = { k: 'dmg', id: 1, by: 2, x: 3.4, y: 4.6, v: 12, e: 2, c: 1 };
  const frozen = JSON.stringify(valid);
  const fxAfterValid = world.fx.length;
  feature.onEvent(world, valid);
  assert.equal(JSON.stringify(valid), frozen, 'event not mutated');
  assert.deepEqual(feature.snapshot(world), { n: 1, bad: 0, last: [12, 2, 1] });
  assert.equal(world.fx.length, fxAfterValid, 'valid damage pushes no warning');
  assert.equal(players.get(1).hp, 50, 'player stats untouched');

  const snapCopy = feature.snapshot(world);
  snapCopy.last[0] = 999;
  assert.deepEqual(feature.snapshot(world).last, [12, 2, 1], 'snapshot last is copied');

  // Invalid event: personal txt to the attacker plus one feed warning per reason.
  const beforeBad = world.fx.length;
  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, v: -5, e: 1 });
  assert.deepEqual(feature.snapshot(world), { n: 2, bad: 1, last: [12, 2, 1] });
  const added = world.fx.slice(beforeBad);
  const txt = added.find(e => e.k === 'txt');
  assert.ok(txt, 'attacker txt warning pushed');
  assert.equal(txt.id, 2);
  assert.equal(txt.x, 0);
  assert.equal(txt.y, 0);
  assert.equal(txt.s, 'Battle proof warning: damage event failed v check.');
  const feed = added.find(e => e.k === 'feed');
  assert.ok(feed, 'feed warning pushed');
  assert.equal(feed.s, txt.s);

  // Same reason again: txt repeats, feed warning is pushed once per reason per world.
  const beforeRepeat = world.fx.length;
  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, v: -5, e: 1 });
  const repeat = world.fx.slice(beforeRepeat);
  assert.equal(repeat.filter(e => e.k === 'txt').length, 1);
  assert.equal(repeat.filter(e => e.k === 'feed').length, 0);
  assert.equal(feature.snapshot(world).n, 3);
  assert.equal(feature.snapshot(world).bad, 2);

  // A different reason pushes its own single feed warning.
  const beforeE = world.fx.length;
  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, v: 5, e: 99 });
  const eWarn = world.fx.slice(beforeE);
  assert.equal(eWarn.filter(e => e.k === 'feed').length, 1);
  assert.ok(eWarn.some(e => e.k === 'feed' && e.s.includes('failed e check.')));
  assert.equal(feature.snapshot(world).bad, 3);
  assert.deepEqual(feature.snapshot(world).last, [12, 2, 1]);

  // Target HP cap: ceil(50 * 1.5) = 75 passes, 76 fails the cap check.
  const beforeCap = world.fx.length;
  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, v: 76, e: 1, c: 0 });
  const capWarn = world.fx.slice(beforeCap);
  assert.ok(capWarn.some(e => e.k === 'feed' && e.s.includes('failed cap check.')));
  assert.equal(feature.snapshot(world).bad, 4);
  feature.onEvent(world, { k: 'dmg', id: 1, by: 2, v: 75, e: 1, c: 0 });
  assert.deepEqual(feature.snapshot(world).last, [75, 1, 0]);
  assert.equal(feature.snapshot(world).bad, 4);

  // Non-damage events are ignored.
  const nBefore = feature.snapshot(world).n;
  feature.onEvent(world, { k: 'txt', id: 1, s: 'x' });
  feature.onEvent(world, { k: 'feed', s: 'smoke' });
  feature.onEvent(world, null);
  feature.onEvent(world, undefined);
  assert.equal(feature.snapshot(world).n, nBefore);

  const json = JSON.stringify(feature.snapshot(world));
  assert.ok(json.length < 512, `snapshot json size ${json.length}`);
  assert.ok(json.length < 2048);
  assert.ok(JSON.stringify(feature.snapshot(world, null)).length < 128, 'tiny snapshot');
});
