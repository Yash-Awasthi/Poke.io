import test from 'node:test';
import assert from 'node:assert/strict';
import { CHECKPOINT_VERSION, captureState, applyState, stateHash } from '../shared/world/state.js';
import feat, { CHECKPOINT, checkpointOf } from '../shared/features/world-checkpoint.js';
import client from '../public/js/features/world-checkpoint.js';

function mkPlayer(id, extra = {}) {
  return {
    id,
    name: 'P' + id,
    sp: 25,
    form: 1,
    lvl: 5,
    hp: 30,
    mh: 30,
    exp: 100,
    x: 10.5,
    y: 20.25,
    aim: 1,
    face: 0,
    item: null,
    balls: 3,
    dead: false,
    bot: false,
    wild: false,
    npc: null,
    stun: 0,
    kx: 0,
    ky: 0,
    vx: 0,
    vy: 0,
    ...extra,
  };
}

function mkWorld(seed = 12345) {
  let st = seed >>> 0;
  let draws = 0;
  const w = { seed, time: 12.5, round: 2, mode: 1, tick: 40, over: 0, fx: [], players: new Map(), orbs: new Map() };
  w.rand = () => {
    draws++;
    st = (Math.imul(st, 1664525) + 1013904223) >>> 0;
    return st / 4294967296;
  };
  w.rand.state = () => st;
  w.rand.restore = v => {
    st = v >>> 0;
  };
  w.rngState = () => ({ main: st, streams: {} });
  w.restoreRngState = s => {
    if (!s || !Number.isInteger(s.main)) return false;
    st = s.main >>> 0;
    return true;
  };
  w.draws = () => draws;
  w.addP = (id, extra) => {
    const p = mkPlayer(id, extra);
    w.players.set(id, p);
    return p;
  };
  w.addO = (id, extra) => {
    const o = { id, kind: 1, ty: 1, x: 5, y: 6, ttl: 9, ...extra };
    w.orbs.set(id, o);
    return o;
  };
  return w;
}

