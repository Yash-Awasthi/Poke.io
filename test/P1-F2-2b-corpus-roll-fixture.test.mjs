import test from 'node:test';
import assert from 'node:assert/strict';
import feature, {
  FIXTURE_VERSION,
  canonicalDigest,
  createScriptedRand,
  decodeFixture,
  driveFixture,
  encodeFixture,
  fixtureDigest,
  makeFixture,
  validateFixture,
} from '../shared/features/roll-fixture.js';
import { init as ledgerInit, ledgerOf } from '../shared/features/roll-ledger.js';
import { CORPUS_DIR, discoverCorpus, formatFailure, loadGameData, runCase } from './helpers/roll-corpus.mjs';

const BASE = { v: 1, id: 'case', seed: 7, players: [{ name: 'me', sp: 'charmander' }] };
const codes = problems => problems.map(p => p.code);

function fakeWorld(drawsPerTick) {
  const w = {
    players: new Map([['me', { name: 'me' }]]),
    setCalls: [],
    seen: [],
    setInput(p, msg) {
      this.setCalls.push({ name: p.name, msg });
    },
    tick() {
      for (let i = 0; i < drawsPerTick; i++) this.seen.push(this.roll('accuracy', undefined, 'me'));
    },
    snapshot() {
      return { b: 2, a: { y: 2, x: 1 }, fx: [{ x: Math.random() }] };
    },
  };
  ledgerInit(w);
  return w;
}

test('roll-fixture default feature is hookless and on', () => {
  assert.equal(feature.id, 'roll-fixture');
  assert.equal(feature.on, true);
  for (const hook of ['init', 'tick', 'playerTick', 'input', 'snapshot', 'onEvent']) assert.equal(feature[hook], undefined);
});

test('makeFixture fills v, drops undefined, and encodeFixture is stable-key JSON', () => {
  const f = makeFixture({ seed: 1, id: 'x', extra: undefined });
  assert.equal(f.v, FIXTURE_VERSION);
  assert.equal('extra' in f, false);
  assert.equal(encodeFixture({ seed: 1, id: 'x', v: 1 }), '{"id":"x","seed":1,"v":1}');
  const d = fixtureDigest(BASE);
  assert.match(d, /^[0-9a-f]{16}$/);
  assert.notEqual(fixtureDigest({ ...BASE, seed: 8 }), d);
});

test('decodeFixture accepts strings and objects and never throws on bad input', () => {
  assert.equal(decodeFixture(JSON.stringify(BASE)).ok, true);
  const fromObj = decodeFixture(BASE);
  assert.equal(fromObj.ok, true);
  assert.deepEqual(fromObj.problems, []);
  for (const bad of [null, undefined, 42, [], '{bad', 'null', '"str"']) {
    const res = decodeFixture(bad);
    assert.equal(res.ok, false);
    assert.equal(res.problems[0].code, 'FIX_BAD_JSON');
  }
});

test('validateFixture reports stable codes for each malformed part', () => {
  assert.deepEqual(codes(decodeFixture({ ...BASE, v: 2 }).problems), ['FIX_BAD_VERSION']);
  assert.deepEqual(codes(decodeFixture({ ...BASE, seed: 1.5 }).problems), ['FIX_BAD_SEED']);
  assert.deepEqual(codes(decodeFixture({ ...BASE, seed: 'x' }).problems), ['FIX_BAD_SEED']);
  assert.deepEqual(codes(decodeFixture({ ...BASE, players: [] }).problems), ['FIX_BAD_PLAYERS']);
  assert.deepEqual(codes(decodeFixture({ ...BASE, players: [{ name: 'me' }] }).problems), ['FIX_BAD_PLAYERS']);
  assert.deepEqual(codes(decodeFixture({ ...BASE, rolls: [2] }).problems), ['FIX_BAD_ROLLS']);
  assert.deepEqual(codes(decodeFixture({ ...BASE, rolls: 'x' }).problems), ['FIX_BAD_ROLLS']);
  assert.deepEqual(codes(decodeFixture({ ...BASE, inputs: [{ ix: 'a', iy: 0, aim: 0 }] }).problems), ['FIX_BAD_INPUTS']);
  assert.deepEqual(codes(decodeFixture({ ...BASE, inputs: [{ ix: 0, iy: 0, aim: 0, n: 'ghost' }] }).problems), ['FIX_BAD_INPUTS']);
  assert.deepEqual(validateFixture({ ...BASE, expect: { ticks: -1 } }), [{ code: 'FIX_BAD_INPUTS', path: 'expect.ticks', message: 'expect.ticks must be a non-negative integer' }]);
});

