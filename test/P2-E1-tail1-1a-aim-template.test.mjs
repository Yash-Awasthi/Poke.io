import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import aim, { TEMPLATE, SHAPES, KIND_SHAPE, footprint, init, playerTick, input, snapshot } from '../shared/features/aim-template.js';
import { onSnapshot, drawUnderWorld, panel } from '../public/js/features/aim-template.js';
import { COLORS } from '../public/js/tokens.js';

function ctxStub() {
  const calls = [];
  const styles = [];
  const rec =
    name =>
    (...a) =>
      calls.push([name, ...a]);
  const ctx = {
    calls,
    styles,
    save: rec('save'),
    restore: rec('restore'),
    translate: rec('translate'),
    rotate: rec('rotate'),
    beginPath: rec('beginPath'),
    rect: rec('rect'),
    moveTo: rec('moveTo'),
    arc: rec('arc'),
    closePath: rec('closePath'),
    stroke: rec('stroke'),
  };
  Object.defineProperty(ctx, 'strokeStyle', {
    set(v) {
      styles.push(v);
    },
    get() {
      return styles[styles.length - 1];
    },
    enumerable: true,
  });
  return ctx;
}

function mkWorld(extra = {}) {
  return {
    time: 0,
    d: { moves: { tackle: { k: 'melee', r: 120 }, bolt: { k: 'beam', r: 400 } } },
    players: new Map(),
    rand() {
      throw new Error('rand must not be called');
    },
    ...extra,
  };
}

function mkPlayer(id, over = {}) {
  return { id, x: 10, y: 20, aim: 0, moves: ['tackle', 'bolt'], use: 0, ...over };
}

test('footprint geometry covers all five shapes and is frozen', () => {
  assert.deepEqual(SHAPES, ['lane', 'wedge', 'disc', 'ring', 'arc']);
  assert.equal(KIND_SHAPE.proj, SHAPES.indexOf('lane'));
  const rows = [
    ['proj', 'lane'],
    ['cone', 'wedge'],
    ['zone', 'disc'],
    ['self', 'ring'],
    ['melee', 'arc'],
  ];
  for (const [kind, shape] of rows) {
    const fp = footprint(kind, 100, 'lane', [0, 0], [100, 0]);
    assert.equal(fp.shape, shape);
    assert.equal(fp.kind, kind);
    assert.ok(Object.isFrozen(fp) && Object.isFrozen(fp.pts));
    assert.ok(fp.pts.length > 0 && fp.pts.length <= 8);
    for (const pt of fp.pts) assert.ok(pt.length === 2 && pt.every(Number.isFinite));
  }
  assert.equal(footprint('proj', 100, 'x', [0, 0], [100, 0]).pts.length, 4);
  assert.equal(footprint('zone', 100, 'x', [0, 0], [100, 0]).pts.length, 8);
});

test('footprint fallback, clamping and angle', () => {
  const unk = footprint('mystery', 100, 'nope', [0, 0], [100, 0]);
  assert.equal(unk.kind, 'strike');
  assert.equal(unk.shape, 'lane');
  assert.equal(TEMPLATE.maxRange, 480);
  assert.equal(footprint('proj', 9999, 'lane', [0, 0], [1, 0]).len, 480);
  assert.equal(footprint('proj', -5, 'lane', [0, 0], [1, 0]).len, 0);
  assert.equal(footprint('proj', NaN, 'lane', [0, 0], [1, 0]).len, TEMPLATE.ranges.strike);
  const bad = footprint('proj', 100, 'lane', [NaN, Infinity], [NaN, 0]);
  assert.equal(bad.x, 0);
  assert.equal(bad.y, 0);
  assert.equal(bad.a, 0);
  const up = footprint('proj', 100, 'lane', [0, 0], [0, 100]);
  assert.ok(Math.abs(up.a - Math.PI / 2) < 1e-9);
  const a = JSON.stringify(footprint('cone', 300, 'cone', [5, 5], [200, 80]));
  const b = JSON.stringify(footprint('cone', 300, 'cone', [5, 5], [200, 80]));
  assert.equal(a, b);
});

test('playerTick tracks held slot for humans only and expires', () => {
  const w = mkWorld();
  const p = mkPlayer(1);
  w.players.set(1, p);
  const keys = Object.keys(w).sort();
  init(w);
  const bot = mkPlayer(2, { bot: true });
  playerTick(w, bot, 0.016);
  assert.equal(snapshot(w), undefined);
  playerTick(w, p, 0.016);
  let snap = snapshot(w);
  assert.ok(snap && snap.p['1']);
  const row = snap.p['1'];
  assert.equal(row.length, 5);
  assert.ok(row.every(Number.isInteger));
  assert.equal(row[0], 0);
  assert.equal(row[1], SHAPES.indexOf('arc'));
  assert.equal(row[2], 120);
  assert.equal(row[4], 0);
  assert.deepEqual(Object.keys(w).sort(), keys);
  p.use = -1;
  playerTick(w, p, 0.016);
  assert.equal(snapshot(w), undefined);
  p.use = 0;
  w.time = 0;
  playerTick(w, p, 0.016);
  w.time = TEMPLATE.maxHold + 0.1;
  playerTick(w, p, 0.016);
  assert.equal(snapshot(w), undefined);
  p.dead = true;
  playerTick(w, p, 0.016);
  assert.equal(snapshot(w), undefined);
});

