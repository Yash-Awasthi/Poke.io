import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorldCoreInput, bumpEpoch, inputEpoch } from '../shared/world/core-input.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const offlinePath = path.join(here, '..', 'public', 'js', 'offline.js');

let src = fs.readFileSync(offlinePath, 'utf8');
const simImport = "import { randomSeed } from '/shared/sim.js';";
const soloImport = "import { SoloWorld } from '/shared/solo.js';";
const featImport = "import { featureInput } from '/shared/features/registry.js';";
const coreImport = "import { bumpEpoch, inputEpoch } from '/shared/world/core-input.js';";
assert.ok(src.includes(simImport) && src.includes(featImport) && src.includes(coreImport), 'offline imports changed');
src = src.replace(simImport, 'function randomSeed() { return 424242; }');
src = src.replace(soloImport, 'class SoloWorld { constructor(...args) { return globalThis.__OFFLINE_TEST__.makeWorld(...args); } }');
src = src.replace(featImport, 'const featureInput = (...args) => globalThis.__OFFLINE_TEST__.featureInput(...args);');
src = src.replace(coreImport, ['const bumpEpoch = (p) => globalThis.__OFFLINE_TEST__.bumpEpoch(p);', 'const inputEpoch = (p) => globalThis.__OFFLINE_TEST__.inputEpoch(p);'].join('\n'));
src = src.replace("import { landSeed } from '/shared/endless.js';", 'const landSeed = seed => seed;');
src = src.replace("import { WORLD } from '/shared/map.js';", 'const WORLD = 192000;');
assert.ok(!/from ['"]\/shared\//.test(src), 'absolute shared import left in wrapper');
const { Offline, ERR_TEXT } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);

class FakeBase {
  constructor(data, opts) {
    this.data = data;
    this.opts = opts;
    this.world = { name: 'fake-map' };
    this.towns = ['town-1'];
    this.orbs = new Map();
    this.inputCalls = [];
    this.respawnCalls = [];
    this.steps = 0;
    this.fx = [];
    this.flushed = 0;
    this.player = null;
  }
  addPlayer(name, sp, opts) {
    this.player = { name, sp, opts, ix: 0, iy: 0, aim: 0, ad: 250, use: -1 };
    return this.player;
  }
  addBots(n) {
    this.bots = n;
  }
  respawn(p, sp, opts) {
    this.respawnCalls.push({ p, sp, opts });
    if (p) p.sp = sp;
  }
  tick(dt) {
    this.steps += 1;
    this.fx.push({ t: this.steps, dt });
  }
  flush() {
    this.flushed += 1;
  }
  snapshot() {
    return { n: this.steps, fx: this.fx.length };
  }
  mine(p) {
    return { i: p ? p.name : null };
  }
}
class TestWorld extends WorldCoreInput(FakeBase) {
  setInput(p, i) {
    this.inputCalls.push({ p, i: { ...i } });
    return super.setInput(p, i);
  }
}

const harness = { featureInput: () => true };
globalThis.__OFFLINE_TEST__ = {
  makeWorld: (...args) => new TestWorld(...args),
  featureInput: (...args) => harness.featureInput(...args),
  bumpEpoch,
  inputEpoch,
};

const inp = (over = {}) => ({ ix: 1, iy: 0, aim: 0.5, ad: 250, use: -1, ...over });
const makeOffline = (name = 'Ash') => new Offline({}, name, 'town-1', 'ffa', { seed: 7 });
const body = p => ({ ix: p.ix, iy: p.iy, aim: p.aim, ad: p.ad, use: p.use });

test('constructor state and protocol error text map', () => {
  const off = makeOffline();
  assert.equal(off.q, 0);
  assert.equal(off.epoch, 0);
  assert.deepEqual(off.errors, []);
  assert.equal(off.lastErr, null);
  assert.equal(off.lan, false);
  assert.equal(off.acc, 0);
  assert.equal(off.w.bots, 24);
  assert.equal(off.map, off.w.world);
  assert.equal(off.towns, off.w.towns);
  assert.equal(off.orbs, off.w.orbs);
  assert.deepEqual(ERR_TEXT, {
    'stale-epoch': 'Respawned: stale input dropped.',
    'duplicate-q': 'Input already applied.',
    'bad-input': 'Invalid input ignored.',
    illegal: 'Action not legal.',
  });
});

test('valid inputs stamp monotonic q and current epoch; frame shape is unchanged', () => {
  const off = makeOffline();
  const legacy = inp({ ix: 0.25, iy: -0.5, aim: 3, ad: 500, use: 2, dodge: true });
  assert.equal(off.input(legacy), true);
  assert.equal(off.w.inputCalls[0].p, off.me);
  assert.deepEqual(off.w.inputCalls[0].i, { ...legacy, q: 1, n: 0, e: 0 });
  assert.equal(off.me.ix, 0.25);
  assert.equal(off.me.use, 2);
  const forged = inp({ ix: -1, iy: 0, aim: -7, ad: 9999, use: 0, q: 99, n: 7, e: 99 });
  assert.equal(off.input(forged), true);
  assert.equal(off.w.inputCalls[1].i.q, 2);
  assert.equal(off.w.inputCalls[1].i.n, 0);
  assert.equal(off.w.inputCalls[1].i.e, 0);
  assert.equal(off.me.ad, 2000);
  assert.deepEqual(off.errors, []);
  const frame = off.frame(1 / 60);
  assert.deepEqual(Object.keys(frame).sort(), ['fx', 'me', 'snap']);
  assert.deepEqual(frame, { snap: { n: 1, fx: 1 }, me: { i: 'Ash' }, fx: [{ t: 1, dt: 1 / 60 }] });
  assert.equal(off.w.steps, 1);
});

test('malformed inputs are rejected without world change and the queue stays bounded', () => {
  const off = makeOffline();
  const bads = [null, undefined, 'x', [], {}, inp({ ix: NaN }), inp({ iy: Infinity }), inp({ aim: '1' }), inp({ ad: NaN }), inp({ use: 4 }), inp({ use: 1.5 }), inp({ use: undefined })];
  for (const bad of bads) assert.equal(off.input(bad), false);
  assert.equal(off.w.inputCalls.length, 0);
  assert.equal(off.q, 0);
  assert.deepEqual(body(off.me), { ix: 0, iy: 0, aim: 0, ad: 250, use: -1 });
  assert.equal(off.errors.length, 8);
  assert.ok(off.errors.every(e => e.c === 'bad-input' && e.s === 'Invalid input ignored.' && e.q === 0 && e.e === 0));
  assert.equal(off.lastErr, off.errors[7]);
});

test('spectator input is bad-input; spectator respawn is an idempotent no-op', () => {
  const off = makeOffline(null);
  assert.equal(off.me, null);
  assert.equal(off.input(inp()), false);
  assert.equal(off.q, 0);
  assert.equal(off.w.inputCalls.length, 0);
  assert.equal(off.errors.length, 1);
  assert.equal(off.lastErr.c, 'bad-input');
  assert.equal(off.respawn('town-1'), false);
  assert.equal(off.respawn('town-1'), false);
  assert.equal(off.w.respawnCalls.length, 0);
  assert.equal(off.epoch, 0);
  assert.equal(off.errors.length, 1);
});

test('respawn bumps epoch without resetting q; a stale epoch is rejected and later resyncs', () => {
  const off = makeOffline();
  assert.equal(off.input(inp({ ix: 0.5, iy: 0.5 })), true);
  assert.equal(off.respawn('town-2', { pc: true }), true);
  assert.deepEqual(off.w.respawnCalls, [{ p: off.me, sp: 'town-2', opts: { pc: true } }]);
  assert.equal(inputEpoch(off.me), 1);
  assert.equal(off.epoch, 1);
  assert.equal(off.q, 1);
  assert.equal(off.errors.length, 0);
  const live = inp({ ix: 1, iy: 0, aim: 2, ad: 300, use: 1 });
  assert.equal(off.input(live), true);
  assert.deepEqual(off.w.inputCalls[1].i, { ...live, q: 2, n: 0, e: 1 });
  assert.equal(off.me.ix, 1);
  const before = body(off.me);
  bumpEpoch(off.me);
  assert.equal(inputEpoch(off.me), 2);
  assert.equal(off.input(inp({ ix: -1, iy: -1, aim: -7, ad: 1, use: 3 })), false);
  assert.equal(off.q, 3);
  assert.deepEqual(body(off.me), before);
  assert.deepEqual(off.lastErr, { c: 'stale-epoch', q: 3, e: 1, s: 'Respawned: stale input dropped.' });
  assert.equal(off.respawn('town-3'), true);
  assert.equal(inputEpoch(off.me), 3);
  assert.equal(off.epoch, 3);
  assert.equal(off.q, 3);
  assert.equal(off.input(inp({ ix: 0, iy: 1, aim: 0 })), true);
  assert.equal(off.q, 4);
  assert.equal(off.w.inputCalls[3].i.q, 4);
  assert.equal(off.w.inputCalls[3].i.e, 3);
  assert.equal(off.me.iy, 1);
});

test('duplicate q is rejected without moving the body', () => {
  const off = makeOffline();
  assert.equal(off.input(inp({ ix: 1, iy: 0 })), true);
  const before = body(off.me);
  off.q = 0;
  assert.equal(off.input(inp({ ix: -1, iy: -1, aim: -5, ad: 9, use: 3 })), false);
  assert.equal(off.q, 1);
  assert.deepEqual(body(off.me), before);
  assert.equal(off.w.inputCalls.length, 2);
  assert.equal(off.w.inputCalls[1].i.q, 1);
  assert.deepEqual(off.lastErr, { c: 'duplicate-q', q: 1, e: 0, s: 'Input already applied.' });
  assert.equal(off.input(inp({ ix: 0.25, iy: 0, aim: 0 })), true);
  assert.equal(off.q, 2);
  assert.equal(off.w.inputCalls[2].i.q, 2);
  assert.equal(off.me.ix, 0.25);
});

test('invalid respawn arguments are rejected with bad-input and keep epoch state', () => {
  const off = makeOffline();
  assert.equal(off.input(inp()), true);
  for (const badSp of [undefined, null, '', NaN, Infinity, true]) {
    assert.equal(off.respawn(badSp), false);
  }
  assert.equal(off.w.respawnCalls.length, 0);
  assert.equal(off.epoch, 0);
  assert.equal(inputEpoch(off.me), 0);
  assert.equal(off.q, 1);
  assert.equal(off.errors.length, 6);
  assert.ok(off.errors.every(e => e.c === 'bad-input' && e.s === 'Invalid input ignored.' && e.q === 1 && e.e === 0));
  assert.equal(off.respawn(0), true);
  assert.equal(off.epoch, 1);
});

test('feature input validates shape and maps false from featureInput to unknown-action', () => {
  const calls = [];
  harness.featureInput = (...args) => {
    calls.push(args);
    return args[2].f !== 'mystery';
  };
  const off = makeOffline();
  for (const bad of [null, undefined, 'ping', {}, { f: '' }, { f: 'x'.repeat(41) }, { f: 5 }]) {
    assert.equal(off.feat(bad), false);
  }
  assert.equal(calls.length, 0);
  assert.equal(off.errors.length, 7);
  assert.ok(off.errors.every(e => e.c === 'bad-input' && e.s === 'Invalid input ignored.'));
  const validMsg = { f: 'chest', x: 3 };
  assert.equal(off.feat(validMsg), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], off.w);
  assert.equal(calls[0][1], off.me);
  assert.equal(calls[0][2], validMsg);
  assert.equal(off.errors.length, 7);
  assert.equal(off.feat({ f: 'mystery' }), false);
  assert.equal(calls.length, 2);
  assert.equal(off.lastErr.c, 'unknown-action');
  assert.equal(off.lastErr.q, 0);
  assert.equal(off.lastErr.e, 0);
  assert.equal(off.lastErr.s, ERR_TEXT.illegal);
});

test('pushErr extra fields, takeErrors drain, and clearErrors reset lastErr', () => {
  const off = makeOffline();
  for (let i = 0; i < 10; i++) off.input(null);
  assert.equal(off.errors.length, 8);
  assert.equal(off.lastErr.c, 'bad-input');
  const taken = off.takeErrors();
  assert.equal(taken.length, 8);
  assert.equal(off.errors.length, 0);
  assert.equal(off.lastErr, taken[7]);
  const custom = off.pushErr('illegal', { q: 9, e: 4, extra: true });
  assert.deepEqual(custom, { c: 'illegal', q: 9, e: 4, s: 'Action not legal.', extra: true });
  assert.equal(off.lastErr, custom);
  assert.equal(off.errors.length, 1);
  off.clearErrors();
  assert.equal(off.errors.length, 0);
  assert.equal(off.lastErr, null);
});
