import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Net, errText, normalizeErr } from '../public/js/net.js';

const realPerf = globalThis.performance;
const realWS = globalThis.WebSocket;
const realLoc = globalThis.location;
let clock = 0;

class FakeWS {
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    this.sent = [];
    this.onopen = null;
    this.onerror = null;
    this.onclose = null;
    this.onmessage = null;
    FakeWS.last = this;
  }

  send(raw) {
    this.sent.push(JSON.parse(raw));
  }
}

function install() {
  FakeWS.last = null;
  globalThis.WebSocket = FakeWS;
  globalThis.location = { protocol: 'http:', host: 'test.local' };
  Object.defineProperty(globalThis, 'performance', { value: { now: () => clock }, configurable: true, writable: true });
}

after(() => {
  Object.defineProperty(globalThis, 'performance', { value: realPerf, configurable: true, writable: true });
  globalThis.WebSocket = realWS;
  if (realLoc === undefined) delete globalThis.location;
  else globalThis.location = realLoc;
});

const IN = { ix: 1, iy: 0, aim: 0, use: false, dodge: false, throw: false };

async function connectNet(tap, init = {}) {
  install();
  const chats = [];
  const net = new Net(m => {
    chats.push(m);
    if (tap) tap(m);
  });
  const ready = net.connect('Ash', 'sp', {});
  const ws = FakeWS.last;
  ws.onmessage({ data: JSON.stringify({ t: 'init', id: 1, seed: 12345, mode: 'coop', orbs: [], ...init }) });
  await ready;
  return { net, ws, chats };
}

test('init adopts a valid epoch and falls back to 0', async () => {
  const a = await connectNet(null, { epoch: 4 });
  assert.equal(a.net.epoch, 4);
  assert.deepEqual(a.net.errors, []);
  assert.equal(a.net.lastErr, null);
  assert.equal(a.net.q, 0);
  const b = await connectNet(null, { epoch: -2 });
  assert.equal(b.net.epoch, 0);
  const c = await connectNet(null, {});
  assert.equal(c.net.epoch, 0);
});

test('input sends monotonic q with last seen tick and current epoch', async () => {
  const { net, ws } = await connectNet(null, { epoch: 3 });
  clock = 1000;
  net.input({ ...IN });
  let ins = ws.sent.filter(m => m.t === 'in');
  assert.equal(ins.length, 1);
  assert.equal(ins[0].q, 1);
  assert.equal(ins[0].n, 0);
  assert.equal(ins[0].e, 3);
  assert.equal(ins[0].ix, 1);
  assert.equal(ins[0].iy, 0);

  // Same key inside 250ms is throttled: no send, no q bump.
  clock = 1100;
  net.input({ ...IN });
  assert.equal(ws.sent.filter(m => m.t === 'in').length, 1);

  // A changed direction after the 33ms floor sends and carries n from seen.
  net.seen = 12;
  clock = 1200;
  net.input({ ...IN, ix: 0, iy: 1 });
  ins = ws.sent.filter(m => m.t === 'in');
  assert.equal(ins.length, 2);
  assert.equal(ins[1].q, 2);
  assert.equal(ins[1].n, 12);
  assert.equal(ins[1].e, 3);
  assert.equal(ins[1].ix, 0);
  assert.equal(ins[1].iy, 1);

  // Non-integer seen tick falls back to 0.
  net.seen = undefined;
  clock = 1300;
  net.input({ ...IN, ix: -1 });
  ins = ws.sent.filter(m => m.t === 'in');
  assert.equal(ins.length, 3);
  assert.equal(ins[2].q, 3);
  assert.equal(ins[2].n, 0);
});

