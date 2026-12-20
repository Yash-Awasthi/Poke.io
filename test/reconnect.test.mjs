// N1 client reconnect: after a dropped socket inside the grace window Net reconnects with the session token and
// resumes the same player id; outside the grace window it reports the lost connection and stops retrying.
import test from 'node:test';
import assert from 'node:assert/strict';

const sleep = ms => new Promise(r => setTimeout(r, ms));

function withFakeBrowser(fn) {
  const realWS = globalThis.WebSocket,
    realLoc = globalThis.location;
  globalThis.location = { protocol: 'http:', host: 'virtual' };
  const instances = [];
  class FakeSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.sent = [];
      instances.push(this);
      queueMicrotask(() => this.onopen?.());
    }
    send(raw) {
      this.sent.push(JSON.parse(raw));
    }
    close() {
      this.readyState = 3;
    }
  }
  globalThis.WebSocket = FakeSocket;
  return Promise.resolve()
    .then(() => fn({ instances }))
    .finally(() => {
      globalThis.WebSocket = realWS;
      if (realLoc === undefined) delete globalThis.location;
      else globalThis.location = realLoc;
    });
}

test('Net reconnects with the session token and resumes the same id', () =>
  withFakeBrowser(async ({ instances }) => {
    const { Net } = await import('../public/js/net.js');
    const notes = [];
    const net = new Net(m => notes.push(m), { retryMs: 5, maxRetryMs: 10, reconnectMs: 500 });
    const ready = net.connect('Ash', 'charmander', {});
    await sleep(5);
    assert.equal(instances.length, 1);
    const first = instances[0];
    assert.deepEqual(first.sent[0], { t: 'join', name: 'Ash', sp: 'charmander', opts: {}, spectate: false });
    first.onmessage({
      data: JSON.stringify({ t: 'init', id: 7, seed: 1, mode: 'ffa', orbs: [{ id: 'a', x: 1, y: 2, k: 'e' }], epoch: 0, session: 'tok-1', resumeMs: 500 }),
    });
    await ready;
    assert.equal(net.id, 7);
    assert.equal(net.session, 'tok-1');
    assert.equal(net.orbs.size, 1);

    first.readyState = 3;
    first.onclose({ reason: 'dropped' });
    await sleep(30);
    assert.equal(instances.length, 2, 'a new socket was opened within the grace window');
    assert.equal(instances[1].sent[0].session, 'tok-1', 'the reconnect join presents the session token');
    assert.ok(
      notes.some(m => /Reconnecting/.test(m.s)),
      'the player is told about the reconnect',
    );
    instances[1].onmessage({
      data: JSON.stringify({ t: 'init', id: 7, seed: 1, mode: 'ffa', orbs: [{ id: 'b', x: 3, y: 4, k: 'e' }], epoch: 0, session: 'tok-1', resumed: true }),
    });
    assert.equal(net.id, 7);
    assert.deepEqual([...net.orbs.keys()], ['b'], 'the orb mirror is rebuilt from the resumed init');
    assert.ok(
      notes.some(m => /Reconnected/.test(m.s)),
      'the player is told the reconnect succeeded',
    );
  }));

test('Net gives up after the grace window and reports the lost connection', () =>
  withFakeBrowser(async ({ instances }) => {
    const { Net } = await import('../public/js/net.js');
    const notes = [];
    const net = new Net(m => notes.push(m), { retryMs: 5, maxRetryMs: 10, reconnectMs: 25 });
    const ready = net.connect('Ash', 'charmander', {});
    await sleep(5);
    const first = instances[0];
    first.onmessage({ data: JSON.stringify({ t: 'init', id: 9, seed: 1, mode: 'ffa', orbs: [], epoch: 0, session: 'tok-2' }) });
    await ready;
    first.readyState = 3;
    first.onclose({ reason: 'dropped' });
    // Every retry also fails immediately.
    const until = Date.now() + 500;
    while (!notes.some(m => m.s === 'Connection lost.') && Date.now() < until) {
      const latest = instances[instances.length - 1];
      if (latest && latest.readyState === 1 && latest !== first) {
        latest.readyState = 3;
        latest.onclose({ reason: 'still down' });
      }
      await sleep(5);
    }
    assert.ok(
      notes.some(m => m.s === 'Connection lost.'),
      `expected a lost-connection notice, got ${JSON.stringify(notes)}`,
    );
  }));
