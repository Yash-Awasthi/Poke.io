import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import contextHints, * as contextHintsNs from '../public/js/features/context-hints.js';
import keymapHelp, * as keymapHelpNs from '../public/js/features/keymap-help.js';
import { ID as HINT_ID, STORE_KEY, CHECK_MS, SHOW_MS, GAP_MS, QUEUE_MAX, HINTS, HINT_BY_ID, HINT_IDS, CHECK } from '../public/js/features/parts/context-hints/data.js';
import { UI as HINT_UI, CSS as HINT_CSS, hasDocument, parseStored, loadSeen } from '../public/js/features/parts/context-hints/state.js';
import { hideHint, showHint, enqueueHint, pumpQueue } from '../public/js/features/parts/context-hints/hooks.js';
import { ID as KEYMAP_ID, UI as KEYMAP_UI, KEY_SECTIONS, CSS_TEXT } from '../public/js/features/parts/keymap-help/data.js';
import { initTriggers } from '../public/js/features/parts/keymap-help/dom.js';
import { openKeymap, isF1, isEscape, isQuestion } from '../public/js/features/parts/keymap-help/hooks.js';

const SRC = 'public/js/features/';
const read = rel => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

class FakeEl {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.attrs = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.isConnected = true;
    this.id = '';
    this.className = '';
    this.textContent = '';
  }
  get parentElement() {
    return this.parentNode;
  }
  get firstChild() {
    return this.children[0] || null;
  }
  get firstElementChild() {
    return this.children[0] || null;
  }
  setAttribute(k, v) {
    this.attrs[k] = String(v);
    if (k === 'id') this.id = String(v);
  }
  getAttribute(k) {
    return this.attrs[k] ?? null;
  }
  appendChild(child) {
    if (!child) return child;
    if (child.isFragment) {
      for (const c of [...child.children]) this.appendChild(c);
      child.children = [];
      return child;
    }
    if (child.parentNode) {
      const i = child.parentNode.children.indexOf(child);
      if (i >= 0) child.parentNode.children.splice(i, 1);
    }
    child.parentNode = this;
    child.ownerDocument = this.ownerDocument;
    this.children.push(child);
    return child;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  dispatch(type, ev = {}) {
    const e = {
      target: this,
      preventDefault() {
        this.defaultPrevented = true;
      },
      ...ev,
    };
    for (const fn of this.listeners[type] || []) fn(e);
    return e;
  }
  click() {
    return this.dispatch('click');
  }
  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  blur() {
    const d = this.ownerDocument;
    if (d && d.activeElement === this) d.activeElement = null;
  }
  closest(sel) {
    const s = String(sel);
    let el = this;
    while (el) {
      if (s === '[hidden]' && el.hidden) return el;
      if (s === 'span' && el.tagName === 'SPAN') return el;
      if (s.includes('input') && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable === true || el.getAttribute('contenteditable') === 'true'))
        return el;
      el = el.parentNode;
    }
    return null;
  }
  find(pred) {
    for (const c of this.children) {
      if (pred(c)) return c;
      const hit = c.find(pred);
      if (hit) return hit;
    }
    return null;
  }
  findAll(pred, out = []) {
    for (const c of this.children) {
      if (pred(c)) out.push(c);
      c.findAll(pred, out);
    }
    return out;
  }
  querySelector(sel) {
    if (sel.startsWith('.')) return this.find(el => el.className.split(/\s+/).includes(sel.slice(1)));
    return null;
  }
}

