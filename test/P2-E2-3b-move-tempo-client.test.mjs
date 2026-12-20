import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import mod, { onSnapshot, drawHud, panel } from '../public/js/features/move-tempo.js';
import { COLORS } from '../public/js/tokens.js';

class MockNode {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.id = '';
    this.className = '';
    this.textContent = '';
    this.replaceCount = 0;
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  removeChild(child) {
    const i = this.children.indexOf(child);
    if (i >= 0) {
      this.children.splice(i, 1);
      child.parentNode = null;
    }
    return child;
  }
  replaceChildren(...nodes) {
    this.replaceCount++;
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    for (const n of nodes) this.appendChild(n);
  }
  get firstChild() {
    return this.children[0] || null;
  }
}

class MockDoc {
  constructor() {
    this.created = 0;
    this.hud = new MockNode('div', this);
    this.hud.id = 'hud';
  }
  createElement(tag) {
    this.created++;
    return new MockNode(tag, this);
  }
  getElementById(id) {
    return id === 'hud' ? this.hud : null;
  }
}

function mkState(over = {}) {
  return { id: 7, me: { id: 7 }, W: 800, H: 600, snap: { t: 10 }, ...over };
}

function fragRow(row, id = 7) {
  return { 'move-tempo': { p: { [String(id)]: row } } };
}

function recCtx() {
  const calls = [];
  const ctx = {
    fillStyle: '',
    font: '',
    fillRect(x, y, w, h) {
      calls.push({ op: 'rect', x, y, w, h, fill: this.fillStyle });
    },
    fillText(text, x, y) {
      calls.push({ op: 'text', text, x, y, fill: this.fillStyle, font: this.font });
    },
  };
  return { ctx, calls };
}

function hudCalls(state) {
  const rec = recCtx();
  drawHud(rec.ctx, state);
  return rec.calls;
}

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

afterEach(() => {
  try {
    if (typeof globalThis.document !== 'undefined') panel({ replay: true });
  } catch {}
  delete globalThis.document;
  onSnapshot({ id: null, snap: { t: -1 } }, null);
});

test('parses and clamps row fields; falls back to total heat pips', () => {
  const state = mkState();
  onSnapshot(state, fragRow([9, 1, 150]));
  const rec = recCtx();
  drawHud(rec.ctx, state);
  const rects = rec.calls.filter(c => c.op === 'rect');
  assert.equal(rects.length, 6);
  assert.equal(rects[0].fill, COLORS.amber);
  const texts = rec.calls.filter(c => c.op === 'text');
  assert.deepEqual(
    texts.map(c => c.text),
    ['TOKEN', 'x99'],
  );
  assert.equal(texts[0].fill, COLORS.green);
  assert.equal(texts[0].font, 'bold 12px sans-serif');
});

test('normalizes a truthy token flag to one armed token', () => {
  const state = mkState();
  onSnapshot(state, fragRow([0, true, 0]));
  let rec = recCtx();
  drawHud(rec.ctx, state);
  assert.deepEqual(
    rec.calls.filter(c => c.op === 'text').map(c => c.text),
    ['TOKEN'],
  );
  assert.equal(rec.calls.filter(c => c.op === 'rect').length, 0);
  onSnapshot(state, fragRow([0, 42, 0]));
  rec = recCtx();
  drawHud(rec.ctx, state);
  assert.deepEqual(
    rec.calls.filter(c => c.op === 'text').map(c => c.text),
    ['TOKEN'],
  );
  onSnapshot(state, fragRow([0, false, 0]));
  assert.equal(hudCalls(state).length, 0);
});

test('renders optional per-slot pips when present', () => {
  const state = mkState();
  onSnapshot(state, fragRow([3, 0, 0, [2, 0, 1, 0]]));
  const rects = hudCalls(state).filter(c => c.op === 'rect');
  assert.equal(rects.length, 2);
  assert.notEqual(rects[0].x, rects[1].x);
  assert.equal(rects[0].fill, COLORS.info);
});

test('clears cached row for zero, missing or malformed fragments', () => {
  const state = mkState();
  onSnapshot(state, fragRow([2, 0, 0]));
  assert.ok(hudCalls(state).length > 0);
  onSnapshot(state, fragRow([0, false, -2]));
  assert.equal(hudCalls(state).length, 0);
  onSnapshot(state, fragRow([2, 0, 0]));
  onSnapshot(state, fragRow('bad'));
  assert.equal(hudCalls(state).length, 0);
  onSnapshot(state, fragRow([2, 0, 0]));
  onSnapshot(state, fragRow([2, 0]));
  assert.equal(hudCalls(state).length, 0);
  onSnapshot(state, fragRow([2, 0, 0]));
  onSnapshot(state, {});
  assert.equal(hudCalls(state).length, 0);
  onSnapshot(state, fragRow([NaN, 1, 1]));
  assert.equal(hudCalls(state).length, 0);
});

test('drawHud no-draws without context, player, id, or during replay/menu', () => {
  const state = mkState();
  onSnapshot(state, fragRow([2, 1, 1]));
  assert.ok(hudCalls(state).length > 0);
  for (const bad of [null, undefined, { ...state, me: null }, { ...state, id: null }, { ...state, replay: true }, { ...state, menu: true }]) {
    assert.equal(hudCalls(bad).length, 0);
  }
  const rec = recCtx();
  assert.doesNotThrow(() => drawHud(null, state));
  assert.equal(rec.calls.length, 0);
});

