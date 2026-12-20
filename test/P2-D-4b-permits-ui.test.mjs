import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import mod from '../public/js/features/field-permits.js';

const SRC = new URL('../public/js/features/field-permits.js', import.meta.url);

function makeState(id, frag, extra = {}) {
  return { id, f: frag === undefined ? {} : { 'field-permits': frag }, ...extra };
}

function fakeCtx() {
  const texts = [];
  const rects = [];
  const fills = [];
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    font: '',
    lineWidth: 1,
    textBaseline: '',
    saves: 0,
    restores: 0,
    save() {
      this.saves++;
    },
    restore() {
      this.restores++;
    },
    fillRect(x, y, w, h) {
      rects.push([x, y, w, h, this.fillStyle]);
    },
    strokeRect() {},
    fillText(text, x, y) {
      texts.push(String(text));
      fills.push(this.fillStyle);
    },
  };
  return { ctx, texts, rects, fills };
}

function makeDoc() {
  const byId = new Map();
  function el(tag) {
    return {
      tag,
      id: '',
      textContent: '',
      attrs: {},
      style: {},
      children: [],
      firstChild: null,
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      appendChild(c) {
        this.children.push(c);
        c.parentNode = this;
        this.firstChild = this.children[0] || null;
        return c;
      },
      removeChild(c) {
        const i = this.children.indexOf(c);
        if (i >= 0) this.children.splice(i, 1);
        this.firstChild = this.children[0] || null;
        return c;
      },
    };
  }
  const hud = el('div');
  hud.id = 'hud';
  byId.set('hud', hud);
  return { doc: { createElement: el, getElementById: id => byId.get(id) || null }, hud };
}

function allText(node) {
  let out = node.textContent || '';
  for (const c of node.children || []) out += ' ' + allText(c);
  return out.trim();
}

test('module shape: id, on, hooks, no keys', () => {
  assert.equal(mod.id, 'field-permits');
  assert.equal(mod.on, true);
  assert.equal(typeof mod.onSnapshot, 'function');
  assert.equal(typeof mod.drawHud, 'function');
  assert.equal(typeof mod.panel, 'function');
  assert.equal('keys' in mod, false);
});

test('water permit bit lights chip pip and crossed count', () => {
  const { ctx, texts } = fakeCtx();
  const state = makeState('p1', { on: 1, p: { p1: [1, 3] } });
  mod.onSnapshot(state, state.f);
  mod.drawHud(ctx, state);
  assert.equal(ctx.saves, 1);
  assert.equal(ctx.restores, 1);
  assert.ok(texts.includes('W'), 'water pip initial');
  assert.ok(texts.some(t => t.includes('3') && /crossed/i.test(t)));
  assert.ok(texts.every(t => t.length <= 24));
});

test('mask 0 still shows crossed count with no lit pip', () => {
  const { ctx, texts } = fakeCtx();
  const state = makeState('p1', { on: 1, p: { p1: [0, 7] } });
  mod.onSnapshot(state, state.f);
  mod.drawHud(ctx, state);
  assert.equal(
    texts.some(t => t === 'W' || t === 'S' || t === 'L' || t === 'R'),
    false,
  );
  assert.ok(texts.some(t => /crossed/i.test(t) && t.includes('7')));
});

test('malformed rows are ignored and draw/panel stay empty', () => {
  const { ctx, texts } = fakeCtx();
  for (const row of [[16, 1], [-1, 1], [1, 1000], [1, -1], [1.5, 2], ['1', 2], [1], null]) {
    const state = makeState('p1', { on: 1, p: { p1: row } });
    mod.onSnapshot(state, state.f);
    mod.drawHud(ctx, state);
    assert.equal(mod.panel(state), null);
  }
  assert.equal(texts.length, 0);
});

test('malformed fragment and missing row are ignored', () => {
  const { ctx, texts } = fakeCtx();
  for (const frag of [null, 5, {}, { on: 2, p: { p1: [1, 1] } }, { on: 1, p: {} }, { on: 1, p: [] }]) {
    const state = makeState('p1', frag);
    mod.onSnapshot(state, state.f);
    mod.drawHud(ctx, state);
    assert.equal(mod.panel(state), null);
  }
  assert.equal(texts.length, 0);
});

test('state.me.id fallback is accepted', () => {
  const { ctx, texts } = fakeCtx();
  const state = { me: { id: 'p2' }, f: { 'field-permits': { on: 1, p: { p2: [2, 9] } } } };
  mod.onSnapshot(state, state.f);
  mod.drawHud(ctx, state);
  assert.ok(texts.some(t => /crossed/i.test(t) && t.includes('9')));
  assert.ok(texts.includes('S'));
});

