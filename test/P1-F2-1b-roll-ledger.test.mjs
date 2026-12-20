import test from 'node:test';
import assert from 'node:assert/strict';
import feature, { LEDGER_CAP, ROLL_LABELS, createScript, init, input, ledgerOf, onEvent, recordRoll, rollState, snapshot } from '../shared/features/roll-ledger.js';

function makeWorld(extra = {}) {
  const values = [0.11, 0.22, 0.33, 0.44, 0.55, 0.66, 0.77, 0.88, 0.99];
  const w = {
    time: 10,
    opts: {},
    fx: [],
    draws: 0,
    rand() {
      this.draws += 1;
      return values[(this.draws - 1) % values.length];
    },
    ...extra,
  };
  return w;
}

test('feature shape and wrapping world.rand is value-identical with no extra draws', () => {
  assert.equal(feature.id, 'roll-ledger');
  assert.equal(feature.on, true);
  assert.equal(typeof feature.init, 'function');
  assert.equal(typeof feature.input, 'function');
  assert.equal(typeof feature.snapshot, 'function');
  assert.equal(typeof feature.onEvent, 'function');
  const w = makeWorld();
  init(w);
  assert.equal(typeof w.roll, 'function');
  assert.equal(w.roll('accuracy', undefined, 'p1'), 0.11);
  assert.equal(w.draws, 1);
  assert.equal(w.roll('crit', undefined, 'p1'), 0.22);
  assert.equal(w.draws, 2);
  const l = ledgerOf(w);
  assert.equal(l.n, 2);
  assert.deepEqual(l.counts, { accuracy: 1, crit: 1 });
  assert.deepEqual(l.tail(), [
    { seq: 1, label: 'accuracy', value: 0.11, range: [0, 1], consumer: 'p1', tick: 10 },
    { seq: 2, label: 'crit', value: 0.22, range: [0, 1], consumer: 'p1', tick: 10 },
  ]);
  assert.equal(rollState(w).n, 2);
});

test('init preserves an existing world.roll source and forwards arguments', () => {
  const w = makeWorld();
  let seen = null;
  w.roll = function (label, source, consumer) {
    seen = { self: this, label, source, consumer };
    return 0.73;
  };
  init(w);
  const source = () => 0.1;
  assert.equal(w.roll('damage-roll', source, 'duel'), 0.73);
  assert.equal(w.draws, 0);
  assert.equal(seen.self, w);
  assert.equal(seen.label, 'damage-roll');
  assert.equal(seen.source, source);
  assert.equal(seen.consumer, 'duel');
  assert.equal(ledgerOf(w).tail(1)[0].value, 0.73);
  assert.equal(ledgerOf(w).tail(1)[0].consumer, 'duel');
});

test('labels keep known names and bound unknown labels to 32 chars', () => {
  const w = makeWorld();
  init(w);
  for (const label of ROLL_LABELS) recordRoll(w, label, 0.5, 'p1');
  const counts = ledgerOf(w).counts;
  for (const label of ROLL_LABELS) assert.equal(counts[label], 1);
  const long = 'x'.repeat(40);
  recordRoll(w, long, 0.25, 'p1');
  const last = ledgerOf(w).tail(1)[0];
  assert.equal(last.label, 'x'.repeat(32));
  assert.equal(last.label.length, 32);
  assert.equal(ledgerOf(w).counts[last.label], 1);
});

test('scripted rolls replace the seeded source, report remaining and throw on exhaustion', () => {
  const w = makeWorld();
  init(w);
  const l = ledgerOf(w);
  const script = createScript([0.25, 0.75]);
  l.setScript(script);
  assert.equal(l.scriptRemaining(), 2);
  assert.equal(w.roll('crit', undefined, 'p1'), 0.25);
  assert.equal(w.draws, 0);
  assert.equal(l.scriptRemaining(), 1);
  assert.equal(w.roll('status', undefined, 'p1'), 0.75);
  assert.equal(l.scriptRemaining(), 0);
  assert.throws(() => w.roll('secondary', undefined, 'p1'), /roll-ledger: script exhausted/);
  assert.equal(w.draws, 0);
  assert.equal(l.n, 2);
  l.resetScript();
  assert.equal(l.scriptRemaining(), 0);
  assert.equal(w.roll('loot', undefined, 'p1'), 0.11);
  assert.equal(w.draws, 1);
  l.setScript([0.4]);
  assert.equal(w.roll('accuracy', undefined, 'p1'), 0.4);
  assert.equal(w.draws, 1);
});

