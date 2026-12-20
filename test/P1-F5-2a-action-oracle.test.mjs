// P1-F5-2a: shared action oracle enumeration, validation and room gate property test.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { World } from '../shared/sim.js';
import { createRoom } from '../server/room.mjs';
import oracle, { ORACLE_LIMITS, actionKinds, legalActions, validateAction, sanitizeInput } from '../shared/features/action-oracle.js';

const FULL = new URL('../data/game.json', import.meta.url);
const data = JSON.parse(fs.readFileSync(fs.existsSync(FULL) ? FULL : new URL('./fixtures/game.fixture.json', import.meta.url)));
const quiet = { log() {}, warn() {} };

function fakeSocket() {
  const handlers = {};
  const sent = [];
  return {
    readyState: 1,
    sent,
    closed: null,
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

function makeRoom() {
  const world = new World(data, { seed: 9, wilds: 0, events: false, story: false });
  let clock = 1_000_000;
  const room = createRoom({ world, bots: 0, now: () => clock, log: quiet });
  const ws = fakeSocket();
  room.attach(ws);
  ws.fire('message', JSON.stringify({ t: 'join', name: 'Ash', sp: 'charmander' }));
  return { world, room, ws, me: room.clients.get(ws), advance: ms => (clock += ms) };
}

test('legalActions enumerates the full input surface, is pure, and is deterministic', () => {
  assert.equal(oracle.id, 'action-oracle');
  assert.equal(oracle.on, true);
  assert.ok(Object.isFrozen(ORACLE_LIMITS));
  assert.ok(actionKinds.includes('in') && actionKinds.includes('respawn') && actionKinds.includes('f'));
  const world = new World(data, { seed: 9, wilds: 0, events: false, story: false });
  const p = world.addPlayer('Ash', 'charmander');
  p.party = [world.pack(p)];
  const digest = () => JSON.stringify(world.snapshot());
  const before = digest();
  const pBefore = JSON.stringify(p);
  const first = legalActions(world, p);
  const second = legalActions(world, p);
  assert.deepEqual(first, second, 'repeated calls return the same list');
  assert.equal(digest(), before, 'legalActions never mutates the world');
  assert.equal(JSON.stringify(p), pBefore, 'legalActions never mutates the player');

  const count = t => first.filter(m => m.t === t).length;
  assert.equal(count('in'), 180);
  assert.equal(count('up'), ORACLE_LIMITS.upSlots);
  assert.equal(count('learn'), ORACLE_LIMITS.learnSlots);
  assert.equal(count('swap'), p.party.length);
  assert.equal(count('reward'), 5);
  assert.equal(count('fly'), world.towns.length);
  assert.equal(count('respawn'), 1);
  assert.deepEqual(
    first.filter(m => m.t === 'respawn'),
    [{ t: 'respawn', sp: p.sp }],
  );
  for (const m of first) {
    assert.equal(validateAction(world, p, m, { epoch: 0, lastQ: -1, tick: 0 }).ok, true, `listed ${m.t} validates`);
    assert.equal(Object.hasOwn(m, 'q') || Object.hasOwn(m, 'n') || Object.hasOwn(m, 'e'), false, 'no transport fields');
  }
  assert.deepEqual(legalActions(world, null), []);
  assert.deepEqual(legalActions(world, { name: 'Watcher', x: 0, y: 0, spectate: true }), []);
  assert.deepEqual(legalActions(world, { ...p, id: 999999 }), []);

  p.dead = true;
  assert.deepEqual(legalActions(world, p), [{ t: 'respawn', sp: 'charmander' }]);
  assert.equal(validateAction(world, p, { t: 'respawn', sp: 'charmander' }, { epoch: 0, lastQ: -1, tick: 0 }).ok, true);
  const deadMove = validateAction(world, p, { t: 'in', ix: 1, iy: 0, aim: 0 }, { epoch: 0, lastQ: -1, tick: 0 });
  assert.equal(deadMove.ok, false);
  assert.equal(deadMove.c, 'illegal');
  assert.equal(deadMove.rule, 'dead');
});

test('sanitizeInput normalizes clamps and rejects malformed values', () => {
  const norm = sanitizeInput({ ix: 5, iy: -5, aim: 9, ad: 9999, use: 2, dodge: true, throw: true, q: 3, e: 0 });
  assert.deepEqual(norm, { ix: 1, iy: -1, aim: 7, ad: 2000, use: 2, dodge: true, throw: true, q: 3, e: 0 });
  assert.equal(sanitizeInput({ ix: 0, iy: 0, aim: 0 }).use, -1);
  for (const bad of [
    { ix: NaN, iy: 0, aim: 0 },
    { ix: Infinity, iy: 0, aim: 0 },
    { ix: 0, iy: 0, aim: 0, use: 4 },
    { ix: 0, iy: 0, aim: 0, use: 1.5 },
    { ix: 0, iy: 0, aim: 0, q: -1 },
  ]) {
    const got = sanitizeInput(bad);
    assert.equal(got.ok, false);
    assert.equal(got.c, 'bad-input');
  }
  assert.equal(validateAction(null, null, { t: 'up', i: 0 }).c, 'foreign');
  assert.equal(validateAction(null, { spectate: true }, { t: 'up', i: 0 }).c, 'foreign');
  assert.equal(validateAction(null, { id: 1 }, { t: 'nope' }).c, 'unknown-action');
});

test('every oracle action stamped with q/e/n is accepted by the room and recorded', () => {
  const { world, room, ws, me, advance } = makeRoom();
  me.party = [world.pack(me)];
  room.tick(1 / 30);
  let epoch = ws.last('init').epoch;
  const n = ws.last('s').c.n;
  const legal = legalActions(world, me);
  assert.ok(
    legal.some(m => m.t === 'swap'),
    'bench swap is listed',
  );
  assert.ok(legal.some(m => m.t === 'reward') && legal.some(m => m.t === 'fly') && legal.some(m => m.t === 'learn') && legal.some(m => m.t === 'up'));
  let q = -1;
  for (const action of legal.filter(m => m.t !== 'respawn')) {
    q += 1;
    advance(1000);
    ws.fire('message', JSON.stringify({ ...action, q, e: epoch, n }));
    const errs = ws.sent.filter(m => m.t === 'err');
    assert.equal(errs.length, 0, `legal ${action.t} rejected: ${JSON.stringify(errs.at(-1))}`);
    assert.equal(room.actions.at(-1)?.q, q, `accepted ${action.t} recorded with q`);
  }
  const liveRespawns = legal.filter(m => m.t === 'respawn');
  for (const action of liveRespawns) {
    q += 1;
    advance(1000);
    ws.fire('message', JSON.stringify({ ...action, q, e: epoch, n }));
    assert.equal(ws.sent.filter(m => m.t === 'err').length, 0, 'live respawn from the oracle is accepted');
    epoch += 1;
  }
  assert.equal(room.stats.rejectedInput, 0);
  me.dead = true;
  me.deadT = 2;
  advance(1000);
  ws.fire('message', JSON.stringify({ t: 'respawn', sp: 'charmander', q: q + 1, e: epoch, n }));
  assert.equal(ws.sent.filter(m => m.t === 'err').length, 0, 'dead respawn from the oracle is accepted');
});

test('forged, stale and foreign mutations are rejected with typed errors and no world change', () => {
  const { world, room, ws, me } = makeRoom();
  room.tick(1 / 30);
  const tick = ws.last('s').c.n;
  const digest = () => JSON.stringify(world.snapshot());
  ws.fire('message', JSON.stringify({ t: 'in', ix: 1, iy: 0, aim: 0, q: 5, e: 0, n: tick }));
  assert.equal(ws.sent.filter(m => m.t === 'err').length, 0);
  assert.equal(me.ix, 1);
  const rejects = (label, msg, code) => {
    const before = digest();
    const count = ws.sent.filter(m => m.t === 'err').length;
    ws.fire('message', JSON.stringify(msg));
    const errs = ws.sent.filter(m => m.t === 'err');
    assert.equal(errs.length, count + 1, `${label} sends one typed error`);
    const err = errs.at(-1);
    assert.equal(err.c, code, label);
    assert.equal(err.e, 0, `${label} error carries epoch`);
    assert.equal(err.n, tick, `${label} error carries tick`);
    assert.equal(digest(), before, `${label} leaves world state unchanged`);
    return err;
  };
  rejects('NaN input', { t: 'in', ix: NaN, iy: 0, aim: 0, q: 6, e: 0, n: tick }, 'bad-input');
  rejects('use 4', { t: 'in', ix: 1, iy: 0, aim: 0, use: 4, q: 6, e: 0, n: tick }, 'bad-input');
  const dup = rejects('duplicate q', { t: 'in', ix: -1, iy: 0, aim: 0, q: 5, e: 0, n: tick }, 'duplicate-q');
  assert.equal(dup.q, 5);
  rejects('stale epoch', { t: 'in', ix: -1, iy: 0, aim: 0, q: 6, e: 1, n: tick }, 'stale-epoch');
  rejects('future tick', { t: 'in', ix: -1, iy: 0, aim: 0, q: 6, e: 0, n: tick + 3 }, 'tick-window');
  rejects('unknown action', { t: 'nope', q: 6, e: 0, n: tick }, 'unknown-action');
  assert.equal(validateAction(world, me, { t: 'in', ix: Infinity, iy: 0, aim: 0 }, { epoch: 0, lastQ: 5, tick }).c, 'bad-input');
  assert.equal(validateAction(world, me, { t: 'in', ix: 0, iy: 0, aim: 0, q: 6, e: 0, n: 1 }, { epoch: 0, lastQ: 5, tick: 500 }).c, 'tick-window');
  assert.equal(validateAction(world, me, { t: 'in', ix: 0, iy: 0, aim: 0, use: 4 }, { epoch: 0, lastQ: 5, tick }).c, 'bad-input');
  me.dead = true;
  rejects('dead move', { t: 'in', ix: -1, iy: 0, aim: 0, q: 6, e: 0, n: tick }, 'illegal');
  assert.equal(me.ix, 1, 'rejected move never reached the player');
});