test('createScriptedRand returns values in order and throws script exhausted on overrun', () => {
  const r = createScriptedRand([0.25, 0.75]);
  assert.equal(r.exhausted(), false);
  assert.equal(r.next(), 0.25);
  assert.equal(r.used(), 1);
  assert.equal(r.remaining(), 1);
  assert.equal(r.next(), 0.75);
  assert.equal(r.exhausted(), true);
  assert.equal(r.remaining(), 0);
  assert.throws(() => r.next(), /script exhausted/);
  assert.equal(createScriptedRand([0.1, 0.2]).remaining(), 2);
  assert.throws(() => createScriptedRand('nope'), TypeError);
});

test('driveFixture substitutes scripted rolls, applies inputs, and reports unconsumed rolls', () => {
  const fixture = makeFixture({
    ...BASE,
    rolls: [0.1, 0.9],
    inputs: [{ t: 1, n: 'me', ix: 1, iy: 0, aim: 0.5, use: 2, dodge: false, throw: false, q: 3 }],
    expect: { ticks: 2 },
  });
  const w = fakeWorld(1);
  const res = driveFixture(w, fixture);
  assert.deepEqual(w.seen, [0.1, 0.9]);
  assert.equal(res.remaining, 0);
  assert.equal(res.ticks, 2);
  assert.equal(w.setCalls.length, 1);
  assert.equal(w.setCalls[0].name, 'me');
  assert.equal(w.setCalls[0].msg.ix, 1);
  assert.equal(w.setCalls[0].msg.q, 3);
  assert.match(res.actualDigest, /^[0-9a-f]{16}$/);

  const lazy = fakeWorld(1);
  const left = driveFixture(lazy, makeFixture({ ...BASE, rolls: [0.1, 0.2], expect: { ticks: 1 } }));
  assert.equal(left.remaining, 1);
  assert.equal(ledgerOf(lazy).scriptRemaining(), 1);
});

test('scripted roll overrun throws script exhausted', () => {
  const w = fakeWorld(2);
  const fixture = makeFixture({ ...BASE, rolls: [0.5], expect: { ticks: 1 } });
  assert.throws(() => driveFixture(w, fixture), /script exhausted/);
});

test('canonicalDigest is sorted-key, ignores fx, and is 16-hex', () => {
  const a = canonicalDigest({ b: 1, a: { y: 2, x: 1 }, fx: [{ r: 0.1 }] });
  const b = canonicalDigest({ a: { x: 1, y: 2 }, b: 1, fx: [{ r: 0.9 }] });
  assert.equal(a, b);
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.notEqual(canonicalDigest({ a: 1 }), canonicalDigest({ a: 2 }));
});

test('corpus fixtures discover, decode, and reproduce the same canonical digest', () => {
  const data = loadGameData();
  const entries = discoverCorpus(CORPUS_DIR);
  assert.deepEqual(entries.map(e => e.id).sort(), ['award-loot', 'crit-miss', 'status-secondary']);
  for (const entry of entries) {
    assert.deepEqual(entry.problems, [], `${entry.id} should decode cleanly`);
    const first = runCase(data, entry.fixture);
    const second = runCase(data, entry.fixture);
    assert.equal(first.ok, true, `${entry.id}: ${first.error}`);
    assert.equal(first.validation, undefined);
    assert.match(first.actualDigest, /^[0-9a-f]{16}$/);
    assert.equal(first.digest, first.actualDigest);
    assert.equal(first.remaining, 0);
    assert.equal(first.actualDigest, second.actualDigest);
  }
});

test('corpus digests do not depend on the day the suite runs, and the real Date is restored', () => {
  const RealDate = globalThis.Date;
  const later = RealDate.UTC(2031, 4, 6);
  class LaterDate extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [later]));
    }
    static now() {
      return later;
    }
  }
  globalThis.Date = LaterDate;
  try {
    for (const entry of discoverCorpus(CORPUS_DIR)) {
      const res = runCase(loadGameData(), entry.fixture);
      assert.equal(res.ok, true, `${entry.id}: ${res.error}`);
      assert.equal(globalThis.Date, LaterDate);
    }
  } finally {
    globalThis.Date = RealDate;
  }
});

test('a wrong expected digest fails and formatFailure prints the replay command', () => {
  const data = loadGameData();
  const fixture = discoverCorpus(CORPUS_DIR).find(e => e.id === 'crit-miss').fixture;
  const wrong = { ...fixture, expect: { ...fixture.expect, digest: '0000000000000000', fixtureDigest: '0000000000000000' } };
  const res = runCase(data, wrong);
  assert.equal(res.ok, false);
  assert.match(res.error, /digest mismatch/);
  const text = formatFailure(wrong, 'test/fixtures/roll-corpus/crit-miss.json', Object.assign(new Error(res.error), { actualDigest: res.actualDigest }));
  assert.match(text, /node tools\/roll-corpus\.mjs --fixture test\/fixtures\/roll-corpus\/crit-miss\.json/);
  assert.match(text, /expected digest: 0000000000000000/);
  assert.match(text, /actual digest: [0-9a-f]{16}/);
});
