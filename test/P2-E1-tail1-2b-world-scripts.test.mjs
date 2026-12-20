import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTION_CAP, CHOICE_MAX, SCRIPTS, TIMEOUT_S, flagKey, hash32, scriptsFor } from '../shared/scripts/scripts.js';
import feat from '../shared/features/world-scripts.js';
import client from '../public/js/features/world-scripts.js';

function mkWorld(region = 0, town = 'Sq', extraPlayers = []) {
  const calls = [];
  const p = { id: 1, x: 100, y: 100, town, region, item: null, balls: [] };
  const players = new Map([[1, p]]);
  for (const q of extraPlayers) players.set(q.id, q);
  const world = {
    time: 0,
    fx: [],
    randCalls: 0,
    players,
    rand() {
      this.randCalls++;
      return 0.5;
    },
    nearTown() {
      return { n: town, x: p.x, y: p.y };
    },
    regionOf() {
      return region;
    },
    spawnOrb(k, x, y) {
      calls.push([k, x, y]);
    },
  };
  return { world, p, calls };
}

function tick(world, p, n = 1, dt = 0.1) {
  for (let i = 0; i < n; i++) feat.playerTick(world, p, dt);
}

test('script rows, helpers and scriptsFor matching', () => {
  assert.ok(SCRIPTS.length >= 1 && SCRIPTS.length <= 5);
  for (const s of SCRIPTS) {
    assert.equal(typeof s.id, 'string');
    assert.ok(Number.isInteger(s.region) && s.region >= 0);
    assert.ok(s.towns === 'any' || Array.isArray(s.towns));
    assert.ok(s.r >= 60 && s.r <= 400);
    assert.ok(Array.isArray(s.when) && Array.isArray(s.then));
    assert.ok(s.then.length <= ACTION_CAP);
  }
  assert.equal(ACTION_CAP, 16);
  assert.equal(TIMEOUT_S, 20);
  assert.equal(CHOICE_MAX, 4);
  assert.equal(hash32('abc'), hash32('abc'));
  assert.notEqual(hash32('abc'), hash32('abd'));
  assert.equal(flagKey('sid', 'flag'), 'sid:flag');
  assert.ok(flagKey('x'.repeat(50), 'y'.repeat(50)).length <= 40);
  assert.equal(scriptsFor(0, '').length, 0);
  assert.equal(scriptsFor(-1, 'Sq').length, 0);
  const r0 = scriptsFor(0, 'AnyTown');
  assert.ok(r0.length >= 1 && r0.every(s => s.region === 0));
  assert.ok(scriptsFor(1, 'AnyTown').every(s => s.region === 1));
  assert.equal(scriptsFor(0, ''), scriptsFor('', ''));
});

test('one action per tick, feed/say fx, orb args, once and done gate, zero RNG', () => {
  const { world, p, calls } = mkWorld(0, 'Sq');
  const keysBefore = Object.keys(world).slice();
  feat.init(world);
  const snap0 = feat.snapshot(world, p);
  assert.equal(snap0, undefined);
  tick(world, p); // starts square-hello
  assert.equal(world.fx.length, 0);
  const snapRun = feat.snapshot(world, p);
  assert.deepEqual(snapRun['1'], ['square-hello', 0, 0, '']);
  tick(world, p);
  assert.equal(world.fx.length, 1);
  assert.deepEqual(world.fx[0], { k: 'txt', id: 1, s: 'Welcome to the town square.' });
  tick(world, p);
  assert.equal(world.fx.length, 2);
  assert.equal(world.fx[1].k, 'feed');
  tick(world, p);
  tick(world, p); // finish once
  feat.playerTick(world, p, 0.1); // start square-bundle (done gate)
  feat.playerTick(world, p, 0.1); // say
  feat.playerTick(world, p, 0.1); // orb
  assert.deepEqual(calls, [['e', 128, 100]]);
  feat.playerTick(world, p, 0.1); // finish bundle
  const fxCount = world.fx.length;
  tick(world, p, 5);
  assert.equal(world.fx.length, fxCount, 'once scripts do not retrigger');
  assert.equal(world.randCalls, 0);
  assert.deepEqual(Object.keys(world), keysBefore);
  const snapDone = feat.snapshot(world, p);
  assert.deepEqual(snapDone.b, [2, 1]);
});

test('timeout guard finishes a stalled run and stamps once', () => {
  const { world, p } = mkWorld(0, 'Sq');
  feat.init(world);
  tick(world, p); // start
  world.time = TIMEOUT_S + 1;
  tick(world, p); // timeout before first action
  assert.equal(world.fx.length, 0);
  assert.deepEqual(feat.snapshot(world, p).b, [1, 0]);
  tick(world, p); // square-bundle starts, but no action yet
  assert.equal(world.fx.length, 0);
});

test('cooldown stamps and blocks retrigger until elapsed', () => {
  const { world, p } = mkWorld(1, 'Gate');
  p.town = 'Gate';
  world.nearTown = () => ({ n: 'Gate', x: 200, y: 200 });
  p.x = 200;
  p.y = 350; // 150px from center: camp-rest only
  feat.init(world);
  tick(world, p); // start camp-rest
  tick(world, p, 3); // say, feed, flag
  tick(world, p); // finish + cool stamp (ready at 60)
  assert.deepEqual(feat.snapshot(world, p).b, [0, 1]);
  const fx = world.fx.length;
  tick(world, p, 3);
  assert.equal(world.fx.length, fx, 'still cooling at time 0');
  world.time = 61;
  tick(world, p);
  tick(world, p);
  assert.equal(world.fx.length, fx + 1, 'retriggers after cooldown');
  assert.equal(world.randCalls, 0);
});

