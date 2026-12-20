import test from 'node:test';
import assert from 'node:assert/strict';
import shared, { SCENES, SCENE_TIMEOUT_S, hash32, sceneFor } from '../shared/features/scene-scripts.js';
import client from '../public/js/features/scene-scripts.js';

function mkWorld(seed = 42, time = 1000, day = 3, region = 0, town = 'Oakvale') {
  const world = {
    seed,
    time,
    day,
    fx: [],
    players: new Map(),
    regionOf: () => region,
    nearTown: () => ({ n: town }),
    rand() {
      throw new Error('rand used');
    },
    gain() {
      throw new Error('gain used');
    },
    gainBond() {
      throw new Error('gainBond used');
    },
    spawnOrb() {
      throw new Error('spawnOrb used');
    },
  };
  return world;
}
function mkPlayer(id, x = 100, y = 100, extra = {}) {
  return { id, x, y, name: 'P' + id, ...extra };
}
function rowOf(world, p, id) {
  const out = {};
  const r = shared.snapshot(world, out);
  return r === undefined ? null : (r[id] ?? null);
}

test('SCENES bounds and lock/say/unlock structure', () => {
  assert.ok(Array.isArray(SCENES) && SCENES.length <= 4 && SCENES.length >= 1);
  assert.ok(Object.isFrozen(SCENES));
  for (const s of SCENES) {
    assert.ok(typeof s.id === 'string' && s.id.length > 0);
    assert.ok(s.towns === 'any' || Array.isArray(s.towns));
    assert.ok(s.region === undefined || Number.isInteger(s.region));
    assert.ok(Array.isArray(s.steps) && s.steps.length >= 4 && s.steps.length <= 10);
    assert.equal(s.steps[0].op, 'lock');
    assert.equal(s.steps[s.steps.length - 1].op, 'unlock');
    assert.ok(s.steps.some(st => st.op === 'say'));
    assert.ok(Object.isFrozen(s.steps));
    for (const st of s.steps) {
      assert.ok(['lock', 'face', 'walk', 'wait', 'say', 'camera', 'unlock'].includes(st.op));
    }
    for (const st of s.steps) {
      if (st.op === 'wait') assert.ok(st.s >= 0.2 && st.s <= 2);
      if (st.op === 'walk' || st.op === 'camera') assert.ok(st.s <= 2);
      if (st.op === 'say') assert.ok(typeof st.s === 'string' && st.s.length <= 120);
    }
  }
  assert.equal(SCENE_TIMEOUT_S, 20);
});

test('hash32 and sceneFor are deterministic and filter by region/town', () => {
  assert.equal(hash32(1, 'a', 2), hash32(1, 'a', 2));
  assert.notEqual(hash32(1, 'a'), hash32(2, 'a'));
  const a = sceneFor(7, 0, 'Oakvale', 5);
  const b = sceneFor(7, 0, 'Oakvale', 5);
  assert.ok(a && a === b);
  const anyOk = sceneFor(99, 9, 'Nowhere', 1);
  assert.ok(anyOk && anyOk.region === undefined);
  const r0 = sceneFor(99, 0, 'Nowhere', 1);
  assert.ok(r0);
  assert.ok(SCENES.every(s => s.region === undefined || s.region === 0));
  const seen = new Set();
  for (let d = 0; d < 30; d++) seen.add(sceneFor(1234, 0, 'Oakvale', d).id);
  assert.ok(seen.size >= 2);
});

test('input guards, once-per-day and unknown ops', () => {
  const world = mkWorld();
  const me = mkPlayer(1);
  const other = mkPlayer(2);
  world.players.set(1, me);
  world.players.set(2, other);
  assert.doesNotThrow(() => shared.input(world, { id: 1 }, { op: 'start' }));
  assert.equal(rowOf(world, me, 1), null, 'foreign object rejected');
  shared.input(world, mkPlayer(1, 0, 0, { bot: true }), { op: 'start' });
  assert.equal(rowOf(world, me, 1), null);
  const dead = mkPlayer(3, 0, 0, { dead: true });
  world.players.set(3, dead);
  shared.input(world, dead, { op: 'start' });
  assert.equal(rowOf(world, dead, 3), null);
  const duel = mkPlayer(4, 0, 0, { duel: true });
  world.players.set(4, duel);
  shared.input(world, duel, { op: 'start' });
  assert.equal(rowOf(world, duel, 4), null);
  shared.input(world, me, { op: 'bogus' });
  assert.equal(rowOf(world, me, 1), null);
  shared.input(world, me, { op: 'start' });
  assert.ok(rowOf(world, me, 1), 'run started');
  const before = rowOf(world, me, 1);
  shared.input(world, me, { op: 'start' });
  assert.deepEqual(rowOf(world, me, 1), before, 'second start rejected');
  shared.input(world, me, { op: 'stop' });
  assert.equal(rowOf(world, me, 1), null);
});