class FakeDoc {
  constructor(opts = {}) {
    this.head = new FakeEl('head', this);
    this.documentElement = new FakeEl('html', this);
    this.body = new FakeEl('body', this);
    this.documentElement.appendChild(this.head);
    this.documentElement.appendChild(this.body);
    this.activeElement = null;
    if (opts.hud !== false) {
      this.hud = new FakeEl('div', this);
      this.hud.id = 'hud';
      this.body.appendChild(this.hud);
    }
    if (opts.menu !== false) {
      this.menu = new FakeEl('div', this);
      this.menu.id = 'menu';
      this.menu.hidden = true;
      this.body.appendChild(this.menu);
    }
    if (opts.settings !== false) {
      this.tools = new FakeEl('span', this);
      this.tools.id = 'tools';
      this.body.appendChild(this.tools);
      this.settings = new FakeEl('button', this);
      this.settings.id = 'menuSettingsBtn';
      this.tools.appendChild(this.settings);
    }
    if (opts.hudButton !== false) {
      this.hudBtn = new FakeEl('button', this);
      this.hudBtn.id = 'feat-keymap-open-hud';
      this.hudBtn.className = 'btn small';
      this.hud.appendChild(this.hudBtn);
    }
  }
  getElementById(id) {
    return this.documentElement.find(el => el.id === id) || null;
  }
  createElement(tag) {
    return new FakeEl(tag, this);
  }
  createDocumentFragment() {
    const f = new FakeEl('#fragment', this);
    f.isFragment = true;
    return f;
  }
}

class FakeStorage {
  constructor() {
    this.map = new Map();
  }
  getItem(k) {
    return this.map.has(k) ? this.map.get(k) : null;
  }
  setItem(k, v) {
    this.map.set(k, String(v));
  }
}

function withEnv(opts, fn) {
  const prevDoc = globalThis.document;
  const prevStorage = globalThis.localStorage;
  const doc = opts.document === null ? undefined : new FakeDoc(opts.doc || {});
  const storage = new FakeStorage();
  globalThis.document = doc;
  globalThis.localStorage = storage;
  try {
    return fn(doc, storage);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
  }
}

function resetHintUI() {
  HINT_UI.seen.clear();
  HINT_UI.pending.clear();
  HINT_UI.queue.length = 0;
  HINT_UI.current = null;
  HINT_UI.shownAt = 0;
  HINT_UI.nextAt = 0;
  HINT_UI.lastCheck = 0;
  HINT_UI.el = null;
  HINT_UI.timer = 0;
  HINT_UI.loaded = false;
  HINT_UI.styled = false;
}

function resetKeymapUI() {
  KEYMAP_UI.open = false;
  KEYMAP_UI.opener = null;
  KEYMAP_UI.lastState = null;
}

