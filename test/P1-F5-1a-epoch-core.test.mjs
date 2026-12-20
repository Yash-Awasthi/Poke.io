// P1-F5-1a: input epochs, typed room errors and replay q log.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { createRoom, intent } from '../server/room.mjs';
import { WorldCoreInput, bumpEpoch, inputEpoch, acceptInput } from '../shared/world/core-input.js';
import { makeReplay, encodeReplay, decodeReplay, applyReplayAction, playReplay } from '../shared/replay-player.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const quiet = { log() {}, warn() {} };

function fakeSocket() {
  const handlers = {};
  const sent = [];
  return {
    readyState: 1,
    sent,
    on(ev, fn) {
      handlers[ev] = fn;
    },
    send(s) {
      sent.push(JSON.parse(s));
    },
    close(code, why) {
      this.readyState = 3;
      this.closed = { code, why };
    },
    fire(ev, arg) {
      handlers[ev]?.(arg);
    },
    last(type) {
      return sent.filter(m => m.t === type).at(-1);
    },
  };
}

function room0() {
  const world = new World(data, { seed: 9 });
  let clock = 1_000_000;
  const room = createRoom({ world, bots: 0, now: () => clock, log: quiet });
  return { world, room, tick: n => (clock += n) };
}

function join(room, name = 'Ash') {
  const ws = fakeSocket();
  room.attach(ws);
  ws.fire('message', JSON.stringify({ t: 'join', name, sp: 'charmander' }));
  return ws;
}

const input = (o = {}) => JSON.stringify({ t: 'in', ix: 0, iy: 0, aim: 0, ...o });

test('intent keeps the legacy shape and appends only valid integer q/n/e', () => {
  const legacy = { ix: 1, iy: -1, aim: 0, ad: 2000, use: -1, dodge: false, throw: false };
  assert.deepEqual(intent({ ix: 5, iy: -5, aim: 0, use: 9, ad: 9999 }), legacy);
  assert.deepEqual(intent({ ix: 0, iy: 0, aim: 0, q: 3, n: 2, e: 0 }), { ...legacy, ix: 0, iy: 0, ad: 250, q: 3, n: 2, e: 0 });
  assert.deepEqual(intent({ ix: 0, iy: 0, aim: 0, q: 0 }), { ...legacy, ix: 0, iy: 0, ad: 250, q: 0 });
  assert.equal(intent({ ix: 0, iy: 0, aim: 0, q: -1 }), null);
  assert.equal(intent({ ix: 0, iy: 0, aim: 0, n: 1.5 }), null);
  assert.equal(intent({ ix: 0, iy: 0, aim: 0, e: '0' }), null);
  assert.equal(intent({ ix: NaN, iy: 0, aim: 0 }), null);
});

test('core input gates q/e, bumps epoch on respawn and hides state from JSON', () => {
  const W = WorldCoreInput(class {});
  const w = new W();
  const p = {};
  assert.equal(w.setInput(p, { ix: 1, iy: 0, aim: 0 }), true);
  assert.equal(p.ix, 1);
  assert.equal(w.setInput(p, { ix: -1, iy: 0, aim: 0, q: 0, e: 0 }), true);
  assert.equal(w.setInput(p, { ix: 0, iy: 1, aim: 0, q: 0, e: 0 }), false);
  assert.equal(p.ix, -1);
  assert.equal(w.setInput(p, { ix: 0, iy: 1, aim: 0, q: 1, e: 1 }), false);
  assert.equal(p.iy, 0);
  assert.equal(bumpEpoch(p), 1);
  assert.equal(inputEpoch(p), 1);
  assert.equal(p.lastQ, -1);
  assert.equal(acceptInput(p, { q: 0, e: 1 }), true);
  assert.equal(w.setInput(p, { ix: 0, iy: 1, aim: 0, q: 1, e: 1 }), true);
  assert.equal(p.iy, 1);
  assert.equal(acceptInput(p, { q: 1, e: 1 }), false);
  assert.equal(JSON.stringify(p).includes('inputEpoch'), false);
  assert.equal(JSON.stringify(p).includes('lastQ'), false);
});

