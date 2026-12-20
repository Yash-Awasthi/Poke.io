// P2-E2-2b egg-gacha client tests: fragment parsing, caps, disabled guards, payloads, DOM text/memoisation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import mod, { onSnapshot, panel } from '../public/js/features/egg-gacha.js';
import { EGG_TIERS } from '../shared/eggs.js';
import { GACHA } from '../shared/features/egg-gacha.js';

class El {
  constructor(tag, doc) {
    this.tagName = String(tag).toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.style = {};
    this.listeners = {};
    this.id = '';
    this.className = '';
    this.disabled = false;
    this.type = '';
    this._text = '';
  }
  get textContent() {
    if (!this.children.length) return this._text;
    return this._text + this.children.map(c => c.textContent).join(' ');
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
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
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'id') this.id = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  click() {
    if (this.disabled) return;
    for (const fn of this.listeners.click || []) fn({ target: this });
  }
  all() {
    return [this, ...this.children.flatMap(c => c.all())];
  }
}

class Doc {
  constructor() {
    this.hud = new El('div', this);
    this.hud.id = 'hud';
  }
  createElement(tag) {
    return new El(tag, this);
  }
  getElementById(id) {
    return id === 'hud' ? this.hud : this.hud.all().find(n => n.id === id) || null;
  }
}

function withDoc(fn) {
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const doc = new Doc();
  globalThis.document = doc;
  try {
    return fn(doc);
  } finally {
    if (prev) Object.defineProperty(globalThis, 'document', prev);
    else delete globalThis.document;
  }
}

function reset() {
  onSnapshot(null, null);
}

function mkState(extra = {}) {
  const sent = [];
  const state = {
    id: 7,
    me: { id: 7 },
    inGame: true,
    now: 1000,
    snap: { t: 1000, p: [] },
    send(msg) {
      sent.push(msg);
    },
    ...extra,
  };
  return { state, sent };
}

function mkF(frag) {
  return { 'egg-gacha': frag };
}

function baseFrag(extra = {}) {
  return {
    t: 10,
    p: [
      [0, 2, 5],
      [1, 12, 12],
      [2, 7, 12],
    ],
    o: [
      [0, 70],
      [1, 25],
      [2, 5],
    ],
    b: [
      [0, 'pikachu', 0],
      [2, 'mew', 1],
    ],
    f: [0, 1, 1],
    n: 10,
    ...extra,
  };
}

const byClass = (root, cls) => root.all().filter(n => n.className.split(/\s+/).includes(cls));
const buttons = root => root.all().filter(n => n.tagName === 'BUTTON');
const pullBtn = (root, n) => buttons(root).find(b => b.getAttribute('data-size') === String(n));

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

test('module shape and shared sizes', () => {
  assert.equal(mod.id, 'egg-gacha');
  assert.equal(mod.on, true);
  assert.equal(typeof mod.onSnapshot, 'function');
  assert.equal(typeof mod.panel, 'function');
  assert.equal(mod.keys, undefined);
  assert.equal(mod.drawHud, undefined);
  assert.equal(mod.drawWorld, undefined);
  assert.deepEqual([...GACHA.sizes], [1, 5, 10]);
  assert.deepEqual(
    EGG_TIERS.map(t => t.n),
    ['Common', 'Uncommon', 'Rare'],
  );
});

