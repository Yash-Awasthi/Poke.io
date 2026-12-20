import test from 'node:test';
import assert from 'node:assert/strict';
import { READER, PAGES_MAX, splitPages, readerState, reveal, tap, autoAdvance, init, onEvent, snapshot } from '../shared/features/dialogue-reader.js';
import { onSnapshot, drawHud, keys, panel } from '../public/js/features/dialogue-reader.js';
import { COLORS } from '../public/js/tokens.js';

const store = new Map();
globalThis.localStorage = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};

function mkWorld(time = 10) {
  const mk = (id, x, y, extra = {}) => ({ id, x, y, ...extra });
  const players = new Map([
    [1, mk(1, 0, 0)],
    [2, mk(2, 140, 0)],
    [3, mk(3, 900, 0)],
    [4, mk(4, 10, 10, { bot: true })],
    [5, mk(5, 10, 10, { dead: true })],
  ]);
  return { time, players, fx: [], rand: { calls: 0 } };
}

function mkState(text, extra = {}) {
  return {
    id: 1,
    inGame: true,
    now: 1000,
    settings: { motion: false },
    ...extra,
    f: { 'dialogue-reader': { p: { 1: [['Guide', text]] } } },
  };
}

function fakeCtx() {
  const styles = [];
  const texts = [];
  const c = {
    canvas: { width: 640, height: 360 },
    styles,
    texts,
    save() {},
    restore() {},
    beginPath() {},
    roundRect() {},
    fill() {
      this.filled = true;
    },
    stroke() {
      this.stroked = true;
    },
    fillText(t) {
      texts.push(String(t));
    },
  };
  Object.defineProperty(c, 'fillStyle', {
    set(v) {
      styles.push(v);
    },
    get() {
      return styles[styles.length - 1];
    },
  });
  Object.defineProperty(c, 'strokeStyle', {
    set(v) {
      styles.push(v);
    },
    get() {
      return styles[styles.length - 1];
    },
  });
  return c;
}

function makeEl(tag) {
  return {
    tagName: tag.toUpperCase(),
    id: '',
    parentNode: null,
    children: [],
    hidden: false,
    textContent: '',
    style: {},
    attrs: {},
    listeners: {},
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
      return c;
    },
    addEventListener(type, fn) {
      (this.listeners[type] || (this.listeners[type] = [])).push(fn);
    },
  };
}

function allChildren(el, out = []) {
  for (const c of el.children || []) {
    out.push(c);
    allChildren(c, out);
  }
  return out;
}

test('splitPages handles guards, escapes, CRLF and caps', () => {
  assert.deepEqual(splitPages(null), []);
  assert.deepEqual(splitPages(''), []);
  assert.deepEqual(splitPages('   '), []);
  assert.deepEqual(splitPages('a\r\nb\fc\vd'), [
    { text: 'a\nb', pause: 'press' },
    { text: 'c', pause: 'short' },
    { text: 'd', pause: null },
  ]);
  const long = splitPages('x'.repeat(300));
  assert.equal(long.length, 1);
  assert.equal(long[0].text.length, READER.lineMax);
  const many = splitPages('a\fb\fc\fd\fe');
  assert.equal(many.length, PAGES_MAX);
  assert.equal(many[3].text, 'd');
  assert.equal(Object.isFrozen(READER), true);
  assert.equal(READER.cps, 10);
  assert.equal(READER.cpsHeld, 70);
});

