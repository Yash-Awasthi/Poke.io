import test from 'node:test';
import assert from 'node:assert/strict';
import mod, { onSnapshot, drawHud, panel } from '../public/js/features/comeback-mods.js';
import { COLORS } from '../public/js/tokens.js';

function makeEl(tag) {
  const attrs = Object.create(null);
  const el = {
    tagName: tag,
    id: '',
    style: { cssText: '' },
    parentNode: null,
    children: [],
    _text: '',
    textWrites: 0,
    setAttribute(k, v) {
      attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null;
    },
    appendChild(child) {
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    removeChild(child) {
      const i = el.children.indexOf(child);
      if (i >= 0) el.children.splice(i, 1);
      child.parentNode = null;
      return child;
    },
  };
  Object.defineProperty(el, 'textContent', {
    get() {
      return el._text;
    },
    set(v) {
      el._text = String(v);
      el.textWrites += 1;
    },
  });
  return el;
}

function makeDoc() {
  const hud = makeEl('div');
  hud.id = 'hud';
  const all = [hud];
  return {
    hud,
    all,
    doc: {
      getElementById(id) {
        return all.find(e => e.id === id) || null;
      },
      createElement(tag) {
        const el = makeEl(tag);
        all.push(el);
        return el;
      },
      body: null,
    },
  };
}

function makeCtx() {
  const calls = [];
  const ctx = {
    texts: [],
    fillStyles: [],
    strokeStyles: [],
    ops: [],
    save() {
      calls.push('save');
      ctx.ops.push('save');
    },
    restore() {
      calls.push('restore');
      ctx.ops.push('restore');
    },
    beginPath() {},
    roundRect() {},
    fill() {},
    stroke() {},
    fillText(text) {
      ctx.texts.push(String(text));
    },
  };
  for (const prop of ['fillStyle', 'strokeStyle']) {
    Object.defineProperty(ctx, prop, {
      set(v) {
        if (prop === 'fillStyle') ctx.fillStyles.push(v);
        else ctx.strokeStyles.push(v);
      },
      get() {
        return prop === 'fillStyle' ? ctx.fillStyles.at(-1) : ctx.strokeStyles.at(-1);
      },
    });
  }
  return ctx;
}

function stateWith(row, on = 1, extra = {}) {
  return {
    id: 7,
    f: { 'comeback-mods': { on, p: row == null ? {} : { 7: row } } },
    send() {
      throw new Error('send must not be called');
    },
    ...extra,
  };
}

function withDoc(doc, fn) {
  const prev = globalThis.document;
  globalThis.document = doc;
  try {
    return fn();
  } finally {
    mod.panel(null);
    if (prev === undefined) delete globalThis.document;
    else globalThis.document = prev;
  }
}

test('module shape: id, on, hooks, no keys', () => {
  assert.equal(mod.id, 'comeback-mods');
  assert.equal(mod.on, true);
  assert.equal(typeof mod.onSnapshot, 'function');
  assert.equal(typeof mod.drawHud, 'function');
  assert.equal(typeof mod.panel, 'function');
  assert.equal(mod.keys, undefined);
  assert.equal(onSnapshot, mod.onSnapshot);
});

test('valid row renders panel root, overlay flag and read-only factor rows', () => {
  const { doc, hud } = makeDoc();
  withDoc(doc, () => {
    const state = stateWith([40, 10, 1, 112]);
    onSnapshot(state, state.f);
    const el = panel(state);
    assert.ok(el);
    assert.equal(el.id, 'feat-comeback-mods');
    assert.equal(el.getAttribute('data-feat-overlay'), '1');
    assert.equal(el.parentNode, hud);
    assert.equal(hud.children.length, 1);
    const lines = el.textContent.split('\n');
    assert.deepEqual(lines, ['Comeback x1.12', 'HP deficit 40%', 'Flank on', 'Band near']);
    for (const line of lines) assert.ok(line.length <= 24);
  });
});

test('accepts fragment passed as second argument and state.me.id fallback', () => {
  const { doc } = makeDoc();
  withDoc(doc, () => {
    const frag = { on: 1, p: { 9: [55, 0, -1, 88] } };
    const state = { me: { id: 9 }, f: {} };
    onSnapshot(state, { 'comeback-mods': frag });
    const el = panel(state);
    assert.ok(el);
    assert.match(el.textContent, /Comeback x0\.88/);
    assert.match(el.textContent, /HP deficit 55%/);
    assert.match(el.textContent, /Flank off/);
    assert.match(el.textContent, /Band far/);
  });
});

test('malformed or missing rows are ignored', () => {
  const { doc } = makeDoc();
  withDoc(doc, () => {
    const bad = [
      { on: 0, p: { 7: [40, 10, 1, 112] } },
      { on: 2, p: { 7: [40, 10, 1, 112] } },
      { on: 1, p: { 7: [40, 5, 1, 112] } },
      { on: 1, p: { 7: [40, 10, 2, 112] } },
      { on: 1, p: { 7: [101, 10, 1, 112] } },
      { on: 1, p: { 7: [40, 10, 1, 131] } },
      { on: 1, p: { 7: [40, 10, 1, 112.5] } },
      { on: 1, p: { 7: [40, 10, 1] } },
      { on: 1, p: { 7: 'nope' } },
      { on: 1, p: {} },
      { on: 1, p: null },
      null,
    ];
    for (const frag of bad) {
      const state = { id: 7, f: { 'comeback-mods': frag } };
      onSnapshot(state, state.f);
      assert.equal(panel(state), null);
      const ctx = makeCtx();
      drawHud(ctx, state);
      assert.equal(ctx.texts.length, 0);
    }
    const proto = { id: '__proto__', f: { 'comeback-mods': { on: 1, p: { ['__proto__']: [40, 10, 1, 112] } } } };
    onSnapshot(proto, proto.f);
    assert.equal(panel(proto), null);
  });
});

test('onSnapshot memoises unchanged rows and resets when the row disappears', () => {
  const { doc, hud } = makeDoc();
  withDoc(doc, () => {
    const state = stateWith([40, 10, 1, 112]);
    onSnapshot(state, state.f);
    const el = panel(state);
    assert.equal(el.textWrites, 1);
    onSnapshot(state, state.f);
    panel(state);
    panel(state);
    assert.equal(el.textWrites, 1);
    const changed = stateWith([80, 0, 0, 100]);
    onSnapshot(changed, changed.f);
    panel(changed);
    assert.equal(el.textWrites, 2);
    assert.match(el.textContent, /Comeback x1\.00/);
    const none = stateWith(null);
    onSnapshot(none, none.f);
    assert.equal(panel(none), null);
    assert.equal(hud.children.length, 0);
  });
});

test('drawHud guards missing ctx and incomplete canvas shapes', () => {
  const state = stateWith([40, 10, 1, 112]);
  assert.doesNotThrow(() => drawHud(null, state));
  assert.doesNotThrow(() => drawHud(undefined, state));
  assert.doesNotThrow(() => drawHud({}, state));
  assert.doesNotThrow(() => drawHud(null, null));
  let saved = 0;
  const partial = {
    save() {
      saved += 1;
    },
  };
  assert.doesNotThrow(() => drawHud(partial, state));
  assert.equal(saved, 0);
  const noFillText = { save() {}, restore() {} };
  assert.doesNotThrow(() => drawHud(noFillText, state));
});

test('drawHud draws rounded chip with multiplier and pips, tinted by mul100', () => {
  assert.equal(mod.drawHud.length, 2);
  const hi = stateWith([40, 10, 1, 130]);
  const ctx = makeCtx();
  drawHud(ctx, hi);
  assert.deepEqual(ctx.ops, ['save', 'restore']);
  assert.equal(ctx.texts[0], 'x1.30');
  assert.equal(ctx.texts[1], 'HP FLANK BAND NEAR');
  for (const t of ctx.texts) assert.ok(t.length <= 24);
  assert.equal(ctx.strokeStyles.at(-1), COLORS.green || '#888');
  const lo = stateWith([0, 0, -1, 75]);
  const ctx2 = makeCtx();
  drawHud(ctx2, lo);
  assert.equal(ctx2.texts[0], 'x0.75');
  assert.equal(ctx2.texts[1], 'BAND FAR');
  assert.equal(ctx2.strokeStyles.at(-1), COLORS.red || '#888');
  const mid = makeCtx();
  drawHud(mid, stateWith([0, 0, 0, 100]));
  assert.equal(mid.texts[0], 'x1.00');
  assert.equal(mid.texts[1], '');
});

test('panel and hooks never touch state.send or mutate frozen state', () => {
  const { doc } = makeDoc();
  withDoc(doc, () => {
    let sent = 0;
    const frag = Object.freeze({ on: 1, p: Object.freeze({ 7: Object.freeze([40, 10, 1, 112]) }) });
    const state = Object.freeze({
      id: 7,
      f: Object.freeze({ 'comeback-mods': frag }),
      send() {
        sent += 1;
      },
    });
    onSnapshot(state, state.f);
    drawHud(makeCtx(), state);
    panel(state);
    assert.equal(sent, 0);
  });
});

test('null state and missing document never throw', () => {
  const prev = globalThis.document;
  delete globalThis.document;
  try {
    assert.doesNotThrow(() => onSnapshot(null));
    assert.doesNotThrow(() => onSnapshot(undefined, null));
    assert.doesNotThrow(() => drawHud(makeCtx(), null));
    assert.equal(panel(null), null);
    const state = stateWith([40, 10, 1, 112]);
    onSnapshot(state, state.f);
    assert.equal(panel(state), null);
    const ctx = makeCtx();
    assert.doesNotThrow(() => drawHud(ctx, state));
    assert.equal(ctx.texts[0], 'x1.12');
  } finally {
    if (prev !== undefined) globalThis.document = prev;
  }
});