test('err is normalized, queued, shown in chat and adopts its epoch', async () => {
  const { net, ws, chats } = await connectNet(null, { epoch: 3 });
  const me = { hp: 10 };
  net.meState = me;
  const bufBefore = net.buf.length;
  ws.onmessage({ data: JSON.stringify({ t: 'err', c: 'stale-epoch', q: 7, e: 5, n: 40 }) });
  assert.equal(net.errors.length, 1);
  assert.deepEqual(net.errors[0], { c: 'stale-epoch', text: 'Respawned: stale input dropped.', q: 7, e: 5, n: 40 });
  assert.equal(net.lastErr, net.errors[0]);
  assert.equal(net.epoch, 5);
  assert.equal(net.meState, me);
  assert.equal(net.buf.length, bufBefore);
  assert.equal(chats.length, 1);
  assert.deepEqual(chats[0], { t: 'err', c: 'stale-epoch', q: 7, e: 5, n: 40, s: 'Respawned: stale input dropped.' });

  // The next input resumes with the adopted epoch and the next sequence number.
  clock = 2000;
  net.input({ ...IN });
  const sent = ws.sent.at(-1);
  assert.equal(sent.t, 'in');
  assert.equal(sent.q, 1);
  assert.equal(sent.e, 5);

  // An err without a valid e leaves the epoch alone.
  ws.onmessage({ data: JSON.stringify({ t: 'err', c: 'duplicate-q', q: 1 }) });
  assert.equal(net.epoch, 5);
  assert.equal(net.lastErr.c, 'duplicate-q');
  assert.equal(chats.at(-1).s, 'Input already applied.');
});

test('respawn bumps epoch and keeps q monotonic', async () => {
  const { net, ws } = await connectNet(null, { epoch: 0 });
  clock = 1000;
  net.input({ ...IN });
  assert.equal(ws.sent.at(-1).q, 1);

  net.respawn('slot-1', { x: 5, y: 6 });
  assert.equal(net.epoch, 1);
  assert.deepEqual(ws.sent.at(-1), { t: 'respawn', sp: 'slot-1', opts: { x: 5, y: 6 } });

  clock = 1200;
  net.input({ ...IN, ix: 0 });
  let last = ws.sent.at(-1);
  assert.equal(last.t, 'in');
  assert.equal(last.q, 2);
  assert.equal(last.e, 1);

  assert.equal(net.bumpEpoch(), 2);
  assert.equal(net.epoch, 2);
  clock = 1400;
  net.input({ ...IN, ix: 0, iy: -1 });
  last = ws.sent.at(-1);
  assert.equal(last.q, 3);
  assert.equal(last.e, 2);
});

test('error queue caps at 8 and clearErrors empties it', async () => {
  const { net, ws } = await connectNet(null, { epoch: 0 });
  for (let i = 0; i < 10; i++) ws.onmessage({ data: JSON.stringify({ t: 'err', c: 'illegal', q: i }) });
  assert.equal(net.errors.length, 8);
  assert.equal(net.errors[0].q, 2);
  assert.equal(net.lastErr.q, 9);
  assert.equal(net.lastErr.text, 'Action not legal.');
  net.clearErrors();
  assert.equal(net.errors.length, 0);
  assert.equal(net.lastErr, null);
});

test('malformed err never throws and a throwing chat sink is contained', async () => {
  const { net, ws } = await connectNet(
    m => {
      if (m.t === 'err') throw new Error('sink');
    },
    { epoch: 2 },
  );
  ws.onmessage({ data: JSON.stringify({ t: 'err', c: 99, q: 'x', e: -3, n: 1.5 }) });
  assert.deepEqual(net.lastErr, { c: 'bad-input', text: 'Invalid input ignored.' });
  assert.equal(net.epoch, 2);
  ws.onmessage({ data: JSON.stringify({ t: 'err' }) });
  assert.equal(net.lastErr.c, 'bad-input');
  assert.equal(net.errors.length, 2);
  assert.equal(net.epoch, 2);
});

test('errText and normalizeErr cover the stable code map', () => {
  assert.equal(errText('stale-epoch'), 'Respawned: stale input dropped.');
  assert.equal(errText('duplicate-q'), 'Input already applied.');
  assert.equal(errText('bad-input'), 'Invalid input ignored.');
  assert.equal(errText('tick-window'), 'Input out of time window.');
  assert.equal(errText('illegal'), 'Action not legal.');
  assert.equal(errText('unknown-action'), 'Unknown action ignored.');
  assert.equal(errText('nope'), 'Invalid input ignored.');
  assert.equal(errText(undefined), 'Invalid input ignored.');
  assert.deepEqual(normalizeErr({ c: 'tick-window', q: 3, e: 4, n: 5 }), {
    c: 'tick-window',
    text: 'Input out of time window.',
    q: 3,
    e: 4,
    n: 5,
  });
  assert.deepEqual(normalizeErr(null), { c: 'bad-input', text: 'Invalid input ignored.' });
  assert.deepEqual(normalizeErr({ c: 'mystery', q: -1, e: 1.2, n: '3' }), {
    c: 'bad-input',
    text: 'Invalid input ignored.',
  });
});