test('reveal, tap and autoAdvance follow the reveal/advance contract', () => {
  const st = readerState('hello world');
  assert.equal(st.pi, 0);
  assert.equal(st.done, false);
  reveal(st, 0.2, false);
  assert.equal(st.shown, 2);
  reveal(st, 0.1, true);
  assert.ok(Math.abs(st.shown - 9) < 1e-9);
  reveal(st, 0.5, true);
  assert.equal(st.shown, 11);
  assert.equal(st.done, true);

  const a = readerState('ab');
  assert.equal(tap(a), 'finish');
  assert.equal(a.done, true);
  assert.equal(tap(a), 'close');

  const b = readerState('ab\fcd');
  assert.equal(tap(b), 'finish');
  assert.equal(tap(b), 'next');
  assert.equal(b.pi, 1);
  assert.equal(b.shown, 0);
  reveal(b, 0.2, false);
  assert.equal(b.done, true);
  assert.equal(tap(b), 'close');

  const c = readerState('hi\vnext');
  tap(c);
  assert.equal(autoAdvance(c, 1), '');
  assert.ok(Math.abs(c.shortT - 0.2) < 1e-9);
  assert.equal(autoAdvance(c, 0.2), 'next');
  assert.equal(c.pi, 1);
  assert.equal(autoAdvance(c, 1), '');
  assert.doesNotThrow(() => reveal(null, 1, true));
  assert.equal(tap({}), 'close');
  assert.equal(autoAdvance({ pages: null }, 1), '');
});

test('shared feature enqueues, dedupes, caps and snapshots story text', () => {
  const w = mkWorld(10);
  init(w);
  assert.equal(snapshot(w, null), undefined);
  const ev = Object.freeze({ k: 'txt', id: 1, s: 'line one\nline two', who: 'Relic' });
  onEvent(w, ev);
  const snap = snapshot(w, null);
  assert.deepEqual(snap, { p: { 1: [['Relic', 'line one\nline two']] } });
  assert.equal(w.fx.length, 1);
  assert.deepEqual(w.fx[0], { k: 'feature-cue', cue: 'item', ty: 'dialogue', id: 1 });
  assert.equal(w.rand.calls, 0);

  onEvent(w, { k: 'txt', id: 1, s: 'short line' });
  assert.equal(w.fx.length, 1);
  onEvent(w, { k: 'say', id: 4, s: 'bot line\nnot for humans' });
  assert.equal(w.fx.length, 1);
  onEvent(w, { k: 'txt', id: 5, s: 'dead line\nnot for dead' });
  assert.equal(w.fx.length, 1);

  w.time = 11;
  onEvent(w, { k: 'txt', id: 1, s: 'line one\nline two', who: 'Relic' });
  assert.equal(w.fx.length, 1);
  w.time = 13;
  onEvent(w, { k: 'txt', id: 1, s: 'line one\nline two', who: 'Relic' });
  assert.equal(w.fx.length, 2);

  let t = 20;
  for (const s of ['first\nstory', 'second\nstory', 'third\nstory']) {
    t += 3;
    w.time = t;
    onEvent(w, { k: 'txt', id: 2, s });
  }
  const rows = snapshot(w, null).p['2'];
  assert.equal(rows.length, 2);
  assert.equal(rows[0][1], 'second\nstory');
  assert.equal(rows[1][1], 'third\nstory');

  w.time = 40;
  onEvent(w, { k: 'txt', x: 20, y: 0, s: 'near camp\nambient text' });
  const near = snapshot(w, null).p;
  assert.ok(near['1']);
  assert.ok(near['2']);
  assert.equal(near['3'], undefined);
  assert.ok(w.fx.length > 0);
  assert.equal(w.rand.calls, 0);
  assert.equal(JSON.stringify(snapshot(w, null)).includes('rand'), false);
});

