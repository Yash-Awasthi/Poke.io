import test from 'node:test';
import assert from 'node:assert/strict';
import tape, { TAPE, tapeOf, init, tick, snapshot } from '../shared/features/combat-tape.js';
import { busOn, busEmit, busEmitFx, busListenerCount, PRIORITY } from '../shared/event-bus.js';
import { recordRoll, ledgerOf } from '../shared/features/roll-ledger.js';
import client from '../public/js/features/combat-tape.js';

const FX_KINDS = ['duelStart', 'duelEnd', 'levelUp', 'break', 'catch', 'trade', 'siteFound'];
const emitKind = (w, k, p) => (FX_KINDS.includes(k) ? busEmitFx(w, p) : busEmit(w, k, p));
const makePayloads = () => ({
  dmg: { a: 1, q: 2, v: 9, e: 2, c: true },
  ko: { id: 2, by: 1, wild: false, boss: true, sp: 'pidgey' },
  heal: { id: 1, v: 4, by: 3, kind: 'absorb' },
  status: { id: 2, ail: 'burn', by: 1 },
  duelStart: { k: 'duel', id: 5 },
  duelEnd: { k: 'duelEnd', id: 5 },
  levelUp: { k: 'lvl', id: 1 },
  break: { k: 'break', id: 7 },
  catch: { k: 'catch', id: 2 },
  trade: { k: 'trade', a: 1, b: 4 },
  bondGain: { id: 1, v: 3, by: 2, reason: 'ko' },
  spawn: { id: 9, round: 2, bot: true },
  siteFound: { k: 'disc', id: 1 },
});

test('shared: module shape and frozen tape contract', () => {
  assert.equal(tape.id, 'combat-tape');
  assert.equal(tape.on, true);
  assert.equal(typeof tape.init, 'function');
  assert.equal(typeof tape.snapshot, 'function');
  assert.equal(tape.onEvent, undefined);
  assert.ok(Object.isFrozen(TAPE));
  assert.ok(Object.isFrozen(TAPE.kinds));
  assert.equal(TAPE.cap, 32);
  assert.equal(TAPE.snapCap, 16);
  assert.deepEqual([...TAPE.kinds], ['dmg', 'ko', 'heal', 'status', 'duelStart', 'duelEnd', 'levelUp', 'break', 'catch', 'trade', 'bondGain', 'spawn', 'siteFound']);
  assert.ok(Object.isFrozen(tapeOf({}, 4)));
});

test('shared: all 13 bus events record once in order with mapped numeric rows', () => {
  const world = { time: 1.5 };
  init(world);
  const payloads = makePayloads();
  for (const kind of TAPE.kinds) emitKind(world, kind, payloads[kind]);
  for (const kind of TAPE.kinds) assert.equal(busListenerCount(world, kind), 1);
  const rows = tapeOf(world, 32);
  assert.equal(rows.length, 13);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    assert.equal(r.length, 8);
    assert.equal(r[0], i + 1);
    assert.equal(r[1], 15);
    assert.equal(r[2], i);
    for (let j = 0; j < 8; j++) assert.ok(Number.isInteger(r[j]) && Number.isFinite(r[j]));
  }
  assert.deepEqual([...rows[0]], [1, 15, 0, 1, 2, 9, 2, 1]);
  assert.deepEqual(rows[1].slice(0, 6), [2, 15, 1, 1, 2, 2]);
  assert.deepEqual([...rows[2]], [3, 15, 2, 3, 1, 4, 1, 0]);
  assert.deepEqual([...rows[3]], [4, 15, 3, 1, 2, 0, 1, 0]);
  assert.deepEqual(rows[6].slice(0, 5), [7, 15, 6, 1, 0]);
  assert.deepEqual([...rows[10]], [11, 15, 10, 1, 2, 3, 1, 0]);
  assert.deepEqual([...rows[11]], [12, 15, 11, 9, 0, 2, 1, 0]);
  const snap = snapshot(world);
  assert.equal(snap.t.length, 13);
  assert.equal(snap.t[0][0], 1);
  assert.equal(snap.t[12][0], 13);
});