test('captureState: shape, version, sort and caps', () => {
  const w = mkWorld(7);
  for (let i = 10; i >= 1; i--) w.addP(i, { name: 'n'.repeat(40) });
  for (let i = 70; i >= 1; i--) w.addO(i);
  const cp = captureState(w);
  assert.equal(CHECKPOINT_VERSION, 1);
  assert.equal(cp.v, CHECKPOINT_VERSION);
  assert.equal(cp.players.length, 8);
  assert.equal(cp.orbs.length, 64);
  assert.deepEqual(
    cp.players.map(r => r[0]),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.deepEqual(
    cp.orbs.map(r => r[0]),
    Array.from({ length: 64 }, (_, i) => i + 1),
  );
  assert.equal(cp.players[0].length, 15);
  assert.equal(cp.players[0][1].length, 24);
  assert.deepEqual(cp.players[0], [1, 'n'.repeat(24), 25, 1, 5, 30, 30, 100, 10.5, 20.25, 1, 0, null, 3, 0]);
  assert.deepEqual(cp.orbs[0], [1, 1, 5, 6, 9]);
  assert.equal(w.draws(), 0);
  assert.deepEqual(captureState(w), cp);
  assert.equal(stateHash(captureState(w)), stateHash(cp));
  assert.notEqual(stateHash(cp), stateHash(captureState(mkWorld(8))));
});

test('applyState: restores fields and RNG stream deterministically', () => {
  const w = mkWorld(99);
  const a = w.addP(1);
  const b = w.addP(2, { bot: true });
  w.addO(5);
  w.addO(6, { x: 9, y: 11, ttl: 3 });
  const cp = captureState(w);
  const first = Array.from({ length: 6 }, () => w.rand());
  a.x = 99;
  a.hp = 1;
  a.lvl = 9;
  a.balls = 0;
  a.dead = true;
  a.vx = 50;
  a.stun = 4;
  b.x = 77;
  w.time = 500;
  w.round = 9;
  w.orbs.get(5).x = 100;
  w.orbs.get(5).ttl = 1;
  const beforeDraws = w.draws();
  assert.equal(applyState(w, cp), true);
  assert.equal(w.draws(), beforeDraws);
  assert.equal(w.time, 12.5);
  assert.equal(w.round, 2);
  assert.equal(a.x, 10.5);
  assert.equal(a.hp, 30);
  assert.equal(a.lvl, 5);
  assert.equal(a.balls, 3);
  assert.equal(a.dead, false);
  assert.equal(a.vx, 0);
  assert.equal(a.stun, 0);
  assert.equal(b.x, 10.5);
  assert.equal(w.orbs.get(5).x, 5);
  assert.equal(w.orbs.get(5).ttl, 9);
  assert.equal(w.orbs.get(6).x, 9);
  assert.deepEqual(captureState(w), cp);
  assert.deepEqual(
    Array.from({ length: 6 }, () => w.rand()),
    first,
  );
});

test('applyState: validation guards skip malformed entries without throwing', () => {
  const w = mkWorld(3);
  w.addP(1);
  w.addP(2);
  w.addO(4);
  assert.equal(applyState(null, {}), false);
  assert.equal(applyState(w, null), false);
  assert.equal(applyState(w, { v: 2, seed: 1 }), false);
  assert.equal(applyState(w, { v: 1, seed: 1.5 }), false);
  assert.equal(applyState({ seed: 1 }, { v: 1, seed: 1 }), false);
  const cp = captureState(w);
  const bad = {
    ...cp,
    players: [[1, 'x', 25, 1, 5, 'NaN', 30, 100, 10, 20, 0, 0, null, 1, 0], [999, 'ghost', 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, null, 0, 0], null, [NaN]],
    orbs: [
      [4, 1, 'bad', 2],
      [88, 1, 1, 1],
    ],
    rng: { main: 'x' },
  };
  assert.equal(applyState(w, bad), true);
  assert.equal(w.players.size, 2);
  assert.equal(w.orbs.size, 1);
  assert.equal(w.players.get(1).x, 10);
  assert.equal(w.players.get(1).hp, 30);
  assert.equal(w.players.get(2).x, 10.5);
  assert.equal(w.orbs.get(4).x, 5);
  assert.equal(w.orbs.get(4).y, 2);
});

test('feature: save/load/clear txt, snapshot and rewind', () => {
  const w = mkWorld(55);
  feat.init(w);
  const h = w.addP(1);
  const o = w.addO(4);
  assert.equal(feat.snapshot(w, h), undefined);
  feat.input(w, h, { op: 'save', slot: 0 });
  assert.deepEqual(w.fx.at(-1), { k: 'txt', id: 1, s: 'Checkpoint 1 saved.' });
  assert.equal(w.fx.length, 1);
  const cp0 = captureState(w);
  const snap = feat.snapshot(w, h);
  assert.deepEqual(snap.p['1'], [1, 125, 0, 0]);
  assert.deepEqual(
    snap.s.map(r => r[0]),
    [0],
  );
  assert.equal(snap.s[0][1], 125);
  assert.equal(snap.s[0][2], 1);
  assert.equal(snap.s[0][3], stateHash(cp0));
  const first = Array.from({ length: 4 }, () => w.rand());
  h.x = 500;
  h.hp = 1;
  w.time = 999;
  w.round = 7;
  o.x = 77;
  feat.input(w, h, { op: 'load', slot: 0 });
  assert.deepEqual(w.fx.at(-1), { k: 'txt', id: 1, s: 'Checkpoint 1 loaded.' });
  assert.equal(w.time, 12.5);
  assert.equal(w.round, 2);
  assert.equal(h.x, 10.5);
  assert.equal(h.hp, 30);
  assert.equal(o.x, 5);
  assert.deepEqual(captureState(w).rng, cp0.rng);
  assert.deepEqual(
    Array.from({ length: 4 }, () => w.rand()),
    first,
  );
  feat.input(w, h, { op: 'clear', slot: 0 });
  assert.deepEqual(w.fx.at(-1), { k: 'txt', id: 1, s: 'Checkpoint 1 cleared.' });
  assert.equal(feat.snapshot(w, h), undefined);
  assert.equal(checkpointOf(w, 1, 0), null);
});

test('feature: rejections push at most one txt and change nothing', () => {
  const w = mkWorld(8);
  feat.init(w);
  const h = w.addP(1);
  const bot = w.addP(2, { bot: true });
  const dead = w.addP(3, { dead: true });
  const npc = w.addP(4, { npc: { kind: 'gym' } });
  for (const p of [bot, dead, npc]) {
    const n = w.fx.length;
    feat.input(w, p, { op: 'save', slot: 0 });
    assert.equal(w.fx.length, n + 1);
  }
  let n = w.fx.length;
  feat.input(w, h, { op: 'save', slot: 5 });
  assert.equal(w.fx.length, n + 1);
  feat.input(w, h, { op: 'save', slot: 1.5 });
  assert.equal(w.fx.length, n + 2);
  feat.input(w, h, { op: 'bogus', slot: 0 });
  feat.input(w, h, null);
  assert.equal(w.fx.length, n + 2);
  feat.input(w, h, { op: 'load', slot: 1 });
  assert.equal(w.fx.length, n + 3);
  feat.input(w, h, { op: 'clear', slot: 1 });
  assert.equal(w.fx.length, n + 4);
  w.over = 1;
  feat.input(w, h, { op: 'save', slot: 0 });
  assert.equal(w.fx.length, n + 5);
  assert.equal(checkpointOf(w, 1, 0), null);
  assert.equal(feat.snapshot(w, h), undefined);
  w.over = 0;
  const big = {};
  for (let i = 0; i < 600; i++) big['s' + i] = i;
  w.rngState = () => ({ main: 1, streams: big });
  feat.input(w, h, { op: 'save', slot: 0 });
  assert.equal(w.fx.at(-1).s, 'Checkpoint too large.');
  assert.equal(checkpointOf(w, 1, 0), null);
  assert.equal(feat.snapshot(w, h), undefined);
});

test('snapshot: caps, union rows, isolation, frozen copy and size', () => {
  const a = mkWorld(1);
  const b = mkWorld(2);
  const c = mkWorld(3);
  feat.init(a);
  feat.init(b);
  feat.init(c);
  for (let i = 1; i <= 7; i++) a.addP(i);
  a.addP(50, { bot: true });
  const hb = b.addP(1);
  c.addP(1);
  assert.equal(feat.snapshot(b, hb), undefined);
  assert.equal(feat.snapshot(a, a.players.get(1)), undefined);
  a.time = 30;
  feat.input(a, a.players.get(1), { op: 'save', slot: 2 });
  a.time = 31;
  feat.input(a, a.players.get(2), { op: 'save', slot: 0 });
  for (let i = 1; i <= 7; i++) feat.input(a, a.players.get(i), { op: 'save', slot: 1 });
  feat.input(b, hb, { op: 'save', slot: 1 });
  const sa = feat.snapshot(a, a.players.get(1));
  assert.deepEqual(Object.keys(sa.p), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(sa.p['1'], [6, 0, 310, 300]);
  assert.deepEqual(sa.p['2'], [3, 310, 310, 0]);
  assert.deepEqual(
    sa.s.map(r => r[0]),
    [0, 1, 2],
  );
  assert.equal(sa.s[0][1], 310);
  assert.equal(sa.s[1][1], 310);
  assert.equal(sa.s[2][1], 300);
  assert.equal(sa.s[2][2], 8);
  assert.ok(JSON.stringify(sa).length <= 2048);
  const sb = feat.snapshot(b, hb);
  assert.deepEqual(Object.keys(sb.p), ['1']);
  assert.deepEqual(sb.p['1'], [2, 0, 125, 0]);
  assert.deepEqual(
    sb.s.map(r => r[0]),
    [1],
  );
  assert.equal(feat.snapshot(c, c.players.get(1)), undefined);
  const cp = checkpointOf(a, 1, 2);
  assert.equal(cp.v, CHECKPOINT_VERSION);
  assert.equal(cp.time, 30);
  assert.ok(Object.isFrozen(cp));
  assert.throws(() => {
    cp.time = 1;
  });
  assert.equal(checkpointOf(a, 1, 0), null);
  assert.equal(checkpointOf(a, 99, 0), null);
  assert.equal(checkpointOf(a, 1, 9), null);
  assert.equal(CHECKPOINT.slots, 3);
  assert.ok(Object.isFrozen(CHECKPOINT));
});

test('capture/apply/snapshot draw zero RNG and use no Date', () => {
  const w = mkWorld(21);
  feat.init(w);
  const h = w.addP(1);
  w.addO(3);
  const origNow = Date.now;
  let dates = 0;
  Date.now = () => {
    dates++;
    return origNow();
  };
  try {
    const cp = captureState(w);
    applyState(w, cp);
    feat.input(w, h, { op: 'save', slot: 0 });
    feat.input(w, h, { op: 'load', slot: 0 });
    feat.snapshot(w, h);
    feat.input(w, h, { op: 'clear', slot: 0 });
    feat.snapshot(w, h);
    stateHash(cp);
    captureState(w);
    assert.equal(w.draws(), 0);
    assert.equal(dates, 0);
    assert.equal(typeof localStorage, 'undefined');
  } finally {
    Date.now = origNow;
  }
});

function fakeDom() {
  const make = tag => ({
    tagName: tag.toUpperCase(),
    style: {},
    children: [],
    parentNode: null,
    textContent: '',
    disabled: false,
    onclick: null,
    id: '',
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
      return c;
    },
  });
  const hud = make('div');
  hud.id = 'hud';
  const walk = (n, id) => {
    if (n.id === id) return n;
    for (const c of n.children) {
      const r = walk(c, id);
      if (r) return r;
    }
    return null;
  };
  const doc = { createElement: make, getElementById: id => walk(hud, id) };
  return { doc, hud };
}

test('client: panel rows, enable states, exact payloads, throttle and guards', () => {
  const { doc, hud } = fakeDom();
  globalThis.document = doc;
  try {
    assert.equal(client.id, 'world-checkpoint');
    assert.equal(client.on, true);
    assert.equal('keys' in client, false);
    const sent = [];
    const st = {
      id: 1,
      inGame: true,
      replay: false,
      menu: false,
      send: m => sent.push(m),
      f: {
        'world-checkpoint': {
          p: { 1: [5, 125, 0, 300] },
          s: [
            [0, 125, 1, 123],
            [2, 300, 2, 456],
          ],
        },
      },
    };
    const root = client.panel(st);
    assert.equal(root.id, 'feat-world-checkpoint');
    assert.equal(root.parentNode, hud);
    client.panel(st);
    assert.equal(hud.children.length, 1);
    const [, row1, row2, row3] = root.children;
    assert.equal(row1.children[0].textContent, 'Slot 1: 12.5s / 1 players / 123');
    assert.equal(row2.children[0].textContent, 'Slot 2: Empty');
    assert.equal(row3.children[0].textContent, 'Slot 3: 30.0s / 2 players / 456');
    const btns = row => row.children.slice(1);
    assert.deepEqual(
      btns(row1).map(b => [b.textContent, b.disabled]),
      [
        ['Save', false],
        ['Load', false],
        ['Clear', false],
      ],
    );
    assert.deepEqual(
      btns(row2).map(b => [b.textContent, b.disabled]),
      [
        ['Save', false],
        ['Load', true],
        ['Clear', true],
      ],
    );
    btns(row1)[0].onclick();
    assert.deepEqual(sent, [{ f: 'world-checkpoint', op: 'save', slot: 0 }]);
    btns(row1)[0].onclick();
    assert.equal(sent.length, 1);
    st.f['world-checkpoint'] = {
      p: { 1: [5, 126, 0, 300] },
      s: [
        [0, 126, 1, 123],
        [2, 300, 2, 456],
      ],
    };
    client.panel(st);
    btns(row1)[0].onclick();
    assert.equal(sent.length, 2);
    btns(row2)[1].onclick();
    btns(row2)[2].onclick();
    assert.equal(sent.length, 2);
    btns(row3)[1].onclick();
    assert.deepEqual(sent[2], { f: 'world-checkpoint', op: 'load', slot: 2 });
    btns(row3)[2].onclick();
    assert.deepEqual(sent[3], { f: 'world-checkpoint', op: 'clear', slot: 2 });
    client.panel(st);
    btns(row1)[2].onclick();
    assert.deepEqual(sent[4], { f: 'world-checkpoint', op: 'clear', slot: 0 });
    const n = sent.length;
    st.inGame = false;
    client.panel(st);
    btns(row1)[0].onclick();
    assert.equal(sent.length, n);
    st.inGame = true;
    st.replay = true;
    client.panel(st);
    btns(row1)[0].onclick();
    assert.equal(sent.length, n);
    st.replay = false;
    st.menu = true;
    client.panel(st);
    btns(row1)[0].onclick();
    assert.equal(sent.length, n);
    st.menu = false;
    client.panel({ id: 1, inGame: true, send: null, f: {} });
    assert.doesNotThrow(() => client.panel(null));
  } finally {
    delete globalThis.document;
  }
  assert.doesNotThrow(() => client.panel({ id: 1, inGame: true, f: {} }));
  assert.doesNotThrow(() => client.panel(null));
});
