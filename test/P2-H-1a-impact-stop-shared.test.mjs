import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mod, { STOP, impactStopRequest, impactStopActive, impactStopLeft, impactStopMode, impactStopAdvance, impactStopScale, impactStopState } from '../shared/features/impact-stop.js';

function worldWith(opt, extra = {}) {
  const w = { players: new Map(), fx: [], time: 0, d: { keep: 1 }, ...extra };
  if (opt !== 'absent') w.opts = opt === undefined ? {} : { impactStop: opt };
  return w;
}

function addPlayer(w, id, extra = {}) {
  const p = { id, dead: false, ...extra };
  w.players.set(id, p);
  return p;
}

function approx(a, b, eps = 1e-9) {
  assert.ok(Math.abs(a - b) <= eps, `${a} ~= ${b}`);
}

test('opts parsing defaults, off, objects and malformed values', () => {
  const cases = [
    ['absent', { on: true, mode: 'compose' }],
    [undefined, { on: true, mode: 'compose' }],
    [true, { on: true, mode: 'compose' }],
    [false, { on: false, mode: 'off' }],
    [{ mode: 'replace' }, { on: true, mode: 'replace' }],
    [
      { on: false, mode: 'replace' },
      { on: false, mode: 'replace' },
    ],
    [
      { on: true, mode: 'off' },
      { on: true, mode: 'off' },
    ],
    [
      { on: true, mode: 'bogus' },
      { on: true, mode: 'compose' },
    ],
    ['bad', { on: true, mode: 'compose' }],
  ];
  for (const [opt, want] of cases) {
    const w = worldWith(opt);
    mod.init(w);
    assert.equal(impactStopActive(w), want.on && want.mode !== 'off');
    assert.equal(impactStopMode(w), want.mode);
  }
});

test('input set accepts only living human players and valid set messages', () => {
  const w = worldWith(undefined);
  const human = addPlayer(w, 'h1');
  const bot = addPlayer(w, 'b1', { bot: true });
  const dead = addPlayer(w, 'd1', { dead: true });
  const wild = addPlayer(w, 'w1', { wild: true });
  const npc = addPlayer(w, 'n1', { npc: true });
  mod.init(w);
  assert.equal(mod.snapshot(w), undefined);

  mod.input(w, human, { op: 'set', on: false, mode: 'off' });
  assert.equal(impactStopActive(w), false);
  assert.equal(impactStopMode(w), 'off');
  assert.equal(w.fx.length, 1);
  assert.equal(w.fx[0].k, 'txt');
  assert.equal(w.fx[0].id, 'h1');
  assert.equal(typeof w.fx[0].s, 'string');
  assert.deepEqual(mod.snapshot(w), { s: [0, 2, 0, 0] });

  mod.input(w, bot, { op: 'set', on: true, mode: 'compose' });
  mod.input(w, dead, { op: 'set', on: true, mode: 'compose' });
  mod.input(w, wild, { op: 'set', on: true, mode: 'compose' });
  mod.input(w, npc, { op: 'set', on: true, mode: 'compose' });
  mod.input(w, human, { op: 'set', on: true, mode: 'nope' });
  mod.input(w, human, { op: 'set' });
  mod.input(w, human, { op: 'toggle', on: true });
  mod.input(w, human, null);
  assert.equal(impactStopActive(w), false);
  assert.equal(w.fx.length, 1);

  mod.input(w, human, { op: 'set', on: true, mode: 'replace' });
  assert.equal(impactStopActive(w), true);
  assert.equal(impactStopMode(w), 'replace');
  assert.equal(w.fx.length, 2);
});