test('renders tickets, odds, pity bars, featured, batch grid and memoises DOM', () => {
  reset();
  withDoc(doc => {
    const frag = baseFrag();
    const { state, sent } = mkState({
      snap: { t: 1000, p: [{ id: 7, x: 10, y: 10 }], species: { pikachu: 'Pikachu', mew: 'Mew' } },
      data: { species: { pikachu: 'Pikachu', mew: 'Mew' } },
    });
    state.f = mkF(frag);
    deepFreeze(frag);
    deepFreeze(state);
    onSnapshot(state, state.f);
    const root = panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-egg-gacha');
    assert.equal(root.parentNode, doc.hud);
    assert.equal(root.getAttribute('data-feat-overlay'), null);
    assert.equal(root.style.cssText.includes('fixed'), false);
    const text = root.textContent;
    for (const part of ['Tickets: 10', 'Pull at the Day-Care', '70%', '25%', '5%', 'Common', 'Uncommon', 'Rare', '2/5', '12/12', '7/12', 'Featured', 'Last batch', 'Pikachu', 'Mew', 'Shiny']) {
      assert.ok(text.includes(part), 'missing text ' + part);
    }
    const fills = byClass(root, 'feat-egg-gacha-pity-fill');
    assert.deepEqual(
      fills.map(f => f.style.cssText.match(/width:(\d+%)/)[1]),
      ['40%', '100%', '58%'],
    );
    assert.equal(byClass(root, 'feat-egg-gacha-cell').length, 2);
    assert.equal(pullBtn(root, 1).disabled, false);
    assert.equal(pullBtn(root, 5).disabled, false);
    assert.equal(pullBtn(root, 10).disabled, false);
    pullBtn(root, 5).click();
    pullBtn(root, 10).click();
    pullBtn(root, 1).click();
    assert.deepEqual(sent, [
      { f: 'egg-gacha', op: 'pull', n: 5 },
      { f: 'egg-gacha', op: 'pull', n: 10 },
      { f: 'egg-gacha', op: 'pull', n: 1 },
    ]);
    const child = root.children[0];
    assert.equal(panel(state), root);
    onSnapshot(state, state.f);
    assert.equal(panel(state), root);
    assert.equal(root.children[0], child);
    assert.equal(doc.hud.all().filter(n => n.id === 'feat-egg-gacha').length, 1);
    assert.equal(sent.length, 3);
    const stale = { ...mkState().state, f: {} };
    onSnapshot(stale, mkF(frag));
    assert.ok(panel(stale).textContent.includes('Tickets: 10'));
  });
});

test('ticket, size, near and missing-fragment guards block pulls', () => {
  reset();
  withDoc(() => {
    const { state, sent } = mkState();
    onSnapshot(state, mkF(baseFrag({ t: 4 })));
    let root = panel(state);
    assert.equal(pullBtn(root, 1).disabled, false);
    assert.equal(pullBtn(root, 5).disabled, true);
    assert.equal(pullBtn(root, 10).disabled, true);
    pullBtn(root, 1).click();
    pullBtn(root, 5).click();
    pullBtn(root, 10).click();
    assert.deepEqual(sent, [{ f: 'egg-gacha', op: 'pull', n: 1 }]);

    onSnapshot(state, mkF(baseFrag({ t: 0 })));
    root = panel(state);
    assert.ok(pullBtn(root, 1).disabled && pullBtn(root, 5).disabled && pullBtn(root, 10).disabled);

    onSnapshot(state, mkF(baseFrag({ near: false })));
    root = panel(state);
    assert.ok(pullBtn(root, 1).disabled && pullBtn(root, 5).disabled && pullBtn(root, 10).disabled);
    assert.ok(root.textContent.includes('Day-Care not nearby'));
    onSnapshot(state, mkF(baseFrag({ near: true })));
    root = panel(state);
    assert.equal(pullBtn(root, 1).disabled, false);

    reset();
    root = panel(state);
    assert.ok(root);
    assert.ok(root.textContent.includes('Tickets: 0'));
    assert.ok(buttons(root).every(b => b.disabled));
    assert.equal(buttons(root).length, 3);
    for (const b of buttons(root)) b.click();
    assert.equal(sent.length, 1);

    onSnapshot(state, mkF(baseFrag()));
    root = panel({ ...state, send: undefined });
    assert.ok(buttons(root).every(b => b.disabled));
  });
});

test('parses merged fragment rows, caps 8, ignores malformed rows and clamps bar width', () => {
  reset();
  withDoc(() => {
    const many = n => Array.from({ length: n }, (_, i) => [i % 3, i, 10]);
    const frag = {
      t: 12,
      p: [null, ['bad', 1, 2], [0, -1, 5], [0, 2, 0], [9, 1, 5], ...many(10)],
      o: [null, [0, 150], [9, 10], ['x', 10], ...Array.from({ length: 10 }, (_, i) => [i % 3, 30])],
      b: [null, [0, 123, 1], [0, '', 1], [0, 'pika', 2], [0, 'pika', 0], [1, 'pidgey', 1], ...Array.from({ length: 12 }, (_, i) => [i % 3, 'sp' + i, i % 2])],
      f: [1, 0, 1],
      n: 10,
    };
    onSnapshot({ id: 7, me: { id: 7 }, snap: { t: 1, p: [] } }, mkF(frag));
    const { state } = mkState();
    const root = panel(state);
    const pityRows = byClass(root, 'feat-egg-gacha-pity-row');
    assert.equal(pityRows.length, 8);
    assert.equal(byClass(root, 'feat-egg-gacha-odds-row').length, 8);
    assert.equal(byClass(root, 'feat-egg-gacha-cell').length, 8);
    assert.ok(root.textContent.includes('150%') === false);
    assert.ok(root.textContent.includes('sp0'));
    assert.ok(root.textContent.includes('sp7') === false);

    onSnapshot(state, mkF({ t: 3, p: [[0, 9, 5]], o: [[0, 50]], b: [], f: [1], n: 10 }));
    const clampRoot = panel(state);
    const fill = byClass(clampRoot, 'feat-egg-gacha-pity-fill')[0];
    assert.ok(fill.style.cssText.includes('width:100%'));
    assert.ok(clampRoot.textContent.includes('9/5'));
  });
});

