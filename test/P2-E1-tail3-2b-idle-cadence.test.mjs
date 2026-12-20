import test from 'node:test';
import assert from 'node:assert/strict';
import shared, { IDLE, CUE_IDS, cadenceFor, phaseFor, statusTintMode } from '../shared/features/idle-cadence.js';
import client, { drawWorld, panel } from '../public/js/features/idle-cadence.js';

function makeCtx() {
  const ops = [];
  const ctx = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    save() {
      ops.push(['save']);
    },
    restore() {
      ops.push(['restore']);
    },
    beginPath() {
      ops.push(['beginPath']);
    },
    moveTo(x, y) {
      ops.push(['moveTo', x, y]);
    },
    lineTo(x, y) {
      ops.push(['lineTo', x, y]);
    },
    arc(x, y, r, a, b) {
      ops.push(['arc', x, y, r, a, b]);
    },
    stroke() {
      ops.push(['stroke', ctx.strokeStyle, ctx.lineWidth]);
    },
    fill() {
      ops.push(['fill', ctx.fillStyle]);
    },
  };
  return { ctx, ops };
}

function makeState(rows, extra = {}) {
  return {
    inGame: true,
    menu: false,
    replay: false,
    now: 250,
    me: { x: 0, y: 0 },
    snap: { p: rows },
    settings: { motion: true },
    ...extra,
  };
}

const strokes = ops => ops.filter(o => o[0] === 'stroke');
const arcs = ops => ops.filter(o => o[0] === 'arc');

test('shared default is inert registry entry with frozen constants', () => {
  assert.deepEqual(shared, { id: 'idle-cadence', on: true });
  assert.equal(Object.keys(shared).length, 2);
  assert.equal(Object.isFrozen(IDLE), true);
  assert.equal(Object.isFrozen(IDLE.slowStatuses), true);
  assert.deepEqual([...CUE_IDS], [0, 1, 2]);
  assert.equal(IDLE.frozen, 0);
  assert.equal(IDLE.slow, 0.5);
  assert.equal(IDLE.normal, 1);
  assert.equal(IDLE.lowHpPct, 25);
});

test('cadenceFor maps statuses, hp boundaries and reduced motion', () => {
  assert.equal(cadenceFor('freeze', 1), 0);
  assert.equal(cadenceFor('sleep', 1), 0.5);
  assert.equal(cadenceFor('paralysis', 1), 0.5);
  for (const s of ['burn', 'poison', 'confusion', '', null, undefined, 7, {}]) {
    assert.equal(cadenceFor(s, 1), 1, `status ${String(s)}`);
  }
  assert.equal(cadenceFor('', 0.25), 0.5);
  assert.equal(cadenceFor('', 0), 0.5);
  assert.equal(cadenceFor('', 0.26), 1);
  assert.equal(cadenceFor('', 1), 1);
  for (const bad of [-1, NaN, Infinity, -Infinity, undefined, '0.1']) {
    assert.equal(cadenceFor('', bad), 1, `ratio ${String(bad)}`);
  }
  assert.equal(cadenceFor('freeze', 1, true), 0);
  assert.equal(cadenceFor('sleep', 1, true), 0);
  assert.equal(cadenceFor('', 0.1, true), 0);
  assert.equal(cadenceFor('', 1, true), 0);
  assert.equal(cadenceFor('', 1, false), 1);
  assert.doesNotThrow(() => cadenceFor(Symbol('x'), Symbol('y')));
});

test('phaseFor is deterministic, bounded and static at zero cadence', () => {
  assert.equal(phaseFor(0, 1234, 3), 0);
  assert.equal(phaseFor(NaN, 1234, 3), 0);
  assert.equal(phaseFor(-1, 1234, 3), 0);
  assert.equal(phaseFor(1, NaN, 3), 0);
  assert.equal(phaseFor(1, 250, 2), phaseFor(1, 250, 2));
  assert.notEqual(phaseFor(1, 250, 2), phaseFor(1, 900, 2));
  assert.notEqual(phaseFor(1, 250, 0), phaseFor(1, 250, 1));
  for (let i = 0; i < 40; i++) {
    const v = phaseFor(i % 3 === 0 ? 1 : 0.5, i * 137, i);
    assert.ok(Number.isFinite(v) && v >= -1 && v <= 1);
  }
});