test('qualifying crit and super-effective dmg requests; others ignored', () => {
  const w = worldWith(undefined);
  addPlayer(w, 't1');
  addPlayer(w, 'dead', { dead: true });
  mod.init(w);

  mod.onEvent(w, { k: 'dmg', q: 't1', v: 10, e: 0, c: 0 });
  assert.equal(mod.snapshot(w), undefined);
  mod.onEvent(w, { k: 'dmg', q: 'dead', v: 10, e: 2, c: 1 });
  assert.equal(mod.snapshot(w), undefined);
  mod.onEvent(w, { k: 'dmg', q: 'missing', v: 10, e: 2, c: 0 });
  assert.equal(mod.snapshot(w), undefined);

  mod.onEvent(w, { k: 'dmg', q: 't1', v: 10, e: 0, c: 1 });
  approx(impactStopLeft(w), STOP.heavy * 0.8);
  assert.deepEqual(mod.snapshot(w), { s: [1, 0, 60, 1] });

  const w2 = worldWith(undefined);
  addPlayer(w2, 't2');
  mod.init(w2);
  mod.onEvent(w2, { k: 'dmg', q: 't2', v: 5, e: 2, c: 0 });
  approx(impactStopLeft(w2), STOP.heavy);
  assert.deepEqual(mod.snapshot(w2), { s: [1, 0, 75, 1] });
});

test('break requests use default and finite duration, capped at max', () => {
  const w = worldWith(undefined);
  mod.init(w);
  mod.onEvent(w, { k: 'break', id: 'prop', x: 1, y: 2, r: 3 });
  approx(impactStopLeft(w), STOP.break);
  assert.deepEqual(mod.snapshot(w), { s: [1, 0, 50, 1] });

  const w2 = worldWith(undefined);
  mod.init(w2);
  mod.onEvent(w2, { k: 'break', dur: 0.2 });
  approx(impactStopLeft(w2), STOP.max);
  assert.deepEqual(mod.snapshot(w2), { s: [1, 0, 140, 1] });

  const w3 = worldWith(undefined);
  mod.init(w3);
  mod.onEvent(w3, { k: 'break', d: 0.02 });
  approx(impactStopLeft(w3), 0.02);
});

test('dedupe same fx key, compose takes max under repeats and cooldown', () => {
  const w = worldWith(undefined);
  addPlayer(w, 't1');
  w.time = 1;
  mod.init(w);
  const ev = { k: 'dmg', q: 't1', v: 8, e: 2, c: 1 };
  mod.onEvent(w, ev);
  mod.onEvent(w, ev);
  approx(impactStopLeft(w), 0.06);
  assert.deepEqual(mod.snapshot(w), { s: [1, 0, 60, 1] });

  approx(impactStopRequest(w, STOP.max, ev, 'impact'), 0.06);
  assert.deepEqual(mod.snapshot(w), { s: [1, 0, 60, 1] });

  const k2 = { tag: 2 };
  approx(impactStopRequest(w, 0.09, k2, 'impact'), 0.09);
  approx(impactStopRequest(w, 0.05, { tag: 3 }, 'impact'), 0.09);
  approx(impactStopRequest(w, STOP.max, { tag: 4 }, 'impact'), STOP.max);
  assert.equal(mod.snapshot(w).s[3], 4);
  assert.deepEqual(mod.snapshot(w).s.slice(0, 3), [1, 0, 140]);
});

test('replace ignores juice source; compose accepts it; dedupe stays first', () => {
  const w = worldWith({ mode: 'replace' });
  mod.init(w);
  const juiceKey = { src: 'juice' };
  assert.equal(impactStopRequest(w, 0.075, juiceKey, 'juice'), 0);
  assert.equal(impactStopLeft(w), 0);
  assert.equal(mod.snapshot(w), undefined);

  const hitKey = {};
  approx(impactStopRequest(w, 0.075, hitKey, 'impact'), 0.075);
  assert.deepEqual(mod.snapshot(w), { s: [1, 1, 75, 1] });
  approx(impactStopRequest(w, 0.075, hitKey, 'juice'), 0.075);
  assert.equal(mod.snapshot(w).s[3], 1);

  const w2 = worldWith(undefined);
  mod.init(w2);
  approx(impactStopRequest(w2, 0.05, {}, 'juice'), 0.05);
  assert.equal(mod.snapshot(w2).s[3], 1);
});

test('off/disabled world ignores impacts until explicit set op', () => {
  const w = worldWith(false);
  addPlayer(w, 't1');
  mod.init(w);
  mod.onEvent(w, { k: 'dmg', q: 't1', v: 3, e: 2, c: 0 });
  assert.equal(impactStopRequest(w, 0.05, {}, 'impact') || 0, 0);
  assert.equal(mod.snapshot(w), undefined);

  const human = addPlayer(w, 'h1');
  mod.input(w, human, { op: 'set', on: true, mode: 'compose' });
  assert.deepEqual(mod.snapshot(w), { s: [1, 0, 0, 0] });
  mod.onEvent(w, { k: 'dmg', q: 't1', v: 3, e: 2, c: 0 });
  approx(impactStopLeft(w), STOP.heavy);
  assert.deepEqual(mod.snapshot(w), { s: [1, 0, 75, 1] });
});

