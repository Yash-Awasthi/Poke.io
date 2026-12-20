import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import mod, { parseSinkRow, formatSinkRow, onSnapshot, panel, turnOn, turnOff, clearSinks, readPref, writePref, resetObserveSinks, id, on } from '../public/js/features/observe-sinks.js';

class FakeEl {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.listeners = {};
    this._text = '';
    this.id = '';
    this.className = '';
    this.style = {};
  }
  set textContent(v) {
    this._text = String(v);
    if (this._text === '') this.children = [];
  }
  get textContent() {
    return this._text + this.children.map(c => c.textContent).join('');
  }
  get firstChild() {
    return this.children[0] || null;
  }
  appendChild(c) {
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
    c.parentNode = null;
    return c;
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
  }
  getAttribute(k) {
    return k in this.attrs ? this.attrs[k] : null;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  walk(out = []) {
    out.push(this);
    for (const c of this.children) c.walk(out);
    return out;
  }
}

function fakeDoc() {
  const body = new FakeEl('body');
  const head = new FakeEl('head');
  const hud = new FakeEl('div');
  hud.id = 'hud';
  body.appendChild(hud);
  const doc = {
    body,
    head,
    documentElement: body,
    createElement(tag) {
      return new FakeEl(tag);
    },
    getElementById(want) {
      for (const node of [...head.walk(), ...body.walk()]) {
        if (node.id === want) return node;
      }
      return null;
    },
  };
  return { doc, hud, head, body };
}

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    dump() {
      return Object.fromEntries(map);
    },
  };
}

function withEnv(initialStore = {}) {
  resetObserveSinks();
  const dom = fakeDoc();
  globalThis.document = dom.doc;
  globalThis.localStorage = fakeStorage(initialStore);
  return dom;
}

function cleanupEnv() {
  delete globalThis.document;
  delete globalThis.localStorage;
  resetObserveSinks();
}

function findButton(root, act) {
  return root.walk().find(n => n.tagName === 'BUTTON' && n.getAttribute('data-act') === act) || null;
}

function clickRoot(root, target) {
  for (const fn of root.listeners.click || []) fn({ target });
}

function makeState(idVal, sendLog, extra = {}) {
  return {
    id: idVal,
    inGame: true,
    menu: false,
    replay: false,
    f: {},
    send(msg) {
      sendLog.push(msg);
    },
    ...extra,
  };
}

function goodRow() {
  return [
    2,
    {
      t: 42,
      r: [
        ['hit', 3],
        ['crit', 1],
      ],
      x: [
        [0, 12, 'p1'],
        [1, 'a', 5],
      ],
      c: [2, 2, 42],
    },
  ];
}

test('module export shape and token-only source', () => {
  assert.equal(id, 'observe-sinks');
  assert.equal(on, true);
  assert.equal(mod.id, 'observe-sinks');
  assert.equal(typeof mod.onSnapshot, 'function');
  assert.equal(typeof mod.panel, 'function');
  const src = readFileSync(new URL('../public/js/features/observe-sinks.js', import.meta.url), 'utf8');
  assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(src), false, 'no raw hex colours in source');
  assert.equal(/innerHTML/.test(src), false, 'no innerHTML');
  assert.equal(/position:\s*fixed/.test(src), false, 'no fixed positioning');
  assert.match(src, /--pk-ink|COLORS/);
});

test('parseSinkRow accepts a valid shared row and copies into fresh objects', () => {
  const row = goodRow();
  const parsed = parseSinkRow(row);
  assert.deepEqual(parsed, {
    on: true,
    ticks: 42,
    rolls: [
      { label: 'hit', count: 3 },
      { label: 'crit', count: 1 },
    ],
    traces: [
      { kind: 0, a: 12, b: 'p1' },
      { kind: 1, a: 'a', b: 5 },
    ],
  });
  row[1].r[0][0] = 'mutated';
  row[1].x[0][0] = 6;
  assert.equal(parsed.rolls[0].label, 'hit');
  assert.equal(parsed.traces[0].kind, 0);
});

