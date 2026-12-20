import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import shared, { ID as SHARED_ID, SIGHT, init, playerTick, tick, snapshot, conesOf, TXT_MAX } from '../shared/features/ace-sightcones.js';
import client, { ID as CLIENT_ID, onSnapshot, drawWorld, drawHud, panel, SIGHT_RANGE, SIGHT_HALF } from '../public/js/features/ace-sightcones.js';
import { COLORS } from '../public/js/tokens.js';

const SHARED_SRC = fileURLToPath(new URL('../shared/features/ace-sightcones.js', import.meta.url));

function makeWorld() {
  return { time: 0, fx: [], players: new Map() };
}

function addHuman(w, id, x, y, patch = {}) {
  const h = { id, name: 'H' + id, bot: false, wild: false, npc: null, dead: false, x, y, ...patch };
  w.players.set(id, h);
  return h;
}

function addBot(w, id, patch = {}) {
  const b = { id, name: 'Ace' + id, bot: true, npc: null, wild: false, dead: false, tier: 'ace', x: 100, y: 100, face: 0, aim: 0, ...patch };
  w.players.set(id, b);
  return b;
}

function tickAt(w, t) {
  w.time = t;
  for (const p of [...w.players.values()]) playerTick(w, p, 0.1);
  tick(w, 0.1);
}

function fakeCtx() {
  return {
    fills: [],
    strokes: [],
    rects: 0,
    arcs: 0,
    fillStyle: '',
    strokeStyle: '',
    globalAlpha: 1,
    lineWidth: 1,
    font: '',
    textAlign: '',
    textBaseline: '',
    canvas: { width: 800, height: 600 },
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    closePath() {},
    arc() {
      this.arcs++;
    },
    fill() {
      this.fills.push(this.fillStyle);
    },
    stroke() {
      this.strokes.push(this.strokeStyle);
    },
    fillRect() {
      this.rects++;
    },
    strokeRect() {},
    fillText() {},
  };
}

test('only ace-tier elite bots project cones', () => {
  const w = makeWorld();
  addHuman(w, 1, 150, 100);
  addBot(w, 2, { tier: 'hard' });
  addBot(w, 3, { tier: 'ace', wild: true });
  addBot(w, 4, { tier: 'ace', bot: false, npc: null });
  w.players.set(6, { id: 6, bot: false, wild: false, npc: null, dead: false, x: 150, y: 100, tier: 'ace' });
  tickAt(w, 0.9);
  assert.equal(snapshot(w), undefined);
  assert.equal(conesOf(w), null);
  assert.equal(w.fx.length, 0);
  assert.equal(shared.id, SHARED_ID);
  assert.equal(shared.on, true);
});

test('range, half-angle, behind and wrap-around geometry', () => {
  let w = makeWorld();
  addBot(w, 2, { face: 0 });
  addHuman(w, 1, 400, 100);
  tickAt(w, 0.1);
  assert.equal(snapshot(w).c[0][4], 1);

  w = makeWorld();
  addBot(w, 2, { face: 0 });
  addHuman(w, 1, 400.01, 100);
  tickAt(w, 0.1);
  assert.equal(snapshot(w).c[0][4], 0);

  w = makeWorld();
  addBot(w, 2, { face: 0 });
  const inside = SIGHT.half - 1e-9;
  addHuman(w, 1, 100 + 100 * Math.cos(inside), 100 + 100 * Math.sin(inside));
  tickAt(w, 0.1);
  assert.equal(snapshot(w).c[0][4], 1);

  w = makeWorld();
  addBot(w, 2, { face: 0 });
  const edge = SIGHT.half + 0.01;
  addHuman(w, 1, 100 + 100 * Math.cos(edge), 100 + 100 * Math.sin(edge));
  tickAt(w, 0.1);
  assert.equal(snapshot(w).c[0][4], 0);

  w = makeWorld();
  addBot(w, 2, { face: 0 });
  addHuman(w, 1, 50, 100);
  tickAt(w, 0.1);
  assert.equal(snapshot(w).c[0][4], 0);

  w = makeWorld();
  addBot(w, 2, { face: -Math.PI + 0.1, aim: 0 });
  const ang = Math.PI - 0.1;
  addHuman(w, 1, 100 + 100 * Math.cos(ang), 100 + 100 * Math.sin(ang));
  tickAt(w, 0.1);
  assert.equal(snapshot(w).c[0][4], 1);

  w = makeWorld();
  addBot(w, 2, { face: undefined, aim: 0 });
  addHuman(w, 1, 150, 100);
  tickAt(w, 0.1);
  assert.equal(snapshot(w).c[0][4], 1);

  w = makeWorld();
  addBot(w, 2, { face: Math.PI });
  tickAt(w, 0.1);
  const row = snapshot(w).c[0];
  assert.equal(row[3], 314);
  assert.ok(Math.abs(row[3]) <= 314);
});