test('tick step machine: one op per tick, waits, say fx, walk/pan snapshot, finish stamp', () => {
  const world = mkWorld();
  const me = mkPlayer(1, 100, 100);
  world.players.set(1, me);
  const fxBefore = world.fx.length;
  shared.input(world, me, { op: 'start', id: 'square-greeting' });
  shared.tick(world, 0.1);
  let row = rowOf(world, me, 1);
  assert.equal(row[1], 1);
  assert.equal(row[2], 1, 'locked after lock step');
  shared.tick(world, 0.1);
  row = rowOf(world, me, 1);
  assert.equal(row[1], 2);
  shared.tick(world, 0.1);
  row = rowOf(world, me, 1);
  assert.equal(row[1], 3, 'wait step queued');
  const pcDuringWait = row[1];
  shared.tick(world, 0.1);
  assert.equal(rowOf(world, me, 1)[1], pcDuringWait, 'waiting does not advance');
  let guard = 0;
  while (rowOf(world, me, 1) && guard++ < 60) {
    world.time += 0.25;
    shared.tick(world, 0.25);
  }
  assert.equal(rowOf(world, me, 1), null, 'finished');
  const txt = world.fx.filter(e => e.k === 'txt');
  const cue = world.fx.filter(e => e.k === 'feature-cue');
  assert.equal(txt.length, 2);
  assert.equal(cue.length, 2);
  assert.deepEqual(cue[0], { k: 'feature-cue', cue: 'self', ty: 'scene', id: 1 });
  assert.equal(world.fx.length, fxBefore + 4);
  assert.equal(me.x, 100);
  assert.equal(me.y, 100, 'player untouched');
  shared.input(world, me, { op: 'start', id: 'square-greeting' });
  assert.equal(rowOf(world, me, 1), null, 'once per day');
  world.day = 4;
  shared.input(world, me, { op: 'start', id: 'square-greeting' });
  assert.ok(rowOf(world, me, 1), 'next day allowed');
});

test('walk/camera update snapshot only; timeout and death clean up without stamping', () => {
  const world = mkWorld();
  const me = mkPlayer(1, 100, 100);
  world.players.set(1, me);
  const keysBefore = Object.keys(world).sort().join(',');
  shared.input(world, me, { op: 'start', id: 'square-greeting' });
  shared.tick(world, 0.05); // lock
  shared.tick(world, 0.05); // face
  shared.tick(world, 0.05); // wait starts
  shared.tick(world, 0.5); // wait ends (pc 3 say next)
  shared.tick(world, 0.05); // say
  shared.tick(world, 0.05); // walk
  let row = rowOf(world, me, 1);
  assert.equal(row[3], 0);
  assert.ok(row[6] !== 100 || row[7] !== 100, 'ghost moved');
  assert.equal(me.x, 100);
  assert.equal(me.y, 100);
  shared.tick(world, 2); // wait after walk
  shared.tick(world, 0.05); // camera
  row = rowOf(world, me, 1);
  assert.equal(row[3], 22);
  assert.equal(row[4], 0);
  assert.equal(row[5], 9);
  world.time += 25;
  shared.tick(world, 0.05);
  assert.equal(rowOf(world, me, 1), null, 'timeout removed');
  shared.input(world, me, { op: 'start', id: 'square-greeting' });
  assert.ok(rowOf(world, me, 1), 'timeout did not stamp day');
  world.players.get(1).dead = true;
  shared.tick(world, 0.05);
  assert.equal(rowOf(world, me, 1), null, 'dead removed');
  world.players.get(1).dead = false;
  world.players.get(1).duel = true;
  shared.input(world, me, { op: 'start', id: 'square-greeting' });
  assert.equal(rowOf(world, me, 1), null);
  assert.equal(Object.keys(world).sort().join(','), keysBefore, 'no new world keys');
});

