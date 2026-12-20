import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import clientMod, { onSnapshot, drawHud, panel } from '../public/js/features/stride-ailments.js';
import { COLORS } from '../public/js/tokens.js';

function stateWith(row, extra = {}) {
  const state = {
    id: 5,
    send() {
      state.sent += 1;
    },
    sent: 0,
    f: { 'stride-ailments': { p: { 5: row } } },
    ...extra,
  };
  return state;
}

function fakeCtx() {
  const calls = { rects: [], arcs: [], text: [], fills: [], save: 0, restore: 0, styles: [] };
  const ctx = {
    font: '',
    textAlign: '',
    textBaseline: '',
    _fill: '',
    save() {
      calls.save += 1;
    },
    restore() {
      calls.restore += 1;
    },
    beginPath() {},
    fillRect(x, y, w, h) {
      calls.rects.push({ x, y, w, h, fill: this._fill });
    },
    arc(x, y, r, a, b) {
      calls.arcs.push({ x, y, r, a, b });
    },
    fill() {
      calls.fills.push(this._fill);
    },
    fillText(text, x, y) {
      calls.text.push(String(text));
    },
  };
  Object.defineProperty(ctx, 'fillStyle', {
    get() {
      return this._fill;
    },
    set(v) {
      this._fill = v;
      calls.styles.push(v);
    },
  });
  return { ctx, calls };
}