test('shared: runs last, never vetoes/relays/mutates and dedupes payload objects', () => {
  const world = { time: 2 };
  init(world);
  const frozen = Object.freeze({ a: 1, q: 2, v: 5, e: 1, c: 0 });
  const res = busEmit(world, 'dmg', frozen);
  assert.equal(res.vetoed, false);
  assert.equal(res.payload, frozen);
  assert.equal(busListenerCount(world, 'dmg'), 1);
  assert.deepEqual([...tapeOf(world)[0].slice(3, 8)], [1, 2, 5, 1, 0]);
  const fx = Object.freeze({ k: 'catch', id: 3 });
  const res2 = busEmitFx(world, fx);
  assert.equal(res2.vetoed, false);
  assert.equal(res2.payload, fx);
  assert.equal(tapeOf(world).length, 2);
  const dup = { a: 1, q: 2, v: 3, e: 0, c: 0 };
  busEmit(world, 'dmg', dup);
  busEmit(world, 'dmg', dup);
  assert.equal(tapeOf(world).length, 3);
  assert.equal(tapeOf(world)[2][0], 3);

  const w2 = { time: 1 };
  init(w2);
  const relayed = { a: 7, q: 8, v: 3, e: 0, c: 0 };
  busOn(w2, 'dmg', () => relayed, { priority: PRIORITY.early });
  const res3 = busEmit(w2, 'dmg', { a: 1, q: 2, v: 1, e: 0, c: 0 });
  assert.equal(res3.vetoed, false);
  assert.equal(res3.payload, relayed);
  assert.deepEqual([...tapeOf(w2)[0].slice(3, 8)], [7, 8, 3, 0, 0]);
});

test('shared: roll-ledger caption attaches only when the ledger has entries', () => {
  const world = { time: 1.5 };
  init(world);
  busEmit(world, 'dmg', { a: 1, q: 2, v: 5, e: 1, c: 0 });
  assert.equal(tapeOf(world)[0].length, 8);
  recordRoll(world, 'accuracy', 0.42, 'hit');
  busEmit(world, 'dmg', { a: 1, q: 2, v: 6, e: 1, c: 0 });
  let rows = tapeOf(world);
  assert.equal(rows[1].length, 9);
  assert.equal(rows[1][8], 'accuracy');
  assert.equal(ledgerOf(world).tail().length, 1);
  recordRoll(world, 'a-very-long-roll-label-name', 0.5);
  busEmit(world, 'heal', { id: 1, v: 2, by: 1, kind: 'absorb' });
  rows = tapeOf(world);
  assert.equal(rows.at(-1).length, 9);
  assert.ok(rows.at(-1)[8].length <= 12);
  assert.equal(snapshot(world).t.at(-1).length, 9);
  assert.equal(ledgerOf(world).tail().length, 2);
});

test('shared: ring and snapshot caps, copies, size and empty state', () => {
  const world = { time: 0 };
  init(world);
  assert.equal(snapshot(world), undefined);
  assert.deepEqual([...tapeOf(world)], []);
  for (let i = 0; i < 40; i++) {
    world.time = i / 10;
    busEmit(world, 'dmg', { a: 1, q: 2, v: i + 1, e: 0, c: 0 });
  }
  const all = tapeOf(world, 100);
  assert.equal(all.length, 32);
  assert.equal(all[0][0], 9);
  assert.equal(all[31][0], 40);
  assert.equal(all[31][1], 39);
  assert.ok(Object.isFrozen(all) && Object.isFrozen(all[0]));
  assert.throws(() => {
    all[0][0] = 999;
  }, TypeError);
  const snap = snapshot(world);
  assert.equal(snap.t.length, 16);
  assert.equal(snap.t[0][0], 25);
  assert.equal(snap.t[15][0], 40);
  assert.ok(JSON.stringify(snap).length <= 2048);
  snap.t[0][0] = -1;
  assert.equal(snapshot(world).t[0][0], 25);
  assert.equal(tapeOf(world, 0).length, 0);
  assert.equal(tapeOf(null).length, 0);
  assert.equal(snapshot(null), undefined);
  tick(world);
  assert.equal(tapeOf(world, 32).length, 32);
});

test('shared: init resets state and keeps worlds isolated', () => {
  const a = { time: 1 };
  const b = { time: 1 };
  init(a);
  init(b);
  busEmit(a, 'dmg', { a: 1, q: 2, v: 1, e: 0, c: 0 });
  busEmit(b, 'heal', { id: 2, v: 3, by: 2, kind: 'absorb' });
  assert.equal(tapeOf(a).length, 1);
  assert.equal(tapeOf(b).length, 1);
  assert.equal(tapeOf(a)[0][2], 0);
  assert.equal(tapeOf(b)[0][2], 2);
  init(a);
  assert.deepEqual([...tapeOf(a)], []);
  assert.equal(snapshot(a), undefined);
  assert.equal(busListenerCount(a, 'dmg'), 1);
  busEmit(a, 'dmg', { a: 1, q: 2, v: 9, e: 0, c: 0 });
  assert.equal(tapeOf(a).length, 1);
  assert.equal(tapeOf(a)[0][0], 1);
  assert.equal(tapeOf(a)[0][5], 9);
  assert.equal(tapeOf(b).length, 1);
  assert.doesNotThrow(() => init(null));
  assert.doesNotThrow(() => busEmit({}, 'dmg', { a: 1 }));
  assert.deepEqual([...tapeOf({})], []);
});