test('statusTintMode is string-only and pure', () => {
  assert.equal(statusTintMode('freeze'), 'static');
  for (const s of ['burn', 'poison', 'paralysis', 'sleep']) assert.equal(statusTintMode(s), 'pulse');
  for (const s of ['', 'confusion', 'trap', null, 42, undefined]) assert.equal(statusTintMode(s), 'none');
});

test('client module shape and no-op guards', () => {
  assert.equal(client.id, 'idle-cadence');
  assert.equal(client.on, true);
  assert.equal(typeof drawWorld, 'function');
  assert.equal(typeof panel, 'function');
  const { ctx, ops } = makeCtx();
  const rows = [{ id: 1, x: 50, y: 50, r: 20, s: 'freeze', hp: 100, mh: 100 }];
  drawWorld(null, null, makeState(rows));
  drawWorld({}, null, makeState(rows));
  drawWorld({ arc() {} }, null, makeState(rows));
  drawWorld(ctx, null, null);
  drawWorld(ctx, null, makeState(rows, { menu: true }));
  drawWorld(ctx, null, makeState(rows, { replay: true }));
  drawWorld(ctx, null, makeState(rows, { inGame: false }));
  drawWorld(ctx, null, makeState(rows, { snap: {} }));
  assert.equal(ops.length, 0);
  drawWorld(ctx, null, makeState([{ id: 1, x: 50, y: 50, r: 20, s: '', hp: 100, mh: 100 }]));
  assert.equal(strokes(ops).length, 0);
});

test('frozen entity draws static tick independent of now', () => {
  const rows = [{ id: 1, x: 50, y: 60, r: 20, s: 'freeze', hp: 100, mh: 100 }];
  const a = makeCtx();
  const b = makeCtx();
  drawWorld(a.ctx, null, makeState(rows, { now: 100 }));
  drawWorld(b.ctx, null, makeState(rows, { now: 900 }));
  assert.ok(strokes(a.ops).length >= 1);
  assert.equal(arcs(a.ops).length, 0);
  assert.deepEqual(a.ops, b.ops);
  assert.ok(a.ops.some(o => o[0] === 'save'));
  assert.ok(a.ops.some(o => o[0] === 'restore'));
});

test('slow, paralysed and low-HP entities bob with time', () => {
  for (const row of [
    { id: 2, x: 40, y: 40, r: 20, s: 'sleep', hp: 100, mh: 100 },
    { id: 2, x: 40, y: 40, r: 20, s: 'paralysis', hp: 100, mh: 100 },
    { id: 2, x: 40, y: 40, r: 20, s: '', hp: 25, mh: 100 },
  ]) {
    const a = makeCtx();
    const b = makeCtx();
    drawWorld(a.ctx, null, makeState([row], { now: 120 }));
    drawWorld(b.ctx, null, makeState([row], { now: 780 }));
    assert.ok(strokes(a.ops).length >= 1);
    assert.notDeepEqual(
      a.ops.filter(o => o[0] === 'moveTo' || o[0] === 'lineTo'),
      b.ops.filter(o => o[0] === 'moveTo' || o[0] === 'lineTo'),
    );
  }
});

test('pulse ring only for pulse statuses and token-only paint', () => {
  const rows = [
    { id: 1, x: 10, y: 10, r: 16, s: 'burn', hp: 100, mh: 100 },
    { id: 2, x: 30, y: 10, r: 16, s: 'sleep', hp: 100, mh: 100 },
    { id: 3, x: 50, y: 10, r: 16, s: 'freeze', hp: 100, mh: 100 },
    { id: 4, x: 70, y: 10, r: 16, s: '', hp: 20, mh: 100 },
  ];
  const { ctx, ops } = makeCtx();
  drawWorld(ctx, null, makeState(rows));
  assert.equal(arcs(ops).length, 2);
  const paints = ops.filter(o => o[0] === 'stroke' || o[0] === 'fill');
  assert.ok(paints.length >= 3);
  for (const o of paints) {
    assert.equal(typeof o[1], 'string');
    assert.ok(o[1].startsWith('rgba('), o[1]);
    assert.equal(o[1].includes('#'), false, o[1]);
  }
});