function fakeEl(tag) {
  return {
    tagName: String(tag).toUpperCase(),
    id: '',
    parentNode: null,
    children: [],
    style: {},
    textContent: '',
    attrs: {},
    setAttribute(name, value) {
      this.attrs[name] = String(value);
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
  };
}

function fakeDoc(opts = {}) {
  const hudPresent = opts.hudPresent !== false;
  const body = fakeEl('body');
  const hud = fakeEl('div');
  hud.id = 'hud';
  if (hudPresent) body.appendChild(hud);
  const find = (node, id) => {
    if (!node) return null;
    if (node.id === id) return node;
    for (const child of node.children) {
      const hit = find(child, id);
      if (hit) return hit;
    }
    return null;
  };
  return {
    body,
    createElement(tag) {
      return fakeEl(tag);
    },
    getElementById(id) {
      return find(body, id);
    },
  };
}

test('module shape and metadata', () => {
  assert.equal(clientMod.id, 'stride-ailments');
  assert.equal(clientMod.on, true);
  assert.equal(clientMod.onSnapshot, onSnapshot);
  assert.equal(clientMod.drawHud, drawHud);
  assert.equal(clientMod.panel, panel);
  assert.equal('keys' in clientMod, false);
  assert.equal('drawWorld' in clientMod, false);
});

test('source uses no RNG, clock, storage or action channel', () => {
  const src = readFileSync(new URL('../public/js/features/stride-ailments.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random/.test(src), false);
  assert.equal(/\bDate\b/.test(src), false);
  assert.equal(/localStorage/.test(src), false);
  assert.equal(/\.send\b/.test(src), false);
  assert.equal(/\bkeys\b/.test(src), false);
  assert.equal(/innerHTML|querySelector|addEventListener/.test(src), false);
});

test('drawHud draws stride fraction, poise pips and braced count', () => {
  const { ctx, calls } = fakeCtx();
  const st = stateWith([27, 2, 3, 4]);
  const before = JSON.stringify(st);
  onSnapshot(st, st.f);
  drawHud(ctx, st);
  assert.equal(calls.save, 1);
  assert.equal(calls.restore, 1);
  assert.equal(calls.rects.length, 2);
  assert.equal(calls.rects[0].w, 64);
  assert.ok(Math.abs(calls.rects[1].w - 32) < 1e-9);
  assert.equal(calls.arcs.length, 2);
  assert.deepEqual(calls.fills, [COLORS.gold, COLORS.gold]);
  assert.deepEqual(calls.text, ['Braced 3']);
  for (const t of calls.text) assert.ok(t.length <= 24);
  const palette = Object.values(COLORS);
  for (const s of calls.styles) assert.ok(palette.includes(s), `unexpected style ${s}`);
  drawHud(ctx, st);
  drawHud(ctx, st);
  assert.equal(st.sent, 0);
  assert.equal(JSON.stringify(st), before);
});

test('stride fraction wraps per tick and poise pips reflect charges', () => {
  const zero = fakeCtx();
  const st0 = stateWith([18, 1, 0, 0]);
  onSnapshot(st0, st0.f);
  drawHud(zero.ctx, st0);
  assert.equal(zero.calls.rects.length, 1);
  assert.equal(zero.calls.rects[0].w, 64);
  assert.equal(zero.calls.arcs.length, 2);
  assert.deepEqual(zero.calls.fills, [COLORS.gold, COLORS.track]);
  assert.deepEqual(zero.calls.text, ['Braced 0']);

  const cap = fakeCtx();
  const st1 = stateWith([9999, 0, 999, 999]);
  onSnapshot(st1, st1.f);
  drawHud(cap.ctx, st1);
  assert.equal(cap.calls.rects.length, 2);
  assert.ok(Math.abs(cap.calls.rects[1].w - 32) < 1e-9);
  assert.deepEqual(cap.calls.fills, [COLORS.track, COLORS.track]);
  assert.deepEqual(cap.calls.text, ['Braced 999']);
  assert.ok(cap.calls.text[0].length <= 24);
});

test('malformed rows are ignored and draw nothing', () => {
  const bad = [
    null,
    'poison',
    [5, 1, 0],
    ['5', 1, 0, 0],
    [5, 3, 0, 0],
    [5, -1, 0, 0],
    [5, 1, 1000, 0],
    [5, 1, 0, 1000],
    [-1, 0, 0, 0],
    [10000, 0, 0, 0],
    [5, 1.5, 0, 0],
    [NaN, 0, 0, 0],
    [Infinity, 0, 0, 0],
    [true, 0, 0, 0],
  ];
  for (const row of bad) {
    const { ctx, calls } = fakeCtx();
    const st = stateWith(row);
    onSnapshot(st, st.f);
    drawHud(ctx, st);
    assert.equal(calls.save, 0, `drew for row ${String(row)}`);
    assert.equal(calls.text.length, 0);
  }
  const cases = [
    { id: 5, f: {} },
    { id: 5, f: { 'stride-ailments': {} } },
    { id: 5, f: { 'stride-ailments': { p: { 9: [18, 1, 0, 0] } } } },
    { id: 5, f: { 'stride-ailments': { p: null } } },
    { f: { 'stride-ailments': { p: { 5: [18, 1, 0, 0] } } } },
  ];
  for (const st of cases) {
    const { ctx, calls } = fakeCtx();
    onSnapshot(st, st.f);
    drawHud(ctx, st);
    assert.equal(calls.save, 0);
  }
});

test('state.me.id fallback, single local row and memoised snapshot cache', () => {
  const { ctx, calls } = fakeCtx();
  const st = {
    me: { id: 7 },
    f: { 'stride-ailments': { p: { 7: [9, 1, 2, 1], 5: [18, 2, 9, 9] } } },
  };
  onSnapshot(st, st.f);
  onSnapshot(st, st.f);
  drawHud(ctx, st);
  assert.equal(calls.rects.length, 2);
  assert.ok(Math.abs(calls.rects[1].w - 32) < 1e-9);
  assert.deepEqual(calls.fills, [COLORS.gold, COLORS.track]);
  assert.deepEqual(calls.text, ['Braced 2']);

  const other = { id: 5 };
  onSnapshot(other, { 'stride-ailments': { p: { 5: [0, 0, 1, 0] } } });
  const cached = fakeCtx();
  drawHud(cached.ctx, other);
  assert.equal(cached.calls.rects.length, 1);
  assert.deepEqual(cached.calls.text, ['Braced 1']);
});

test('panel mounts directly under #hud with overlay flag and labelled read-only rows', () => {
  const doc = fakeDoc();
  globalThis.document = doc;
  try {
    const st = stateWith([27, 2, 3, 4], { f: { 'stride-ailments': { p: { 5: [27, 2, 3, 4], 6: [9, 0, 0, 0] } } } });
    const el = panel(st);
    assert.ok(el);
    assert.equal(el.id, 'feat-stride-ailments');
    assert.equal(el.parentNode, doc.getElementById('hud'));
    assert.equal(el.getAttribute('data-feat-overlay'), '1');
    assert.equal(el.children.length, 4);
    const texts = el.children.map(c => c.textContent);
    assert.deepEqual(texts, ['Stride 2.7 px', 'Poise 2/2', 'Braced 3', 'Ticks 4']);
    for (const label of ['Stride', 'Poise', 'Braced', 'Ticks']) {
      assert.ok(texts.some(t => t.startsWith(label + ' ')));
    }
    assert.ok(el.children.every(c => c.tagName === 'DIV'));
    assert.equal(typeof el.addEventListener, 'undefined');
    assert.equal(el.getAttribute('onclick'), null);
    assert.equal(st.sent, 0);
  } finally {
    delete globalThis.document;
  }
});

test('panel memoises by signature and refreshes on row change', () => {
  const doc = fakeDoc();
  globalThis.document = doc;
  try {
    const st = stateWith([27, 2, 3, 4]);
    const el = panel(st);
    const first = el.children[0];
    const before = el.children.map(c => c.textContent);
    first.textContent = 'sentinel';
    const same = panel(st);
    assert.equal(same, el);
    assert.equal(first.textContent, 'sentinel');
    const moved = panel(stateWith([36, 1, 0, 9]));
    assert.equal(moved, el);
    assert.equal(el.children[0].textContent, 'Stride 3.6 px');
    assert.equal(el.children[1].textContent, 'Poise 1/2');
    assert.equal(el.children[2].textContent, 'Braced 0');
    assert.equal(el.children[3].textContent, 'Ticks 9');
    assert.notDeepEqual(
      before,
      el.children.map(c => c.textContent),
    );
  } finally {
    delete globalThis.document;
  }
});

test('panel absent or hidden without row, fragment, DOM or #hud', () => {
  assert.equal(panel(null), null);
  const noDoc = panel(stateWith([9, 1, 0, 0]));
  assert.equal(noDoc, null);

  const doc = fakeDoc();
  globalThis.document = doc;
  try {
    assert.equal(panel({ id: 5, f: {} }), null);
    assert.equal(doc.getElementById('feat-stride-ailments'), null);
    const empty = panel({ id: 5, f: { 'stride-ailments': { p: {} } } });
    assert.equal(empty, null);
    assert.equal(doc.getElementById('feat-stride-ailments'), null);
    const shown = panel(stateWith([9, 1, 2, 0]));
    assert.ok(shown);
    assert.equal(panel(stateWith([9, 3, 2, 0])), null);
    assert.equal(shown.style.display, 'none');
    const again = panel(stateWith([9, 2, 2, 0]));
    assert.equal(again, shown);
    assert.equal(shown.style.display, '');
    assert.equal(shown.children[1].textContent, 'Poise 2/2');
  } finally {
    delete globalThis.document;
  }

  const noHud = fakeDoc({ hudPresent: false });
  globalThis.document = noHud;
  try {
    assert.equal(panel(stateWith([9, 1, 0, 0])), null);
    assert.equal(noHud.body.children.length, 0);
  } finally {
    delete globalThis.document;
  }
});

test('feature off and null guards never throw or draw', () => {
  onSnapshot(null);
  onSnapshot({});
  onSnapshot(null, null);
  drawHud(null, null);
  drawHud(undefined, {});
  drawHud({}, { id: 1 });
  drawHud({ save() {} }, null);
  const doc = fakeDoc();
  globalThis.document = doc;
  try {
    const st = stateWith([27, 2, 3, 4]);
    const el = panel(st);
    assert.ok(el);
    clientMod.on = false;
    const { ctx, calls } = fakeCtx();
    onSnapshot(st, st.f);
    drawHud(ctx, st);
    assert.equal(calls.save, 0);
    assert.equal(calls.text.length, 0);
    assert.equal(panel(st), null);
    assert.equal(el.style.display, 'none');
  } finally {
    clientMod.on = true;
    delete globalThis.document;
  }
});