test('parseSinkRow rejects malformed, oversized and extra rows', () => {
  assert.equal(parseSinkRow(null), null);
  assert.equal(parseSinkRow([]), null);
  assert.equal(parseSinkRow([1, goodRow()[1]]), null);
  assert.equal(parseSinkRow([2, goodRow()[1], 'extra']), null);
  assert.equal(parseSinkRow([2, null]), null);
  const extra = goodRow();
  extra[1].z = 1;
  assert.equal(parseSinkRow(extra), null);
  const noC = goodRow();
  delete noC[1].c;
  assert.equal(parseSinkRow(noC), null);
  const badTicks = goodRow();
  badTicks[1].t = -1;
  assert.equal(parseSinkRow(badTicks), null);
  const hugeTicks = goodRow();
  hugeTicks[1].t = 1e9 + 1;
  assert.equal(parseSinkRow(hugeTicks), null);
  const longLabel = goodRow();
  longLabel[1].r = [['x'.repeat(25), 1]];
  assert.equal(parseSinkRow(longLabel), null);
  const tooManyRolls = goodRow();
  tooManyRolls[1].r = Array.from({ length: 9 }, (_, i) => ['l' + i, i]);
  assert.equal(parseSinkRow(tooManyRolls), null);
  const tooManyTraces = goodRow();
  tooManyTraces[1].x = Array.from({ length: 33 }, () => [0, 1, 2]);
  assert.equal(parseSinkRow(tooManyTraces), null);
  const badKind = goodRow();
  badKind[1].x = [[7, 1, 2]];
  assert.equal(parseSinkRow(badKind), null);
  const badArg = goodRow();
  badArg[1].x = [[0, 'y'.repeat(33), 2]];
  assert.equal(parseSinkRow(badArg), null);
  const badCount = goodRow();
  badCount[1].r = [['hit', 1e9 + 1]];
  assert.equal(parseSinkRow(badCount), null);
  const badC = goodRow();
  badC[1].c = [1, 2];
  assert.equal(parseSinkRow(badC), null);
});

test('formatSinkRow lines, kind names and 6-newest trace cap', () => {
  const parsed = parseSinkRow(goodRow());
  const lines = formatSinkRow(parsed);
  assert.equal(lines[0], 'Ticks: 42');
  assert.equal(lines[1], 'Rolls: hit x3, crit x1');
  assert.equal(lines[2], 'Trace: dmg 12 p1');
  assert.equal(lines[3], 'Trace: ko a 5');
  assert.deepEqual(formatSinkRow({ on: true, ticks: 0, rolls: [], traces: [] }), ['Ticks: 0']);
  assert.deepEqual(formatSinkRow(null), []);
  const many = {
    on: true,
    ticks: 5,
    rolls: [],
    traces: Array.from({ length: 10 }, (_, i) => ({ kind: i % 7, a: i, b: 'x' })),
  };
  const tl = formatSinkRow(many).filter(l => l.startsWith('Trace:'));
  assert.equal(tl.length, 6);
  assert.equal(tl[0], 'Trace: duel 4 x');
  assert.equal(tl[5], 'Trace: cast 9 x');
  const longLabel = 'z'.repeat(24);
  const longRow = {
    on: true,
    ticks: 1,
    rolls: Array.from({ length: 8 }, () => ({ label: longLabel, count: 123456789 })),
    traces: [],
  };
  const capped = formatSinkRow(longRow);
  assert.ok(capped.join('\n').length <= 400);
  assert.ok(capped[1].length > 0);
  const custom = formatSinkRow({ on: true, ticks: 1, rolls: [], traces: [{ kind: 9, a: 1, b: 2 }] });
  assert.equal(custom[1], 'Trace: other 1 2');
});

test('panel off shows hint and Turn on with no send; menu/replay/null/document-less safe', () => {
  const dom = withEnv();
  const log = [];
  const state = makeState(1, log);
  const root = panel(state);
  assert.ok(root);
  assert.equal(root.id, 'feat-observe-sinks');
  assert.equal(root.parentNode, dom.hud);
  assert.match(root.textContent, /Battle Diagnostics/);
  assert.match(root.textContent, /Battle diagnostics are off\./);
  assert.ok(findButton(root, 'on'));
  assert.equal(log.length, 0);
  assert.equal(panel({ ...state, menu: true }), null);
  assert.equal(panel({ ...state, replay: true }), null);
  assert.equal(panel(null), null);
  delete globalThis.document;
  resetObserveSinks();
  assert.equal(panel(state), null);
  cleanupEnv();
});

test('Turn on sends op on and writes key once; guard blocks send when not in game', () => {
  const dom = withEnv();
  const log = [];
  const state = makeState(2, log);
  const root = panel(state);
  const btn = findButton(root, 'on');
  clickRoot(root, btn);
  assert.deepEqual(log, [{ f: 'observe-sinks', op: 'on' }]);
  assert.equal(globalThis.localStorage.dump().pk_observe_sinks_v1, 'on');
  assert.equal(readPref(), true);
  const onRoot = panel(state);
  assert.match(onRoot.textContent, /Ticks: 0/);
  assert.ok(findButton(onRoot, 'clear'));
  assert.ok(findButton(onRoot, 'off'));
  assert.equal(log.length, 1);
  resetObserveSinks();
  globalThis.localStorage = fakeStorage();
  const log2 = [];
  const offline = makeState(3, log2, { inGame: false });
  turnOn(offline);
  assert.equal(log2.length, 0);
  assert.equal(globalThis.localStorage.dump().pk_observe_sinks_v1, 'on');
  cleanupEnv();
});

