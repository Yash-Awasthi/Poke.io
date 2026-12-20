import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import mod, { CARD, formatSecs, runSummary, rankLine, onSnapshot, panel } from '../public/js/features/respawn-card.js';

class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.id = '';
    this.style = {};
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.listeners = {};
    this.hidden = false;
    this.className = '';
    this.type = '';
    this._text = '';
  }
  get textContent() {
    return this._text + this.children.map(c => c.textContent).join('');
  }
  set textContent(v) {
    this._text = String(v == null ? '' : v);
    this.children = [];
  }
  appendChild(c) {
    c.parentNode = this;
    this.children.push(c);
    return c;
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'id') this.id = String(v);
  }
  getAttribute(k) {
    return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
  }
  removeAttribute(k) {
    delete this.attrs[k];
  }
  addEventListener(t, fn) {
    (this.listeners[t] = this.listeners[t] || []).push(fn);
  }
  click() {
    let t = this;
    while (t) {
      for (const fn of t.listeners.click || []) fn({ target: this, preventDefault() {} });
      t = t.parentNode;
    }
  }
}

function makeDoc() {
  const body = new El('body');
  const hud = new El('div');
  hud.id = 'hud';
  body.appendChild(hud);
  const find = (el, id) => {
    if (el.id === id) return el;
    for (const c of el.children) {
      const hit = find(c, id);
      if (hit) return hit;
    }
    return null;
  };
  return { body, hud, createElement: tag => new El(tag), getElementById: id => find(body, id) };
}

function makeStore() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
  };
}

function findAct(el, act) {
  if (el.getAttribute && el.getAttribute('data-act') === act) return el;
  for (const c of el.children) {
    const hit = findAct(c, act);
    if (hit) return hit;
  }
  return null;
}

function alive(life, now = 0) {
  onSnapshot({ id: 'reset', inGame: true, life, now, me: { d: 0 } }, {});
}

function deepFreeze(o) {
  if (!o || typeof o !== 'object' || Object.isFrozen(o)) return o;
  Object.freeze(o);
  for (const k of Object.keys(o)) deepFreeze(o[k]);
  return o;
}

const LIFE = { t0: 1000, secsLive: 12.4, peak: 8, kos: 3, cats: 2, dist: 150, badges: 1 };

test('CARD and default export contract', () => {
  assert.equal(CARD.id, 'respawn-card');
  assert.equal(CARD.storeKey, 'pk_respawn_card_v1');
  assert.ok(Object.isFrozen(CARD));
  assert.equal(mod.id, 'respawn-card');
  assert.equal(mod.on, true);
  assert.equal(mod.onSnapshot, onSnapshot);
  assert.equal(mod.panel, panel);
});

test('formatSecs normal, invalid, negative and clamp', () => {
  assert.equal(formatSecs(0), '0m 0s');
  assert.equal(formatSecs(65), '1m 5s');
  assert.equal(formatSecs(65.9), '1m 5s');
  assert.equal(formatSecs(-4), '0m 0s');
  assert.equal(formatSecs(NaN), '0m 0s');
  assert.equal(formatSecs(Infinity), '0m 0s');
  assert.equal(formatSecs(CARD.maxSecs + 500), '16666m 39s');
});

test('runSummary math, secsLive preference and malformed life', () => {
  const s = runSummary(LIFE, 999999);
  assert.equal(s.valid, true);
  assert.equal(s.secs, 12.4);
  assert.equal(s.peak, 8);
  assert.equal(s.kos, 3);
  assert.equal(s.cats, 2);
  assert.equal(s.metres, 15);
  assert.equal(s.dist, 150);
  assert.equal(s.badges, 1);
  assert.equal(s.score, Math.round(8 * 1e9 + 3 * 1e6 + 2 * 1e3 + 15 / 10));
  assert.equal(s.line, 'Lv8 · 3 KO · 2 caught · 15 m · 0m 12s');
  assert.ok(Object.isFrozen(s));
  const fallback = runSummary({ t0: 1000, peak: -3, kos: -1, cats: NaN, dist: -20, badges: 2.9 }, 5000);
  assert.equal(fallback.secs, 4);
  assert.equal(fallback.peak, 1);
  assert.equal(fallback.kos, 0);
  assert.equal(fallback.cats, 0);
  assert.equal(fallback.dist, 0);
  assert.equal(fallback.metres, 0);
  assert.equal(fallback.badges, 2);
  assert.equal(runSummary(null, 10).valid, false);
  assert.equal(runSummary({}, 10).valid, false);
  assert.equal(runSummary({ t0: NaN }, 10).valid, false);
  assert.doesNotThrow(() => runSummary('bad', 10));
});