test('shared: zero RNG, Date, DOM or world mutation', () => {
  const world = {
    time: 3,
    fx: [],
    rand() {
      throw new Error('rand called');
    },
  };
  init(world);
  const realNow = Date.now;
  const realRandom = Math.random;
  Date.now = () => {
    throw new Error('Date.now called');
  };
  Math.random = () => {
    throw new Error('Math.random called');
  };
  try {
    busEmit(world, 'dmg', { a: 1, q: 2, v: 4, e: 1, c: 1 });
    busEmitFx(world, { k: 'lvl', id: 1 });
    assert.equal(snapshot(world).t.length, 2);
    tick(world);
    assert.equal(tapeOf(world).length, 2);
    assert.deepEqual(world.fx, []);
    assert.deepEqual(Object.keys(world).sort(), ['fx', 'rand', 'time']);
  } finally {
    Date.now = realNow;
    Math.random = realRandom;
  }
});

function makeEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(),
    id: '',
    children: [],
    parentNode: null,
    style: {},
    listeners: {},
    _text: '',
    appendChild(c) {
      if (!c) return c;
      if (c.parentNode) c.parentNode.removeChild(c);
      c.parentNode = el;
      el.children.push(c);
      return c;
    },
    removeChild(c) {
      const i = el.children.indexOf(c);
      if (i >= 0) el.children.splice(i, 1);
      c.parentNode = null;
      return c;
    },
    addEventListener(type, fn) {
      (el.listeners[type] = el.listeners[type] || []).push(fn);
    },
    click() {
      for (const fn of el.listeners.click || []) fn({ preventDefault() {} });
    },
  };
  Object.defineProperty(el, 'textContent', {
    enumerable: true,
    get: () => el._text,
    set: v => {
      el._text = v == null ? '' : String(v);
      if (!el._text) el.children.length = 0;
    },
  });
  return el;
}

function makeDoc() {
  const hud = makeEl('div');
  hud.id = 'hud';
  return { hud, createElement: makeEl, getElementById: id => (id === 'hud' ? hud : null) };
}

function setDoc(doc) {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'document');
  const prev = globalThis.document;
  globalThis.document = doc;
  return () => {
    if (had) globalThis.document = prev;
    else delete globalThis.document;
  };
}

function collect(el, tag, out = []) {
  for (const c of el.children) {
    if (c.tagName === tag) out.push(c);
    collect(c, tag, out);
  }
  return out;
}

function rowLines(el) {
  return el.children
    .filter(c => c.tagName === 'DIV')
    .map(c => c.textContent)
    .filter(s => /^\d+\.\d /.test(s));
}

test('client: no document is a no-op', () => {
  const state = { id: 'w-nodoc', me: { id: 1 }, snap: { p: [] } };
  assert.doesNotThrow(() => {
    client.onSnapshot(state, { 'combat-tape': { t: [[1, 10, 0, 1, 2, 5, 1, 0]] } });
    assert.equal(client.panel(state), null);
  });
});

test('client: renders rows newest-first with names, values and caption, memoized', () => {
  const doc = makeDoc();
  const restore = setDoc(doc);
  try {
    const state = {
      id: 'w-panel',
      me: { id: 1 },
      snap: {
        p: [
          { id: 1, n: 'Ash' },
          { id: 2, n: 'Pidgey' },
        ],
      },
      send() {
        throw new Error('send called');
      },
    };
    Object.freeze(state);
    const frag = Object.freeze({
      'combat-tape': Object.freeze({
        t: Object.freeze([Object.freeze([1, 15, 0, 1, 2, 5, 1, 1]), Object.freeze([2, 16, 2, 2, 1, 3, 0, 0]), Object.freeze([3, 17, 0, 1, 2, 7, 0, 0, 'accuracy'])]),
      }),
    });
    Object.freeze(frag);
    client.onSnapshot(state, frag);
    const el = client.panel(state);
    assert.ok(el);
    assert.equal(el.id, 'feat-combat-tape');
    assert.equal(el.parentNode, doc.hud);
    assert.equal(doc.hud.children.length, 1);
    const lines = el.children.filter(c => c.tagName === 'DIV').map(c => c.textContent);
    assert.equal(lines[0], 'Combat Tape');
    assert.equal(lines.length, 5);
    assert.equal(lines[2], '1.7 DMG Ash>Pidgey -7 [accuracy]');
    assert.equal(lines[3], '1.6 HEAL Pidgey>Ash +3');
    assert.equal(lines[4], '1.5 DMG Ash>Pidgey -5 x1 crit');
    const firstChild = el.children[0];
    assert.equal(client.panel(state), el);
    assert.equal(el.children[0], firstChild);
    assert.equal(doc.hud.children.length, 1);
  } finally {
    restore();
  }
});