test('snapshot sorts ids, caps rows and input preview/hide works', () => {
  const w = mkWorld();
  for (let id = 6; id >= 1; id--) {
    const p = mkPlayer(id);
    w.players.set(id, p);
    playerTick(w, p, 0.016);
  }
  const snap = snapshot(w);
  assert.deepEqual(Object.keys(snap.p), ['1', '2', '3', '4']);
  assert.ok(JSON.stringify(snap).length < 800);

  const w2 = mkWorld();
  const p = mkPlayer(7, { use: -1, aim: 0 });
  w2.players.set(7, p);
  init(w2);
  input(w2, p, { op: 'preview', slot: 1, aim: Math.PI / 2 });
  const prev = snapshot(w2);
  assert.ok(prev && prev.p['7']);
  assert.equal(prev.p['7'][0], 1);
  assert.equal(prev.p['7'][4], 90);
  input(w2, p, { op: 'preview', slot: 9 });
  input(w2, p, { op: 'junk' });
  input(w2, mkPlayer(8), { op: 'hide' });
  assert.ok(snapshot(w2).p['7']);
  w2.time = TEMPLATE.previewS + 0.1;
  assert.equal(snapshot(w2), undefined);
  input(w2, p, { op: 'preview', slot: 0 });
  input(w2, p, { op: 'hide' });
  assert.equal(snapshot(w2), undefined);
  assert.equal(aim.id, 'aim-template');
  assert.equal(aim.on, true);
});

test('client draw skips menu, replay and empty rows; draws with palette colour', () => {
  const id = 'aim-template';
  const state = { id: 5, f: { [id]: { p: { 5: [1, 0, 200, 13, 90] } } }, me: { x: 10, y: 20, a: 0, d: 0 }, menu: false, replay: false };
  const c = ctxStub();
  drawUnderWorld(c, null, state);
  assert.ok(c.calls.some(r => r[0] === 'translate' && r[1] === 10 && r[2] === 20));
  assert.ok(c.calls.some(r => r[0] === 'rotate'));
  assert.ok(c.calls.filter(r => r[0] === 'stroke').length >= 1);
  assert.ok(c.styles.filter(s => s !== undefined).every(s => Object.values(COLORS).some(v => String(v) === String(s))));
  assert.equal(c.styles[0], COLORS.info);
  assert.ok(!/#[0-9a-f]{3,8}/i.test(readFileSync(new URL('../public/js/features/aim-template.js', import.meta.url), 'utf8')));
  assert.ok(!/#[0-9a-f]{3,8}/i.test(readFileSync(new URL('../shared/features/aim-template.js', import.meta.url), 'utf8')));
  for (const muted of [null, { ...state, menu: true }, { ...state, replay: true }, { ...state, f: {} }, { ...state, me: null }]) {
    const empty = ctxStub();
    drawUnderWorld(empty, null, muted);
    assert.equal(empty.calls.length, 0);
  }
  onSnapshot(state, state.f);
});

test('client panel builds once, sends preview/hide and tolerates missing document', () => {
  const hadDoc = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prevDoc = globalThis.document;
  try {
    globalThis.document = undefined;
    assert.equal(panel(null), null);
    const mk = tag => {
      const e = {
        tag,
        style: {},
        children: [],
        attrs: {},
        addEventListener(t, fn) {
          e.click = fn;
        },
        setAttribute(k, v) {
          e.attrs[k] = v;
        },
        appendChild(c) {
          e.children.push(c);
          return c;
        },
      };
      return e;
    };
    const hud = mk('div');
    const doc = { createElement: mk, getElementById: id => (id === 'hud' ? hud : null) };
    globalThis.document = doc;
    const sent = [];
    const state = { send: m => sent.push(m), menu: false };
    const r1 = panel(state);
    const r2 = panel(state);
    assert.equal(r1, r2);
    assert.equal(r1.id, 'feat-aim-template');
    assert.equal(hud.children.length, 1);
    assert.ok(!('position' in r1.style) || r1.style.position !== 'fixed');
    const btns = r1.children.filter(c => c.tag === 'button');
    assert.equal(btns.length, 5);
    btns[2].click();
    assert.deepEqual(sent[0], { f: 'aim-template', op: 'preview', slot: 2 });
    btns[4].click();
    assert.deepEqual(sent[1], { f: 'aim-template', op: 'hide' });
    panel({ menu: true });
    assert.equal(hud.children.length, 1);
  } finally {
    if (hadDoc) globalThis.document = prevDoc;
    else delete globalThis.document;
  }
});