test('nearest human wins and ties break by numeric id asc', () => {
  let w = makeWorld();
  addBot(w, 9, { face: 0 });
  addHuman(w, 5, 150, 100);
  addHuman(w, 2, 150, 100);
  tickAt(w, 0.1);
  assert.equal(snapshot(w).c[0][4], 2);

  w = makeWorld();
  addBot(w, 9, { face: 0 });
  addHuman(w, 5, 150, 100);
  addHuman(w, 2, 170, 100);
  tickAt(w, 0.1);
  assert.equal(snapshot(w).c[0][4], 5);
});

test('notice delay, reset on leave, single txt, alert expiry and cooldown', () => {
  const w = makeWorld();
  addBot(w, 2, { name: 'Elite Mara', face: 0 });
  const h = addHuman(w, 1, 150, 100);
  tickAt(w, 0);
  tickAt(w, 0.45);
  assert.equal(w.fx.length, 0);
  assert.equal(snapshot(w).p['1'], undefined);
  tickAt(w, 0.9);
  assert.equal(w.fx.length, 1);
  assert.deepEqual(w.fx[0], { k: 'txt', id: 1, s: 'Elite Mara spotted you!' });
  assert.ok(w.fx[0].s.length <= TXT_MAX);
  assert.deepEqual(snapshot(w).p['1'], [1, 1]);
  tickAt(w, 1.1);
  tickAt(w, 1.5);
  assert.equal(w.fx.length, 1);
  tickAt(w, 1.9);
  assert.deepEqual(snapshot(w).p['1'], [1, 0]);

  h.x = 50;
  tickAt(w, 2);
  assert.equal(snapshot(w).c[0][4], 0);
  h.x = 150;
  tickAt(w, 2.1);
  tickAt(w, 3.5);
  assert.equal(w.fx.length, 1);
  tickAt(w, 6.8);
  assert.equal(w.fx.length, 1);
  tickAt(w, 7);
  assert.equal(w.fx.length, 2);
  assert.deepEqual(snapshot(w).p['1'], [2, 1]);

  const w2 = makeWorld();
  addBot(w2, 2, { face: 0 });
  const h2 = addHuman(w2, 1, 150, 100);
  tickAt(w2, 0);
  h2.x = 50;
  tickAt(w2, 0.5);
  h2.x = 150;
  tickAt(w2, 0.6);
  tickAt(w2, 0.9);
  assert.equal(w2.fx.length, 0);
  tickAt(w2, 1.5);
  assert.equal(w2.fx.length, 1);
});

test('dead or removed bots are pruned', () => {
  const w = makeWorld();
  const b = addBot(w, 2, { face: 0 });
  addHuman(w, 1, 150, 100);
  tickAt(w, 0.1);
  assert.ok(snapshot(w));
  b.dead = true;
  tick(w, 0.1);
  assert.equal(snapshot(w), undefined);

  const w2 = makeWorld();
  addBot(w2, 2, { face: 0 });
  addHuman(w2, 1, 150, 100);
  tickAt(w2, 0.1);
  w2.players.delete(2);
  tick(w2, 0.1);
  assert.equal(snapshot(w2), undefined);
});

test('snapshot caps, sorts, size and undefined-empty', () => {
  const w = makeWorld();
  for (const id of [12, 3, 9, 1, 7, 20, 4, 15, 6, 30]) addBot(w, id, { face: 0 });
  addHuman(w, 99, 150, 100);
  tickAt(w, 0.1);
  const s = snapshot(w);
  assert.equal(s.c.length, 8);
  assert.deepEqual(
    s.c.map(r => r[0]),
    [1, 3, 4, 6, 7, 9, 12, 15],
  );
  assert.ok(JSON.stringify(s).length <= 2048);

  const w2 = makeWorld();
  for (let i = 0; i < 7; i++) {
    addBot(w2, 100 + i, { x: 100, y: 100 + i * 500, face: 0 });
    addHuman(w2, 7 - i, 150, 100 + i * 500);
  }
  tickAt(w2, 0);
  tickAt(w2, 0.9);
  const s2 = snapshot(w2);
  assert.deepEqual(Object.keys(s2.p), ['1', '2', '3', '4', '5', '6']);
  assert.deepEqual(s2.p['1'], [1, 1]);
  assert.ok(JSON.stringify(s2).length <= 2048);
  assert.equal(snapshot(makeWorld()), undefined);
});

test('conesOf frozen, two worlds isolated and init resets', () => {
  const a = makeWorld();
  addBot(a, 2, { face: 0 });
  addHuman(a, 1, 150, 100);
  tickAt(a, 0.1);
  const list = conesOf(a);
  assert.ok(Array.isArray(list));
  assert.ok(Object.isFrozen(list));
  assert.ok(Object.isFrozen(list[0]));
  assert.throws(() => list.push({}));
  assert.equal(list[0].id, 2);

  const b = makeWorld();
  addBot(b, 2, { face: 0 });
  addHuman(b, 1, 150, 100);
  assert.equal(conesOf(b), null);
  assert.equal(snapshot(b), undefined);

  init(a);
  assert.equal(conesOf(a), null);
  assert.equal(snapshot(a), undefined);
  assert.equal(conesOf(null), null);
});