test('advance/tick decay, expiry clears dedupe keys and scale is binary', () => {
  const w = worldWith(undefined);
  mod.init(w);
  const key = {};
  impactStopRequest(w, 0.075, key, 'impact');
  assert.equal(impactStopScale(w), 0);
  approx(impactStopAdvance(w, 0.025), 0.05);
  approx(impactStopLeft(w), 0.05);
  assert.equal(impactStopScale(w), 0);

  mod.tick(w, 0.02);
  approx(impactStopLeft(w), 0.03);
  mod.tick(w, 0);
  mod.tick(w, -1);
  mod.tick(w, NaN);
  mod.tick(w, Infinity);
  approx(impactStopLeft(w), 0.03);
  assert.equal(mod.snapshot(w).s[2], 30);

  approx(impactStopAdvance(w, 1), 0);
  assert.equal(impactStopLeft(w), 0);
  assert.equal(impactStopScale(w), 1);
  approx(impactStopRequest(w, 0.05, key, 'impact'), 0.05);
  assert.equal(mod.snapshot(w).s[3], 2);
});

test('snapshot undefined before first request/set, exact finite ints and cap', () => {
  const w = worldWith(undefined);
  mod.init(w);
  assert.equal(mod.snapshot(w), undefined);
  assert.equal(impactStopState(w).touched, false);
  impactStopRequest(w, 0.075, {}, 'impact');
  const row = mod.snapshot(w);
  assert.deepEqual(row, { s: [1, 0, 75, 1] });
  for (const n of row.s) assert.ok(Number.isInteger(n) && Number.isFinite(n));
  assert.ok(JSON.stringify(row).length <= 2048);

  const frozen = impactStopState(w);
  assert.equal(Object.isFrozen(frozen), true);
  assert.equal(frozen.active, true);

  for (let i = 0; i < 1200; i++) impactStopRequest(w, STOP.max, {}, 'impact');
  const capped = mod.snapshot(w);
  assert.equal(capped.s[2], 140);
  assert.equal(capped.s[3], 999);
  for (const n of capped.s) assert.ok(Number.isInteger(n) && n >= 0 && n <= 999);
});

test('inputs do not create world keys and worlds stay isolated; init resets', () => {
  const w1 = worldWith(undefined);
  const w2 = worldWith(false);
  addPlayer(w1, 't1');
  addPlayer(w2, 't2');
  const keys1 = Object.keys(w1).sort();
  mod.init(w1);
  mod.init(w2);
  assert.deepEqual(Object.keys(w1).sort(), keys1);
  assert.equal(w1.featureState, undefined);

  mod.onEvent(w1, { k: 'dmg', q: 't1', v: 4, e: 2, c: 0 });
  approx(impactStopLeft(w1), STOP.heavy);
  assert.equal(impactStopLeft(w2), 0);
  assert.equal(mod.snapshot(w2), undefined);

  mod.init(w1);
  assert.equal(impactStopLeft(w1), 0);
  assert.equal(mod.snapshot(w1), undefined);
  assert.equal(impactStopMode(w1), 'compose');
});

test('onEvent leaves ev/entities/world untouched and module is deterministic', () => {
  const w = worldWith(undefined);
  const target = addPlayer(w, 't1');
  const d = w.d;
  const ev = Object.freeze({ k: 'dmg', q: 't1', v: 7, e: 2, c: 1 });
  mod.init(w);
  const before = { target: { ...target }, fxLen: w.fx.length, time: w.time };
  mod.onEvent(w, ev);

  assert.deepEqual({ ...target }, before.target);
  assert.equal(w.fx.length, before.fxLen);
  assert.equal(w.time, before.time);
  assert.equal(w.d, d);
  assert.equal(ev.v, 7);

  const src = readFileSync(new URL('../shared/features/impact-stop.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random|\bDate\b|\bdocument\b|\bwindow\b|world\.rand/.test(src), false);
});