test('client: local filter and pause buttons never send', () => {
  const doc = makeDoc();
  const restore = setDoc(doc);
  try {
    let sent = 0;
    const state = {
      id: 'w-filter',
      me: { id: 1 },
      snap: { p: [{ id: 1, n: 'Ash' }] },
      send() {
        sent++;
      },
    };
    client.onSnapshot(state, {
      'combat-tape': {
        t: [
          [1, 10, 0, 1, 0, 5, 0, 0],
          [2, 11, 2, 0, 1, 4, 0, 0],
          [3, 12, 0, 1, 0, 6, 0, 0],
        ],
      },
    });
    const el = client.panel(state);
    assert.ok(el);
    assert.deepEqual(
      collect(el, 'BUTTON').map(b => b.textContent),
      ['Pause', 'All', 'DMG', 'HEAL'],
    );
    collect(el, 'BUTTON')
      .find(b => b.textContent === 'HEAL')
      .click();
    const healRows = rowLines(client.panel(state));
    assert.equal(healRows.length, 1);
    assert.match(healRows[0], /HEAL/);
    collect(client.panel(state), 'BUTTON')
      .find(b => b.textContent === 'All')
      .click();
    assert.equal(rowLines(client.panel(state)).length, 3);
    collect(client.panel(state), 'BUTTON')
      .find(b => b.textContent === 'Pause')
      .click();
    client.onSnapshot(state, { 'combat-tape': { t: [[9, 99, 0, 1, 0, 99, 0, 0]] } });
    assert.equal(rowLines(client.panel(state)).length, 3);
    assert.equal(sent, 0);
  } finally {
    restore();
  }
});

test('client: validates rows and stays silent on replay, menu, attract or missing me', () => {
  const doc = makeDoc();
  const restore = setDoc(doc);
  try {
    const state = { id: 'w-valid', me: { id: 1 }, snap: { p: [] } };
    client.onSnapshot(state, {
      'combat-tape': {
        t: [
          [1, 10, 0, 7, 8, 5, 1, 0, 'lbl'],
          [2, 10, 0, 7, 8],
          [3, 'x', 0, 7, 8, 5, 1, 0],
          [4, 10, 99, 7, 8, 5, 1, 0],
          [5, 10, 2, 7, 8, 5, 1, 0, 'x'.repeat(30)],
        ],
      },
    });
    const el = client.panel(state);
    assert.ok(el);
    const rows = rowLines(el);
    assert.equal(rows.length, 2);
    assert.match(rows[0], /#7>#8/);
    assert.match(rows[0], /\[xxxxxxxxxxxx\]$/);
    client.onSnapshot(state, { 'combat-tape': { t: [] } });
    assert.equal(client.panel(state), null);
    assert.equal(doc.hud.children.length, 0);
    client.onSnapshot(state, { 'combat-tape': { t: [[1, 10, 0, 1, 0, 1, 0, 0]] } });
    assert.ok(client.panel(state));
    const beforeReplay = rowLines(client.panel(state));
    client.onSnapshot({ ...state, replay: true }, { 'combat-tape': { t: [[9, 90, 0, 1, 0, 1, 0, 0]] } });
    assert.equal(client.panel({ ...state, replay: true }), null);
    assert.equal(doc.hud.children.length, 0);
    assert.ok(client.panel(state));
    assert.deepEqual(rowLines(client.panel(state)), beforeReplay);
    assert.equal(client.panel({ ...state, menu: true }), null);
    assert.equal(doc.hud.children.length, 0);
    assert.ok(client.panel(state));
    assert.equal(client.panel({ ...state, me: null }), null);
    assert.equal(doc.hud.children.length, 0);
    assert.equal(client.keys, undefined);
    assert.equal(client.drawWorld, undefined);
    assert.equal(client.drawHud, undefined);
    assert.equal(client.id, 'combat-tape');
    assert.equal(client.on, true);
  } finally {
    restore();
  }
});