test('choice prompt snapshot, choose/reset guards and invalid picks', () => {
  const { world, p } = mkWorld(1, 'Gate');
  feat.init(world);
  tick(world, p); // camp-rest starts
  tick(world, p, 3); // say, feed, flag -> finish + cool stamp
  tick(world, p); // trail-choice starts (camp-rest still cooling at time 0)
  tick(world, p); // say
  tick(world, p); // choice pending
  const snap = feat.snapshot(world, p);
  assert.equal(snap['1'][0], 'trail-choice');
  assert.equal(snap['1'][2], 1);
  assert.ok(snap['1'][3].includes('Left=trail-left'));
  const pcBefore = snap['1'][1];
  feat.input(world, { id: 1 }, { f: 'world-scripts', op: 'choose', pick: 0 }); // not real player
  assert.equal(feat.snapshot(world, p)['1'][2], 1, 'wrong player ignored');
  feat.input(world, p, { f: 'world-scripts', op: 'choose', pick: 9 }); // invalid
  assert.equal(feat.snapshot(world, p)['1'][2], 1);
  feat.input(world, p, { f: 'world-scripts', op: 'choose', pick: 1 });
  assert.equal(feat.snapshot(world, p)['1'][2], 0, 'valid pick clears the prompt');
  const after = feat.snapshot(world, p)['1'];
  assert.equal(after[2], 0);
  assert.equal(after[1], pcBefore + 1);
  feat.playerTick(world, p, 0.1); // flag marked
  feat.playerTick(world, p, 0.1); // feed + finish
  assert.deepEqual(feat.snapshot(world, p).b, [1, 3]);
  feat.input(world, p, { f: 'world-scripts', op: 'bogus' }); // ignored, no throw
  feat.input(world, null, null);
});

test('reset clears run but keeps flags; snapshot caps at 6 humans sorted id', () => {
  const extras = [];
  for (let id = 2; id <= 7; id++) extras.push({ id, x: 100, y: 100, town: 'Sq', region: 0, balls: [] });
  const { world, p } = mkWorld(0, 'Sq', extras);
  feat.init(world);
  for (const pl of world.players.values()) tick(world, pl);
  const snap = feat.snapshot(world, p);
  const keys = Object.keys(snap).filter(k => k !== 'b');
  assert.deepEqual(keys, ['1', '2', '3', '4', '5', '6']);
  assert.ok(keys.every(k => snap[k][0] === 'square-hello' && snap[k].length === 4));
  for (const pl of world.players.values()) tick(world, pl, 3); // say/feed/flag, finish + stamp done
  feat.input(world, p, { f: 'world-scripts', op: 'reset' });
  assert.deepEqual(feat.snapshot(world, p), { b: [1, 1] });
  // reset on an active run
  feat.init(world);
  tick(world, p);
  assert.ok(feat.snapshot(world, p)['1']);
  feat.input(world, p, { f: 'world-scripts', op: 'reset' });
  assert.equal(feat.snapshot(world, p), undefined);
});

test('client panel idle hint, prompt buttons payloads, reset and menu hide', () => {
  const hud = {
    children: [],
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
    },
  };
  const make = tag => {
    const n = {
      tag,
      children: [],
      style: { cssText: '', display: '' },
      textContent: '',
      type: '',
      handlers: {},
      appendChild(c) {
        c.parentNode = this;
        this.children.push(c);
      },
      addEventListener(t, fn) {
        this.handlers[t] = fn;
      },
    };
    Object.defineProperty(n, 'innerHTML', {
      set() {
        n.children.length = 0;
      },
    });
    return n;
  };
  globalThis.document = { getElementById: id => (id === 'hud' ? hud : null), createElement: make };
  const sent = [];
  const state = { id: 1, me: { id: 1 }, menu: false, replay: false, f: {}, send: m => sent.push(m) };
  const root = client.panel(state);
  assert.equal(root.id, 'feat-world-scripts');
  assert.equal(root.parentNode, hud);
  assert.equal(root.children[2].textContent, 'Walk into a town square to trigger a scene.');
  assert.equal(root.children[3].children.length, 0);
  state.f['world-scripts'] = { 1: ['trail-choice', 1, 1, 'Which trail mark do you take? Left=trail-left Right=trail-right'] };
  client.panel(state);
  const btns = root.children[3].children;
  assert.deepEqual(
    btns.map(b => b.textContent),
    ['Left', 'Right'],
  );
  btns[1].handlers.click();
  root.children[4].handlers.click();
  assert.deepEqual(sent, [
    { f: 'world-scripts', op: 'choose', pick: 1 },
    { f: 'world-scripts', op: 'reset' },
  ]);
  state.f['world-scripts'] = { 1: ['square-hello', 0, 0, ''] };
  client.panel(state);
  assert.equal(root.children[3].children.length, 0);
  state.menu = true;
  client.panel(state);
  assert.equal(root.style.display, 'none');
});