test('room replies with typed errors to bad, window, duplicate and stale inputs only to the sender', () => {
  const { room, world } = room0();
  const ws = join(room);
  const other = join(room, 'Misty');
  assert.equal(ws.last('init').epoch, 0);
  assert.equal(other.sent.filter(m => m.t === 'err').length, 0);
  const me = room.clients.get(ws);
  room.tick(1 / 30);

  ws.fire('message', input({ ix: null, q: 1, n: 1, e: 0 }));
  assert.equal(ws.last('err').c, 'bad-input');
  ws.fire('message', input({ ix: 1, q: 1, n: 1, e: 0 }));
  assert.equal(me.ix, 1);
  assert.equal(room.actions.at(-1).q, 1);
  assert.equal(room.actions.at(-1).m.t, 'in');
  assert.equal(room.actions.at(-1).m.i.q, 1);

  ws.fire('message', input({ ix: -1, q: 1, n: 1, e: 0 }));
  let err = ws.last('err');
  assert.deepEqual({ c: err.c, q: err.q, e: err.e, n: err.n }, { c: 'duplicate-q', q: 1, e: 0, n: 1 });
  assert.equal(me.ix, 1);

  ws.fire('message', input({ ix: -1, q: 2, n: 1, e: 1 }));
  err = ws.last('err');
  assert.equal(err.c, 'stale-epoch');
  assert.equal(err.q, 2);
  assert.equal(err.e, 0);
  assert.equal(me.ix, 1);

  ws.fire('message', input({ ix: -1, q: 2, n: 4, e: 0 }));
  assert.equal(ws.last('err').c, 'tick-window');
  ws.fire('message', input({ ix: -1, q: 2, n: 1, e: 0 }));
  assert.equal(me.ix, -1);
  assert.equal(room.stats.rejectedInput, 4);
  assert.equal(other.sent.filter(m => m.t === 'err').length, 0);
});

test('respawn bumps the epoch so a delayed packet from the old body is rejected', () => {
  const { room, world } = room0();
  const ws = join(room);
  const me = room.clients.get(ws);
  room.tick(1 / 30);
  ws.fire('message', input({ ix: 1, q: 1, n: 1, e: 0 }));
  assert.equal(me.ix, 1);
  me.dead = true;
  me.deadT = 2;
  ws.fire('message', JSON.stringify({ t: 'respawn', sp: 'charmander' }));
  const cur = room.clients.get(ws);
  assert.equal(inputEpoch(cur), 1);

  ws.fire('message', input({ ix: -1, q: 2, n: 1, e: 0 }));
  const errs = ws.sent.filter(m => m.t === 'err').length;
  const err = ws.last('err');
  assert.equal(err.c, 'stale-epoch');
  assert.equal(err.e, 1);
  ws.fire('message', input({ ix: -1, q: 2, n: 1, e: 1 }));
  assert.equal(cur.ix, -1);
  assert.equal(ws.sent.filter(m => m.t === 'err').length, errs);
});

test('replay q log survives encode/decode and validates q/e', () => {
  const frame = { n: 'Ash', ix: 0, iy: 0, aim: 0, use: -1, dodge: false, throw: false, q: 0, e: 0 };
  const act = { t: 0, n: 'Ash', q: 2, m: { t: 'in', i: { ix: 1, iy: 0, aim: 0, q: 2, e: 0 } } };
  const rep = makeReplay({ seed: 9, players: [{ name: 'Ash', sp: 'charmander' }], log: [frame], actions: [act] });
  assert.equal(rep.actions[0].q, 2);
  assert.equal(rep.actions[0].m.i.e, 0);
  const dec = decodeReplay(encodeReplay(rep));
  assert.equal(dec.log[0].q, 0);
  assert.equal(dec.log[0].e, 0);
  assert.equal(dec.actions[0].q, 2);
  const badFrame = { ...frame, q: -1 };
  assert.throws(() => decodeReplay(JSON.stringify({ ...rep, log: [badFrame] })), /invalid q/);
  const badAction = { ...act, e: 1.5 };
  assert.throws(() => decodeReplay(JSON.stringify({ ...rep, actions: [badAction] })), /invalid e/);
});

test('applyReplayAction applies in actions and playReplay forwards q/e', () => {
  const got = [];
  const dw = { setInput: (p, i) => (got.push(i), true) };
  assert.equal(applyReplayAction(dw, {}, { t: 'in', i: { ix: 1, q: 2, e: 0 } }), true);
  assert.deepEqual(got[0], { ix: 1, q: 2, e: 0 });
  assert.equal(applyReplayAction(dw, {}, { t: 'in' }), false);
  assert.equal(applyReplayAction(dw, {}, { t: 'nope' }), false);

  const base = { n: 'Ash', ix: 1, iy: 0, aim: 0, use: -1, dodge: false, throw: false };
  const replay = {
    v: 1,
    seed: 9,
    dt: 1 / 30,
    players: [{ name: 'Ash', sp: 'charmander' }],
    log: [
      { ...base, q: 4, e: 0 },
      { ...base, ix: -1, q: 5, e: 9 },
    ],
  };
  const w = playReplay(data, replay);
  const p = [...w.players.values()].find(x => x.name === 'Ash');
  assert.equal(p.lastQ, 4, 'the stale-epoch second frame was rejected by setInput');
});
