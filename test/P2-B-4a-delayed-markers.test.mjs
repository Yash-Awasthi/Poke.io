import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import feature, { onSnapshot, drawWorld, drawHud, panel } from '../public/js/features/delayed-attacks.js';

function makeCtx() {
  const calls = { arcs: [], strokes: 0, fills: 0, texts: [], strokeColors: [], fillColors: [] };
  return {
    canvas: { width: 800, height: 600 },
    lineCap: 'butt',
    lineWidth: 1,
    globalAlpha: 1,
    strokeStyle: '',
    fillStyle: '',
    font: '',
    textBaseline: 'alphabetic',
    calls,
    save() {
      calls.saved = (calls.saved || 0) + 1;
    },
    restore() {
      calls.restored = (calls.restored || 0) + 1;
    },
    beginPath() {},
    arc(x, y, r, a0, a1) {
      calls.arcs.push({ x, y, r, a0, a1 });
    },
    stroke() {
      calls.strokes++;
      calls.strokeColors.push(this.strokeStyle);
    },
    fill() {
      calls.fills++;
      calls.fillColors.push(this.fillStyle);
    },
    fillText(t, x, y) {
      calls.texts.push({ t, x, y, style: this.fillStyle });
    },
  };
}

function makeDoc() {
  const stats = { created: 0, writes: 0 };
  const hud = {
    children: [],
    appendChild(el) {
      el.parentNode = this;
      this.children.push(el);
    },
    removeChild(el) {
      this.children = this.children.filter(c => c !== el);
      el.parentNode = null;
    },
  };
  const doc = {
    getElementById(id) {
      return id === 'hud' ? hud : null;
    },
    createElement(tag) {
      stats.created++;
      return {
        tag,
        id: '',
        attrs: {},
        parentNode: null,
        _tc: '',
        get textContent() {
          return this._tc;
        },
        set textContent(v) {
          this._tc = v;
          stats.writes++;
        },
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
      };
    },
  };
  return { doc, hud, stats };
}

function stateWith(extra = {}) {
  return { id: 7, me: { id: 7, x: 120, y: 90 }, ...extra };
}

const frag = (on, p, m) => ({ 'delayed-attacks': { on, p, m } });

test('feature shape has no keys hook and never calls send', () => {
  assert.equal(feature.id, 'delayed-attacks');
  assert.equal(feature.on, true);
  assert.equal('keys' in feature, false);
  assert.equal(typeof feature.onSnapshot, 'function');
  assert.equal(typeof feature.drawWorld, 'function');
  assert.equal(typeof feature.drawHud, 'function');
  assert.equal(typeof feature.panel, 'function');
  let sent = 0;
  const state = stateWith({
    send() {
      sent++;
    },
  });
  onSnapshot(state, frag(1, { 7: ['Earthquake', 'ground', 10, 40, 0] }, [[10, 20, 0, 10, 40]]));
  drawWorld(makeCtx(), null, state);
  drawHud(makeCtx(), state);
  panel(state);
  assert.equal(sent, 0);
});

test('parses markers, caps at eight and ignores malformed rows', () => {
  const state = stateWith();
  const rows = [['bad'], [1, 2, 9, 5, 10], [3, 4, 0, 12, 10], [5, 6, 0, 5, 101], [7, NaN, 0, 5, 10]];
  for (let i = 0; i < 10; i++) rows.push([100 + i, 200 + i, i % 4, 5, 0]);
  onSnapshot(state, frag(1, null, rows));
  const ctx = makeCtx();
  drawWorld(ctx, null, state);
  const outer = ctx.calls.arcs.filter(a => a.r === 26);
  assert.equal(outer.length, 8);
  assert.deepEqual(
    outer.map(a => a.x),
    [100, 101, 102, 103, 104, 105, 106, 107],
  );
});

test('draws ring and progress arc only for valid markers', () => {
  const state = stateWith();
  onSnapshot(
    state,
    frag(1, null, [
      [40, 50, 0, 10, 50],
      [80, 90, 1, 0, 0],
    ]),
  );
  const ctx = makeCtx();
  drawWorld(ctx, null, state);
  const outer = ctx.calls.arcs.filter(a => a.r === 26);
  assert.equal(outer.length, 3);
  const sweep = outer.find(a => a.x === 40 && a.a0 === -Math.PI / 2);
  assert.ok(Math.abs(sweep.a1 - sweep.a0 - Math.PI) < 1e-9);
  assert.equal(outer.filter(a => a.x === 80 && a.a0 === -Math.PI / 2).length, 0);
  assert.equal(ctx.calls.fills, 2);
  assert.ok(ctx.calls.saved >= 1 && ctx.calls.restored >= 1);
});

test('type-token color mapping yields a non-empty color per type', () => {
  const state = stateWith();
  onSnapshot(
    state,
    frag(1, null, [
      [1, 1, 0, 5, 10],
      [2, 2, 1, 5, 10],
      [3, 3, 2, 5, 10],
      [4, 4, 3, 5, 10],
    ]),
  );
  const ctx = makeCtx();
  drawWorld(ctx, null, state);
  const colors = ctx.calls.strokeColors.filter((_, i) => i % 2 === 0);
  assert.equal(colors.length, 4);
  for (const c of colors) assert.equal(typeof c, 'string');
  for (const c of colors) assert.ok(c.length > 0);
  assert.ok(new Set(colors).size >= 2);
});