test('client snapshot opens reader, hold speeds, keys tap/finish/next/close', () => {
  const s = mkState('abcdefghijklmnopqrst');
  onSnapshot(s, s.f);
  onSnapshot({ ...s, now: 1100 });
  const ctx = fakeCtx();
  drawHud(ctx, s);
  assert.ok(ctx.texts.includes('a'));
  assert.ok(ctx.texts.includes(READER.holdHint));
  assert.ok(ctx.styles.length > 0);
  const values = Object.values(COLORS);
  for (const st of ctx.styles) assert.ok(values.includes(st), `style not a token: ${st}`);

  assert.equal(keys(s, { code: 'KeyE', type: 'keydown', repeat: true }), true);
  onSnapshot({ ...s, now: 1200 });
  const ctx2 = fakeCtx();
  drawHud(ctx2, s);
  assert.ok(ctx2.texts.join('').includes('abcdefgh'));
  assert.equal(keys(s, { code: 'KeyE', type: 'keyup' }), true);
  assert.equal(keys(s, { code: 'KeyQ', type: 'keydown' }), false);
  assert.equal(keys(null, null), false);

  drawHud(ctx, { ...s, menu: true });
  assert.equal(keys(s, { code: 'Escape', type: 'keydown' }), true);
  const before = ctx.texts.length;
  drawHud(ctx, s);
  assert.equal(ctx.texts.length, before);

  const multi = mkState('ab\fcd', { now: 5000 });
  onSnapshot(multi, multi.f);
  assert.equal(keys(multi, { code: 'Enter', type: 'keydown' }), true);
  assert.equal(keys(multi, { code: 'Enter', type: 'keydown' }), true);
  assert.equal(keys(multi, { code: 'Space', type: 'keydown' }), true);
  assert.equal(keys(multi, { code: 'Space', type: 'keydown' }), true);
  assert.equal(keys(multi, { code: 'Enter', type: 'keydown' }), false);
  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => drawHud(null, null));
});

test('client honours reduced motion and panel skip flag', () => {
  const prevDoc = globalThis.document;
  const hud = makeEl('div');
  const doc = {
    body: makeEl('body'),
    documentElement: makeEl('html'),
    getElementById(id) {
      return id === 'hud' ? hud : null;
    },
    createElement(tag) {
      return makeEl(tag);
    },
  };
  globalThis.document = doc;
  try {
    const rm = mkState('xyz', { now: 9000, settings: { motion: true } });
    onSnapshot(rm, rm.f);
    const ctx = fakeCtx();
    drawHud(ctx, rm);
    assert.ok(ctx.texts.includes('xyz'));
    assert.equal(ctx.texts.includes(READER.holdHint), false);
    assert.equal(keys(rm, { code: 'Enter', type: 'keydown' }), true);
    assert.equal(keys(rm, { code: 'Enter', type: 'keydown' }), false);

    const ps = mkState('panel text', { now: 9500 });
    onSnapshot(ps, ps.f);
    onSnapshot({ ...ps, now: 9600 });
    const root = panel(ps);
    assert.equal(root.id, 'feat-dialogue-reader');
    assert.equal(root.parentNode, hud);
    assert.equal(root.getAttribute('data-feat-overlay'), '1');
    const kids = allChildren(root);
    const box = root.children.find(c => c.tagName === 'DIV' && c.textContent.length > 0);
    assert.ok(box && box.textContent.length > 0);
    assert.equal(/[<>]/.test(box.textContent), false);
    const input = kids.find(c => c.tagName === 'INPUT');
    const button = kids.find(c => c.tagName === 'BUTTON');
    assert.ok(input && button);
    assert.ok(kids.some(c => c.textContent === 'Skip story text'));
    assert.equal(button.textContent, 'Close');
    input.listeners.change[0]({ target: { checked: true } });
    assert.deepEqual(JSON.parse(store.get('pk_dialogue_reader_v1')), { skip: true });
    assert.equal(keys(ps, { code: 'Escape', type: 'keydown' }), true);

    const auto = mkState('auto ack text', { now: 10000, settings: { motion: true } });
    onSnapshot(auto, auto.f);
    onSnapshot({ ...auto, now: 10100, settings: { motion: true } });
    assert.equal(keys(auto, { code: 'Enter', type: 'keydown' }), false);
    panel(auto);
    assert.equal(root.hidden, true);
  } finally {
    globalThis.document = prevDoc;
  }
});