test('tolerates partial stub contexts', () => {
  const state = mkState();
  onSnapshot(state, fragRow([2, 1, 2]));
  assert.doesNotThrow(() => drawHud({}, state));
  assert.doesNotThrow(() => drawHud({ fillRect() {} }, state));
  assert.doesNotThrow(() => drawHud({ fillText() {} }, state));
});

test('panel creates a direct #hud child with memoized rows', () => {
  const state = mkState();
  const doc = new MockDoc();
  globalThis.document = doc;
  onSnapshot(state, fragRow([3, 1, 2]));
  const root = panel(state);
  assert.ok(root);
  assert.equal(root.id, 'feat-move-tempo');
  assert.equal(root.parentNode, doc.hud);
  assert.equal(doc.hud.children.length, 1);
  assert.equal(doc.hud.children[0], root);
  assert.deepEqual(
    root.children.map(c => c.textContent),
    ['Heat 3/6', 'Shield token: armed', 'Swaps 2'],
  );
  assert.equal(
    root.children.some(c => c.tagName === 'BUTTON'),
    false,
  );
  const firstChild = root.children[0];
  const createdBefore = doc.created;
  const replaceBefore = root.replaceCount;
  assert.equal(panel(state), root);
  assert.equal(doc.created, createdBefore);
  assert.equal(root.replaceCount, replaceBefore);
  assert.equal(root.children[0], firstChild);
  onSnapshot({ ...state, snap: { t: 11 } }, fragRow([4, 0, 0]));
  assert.equal(panel(state), root);
  assert.deepEqual(
    root.children.map(c => c.textContent),
    ['Heat 4/6', 'Shield token: none', 'Swaps 0'],
  );
  assert.equal(panel({ ...state, replay: true }), null);
  assert.equal(doc.hud.children.length, 0);
  onSnapshot({ ...state, snap: { t: 12 } }, fragRow([2, 0, 0]));
  const again = panel(state);
  assert.ok(again);
  assert.equal(doc.hud.children[0], again);
});

test('panel resets cache when snapshot time moves backwards', () => {
  const state = mkState({ snap: { t: 20 } });
  const doc = new MockDoc();
  globalThis.document = doc;
  onSnapshot(state, fragRow([3, 0, 0]));
  const root = panel(state);
  const first = root.children[0];
  onSnapshot({ ...state, snap: { t: 5 } }, fragRow([3, 0, 0]));
  assert.equal(panel(state), root);
  assert.notEqual(root.children[0], first);
});

test('panel returns null without document, state or hud and never throws', () => {
  const state = mkState();
  onSnapshot(state, fragRow([3, 0, 0]));
  delete globalThis.document;
  assert.equal(panel(state), null);
  assert.equal(panel(null), null);
  assert.doesNotThrow(() => panel(undefined));
  assert.doesNotThrow(() => panel({}));
  globalThis.document = {
    getElementById: () => null,
    createElement: () => {
      throw new Error('no');
    },
  };
  assert.equal(panel(state), null);
  globalThis.document = {
    getElementById: id => (id === 'hud' ? {} : null),
    createElement: () => {
      throw new Error('boom');
    },
  };
  assert.equal(panel(state), null);
});

test('null and empty inputs are safe', () => {
  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => onSnapshot({}, {}));
  assert.doesNotThrow(() => onSnapshot(undefined, undefined));
  assert.doesNotThrow(() => drawHud(null, null));
  assert.doesNotThrow(() => drawHud({}, {}));
  assert.doesNotThrow(() => panel(null));
  assert.equal(hudCalls(mkState()).length, 0);
});

test('does not mutate state or fragment and exposes no keys or send', () => {
  const doc = new MockDoc();
  globalThis.document = doc;
  let sent = 0;
  const state = deepFreeze({
    id: 7,
    me: { id: 7 },
    W: 800,
    H: 600,
    snap: { t: 30 },
    send() {
      sent++;
    },
  });
  const f = deepFreeze({ 'move-tempo': { p: { 7: [3, 1, 2, [1, 0, 1, 0]] } } });
  assert.doesNotThrow(() => onSnapshot(state, f));
  const rec = recCtx();
  assert.doesNotThrow(() => drawHud(rec.ctx, state));
  assert.doesNotThrow(() => panel(state));
  assert.equal(sent, 0);
  assert.equal('keys' in mod, false);
  assert.equal(typeof mod.keys, 'undefined');
  assert.equal(mod.id, 'move-tempo');
  assert.equal(mod.on, true);
  assert.equal(typeof onSnapshot, 'function');
  assert.equal(typeof drawHud, 'function');
  assert.equal(typeof panel, 'function');
});

test('merged shared seam: heat cap 3 warns amber, heat 2 stays info', () => {
  const state = mkState();
  onSnapshot(state, fragRow([2, 0, 0]));
  let rects = hudCalls(state).filter(c => c.op === 'rect');
  assert.equal(rects.length, 2);
  assert.equal(rects[0].fill, COLORS.info);
  onSnapshot(state, fragRow([3, 0, 0]));
  rects = hudCalls(state).filter(c => c.op === 'rect');
  assert.equal(rects.length, 3);
  assert.equal(rects[0].fill, COLORS.amber);
});