test('malformed rows never throw and state stays unmutated', () => {
  const rows = [
    null,
    5,
    { id: 1, x: NaN, y: 0, r: 10, s: 'freeze', hp: 10, mh: 10 },
    { id: 2, x: 10, y: 10, r: 10, s: 42, hp: 'bad', mh: -3 },
    { id: 3, x: 20, y: 20, r: 10, s: 'freeze', d: 1, hp: 10, mh: 10 },
  ];
  const st = makeState(rows);
  const before = JSON.stringify(st);
  const { ctx } = makeCtx();
  assert.doesNotThrow(() => drawWorld(ctx, null, st));
  assert.equal(JSON.stringify(st), before);
});

test('drawing is capped at 48 nearest entities', () => {
  const rows = [];
  for (let i = 0; i < 60; i++) rows.push({ id: i, x: i * 10, y: 1000, r: 8, s: 'sleep', hp: 100, mh: 100 });
  const { ctx, ops } = makeCtx();
  drawWorld(ctx, null, makeState(rows));
  const moves = ops.filter(o => o[0] === 'moveTo');
  assert.ok(moves.length > 0);
  assert.ok(moves.every(o => o[1] < 500));
  assert.ok(moves.some(o => o[1] <= 100));
});

test('panel legend, counts, hidden states and memoisation', () => {
  const hud = {
    children: [],
    appendChild(el) {
      el.parentNode = this;
      this.children.push(el);
    },
  };
  const makeEl = () => {
    const el = {
      id: '',
      style: { cssText: '' },
      parentNode: null,
      hidden: false,
      attrs: {},
      sets: 0,
      writes: 0,
      _text: '',
      setAttribute(k, v) {
        this.attrs[k] = v;
        this.sets++;
      },
    };
    Object.defineProperty(el, 'textContent', {
      get() {
        return this._text;
      },
      set(v) {
        this._text = v;
        this.writes++;
      },
    });
    return el;
  };
  const doc = {
    body: null,
    getElementById(id) {
      if (id === 'hud') return hud;
      if (id === 'feat-idle-cadence') return hud.children.find(c => c.id === 'feat-idle-cadence') || null;
      return null;
    },
    createElement() {
      return makeEl();
    },
  };
  const prevDoc = globalThis.document;
  globalThis.document = doc;
  try {
    const el = makeEl();
    const rows = [
      { id: 1, x: 10, y: 10, r: 10, s: 'freeze', hp: 100, mh: 100 },
      { id: 2, x: 30, y: 10, r: 10, s: 'sleep', hp: 100, mh: 100 },
      { id: 3, x: 50, y: 10, r: 10, s: '', hp: 25, mh: 100 },
      { id: 4, x: 70, y: 10, r: 10, s: '', hp: 100, mh: 100 },
    ];
    panel(makeState(rows, { menu: true }));
    assert.equal(hud.children.length, 1);
    const root = hud.children[0];
    assert.equal(root.id, 'feat-idle-cadence');
    assert.equal(root.parentNode, hud);
    assert.equal(root.hidden, true);
    assert.equal(root.textContent, '');
    panel(makeState(rows));
    assert.equal(root.hidden, false);
    assert.match(root.textContent, /Motion cues: frozen = still, sleep\/paralysis\/low HP = slow, normal = full rhythm\./);
    assert.match(root.textContent, /Reduced motion uses a static pose\./);
    assert.match(root.textContent, /1 frozen, 2 slow/);
    const writes = root.writes;
    const sets = root.sets;
    panel(makeState(rows));
    assert.equal(root.writes, writes);
    assert.equal(root.sets, sets);
    panel(makeState(rows, { settings: { motion: false } }));
    assert.match(root.textContent, /4 frozen, 0 slow/);
    panel(makeState([]));
    assert.equal(root.hidden, true);
    assert.equal(root.textContent, '');
    assert.ok(!String(root.style.cssText).includes('fixed'));
    void el;
  } finally {
    globalThis.document = prevDoc;
  }
});