test('Turn off sends op off and persists off; Clear only while on', () => {
  const dom = withEnv();
  const log = [];
  const state = makeState(4, log);
  assert.equal(clearSinks(state), false);
  assert.equal(log.length, 0);
  turnOn(state);
  assert.deepEqual(log.at(-1), { f: 'observe-sinks', op: 'on' });
  assert.equal(clearSinks(state), true);
  assert.deepEqual(log.at(-1), { f: 'observe-sinks', op: 'clear' });
  const root = panel(state);
  clickRoot(root, findButton(root, 'off'));
  assert.deepEqual(log.at(-1), { f: 'observe-sinks', op: 'off' });
  assert.equal(readPref(), false);
  assert.equal(globalThis.localStorage.dump().pk_observe_sinks_v1, 'off');
  assert.equal(clearSinks(state), false);
  assert.equal(log.at(-1).op, 'off');
  cleanupEnv();
});

test('onSnapshot caches rows, updates memoised DOM, resets on missing/malformed', () => {
  const dom = withEnv();
  const log = [];
  const state = makeState(5, log);
  writePref(true);
  const root = panel(state);
  assert.equal(log.length, 1);
  assert.equal(log[0].op, 'on');
  panel(state);
  assert.equal(log.length, 1, 'auto-enable throttled once per session');
  const row = goodRow();
  onSnapshot({ ...state, f: { 'observe-sinks': { p: { 5: row } } } });
  assert.equal(log.length, 1, 'snapshot sends nothing');
  assert.equal(globalThis.localStorage.dump().pk_observe_sinks_v1, 'on');
  const root2 = panel(state);
  assert.equal(root2, root);
  assert.match(root2.textContent, /Ticks: 42/);
  assert.match(root2.textContent, /Rolls: hit x3, crit x1/);
  assert.match(root2.textContent, /Trace: dmg 12 p1/);
  assert.equal(panel(state), root2);
  const row2 = [
    2,
    {
      t: 99,
      r: [['dodge', 7]],
      x: [[2, 'x', 'y']],
      c: [1, 1, 99],
    },
  ];
  onSnapshot({ ...state, f: { 'observe-sinks': { p: { 5: row2 } } } });
  const root3 = panel(state);
  assert.equal(root3, root2);
  assert.match(root3.textContent, /Ticks: 99/);
  assert.match(root3.textContent, /Trace: cast x y/);
  assert.doesNotMatch(root3.textContent, /Ticks: 42/);
  onSnapshot({ ...state, f: {} });
  assert.equal(formatSinkRow({ on: true, ticks: 0, rolls: [], traces: [] })[0], 'Ticks: 0');
  onSnapshot({ ...state, f: { 'observe-sinks': { p: { 5: [2, { t: -5, r: [], x: [], c: [0, 0, 0] }] } } } });
  const root4 = panel(state);
  assert.match(root4.textContent, /Ticks: 0|Battle diagnostics are off/);
  cleanupEnv();
});

test('null state and malformed row clear stale cache', () => {
  withEnv();
  const state = { id: 6, inGame: true, menu: false, replay: false, f: {}, send() {} };
  writePref(false);
  onSnapshot({ ...state, f: { 'observe-sinks': { p: { 6: goodRow() } } } });
  onSnapshot(null);
  const root = panel(state);
  assert.match(root.textContent, /Battle diagnostics are off\./);
  onSnapshot({ ...state, f: { 'observe-sinks': { p: { 6: goodRow() } } } });
  assert.equal(parseSinkRow([2, { t: 1, r: [], x: [], c: [0, 0, 1], bad: true }]), null);
  const after = panel(state);
  assert.match(after.textContent, /Battle diagnostics are off\./);
});

test('localStorage failures are swallowed', () => {
  resetObserveSinks();
  const dom = fakeDoc();
  globalThis.document = dom.doc;
  globalThis.localStorage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  assert.equal(readPref(), false);
  assert.doesNotThrow(() => writePref(true));
  const log = [];
  const state = makeState(7, log);
  assert.ok(panel(state));
  cleanupEnv();
});