test('panel root, overlay opt-out, rows and crossed count', () => {
  const { doc, hud } = makeDoc();
  globalThis.document = doc;
  try {
    const state = makeState('p1', { on: 1, p: { p1: [5, 4] } });
    mod.onSnapshot(state, state.f);
    const root = mod.panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-field-permits');
    assert.equal(root.attrs['data-feat-overlay'], '1');
    assert.equal(root.parentNode, hud);
    assert.equal(hud.children.includes(root), true);
    const text = allText(root);
    assert.match(text, /Field Permits/);
    assert.match(text, /Water crossing: on/);
    assert.match(text, /Sky crossing: off/);
    assert.match(text, /Lava crossing: on/);
    assert.match(text, /Rock crossing: off/);
    assert.match(text, /Crossed: 4/);
    const rows = root.children.filter(c => c.attrs && 'data-bit' in c.attrs);
    assert.equal(rows.length, 4);
    assert.deepEqual(
      rows.map(r => r.attrs['data-bit']),
      ['0', '1', '2', '3'],
    );
    assert.deepEqual(
      rows.map(r => r.attrs['data-state']),
      ['on', 'off', 'on', 'off'],
    );
  } finally {
    delete globalThis.document;
  }
});

test('panel memoises by signature and rebuilds on change', () => {
  const { doc } = makeDoc();
  globalThis.document = doc;
  try {
    const state = makeState('p1', { on: 1, p: { p1: [1, 2] } });
    mod.onSnapshot(state, state.f);
    const root = mod.panel(state);
    const firstChild = root.children[0];
    const again = mod.panel(state);
    assert.equal(again, root);
    assert.equal(root.children[0], firstChild);
    const next = makeState('p1', { on: 1, p: { p1: [3, 6] } });
    mod.onSnapshot(next, next.f);
    const rebuilt = mod.panel(next);
    assert.equal(rebuilt, root);
    assert.equal(root.children[0] !== firstChild || allText(root).includes('Crossed: 6'), true);
    assert.match(allText(root), /Crossed: 6/);
    assert.match(allText(root), /Sky crossing: on/);
  } finally {
    delete globalThis.document;
  }
});

test('off state shows permits off note and all rows off', () => {
  const { doc } = makeDoc();
  globalThis.document = doc;
  try {
    const state = makeState('p1', { on: 0, p: { p1: [1, 2] } });
    mod.onSnapshot(state, state.f);
    const root = mod.panel(state);
    assert.ok(root);
    const text = allText(root);
    assert.match(text, /permits off/);
    assert.equal((text.match(/: on/g) || []).length, 0);
    assert.equal((text.match(/: off/g) || []).length, 4);
    const { ctx, texts } = fakeCtx();
    mod.drawHud(ctx, state);
    assert.equal(texts.length, 0);
  } finally {
    delete globalThis.document;
  }
});

test('off fragment without row still shows off note', () => {
  const { doc } = makeDoc();
  globalThis.document = doc;
  try {
    const state = makeState('p1', { on: 0 });
    mod.onSnapshot(state, state.f);
    const root = mod.panel(state);
    assert.ok(root);
    assert.match(allText(root), /permits off/);
  } finally {
    delete globalThis.document;
  }
});

test('null guards: missing DOM, null state/ctx/fragment', () => {
  delete globalThis.document;
  const state = makeState('p1', { on: 1, p: { p1: [1, 1] } });
  mod.onSnapshot(state, state.f);
  assert.equal(mod.panel(state), null);
  assert.doesNotThrow(() => mod.drawHud(null, state));
  assert.doesNotThrow(() => mod.drawHud({}, state));
  assert.doesNotThrow(() => mod.drawHud(fakeCtx().ctx, null));
  assert.doesNotThrow(() => mod.onSnapshot(null, null));
  assert.doesNotThrow(() => mod.onSnapshot(state, undefined));
  const { ctx, texts } = fakeCtx();
  mod.drawHud(ctx, state);
  assert.equal(texts.length, 0);
});

test('panel returns null when #hud is absent', () => {
  const { doc } = makeDoc();
  doc.getElementById = () => null;
  globalThis.document = doc;
  try {
    const state = makeState('p1', { on: 1, p: { p1: [1, 1] } });
    assert.equal(mod.panel(state), null);
  } finally {
    delete globalThis.document;
  }
});

test('source stays client-only: no send, localStorage, Date, Math.random, DOM in draw', () => {
  const src = fs.readFileSync(SRC, 'utf8');
  assert.equal(/\bstate\s*\.\s*send\b/.test(src), false);
  assert.equal(/\blocalStorage\b/.test(src), false);
  assert.equal(/\bDate\b/.test(src), false);
  assert.equal(/\bMath\s*\.\s*random\b/.test(src), false);
  assert.equal(/^\s*keys\s*:/m.test(src), false);
  assert.equal(/\bfetch\s*\(/.test(src), false);
  for (const label of ['Water crossing', 'Sky crossing', 'Lava crossing', 'Rock crossing']) {
    assert.ok(src.includes("'" + label + "'"));
    assert.ok(label.length <= 24);
  }
});