test('rankLine finds rows, handles duplicates, bad rows and absent lb', () => {
  const lb = [{ n: 'Misty', p: 12, m: 3 }, null, { n: 'Ash', p: 9.8, m: 2 }, { n: 'Ash', p: 1, m: 0 }, { n: 'Bad', p: 'nope' }];
  assert.deepEqual(rankLine(LIFE, lb, 'Ash'), { rank: 2, total: 3, row: { n: 'Ash', p: 9, m: 2 } });
  assert.deepEqual(rankLine(LIFE, lb, 'Nobody'), { rank: 0, total: 3, row: null });
  assert.deepEqual(rankLine(LIFE, null, 'Ash'), { rank: 0, total: 0, row: null });
  assert.deepEqual(rankLine(LIFE, 'bad', 'Ash'), { rank: 0, total: 0, row: null });
  assert.equal(rankLine(LIFE, lb, 7).rank, 0);
  const many = Array.from({ length: 12 }, (_, i) => ({ n: 'P' + i, p: i, m: 0 }));
  assert.equal(rankLine(LIFE, many, 'P11').total, 8);
  assert.equal(rankLine(LIFE, many, 'P11').rank, 12);
});

test('panel live card, overlay root, memoisation, toggle persistence', () => {
  const doc = makeDoc();
  const store = makeStore();
  globalThis.document = doc;
  globalThis.localStorage = store;
  alive(LIFE);
  const state = {
    id: 'me1',
    inGame: true,
    menu: false,
    replay: false,
    inDeath: false,
    now: 13400,
    life: LIFE,
    me: { n: 'Ash', d: 0 },
    snap: { lb: [] },
  };
  const root = panel(state);
  assert.equal(root.id, 'feat-respawn-card');
  assert.equal(root.parentNode, doc.hud);
  assert.equal(root.getAttribute('data-feat-overlay'), '1');
  assert.equal(root.hidden, false);
  const text = root.textContent;
  assert.ok(text.includes('Run card'));
  assert.ok(text.includes('Score ' + runSummary(LIFE, state.now).score));
  assert.ok(text.includes('Lv8 — 3 KO — 2 caught — 15 m — 1 badges'));
  assert.ok(text.includes('0m 12s'));
  assert.ok(text.includes('Hide run card'));
  const first = root.children[0];
  assert.equal(panel(state), root);
  assert.equal(root.children[0], first);
  findAct(root, 'hide').click();
  assert.equal(store.getItem(CARD.storeKey), 'off');
  assert.ok(root.textContent.includes('Run card: off — Show'));
  assert.ok(!root.textContent.includes('Hide run card'));
  assert.equal(root.getAttribute('data-feat-overlay'), '1');
  findAct(root, 'show').click();
  assert.equal(store.getItem(CARD.storeKey), 'on');
  assert.ok(root.textContent.includes('Hide run card'));
  assert.ok(!root.textContent.includes('Run card: off'));
});