test('ring is capped, tail is bounded and state/restore round-trips JSON', () => {
  const w = makeWorld();
  init(w);
  const l = ledgerOf(w);
  for (let i = 0; i < LEDGER_CAP + 10; i++) recordRoll(w, 'crit', i / 1000, 'p1');
  assert.equal(l.n, LEDGER_CAP + 10);
  assert.equal(l.tail().length, LEDGER_CAP);
  assert.equal(l.tail(3).length, 3);
  assert.equal(l.tail(3)[0].value, (LEDGER_CAP + 7) / 1000);
  assert.equal(l.tail(3)[2].seq, LEDGER_CAP + 10);
  assert.equal(l.tail(0).length, 0);
  const saved = l.state();
  const restored = JSON.parse(JSON.stringify(saved));
  assert.deepEqual(restored, saved);
  const w2 = makeWorld();
  init(w2);
  const l2 = ledgerOf(w2);
  l2.restore(restored);
  assert.deepEqual(l2.state(), saved);
  assert.equal(l2.n, l.n);
  assert.deepEqual(l2.counts, l.counts);
  assert.deepEqual(l2.tail(2), l.tail(2));
  l2.clear();
  assert.equal(l2.n, 0);
  assert.deepEqual(l2.counts, {});
  assert.deepEqual(l2.tail(), []);
});

test('input tail pushes one feed row with last four entries or none', () => {
  const w = makeWorld();
  init(w);
  const p = { id: 'p1' };
  input(w, p, { f: 'roll-ledger', op: 'tail' });
  assert.equal(w.fx.length, 1);
  assert.equal(w.fx[0].s, 'Rolls: none');
  assert.equal(w.fx[0].pid, 'p1');
  assert.equal(w.fx[0].consumer, 'roll-ledger');
  for (const [label, value] of [
    ['accuracy', 0.1],
    ['crit', 0.2],
    ['damage-roll', 0.3],
    ['status', 0.4],
    ['secondary', 0.5],
  ]) {
    recordRoll(w, label, value, 'p1');
  }
  input(w, { id: 'p2' }, { f: 'roll-ledger', op: 'tail' });
  assert.equal(w.fx.length, 2);
  assert.equal(w.fx[1].s, 'Rolls: crit=0.2 damage-roll=0.3 status=0.4 secondary=0.5');
  assert.equal(w.fx[1].pid, 'p2');
  input(w, p, { f: 'roll-ledger', op: 'ignored' });
  assert.equal(w.fx.length, 2);
  assert.equal(ledgerOf(w).n, 5);
  input(w, p, { f: 'roll-ledger', op: 'reset' });
  assert.equal(ledgerOf(w).n, 0);
  assert.deepEqual(ledgerOf(w).counts, {});
});

test('snapshot is undefined by default and bounded counts-only when opted in', () => {
  const w = makeWorld();
  init(w);
  recordRoll(w, 'crit', 0.5, 'p1');
  assert.equal(feature.snapshot(w, { id: 'p1' }), undefined);
  assert.equal(snapshot(w, { id: 'p1' }), undefined);
  assert.equal(ledgerOf(w).n, 1);
  w.opts.rollLedger = true;
  const frag = snapshot(w, { id: 'p1' });
  assert.deepEqual(frag, { n: 1, counts: { crit: 1 } });
  assert.equal('tail' in frag, false);
  assert.equal('values' in frag, false);
  const big = makeWorld({ opts: { rollLedger: true } });
  init(big);
  for (let i = 0; i < 80; i++) recordRoll(big, `label-${i}`.padEnd(32, 'x'), 0.5, 'p1');
  const snap = snapshot(big, { id: 'p1' });
  assert.equal(snap.n, 80);
  assert.ok(Buffer.byteLength(JSON.stringify(snap), 'utf8') <= 2048);
  assert.ok(Object.keys(snap.counts).length > 0);
  assert.ok(Object.keys(snap.counts).length < 80);
});

test('onEvent resets ring and counts on duelStart, keeps tail on duelEnd', () => {
  const w = makeWorld();
  init(w);
  recordRoll(w, 'crit', 0.4, 'p1');
  recordRoll(w, 'loot', 0.2, 'p1');
  onEvent(w, { t: 'duelEnd' });
  assert.equal(ledgerOf(w).tail().length, 2);
  onEvent(w, { t: 'unknown' });
  assert.equal(ledgerOf(w).tail().length, 2);
  onEvent(w, { t: 'duelStart' });
  assert.equal(ledgerOf(w).n, 0);
  assert.deepEqual(ledgerOf(w).counts, {});
  assert.deepEqual(ledgerOf(w).tail(), []);
  recordRoll(w, 'crit', 0.4, 'p1');
  onEvent(w, { k: 'duelStart' });
  assert.equal(ledgerOf(w).n, 0);
});