test('HUD line only for the local player row and truncates move name', () => {
  const state = stateWith();
  const longName = 'ExtremelyLongDelayedMoveNameOver24';
  onSnapshot(state, frag(1, { 7: [longName, 'ground', 8, 73, 2], 9: ['Other', 'water', 3, 20, 0] }, []));
  const ctx = makeCtx();
  drawHud(ctx, state);
  assert.equal(ctx.calls.texts.length, 1);
  const text = ctx.calls.texts[0].t;
  assert.ok(text.includes(longName.slice(0, 24)));
  assert.ok(!text.includes(longName));
  assert.ok(text.includes('0.8s'));
  assert.ok(text.includes('73%'));

  const other = stateWith();
  onSnapshot(other, frag(1, { 9: ['Other', 'water', 3, 20, 0] }, []));
  const ctx2 = makeCtx();
  drawHud(ctx2, other);
  assert.equal(ctx2.calls.texts.length, 0);
});

test('malformed fragment, off state and absent rows draw nothing', () => {
  const state = stateWith();
  onSnapshot(state, frag(1, null, [[1, 1, 0, 5, 10]]));
  onSnapshot(state, { 'delayed-attacks': { on: 2 } });
  let ctx = makeCtx();
  drawWorld(ctx, null, state);
  assert.equal(ctx.calls.arcs.length, 0);
  drawHud(ctx, state);
  assert.equal(ctx.calls.texts.length, 0);

  onSnapshot(state, frag(1, null, [[1, 1, 0, 5, 10]]));
  onSnapshot(state, frag(0, null, [[1, 1, 0, 5, 10]]));
  ctx = makeCtx();
  drawWorld(ctx, null, state);
  assert.equal(ctx.calls.arcs.length, 0);

  onSnapshot(state, frag(1, null, [[1, 1, 0, 5, 10]]));
  onSnapshot(state, {});
  ctx = makeCtx();
  drawWorld(ctx, null, state);
  assert.equal(ctx.calls.arcs.length, 0);
});

test('null and minimal contexts do not throw', () => {
  const state = stateWith();
  onSnapshot(state, frag(1, { 7: ['Tackle', 'ground', 4, 25, 0] }, [[1, 2, 0, 4, 25]]));
  assert.doesNotThrow(() => drawWorld(null, null, state));
  assert.doesNotThrow(() => drawHud(null, state));
  assert.doesNotThrow(() => drawWorld({ save() {} }, null, state));
  assert.doesNotThrow(() => drawHud({ save() {} }, state));
  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => drawWorld(makeCtx(), null, null));
  assert.doesNotThrow(() => drawHud(makeCtx(), null));
});

test('panel root is a direct hud child with overlay opt-out and memoised text', () => {
  const { doc, hud, stats } = makeDoc();
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    const state = stateWith();
    assert.equal(panel(state), null);
    onSnapshot(state, frag(1, null, [[10, 20, 0, 11, 40]]));
    const root = panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-delayed-attacks');
    assert.equal(root.attrs['data-feat-overlay'], '1');
    assert.equal(root.parentNode, hud);
    assert.equal(hud.children.length, 1);
    assert.ok(root.textContent.includes('Ground'));
    assert.ok(root.textContent.includes('1.1s'));
    assert.ok(root.textContent.includes('40%'));
    assert.equal(stats.created, 1);
    assert.equal(stats.writes, 1);
    panel(state);
    assert.equal(stats.created, 1);
    assert.equal(stats.writes, 1);
    assert.equal(panel(state), root);
    onSnapshot(state, frag(1, null, [[10, 20, 1, 5, 60]]));
    panel(state);
    assert.equal(stats.created, 1);
    assert.equal(stats.writes, 2);
    assert.ok(root.textContent.includes('Water'));
    onSnapshot(state, {});
    assert.equal(panel(state), null);
    assert.equal(hud.children.length, 0);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
});

test('panel returns null without document or hud', () => {
  const { doc } = makeDoc();
  doc.getElementById = () => null;
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    const state = stateWith();
    onSnapshot(state, frag(1, null, [[1, 1, 0, 5, 10]]));
    assert.equal(panel(state), null);
  } finally {
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
  const state2 = stateWith();
  onSnapshot(state2, frag(1, null, [[1, 1, 0, 5, 10]]));
  assert.equal(panel(state2), null);
});

test('frozen state and fragment are not mutated, draw is deterministic, no clocks or RNG', () => {
  const state = Object.freeze({ id: 7, me: Object.freeze({ id: 7, x: 0, y: 0 }), f: undefined });
  const snapshot = Object.freeze({ 'delayed-attacks': Object.freeze({ on: 1, p: Object.freeze({}), m: Object.freeze([Object.freeze([5, 6, 2, 7, 30])]) }) });
  onSnapshot(state, snapshot);
  const a = makeCtx();
  const b = makeCtx();
  drawWorld(a, null, state);
  drawWorld(b, null, state);
  assert.deepEqual(a.calls.arcs, b.calls.arcs);
  assert.deepEqual(a.calls.strokeColors, b.calls.strokeColors);
  const src = readFileSync(new URL('../public/js/features/delayed-attacks.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random|Date\.now|new Date|setTimeout|setInterval/.test(src), false);
  assert.equal(/\.send\s*\(/.test(src), false);
});