test('panel dead summary, session rows, rank, frozen values and respawn reset', () => {
  const doc = makeDoc();
  const store = makeStore();
  globalThis.document = doc;
  globalThis.localStorage = store;
  const life = { t0: 2000, secsLive: 65, peak: 9, kos: 4, cats: 2, dist: 300, badges: 2 };
  const lb = [
    { n: 'Misty', p: 12, m: 3 },
    { n: 'Ash', p: 9, m: 2 },
    { n: 'Brock', p: 4, m: 1 },
    { n: 'Gary', p: 2, m: 1 },
  ];
  alive({ t0: 0, secsLive: 1, peak: 5 });
  const state = { id: 'me2', inGame: true, menu: false, replay: false, inDeath: true, now: 70000, life, me: { n: 'Ash', d: 1 }, snap: { lb } };
  onSnapshot(state, {});
  const root = panel(state);
  const text = root.textContent;
  assert.ok(text.includes('You fainted — Run summary'));
  assert.ok(text.includes('Score ' + runSummary(life, 70000).score));
  assert.ok(text.includes('Lv9 · 4 KO · 2 caught · 30 m · 1m 5s'));
  assert.ok(text.includes('Time: 1m 5s'));
  assert.ok(text.includes('Peak: Lv9'));
  assert.ok(text.includes('KOs: 4'));
  assert.ok(text.includes('Caught: 2'));
  assert.ok(text.includes('Distance: 30 m'));
  assert.ok(text.includes('Badges: 2'));
  assert.ok(text.includes('Session scores'));
  assert.ok(text.includes('Misty — 12 pts'));
  assert.ok(text.includes('Ash — 9 pts'));
  assert.ok(text.includes('Brock — 4 pts'));
  assert.ok(!text.includes('Gary — 2 pts'));
  assert.ok(text.includes('Session rank #2 of 4'));
  const own = findAct(root, 'hide') && root.children.find(c => c.className.includes('mine'));
  assert.ok(own && own.textContent.includes('Ash — 9 pts'));
  const state2 = { ...state, now: 999999, life: { ...life, secsLive: 100, peak: 99 } };
  onSnapshot(state2, {});
  panel(state2);
  assert.ok(root.textContent.includes('Peak: Lv9'));
  assert.ok(!root.textContent.includes('Lv99'));
  const next = { t0: 100000, secsLive: 1, peak: 5, kos: 0, cats: 0, dist: 0, badges: 0 };
  const state3 = { id: 'me2', inGame: true, menu: false, replay: false, inDeath: false, now: 101000, life: next, me: { n: 'Ash', d: 0 }, snap: { lb } };
  onSnapshot(state3, {});
  panel(state3);
  assert.ok(root.textContent.includes('Run card'));
  assert.ok(root.textContent.includes('Lv5 — 0 KO — 0 caught — 0 m — 0 badges'));
  assert.ok(!root.textContent.includes('Run summary'));
});

test('panel hides in menu, replay, outside game and with invalid life', () => {
  const doc = makeDoc();
  const store = makeStore();
  globalThis.document = doc;
  globalThis.localStorage = store;
  alive(LIFE);
  const base = { id: 'me3', inGame: true, menu: false, replay: false, inDeath: false, now: 2000, life: LIFE, me: { n: 'Ash', d: 0 }, snap: { lb: [] } };
  const root = panel(base);
  assert.equal(root.hidden, false);
  for (const patch of [{ menu: true }, { replay: true }, { inGame: false }, { life: {} }, { life: null }]) {
    const s = { ...base, ...patch };
    panel(s);
    assert.equal(root.hidden, true);
    assert.ok(!root.textContent.includes('Run card'));
  }
});

test('panel null state, document-less safety and no state or lb mutation', () => {
  const doc = makeDoc();
  const store = makeStore();
  globalThis.document = doc;
  globalThis.localStorage = store;
  alive(LIFE);
  const lb = [{ n: 'Ash', p: 3, m: 1 }];
  const state = deepFreeze({
    id: 'me4',
    inGame: true,
    menu: false,
    replay: false,
    inDeath: false,
    now: 3000,
    life: { ...LIFE },
    me: { n: 'Ash', d: 0 },
    snap: { lb },
  });
  const before = JSON.stringify(state);
  assert.doesNotThrow(() => {
    const root = panel(state);
    assert.ok(root);
    panel(null);
  });
  assert.equal(JSON.stringify(state), before);
  const saved = globalThis.document;
  globalThis.document = undefined;
  assert.doesNotThrow(() => panel(state));
  assert.doesNotThrow(() => panel(null));
  globalThis.document = saved;
});

test('module source uses tokens only and no fixed positioning or sends', () => {
  const src = fs.readFileSync(new URL('../public/js/features/respawn-card.js', import.meta.url), 'utf8');
  assert.ok(!/#[0-9a-f]{3,8}\b/i.test(src));
  assert.ok(!/position\s*:\s*fixed/i.test(src));
  assert.ok(!/\bsend\s*\(/.test(src));
  assert.ok(!/\bDate\b/.test(src));
  assert.ok(!/Math\.random/.test(src));
});