test('batch grid expansion resets when batch signature changes', () => {
  reset();
  withDoc(() => {
    const { state } = mkState();
    const rows = Array.from({ length: 6 }, (_, i) => [i % 3, 'sp' + i, i % 2]);
    onSnapshot(state, mkF(baseFrag({ b: rows })));
    let root = panel(state);
    assert.equal(byClass(root, 'feat-egg-gacha-cell').length, 6);
    const fewer = byClass(root, 'feat-egg-gacha-expand')[0];
    assert.equal(fewer.textContent, 'Show fewer');
    assert.equal(fewer.getAttribute('aria-expanded'), 'true');
    fewer.click();
    root = panel(state);
    assert.equal(byClass(root, 'feat-egg-gacha-cell').length, 4);
    const expand = byClass(root, 'feat-egg-gacha-expand')[0];
    assert.equal(expand.textContent, 'Show all (6)');
    assert.equal(expand.getAttribute('aria-expanded'), 'false');
    onSnapshot(state, mkF(baseFrag({ b: rows })));
    root = panel(state);
    assert.equal(byClass(root, 'feat-egg-gacha-cell').length, 4);
    onSnapshot(
      state,
      mkF(
        baseFrag({
          b: [
            [0, 'pikachu', 0],
            [1, 'pidgey', 0],
            [2, 'mew', 1],
            [0, 'caterpie', 0],
            [1, 'ratta', 0],
          ],
        }),
      ),
    );
    root = panel(state);
    assert.equal(byClass(root, 'feat-egg-gacha-cell').length, 5);
    assert.equal(byClass(root, 'feat-egg-gacha-expand')[0].getAttribute('aria-expanded'), 'true');
  });
});

test('species fallback, null me, malformed snapshot and missing document never throw', () => {
  reset();
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  delete globalThis.document;
  try {
    assert.doesNotThrow(() => onSnapshot(undefined, undefined));
    assert.doesNotThrow(() => onSnapshot({ id: 1, me: null }, null));
    const { state } = mkState({ me: null });
    assert.equal(panel(state), null);
  } finally {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
  }
  withDoc(() => {
    const { state } = mkState({ me: null, snap: { t: 1, p: 'bad', sites: 'bad' } });
    onSnapshot(state, mkF({ t: '3', p: 'bad', o: null, b: 'bad', f: 'bad', n: 'bad' }));
    assert.doesNotThrow(() => panel(state));
    onSnapshot(state, mkF({ t: 'NaN' }));
    assert.doesNotThrow(() => panel(state));
    onSnapshot(state, mkF(baseFrag({ b: [[0, 'unknownmon', 0]], f: [0, 0, 0] })));
    const root = panel(state);
    assert.ok(root.textContent.includes('unknownmon'));
    assert.ok(!root.textContent.includes('Featured'));
  });
});

test('source avoids storage, clock, RNG, fixed positioning and profile writes', () => {
  const src = readFileSync(new URL('../public/js/features/egg-gacha.js', import.meta.url), 'utf8');
  assert.equal(/localStorage|sessionStorage/.test(src), false);
  assert.equal(/\bDate\b/.test(src), false);
  assert.equal(/Math\.random/.test(src), false);
  assert.equal(/position\s*:\s*fixed/.test(src), false);
  assert.equal(/profile\./.test(src), false);
});

test('panel never touches localStorage at runtime', () => {
  reset();
  const prev = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let touched = 0;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() {
      touched++;
      return undefined;
    },
  });
  try {
    withDoc(() => {
      const { state, sent } = mkState();
      onSnapshot(state, mkF(baseFrag()));
      panel(state);
      pullBtn(panel(state), 1).click();
      assert.equal(sent.length, 1);
    });
  } finally {
    if (prev) Object.defineProperty(globalThis, 'localStorage', prev);
    else delete globalThis.localStorage;
  }
  assert.equal(touched, 0);
});