test('per-viewer isolation, snapshot cap and ordering', () => {
  const world = mkWorld();
  const ps = [mkPlayer(5), mkPlayer(2), mkPlayer(9)];
  for (const p of ps) world.players.set(p.id, p);
  shared.input(world, ps[0], { op: 'start', id: 'square-greeting' });
  shared.tick(world, 0.05);
  const out = {};
  const frag = shared.snapshot(world, out);
  assert.ok(frag);
  assert.deepEqual(Object.keys(frag), ['5']);
  const row = frag['5'];
  assert.equal(row.length, 9);
  assert.equal(row[0], 'square-greeting');
  for (let i = 1; i < row.length; i++) assert.ok(Number.isInteger(row[i]));
  assert.equal(ps[1].x, 100);
  assert.equal(ps[1].y, 100);
  shared.playerTick(world, ps[1], 0.05);
  assert.equal(ps[1].x, 100);
  shared.input(world, ps[1], { op: 'start', id: 'fountain-pause' });
  shared.input(world, ps[2], { op: 'start', id: 'lamp-check' });
  const out2 = {};
  shared.snapshot(world, out2);
  assert.deepEqual(Object.keys(out2), ['2', '5'], 'sorted asc, capped at 2 humans');
  assert.equal(shared.snapshot(world, null), undefined);
  shared.input(world, ps[0], { op: 'stop' });
  shared.input(world, ps[1], { op: 'stop' });
  shared.input(world, ps[2], { op: 'stop' });
  assert.equal(shared.snapshot(world, {}), undefined);
});

test('client draw bars/ghost and panel send via stub ctx/DOM', () => {
  const rects = [];
  const ctx = {
    canvas: { width: 800, height: 600 },
    save() {},
    restore() {},
    beginPath() {},
    ellipse() {},
    arc() {},
    stroke() {},
    fill() {},
    fillRect(x, y, w, h) {
      rects.push([x, y, w, h]);
    },
  };
  const drawRow = ['square-greeting', 5, 1, 22, 0, 9, 140, 160, 1];
  const state = { id: 5, inGame: true, menu: false, replay: false, sent: [], f: { 'scene-scripts': { p: { 5: drawRow } } } };
  client.drawUnderWorld(ctx, {}, state);
  client.drawHud(ctx, state);
  assert.equal(rects.length, 2);
  assert.equal(rects[0][0], 0);
  assert.equal(rects[0][2], 800);
  assert.ok(rects[0][3] > 0 && rects[0][3] <= 36);
  assert.equal(rects[1][1], 600 - rects[1][3]);
  client.drawHud(ctx, { ...state, menu: true });
  assert.equal(rects.length, 2, 'menu skipped');
  const hud = {
    children: [],
    appendChild(c) {
      c.parentNode = hud;
      hud.children.push(c);
    },
  };
  function el(tag) {
    return {
      tagName: tag.toUpperCase(),
      style: {},
      children: [],
      id: '',
      textContent: '',
      disabled: false,
      appendChild(c) {
        c.parentNode = this;
        this.children.push(c);
      },
      addEventListener(ev, fn) {
        this._on = this._on || {};
        this._on[ev] = fn;
      },
    };
  }
  globalThis.document = { createElement: el, getElementById: id => (id === 'hud' ? hud : null) };
  try {
    state.send = msg => state.sent.push(msg);
    client.panel(state);
    assert.equal(hud.children.length, 1);
    const root = hud.children[0];
    assert.equal(root.id, 'feat-scene-scripts');
    const play = root.children[0],
      stop = root.children[1];
    assert.equal(play.disabled, false);
    assert.equal(stop.style.display, '');
    play._on.click();
    assert.deepEqual(state.sent[0], { f: 'scene-scripts', op: 'start' });
    stop._on.click();
    assert.deepEqual(state.sent[1], { f: 'scene-scripts', op: 'stop' });
    client.panel({ ...state, id: 6, f: {}, inGame: false });
    assert.equal(play.disabled, true);
    assert.equal(stop.style.display, 'none');
    client.panel(state);
    assert.equal(hud.children.length, 1, 'memoised root');
  } finally {
    delete globalThis.document;
  }
});