test('shared feature uses no RNG, clock or DOM', () => {
  const src = readFileSync(SHARED_SRC, 'utf8');
  assert.ok(!/Math\.random|world\.rand|new Date|Date\.|document\.|window\./.test(src));
});

test('client defaults, constants and null-safe hooks', () => {
  assert.equal(client.id, CLIENT_ID);
  assert.equal(client.on, true);
  assert.equal(SIGHT_RANGE, SIGHT.range);
  assert.equal(SIGHT_HALF, SIGHT.half);
  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => drawWorld(null, null, null));
  assert.doesNotThrow(() => drawHud(null, null));
  assert.doesNotThrow(() => panel(null));
});

test('client parses, caps and tints only the local player alert', () => {
  const state = {
    id: 1,
    me: { id: 1 },
    snap: { t: 1 },
    W: 800,
    H: 600,
    send() {
      throw new Error('send forbidden');
    },
  };
  const rows = [];
  for (let i = 0; i < 10; i++) rows.push([10 + i, 100 + i, 100, 0, 0]);
  rows[0] = [5, 100, 100, 0, 1];
  rows[1] = [6, 200, 100, 0, 2];
  const raw = {
    c: [rows[0], rows[1], ...rows.slice(0, 8), 'bad', [null, 1, 2, 3, 4], [7, 'x', 2, 3, 0]],
    p: { 1: [2, 1], 2: [1, 0], bad: [1], 3: [-1, 0] },
  };
  onSnapshot(state, { 'ace-sightcones': raw });
  const ctx = fakeCtx();
  drawWorld(ctx, { z: 1 }, state);
  assert.equal(ctx.arcs, 8);
  assert.equal(ctx.fills[0], COLORS.red);
  assert.equal(ctx.fills[1], COLORS.info);
  assert.ok(ctx.fills.slice(2).every(f => f === COLORS.info));
  drawHud(ctx, state);
  assert.equal(ctx.rects, 1);

  const other = { ...state, id: 9, me: { id: 9 } };
  onSnapshot(other, { 'ace-sightcones': { c: [[5, 100, 100, 0, 1]], p: { 2: [1, 1] } } });
  const ctx2 = fakeCtx();
  drawHud(ctx2, other);
  assert.equal(ctx2.rects, 0);
  const ctx3 = fakeCtx();
  drawWorld(ctx3, { z: 1 }, other);
  assert.equal(ctx3.fills[0], COLORS.info);
});

test('client ignores malformed fragments and memoises rows', () => {
  const state = { id: 1, me: { id: 1 } };
  onSnapshot(state, { 'ace-sightcones': 'bad' });
  const ctx = fakeCtx();
  drawWorld(ctx, { z: 1 }, state);
  assert.equal(ctx.arcs, 0);
  onSnapshot(state, { 'ace-sightcones': { c: [[1, 2, 3]], p: [] } });
  drawWorld(ctx, { z: 1 }, state);
  assert.equal(ctx.arcs, 0);
  const s = { 'ace-sightcones': { c: [[1, 10, 20, 0, 0]], p: { 1: [1, 1] } } };
  onSnapshot(state, s);
  onSnapshot(state, s);
  drawWorld(ctx, { z: 1 }, state);
  assert.equal(ctx.arcs, 1);
});

test('panel mounts a direct #hud overlay child and never sends', () => {
  const host = {
    children: [],
    appendChild(c) {
      this.children.push(c);
    },
  };
  function makeEl(tag) {
    return {
      tag,
      id: '',
      style: { cssText: '' },
      attrs: {},
      children: [],
      textContent: '',
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      appendChild(c) {
        this.children.push(c);
      },
    };
  }
  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById(id) {
      return id === 'hud' ? host : null;
    },
    body: { appendChild() {} },
    createElement: makeEl,
  };
  try {
    const state = {
      id: 1,
      me: { id: 1 },
      W: 800,
      H: 600,
      send() {
        throw new Error('send forbidden');
      },
    };
    panel(state);
    assert.equal(host.children.length, 1);
    const el = host.children[0];
    assert.equal(el.id, 'feat-ace-sightcones');
    assert.equal(el.attrs['data-feat-overlay'], '1');
    assert.ok(el.children.every(c => c.tag !== 'button'));
    onSnapshot(state, { 'ace-sightcones': { c: [[5, 100, 100, 0, 1]], p: { 1: [1, 1] } } });
    panel(state);
    const info = el.children[2];
    assert.ok(info.textContent.includes('Cone #5'));
    assert.ok(info.textContent.includes('alert'));
    onSnapshot(state, {});
    panel(state);
    assert.ok(info.textContent.includes('No ace sight cones.'));
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