test('parts partition, import graph and default-only parent surfaces', () => {
  const files = {
    hintParent: read(`${SRC}context-hints.js`),
    hintData: read(`${SRC}parts/context-hints/data.js`),
    hintState: read(`${SRC}parts/context-hints/state.js`),
    hintHooks: read(`${SRC}parts/context-hints/hooks.js`),
    keyParent: read(`${SRC}keymap-help.js`),
    keyData: read(`${SRC}parts/keymap-help/data.js`),
    keyDom: read(`${SRC}parts/keymap-help/dom.js`),
    keyHooks: read(`${SRC}parts/keymap-help/hooks.js`),
  };
  assert.deepEqual(Object.keys(contextHintsNs), ['default']);
  assert.deepEqual(Object.keys(keymapHelpNs), ['default']);
  assert.equal(contextHints.id, 'context-hints');
  assert.equal(contextHints.on, true);
  assert.equal(typeof contextHints.panel, 'function');
  assert.equal(keymapHelp.id, 'keymap-help');
  assert.equal(keymapHelp.on, true);
  assert.equal(typeof keymapHelp.keys, 'function');
  assert.equal(typeof keymapHelp.panel, 'function');
  assert.equal((files.hintParent.match(/^export\b/gm) || []).length, 1);
  assert.equal((files.keyParent.match(/^export\b/gm) || []).length, 1);
  assert.match(files.hintParent, /export default \{ id: ID, on: true, panel \};/);
  assert.match(files.keyParent, /export default \{ id: ID, on: true, keys, panel \};/);
  for (const name of ['hintData', 'hintState', 'hintHooks', 'keyData', 'keyDom', 'keyHooks']) {
    assert.doesNotMatch(files[name], /from\s+['"][^'"]*(context-hints|keymap-help)\.js['"]/, name);
  }
  assert.doesNotMatch(files.hintData, /^import\b/m);
  assert.match(files.hintState, /from '\.\/data\.js'/);
  assert.doesNotMatch(files.hintState, /from '\.\/(state|hooks)\.js'/);
  assert.match(files.hintHooks, /from '\.\/data\.js'/);
  assert.match(files.hintHooks, /from '\.\/state\.js'/);
  assert.doesNotMatch(files.keyData, /^import\b/m);
  assert.match(files.keyDom, /from '\.\/data\.js'/);
  assert.doesNotMatch(files.keyDom, /from '\.\/hooks\.js'/);
  assert.match(files.keyHooks, /from '\.\/data\.js'/);
  assert.match(files.keyHooks, /from '\.\/dom\.js'/);
  const hintAll = [files.hintData, files.hintState, files.hintHooks].join('\n');
  const keyAll = [files.keyData, files.keyDom, files.keyHooks].join('\n');
  assert.equal((hintAll.match(/STORE_KEY = 'pk_hints_v1'/g) || []).length, 1);
  assert.equal((hintAll.match(/function nearRow\(/g) || []).length, 1);
  assert.equal((hintAll.match(/function initHints\(/g) || []).length, 1);
  assert.equal((keyAll.match(/KEY_SECTIONS = Object\.freeze/g) || []).length, 1);
  assert.equal((keyAll.match(/function buildDialog\(/g) || []).length, 1);
  assert.equal((keyAll.match(/function openKeymap\(/g) || []).length, 1);
  assert.equal((keyAll.match(/const UI = \{ open: false/g) || []).length, 1);
});

test('context-hints constants, near checks and stored parsing', () => {
  assert.equal(HINT_ID, 'context-hints');
  assert.equal(STORE_KEY, 'pk_hints_v1');
  assert.deepEqual([CHECK_MS, SHOW_MS, GAP_MS, QUEUE_MAX], [450, 6000, 9000, 3]);
  assert.deepEqual(
    HINTS.map(h => h.id),
    ['points', 'party', 'wild', 'lowhp', 'trainer', 'town', 'duel'],
  );
  assert.equal(HINT_BY_ID.wild.text, HINTS[2].text);
  assert.equal(HINT_IDS.size, 7);
  const mine = { id: 'me', x: 0, y: 0 };
  assert.equal(CHECK.wild({}, mine, [{ x: 259, y: 0, w: 1, d: 0 }]), true);
  assert.equal(CHECK.wild({}, mine, [{ x: 261, y: 0, w: 1, d: 0 }]), false);
  assert.equal(CHECK.trainer({}, mine, [{ x: 300, y: 0, np: [1, 2, 3, 0, 0] }]), true);
  assert.equal(CHECK.trainer({}, mine, [{ x: 301, y: 0, np: [1, 2, 3, 0, 0] }]), false);
  assert.deepEqual(parseStored('["points","party"]'), ['points', 'party']);
  assert.deepEqual(parseStored('{"seen":["points"]}'), ['points']);
  assert.deepEqual(parseStored('{"points":true,"town":false}'), ['points']);
  assert.deepEqual(parseStored('{broken'), []);
});

test('context-hints one-shot marking, toast timing and reload persistence', () => {
  resetHintUI();
  withEnv({}, (doc, storage) => {
    const state = {
      id: 'me',
      now: CHECK_MS,
      me: { pts: 1, dead: false, party: [], town: '' },
      snap: { p: [{ id: 'me', x: 0, y: 0, d: 0, mh: 100, hp: 100 }] },
    };
    assert.doesNotThrow(() => contextHints.panel(state));
    const el = doc.getElementById('feat-context-hint');
    const style = doc.getElementById('feat-hints-css');
    assert.ok(el && style);
    assert.equal(style.textContent, HINT_CSS);
    assert.equal(HINT_UI.current, 'points');
    assert.equal(el.hidden, false);
    assert.equal(el.getAttribute('data-hint-id'), 'points');
    assert.equal(el.textContent, HINT_BY_ID.points.text);
    assert.equal(storage.getItem(STORE_KEY), JSON.stringify(['points']));
    const hideAt = CHECK_MS + SHOW_MS;
    contextHints.panel({ ...state, now: hideAt });
    assert.equal(HINT_UI.current, null);
    assert.equal(el.hidden, true);
    assert.equal(HINT_UI.nextAt, hideAt + GAP_MS);
    HINT_UI.seen.clear();
    HINT_UI.loaded = false;
    storage.setItem(STORE_KEY, JSON.stringify(['points', 'bogus']));
    loadSeen();
    assert.deepEqual([...HINT_UI.seen], ['points']);
    assert.equal(storage.getItem(STORE_KEY), JSON.stringify(['points']));
    contextHints.panel({ ...state, now: hideAt + GAP_MS + CHECK_MS });
    assert.equal(HINT_UI.current, null);
    assert.equal(el.hidden, true);
  });
});

test('context-hints queue cap, gap, dead-player guard and missing document', () => {
  resetHintUI();
  assert.doesNotThrow(() => contextHints.panel(null));
  withEnv({ document: null }, () => {
    assert.equal(hasDocument(), false);
    assert.doesNotThrow(() => contextHints.panel({ id: 'me', me: {}, snap: { p: [] }, now: 0 }));
  });
  withEnv({}, (doc, storage) => {
    loadSeen();
    assert.equal(enqueueHint('party'), true);
    assert.equal(enqueueHint('wild'), true);
    assert.equal(enqueueHint('lowhp'), true);
    assert.equal(enqueueHint('trainer'), true);
    assert.deepEqual([...HINT_UI.queue], ['wild', 'lowhp', 'trainer']);
    assert.equal(HINT_UI.pending.has('party'), false);
    const state = {
      id: 'me',
      now: 0,
      me: { pts: 5, dead: false, party: [], town: '' },
      snap: { p: [{ id: 'me', x: 0, y: 0, d: 0, mh: 100, hp: 100 }] },
    };
    HINT_UI.nextAt = 1000;
    pumpQueue(state, 999);
    assert.equal(HINT_UI.current, null);
    pumpQueue(state, 1000);
    assert.equal(HINT_UI.current, 'wild');
    assert.equal(storage.getItem(STORE_KEY), JSON.stringify(['wild']));
    assert.equal(showHint('nope', state, 1000), false);
    assert.equal(enqueueHint('wild'), false);
    hideHint(2000);
    assert.equal(HINT_UI.nextAt, 2000 + GAP_MS);
    pumpQueue(state, 2001);
    assert.equal(HINT_UI.current, null);
    state.now = 2000 + GAP_MS;
    state.snap.p[0].d = 1;
    contextHints.panel(state);
    assert.equal(HINT_UI.current, 'lowhp');
    assert.deepEqual([...HINT_UI.queue], ['trainer']);
    assert.equal(HINT_UI.seen.has('points'), false);
    assert.equal(HINT_UI.lastCheck, 0);
    assert.equal(storage.getItem(STORE_KEY), JSON.stringify(['wild', 'lowhp']));
  });
});

test('keymap-help constants, lazy triggers, dialog and key handling', () => {
  resetKeymapUI();
  assert.equal(KEYMAP_ID, 'keymap-help');
  assert.deepEqual(
    KEY_SECTIONS.map(s => s.title),
    ['Movement', 'Combat', 'Catching', 'Panels', 'Activities'],
  );
  assert.equal(
    KEY_SECTIONS.reduce((n, s) => n + s.rows.length, 0),
    34,
  );
  assert.match(CSS_TEXT, /^#feat-keymap\{position:fixed;inset:0;/);
  assert.equal(isF1({ code: 'F1' }), true);
  assert.equal(isF1({ key: 'F1' }), true);
  assert.equal(isEscape({ key: 'Esc' }), true);
  assert.equal(isEscape({ code: 'Escape' }), true);
  assert.equal(isQuestion({ key: '?' }), true);
  assert.equal(isQuestion({ code: 'Slash', shiftKey: true }), true);
  assert.equal(isQuestion({ code: 'Slash' }), false);
  resetKeymapUI();
  withEnv({}, doc => {
    const hudBefore = doc.hud.children.length;
    assert.equal(initTriggers(), true);
    assert.equal(doc.getElementById('feat-keymap-css'), null);
    assert.equal(doc.getElementById('feat-keymap'), null);
    const menuBtn = doc.getElementById('feat-keymap-open-menu');
    assert.ok(menuBtn);
    assert.equal(menuBtn.className, 'btn small');
    assert.equal(menuBtn.textContent, 'KEYS (F1)');
    assert.equal(doc.getElementById('tools').children.includes(menuBtn), true);
    assert.equal(doc.hud.children.length, hudBefore);
    assert.equal(doc.hud.children[0], doc.hudBtn);
    assert.equal(initTriggers(), true);
    assert.equal(doc.getElementById('tools').findAll(e => e.id === 'feat-keymap-open-menu').length, 1);
    const st = { now: 1 };
    assert.doesNotThrow(() => keymapHelp.panel(st));
    assert.equal(KEYMAP_UI.lastState, st);
    assert.equal(doc.getElementById('feat-keymap-css').textContent, CSS_TEXT);
    assert.equal(doc.getElementById('feat-keymap'), null);
    menuBtn.focus();
    menuBtn.click();
    assert.equal(KEYMAP_UI.open, true);
    const dlg = doc.getElementById('feat-keymap');
    assert.ok(dlg);
    assert.equal(dlg.hidden, false);
    assert.equal(KEYMAP_UI.opener, menuBtn);
    assert.equal(doc.activeElement, doc.getElementById('feat-keymap-close'));
    const sections = dlg.findAll(e => e.tagName === 'SECTION');
    assert.equal(sections.length, 5);
    sections.forEach((sec, i) => {
      assert.equal(sec.children[0].textContent, KEY_SECTIONS[i].title);
      const dl = sec.children[1];
      assert.equal(dl.children.filter(c => c.tagName === 'DT').length, KEY_SECTIONS[i].rows.length);
      assert.equal(dl.children.filter(c => c.tagName === 'DD').length, KEY_SECTIONS[i].rows.length);
    });
    assert.equal(keymapHelp.keys(st, { code: 'F1', key: 'F1', repeat: true }), true);
    assert.equal(KEYMAP_UI.open, true);
    assert.equal(keymapHelp.keys(st, { code: 'F1', key: 'F1' }), true);
    assert.equal(KEYMAP_UI.open, false);
    assert.equal(dlg.hidden, true);
    assert.equal(doc.activeElement, menuBtn);
    assert.equal(keymapHelp.keys(st, { key: '?' }), true);
    assert.equal(KEYMAP_UI.open, true);
    assert.equal(keymapHelp.keys(st, { key: 'Escape' }), true);
    assert.equal(KEYMAP_UI.open, false);
    assert.equal(doc.activeElement, menuBtn);
    assert.equal(keymapHelp.keys(st, { code: 'Slash', shiftKey: true }), true);
    assert.equal(KEYMAP_UI.open, true);
    doc.getElementById('feat-keymap-close').click();
    assert.equal(KEYMAP_UI.open, false);
    assert.equal(dlg.hidden, true);
    assert.equal(keymapHelp.keys(st, { key: 'F1' }), true);
    dlg.click();
    assert.equal(KEYMAP_UI.open, false);
    assert.equal(keymapHelp.keys(st, { key: '?', ctrlKey: true }), false);
    assert.equal(KEYMAP_UI.open, false);
    assert.equal(keymapHelp.keys(st, { key: 'a' }), false);
    const input = doc.createElement('input');
    doc.activeElement = input;
    assert.equal(keymapHelp.keys(st, { key: 'F1' }), false);
    assert.equal(KEYMAP_UI.open, false);
    doc.activeElement = null;
    input.id = 'chatIn';
    assert.equal(keymapHelp.keys(st, { key: 'F1', target: input }), false);
    assert.equal(KEYMAP_UI.open, false);
    assert.doesNotThrow(() => keymapHelp.panel(null));
    assert.equal(KEYMAP_UI.lastState, null);
  });
  assert.doesNotThrow(() => {
    openKeymap();
    keymapHelp.panel(null);
  });
  assert.equal(keymapHelp.keys(null, { key: 'F1' }), false);
});
