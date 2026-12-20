import test from 'node:test';
import assert from 'node:assert/strict';
import baseFeature, { ERROR_HINTS, describeError, errorLabel, throttleOk, classifyLine, observeError } from '../public/js/features/input-errors.js';

let caseNo = 0;
const fresh = () => import('../public/js/features/input-errors.js?case=' + ++caseNo);

class El {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.id = '';
    this._text = '';
    this.attrs = {};
    this.style = {};
    this.listeners = {};
    this.nodeType = 1;
  }
  get firstChild() {
    return this.children[0] || null;
  }
  get textContent() {
    return this._text + this.children.map(c => c.textContent).join('');
  }
  set textContent(v) {
    this._text = String(v);
    this.children.length = 0;
  }
  appendChild(c) {
    if (c.parentNode && c.parentNode !== this) {
      const i = c.parentNode.children.indexOf(c);
      if (i >= 0) c.parentNode.children.splice(i, 1);
    }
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
    return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  click() {
    for (const fn of this.listeners.click || []) fn({ target: this });
    if (typeof this.onclick === 'function') this.onclick({ target: this });
  }
}

class Doc {
  constructor() {
    this.hud = new El(this, 'div');
    this.hud.id = 'hud';
    this.roots = [this.hud];
  }
  createElement(tag) {
    return new El(this, tag);
  }
  addRoot(el) {
    this.roots.push(el);
  }
  getElementById(id) {
    const visit = n => {
      if (n.id === id) return n;
      for (const c of n.children) {
        const hit = visit(c);
        if (hit) return hit;
      }
      return null;
    };
    for (const root of this.roots) {
      const hit = visit(root);
      if (hit) return hit;
    }
    return null;
  }
}

function find(node, pred) {
  if (!node) return null;
  if (pred(node)) return node;
  for (const c of node.children || []) {
    const hit = find(c, pred);
    if (hit) return hit;
  }
  return null;
}

function findAll(node, out = []) {
  if (!node) return out;
  out.push(node);
  for (const c of node.children || []) findAll(c, out);
  return out;
}

function buttonNamed(root, label) {
  return find(root, n => n.tagName === 'BUTTON' && n.textContent === label);
}

function deepFreeze(v) {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze(v[k]);
  }
  return v;
}

function makeState(now, toasts) {
  return deepFreeze({
    inGame: true,
    menu: false,
    replay: false,
    now,
    presentationQueue: {
      toast(m) {
        toasts.push(m);
      },
    },
  });
}

function stubStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      map.set(k, String(v));
    },
    removeItem: k => {
      map.delete(k);
    },
  };
}

function cleanupGlobals() {
  delete globalThis.document;
  delete globalThis.MutationObserver;
  delete globalThis.localStorage;
}

test('ERROR_HINTS rows are frozen, exact and bounded', () => {
  assert.equal(Object.isFrozen(ERROR_HINTS), true);
  assert.deepEqual(Object.keys(ERROR_HINTS).sort(), ['bad-input', 'duplicate-q', 'illegal', 'stale-epoch']);
  for (const code of Object.keys(ERROR_HINTS)) {
    const row = ERROR_HINTS[code];
    assert.equal(Object.isFrozen(row), true);
    assert.ok(row.title.length <= 28 && row.title.length > 0);
    assert.ok(row.hint.length <= 72 && row.hint.length > 0);
    assert.ok(['info', 'warn', 'mute'].includes(row.tone));
  }
  assert.equal(ERROR_HINTS['stale-epoch'].title, 'Respawned');
  assert.equal(ERROR_HINTS['stale-epoch'].hint, 'Old input was dropped after you respawned.');
  assert.equal(ERROR_HINTS['duplicate-q'].title, 'Already applied');
  assert.equal(ERROR_HINTS['bad-input'].hint, 'That key or command is not valid right now.');
  assert.equal(ERROR_HINTS.illegal.title, 'Not legal');
  assert.equal(ERROR_HINTS.illegal.hint, 'That action is not allowed in this state.');
});

test('describeError maps all codes, schema/unknown, fallback and malformed inputs', () => {
  for (const code of Object.keys(ERROR_HINTS)) {
    const row = ERROR_HINTS[code];
    assert.deepEqual(describeError(code), { code, title: row.title, hint: row.hint, tone: row.tone });
  }
  const schema = describeError('schema:bad-shape', { s: 'Missing move slot' });
  assert.equal(schema.code, 'illegal');
  assert.equal(schema.title, 'Action rejected');
  assert.equal(schema.hint, 'Missing move slot');
  assert.equal(schema.tone, 'warn');
  const oracle = describeError('oracle:cooldown', { text: 'x'.repeat(120) });
  assert.equal(oracle.title, 'Action rejected');
  assert.equal(oracle.hint, ERROR_HINTS.illegal.hint);
  const longHint = describeError('oracle:weird', { s: 'y'.repeat(70) });
  assert.equal(longHint.hint.length, 70);
  assert.equal(describeError('oracle:weird', { s: 'z'.repeat(81) }).hint, ERROR_HINTS.illegal.hint);
  assert.equal(describeError('mystery-code').title, 'Action rejected');
  assert.equal(describeError('__proto__').title, 'Action rejected');
  assert.equal(describeError('constructor').title, 'Action rejected');
  const obj = describeError({ t: 'err', c: 'oracle:forged', s: 'Forged slot op.' });
  assert.equal(obj.code, 'illegal');
  assert.equal(obj.title, 'Action rejected');
  assert.equal(obj.hint, 'Forged slot op.');
  assert.equal(describeError({ c: 'bad-input' }).hint, ERROR_HINTS['bad-input'].hint);
  for (const bad of [null, undefined, 7, true, '', '   ', {}, []]) {
    assert.deepEqual(describeError(bad), {
      code: 'unknown',
      title: 'Input ignored',
      hint: 'Something did not go through.',
      tone: 'mute',
    });
  }
});

test('errorLabel and classifyLine cover ERR_TEXT and variants', () => {
  assert.equal(errorLabel('stale-epoch'), 'stale-epoch');
  assert.equal(errorLabel('duplicate-q'), 'duplicate-q');
  assert.equal(errorLabel('bad-input'), 'bad-input');
  assert.equal(errorLabel('illegal'), 'illegal');
  assert.equal(errorLabel('schema:x'), 'illegal');
  assert.equal(errorLabel('other'), 'illegal');
  assert.equal(errorLabel('__proto__'), 'illegal');
  assert.equal(errorLabel(''), 'unknown');
  assert.equal(errorLabel(null), 'unknown');
  assert.equal(errorLabel(42), 'unknown');
  assert.equal(errorLabel({ t: 'err', c: 'illegal', s: 'Action not legal.' }), 'illegal');
  assert.equal(errorLabel({ t: 'err', s: 'Respawned: stale input dropped.' }), 'stale-epoch');
  assert.equal(errorLabel({}), 'unknown');
  assert.equal(classifyLine('Respawned: stale input dropped.'), 'stale-epoch');
  assert.equal(classifyLine('  respawned: stale input dropped.  '), 'stale-epoch');
  assert.equal(classifyLine('Input already applied.'), 'duplicate-q');
  assert.equal(classifyLine('INVALID INPUT IGNORED.'), 'bad-input');
  assert.equal(classifyLine('Input ignored'), 'bad-input');
  assert.equal(classifyLine('Action not legal.'), 'illegal');
  assert.equal(classifyLine('invalid action: stunned'), 'illegal');
  assert.equal(classifyLine('hello world'), null);
  assert.equal(classifyLine(''), null);
  assert.equal(classifyLine(null), null);
  assert.equal(classifyLine(123), null);
});

test('throttleOk boundary and non-finite guards', () => {
  assert.equal(throttleOk(0, -Infinity), true);
  assert.equal(throttleOk(1999, 0), false);
  assert.equal(throttleOk(2000, 0), true);
  assert.equal(throttleOk(0, 0), false);
  assert.equal(throttleOk(0, 0, 0), true);
  assert.equal(throttleOk(NaN, 0), false);
  assert.equal(throttleOk(100, NaN), true);
  assert.equal(throttleOk(100, 0, NaN), false);
});

test('panel shows throttled toast, coalesces count, overlays and expires', async () => {
  const doc = new Doc();
  globalThis.document = doc;
  globalThis.localStorage = stubStorage();
  const mod = await fresh();
  const toasts = [];
  const s0 = makeState(1000, toasts);
  const r = mod.observeError({ t: 'err', c: 'illegal', s: 'Action not legal.' }, s0);
  assert.equal(r, null);
  assert.deepEqual(toasts, ['Not legal: That action is not allowed in this state.']);
  const root = mod.default.panel(s0);
  assert.equal(root.id, 'feat-input-errors');
  assert.equal(root.parentNode, doc.hud);
  assert.match(root.textContent, /Input Errors/);
  assert.match(root.textContent, /Not legal — That action is not allowed in this state\. \(x1\)/);
  const overlay = find(root, n => n.getAttribute('data-feat-overlay') === '1');
  assert.ok(overlay);
  assert.equal(overlay.textContent, 'Not legal: That action is not allowed in this state.');
  assert.equal(overlay.id, 'feat-input-errors-overlay');
  for (const n of findAll(root)) {
    for (const v of Object.values(n.style)) {
      assert.doesNotMatch(String(v), /#[0-9a-fA-F]{3,8}\b/);
      assert.ok(!String(v).includes('fixed'));
    }
  }
  assert.equal(mod.default.panel(s0), root);
  const before = root.children.slice();
  assert.equal(mod.default.panel(s0), root);
  assert.deepEqual(root.children, before);
  const s1 = makeState(1500, toasts);
  mod.observeError({ t: 'err', c: 'illegal' }, s1);
  assert.equal(toasts.length, 1);
  const root2 = mod.default.panel(s1);
  assert.equal(root2, root);
  assert.match(root.textContent, /\(x2\)/);
  const s2 = makeState(1600, toasts);
  mod.observeError({ t: 'err', c: 'bad-input' }, s2);
  assert.equal(toasts.length, 1);
  assert.doesNotMatch(mod.default.panel(s2).textContent, /That key or command/);
  const s3 = makeState(4000, toasts);
  mod.default.onSnapshot(s3, {});
  assert.equal(
    find(mod.default.panel(s3), n => n.getAttribute('data-feat-overlay') === '1'),
    null,
  );
  assert.match(mod.default.panel(s3).textContent, /Not legal — /);
  cleanupGlobals();
});

test('mute and clear buttons toggle persistence and silence hints', async () => {
  const doc = new Doc();
  globalThis.document = doc;
  const storage = stubStorage({ pk_input_errors_v1: 'corrupt-value' });
  globalThis.localStorage = storage;
  const mod = await fresh();
  const toasts = [];
  const s0 = makeState(100, toasts);
  mod.observeError('bad-input', s0);
  assert.equal(toasts.length, 1);
  let root = mod.default.panel(s0);
  buttonNamed(root, 'Mute').click();
  assert.equal(storage.getItem('pk_input_errors_v1'), 'mute');
  root = mod.default.panel(s0);
  assert.match(root.textContent, /Input error hints are muted\./);
  assert.ok(buttonNamed(root, 'Unmute'));
  const s1 = makeState(5000, toasts);
  mod.observeError('stale-epoch', s1);
  assert.equal(toasts.length, 1);
  buttonNamed(root, 'Unmute').click();
  assert.equal(storage.getItem('pk_input_errors_v1'), 'on');
  root = mod.default.panel(s1);
  assert.ok(buttonNamed(root, 'Mute'));
  const s2 = makeState(9000, toasts);
  mod.observeError('stale-epoch', s2);
  assert.equal(toasts.length, 2);
  root = mod.default.panel(s2);
  buttonNamed(root, 'Clear').click();
  root = mod.default.panel(s2);
  assert.ok(!root.textContent.includes('(x'));
  assert.match(root.textContent, /Input Errors/);
  cleanupGlobals();

  const broken = {
    getItem() {
      throw new Error('denied');
    },
    setItem() {
      throw new Error('denied');
    },
  };
  globalThis.document = new Doc();
  globalThis.localStorage = broken;
  const mod2 = await fresh();
  const t2 = [];
  assert.doesNotThrow(() => mod2.observeError('illegal', makeState(10, t2)));
  assert.equal(t2.length, 1);
  cleanupGlobals();
});

test('chat observer binds lazily once and routes added/characterData lines', async () => {
  const doc = new Doc();
  const chat = new El(doc, 'div');
  chat.id = 'chatLog';
  doc.addRoot(chat);
  class MO {
    constructor(cb) {
      this.cb = cb;
      MO.instances.push(this);
    }
    observe(target, opts) {
      this.target = target;
      this.opts = opts;
    }
  }
  MO.instances = [];
  globalThis.document = doc;
  globalThis.MutationObserver = MO;
  globalThis.localStorage = stubStorage();
  const mod = await fresh();
  const toasts = [];
  const feat = mod.default;
  const s0 = makeState(100, toasts);
  feat.onSnapshot(s0, {});
  feat.onSnapshot(s0, {});
  assert.equal(MO.instances.length, 1);
  const obs = MO.instances[0];
  assert.equal(obs.target, chat);
  assert.equal(obs.opts.childList, true);
  assert.equal(obs.opts.characterData, true);
  obs.cb([{ addedNodes: [{ textContent: 'Respawned: stale input dropped.' }] }]);
  assert.deepEqual(toasts, ['Respawned: Old input was dropped after you respawned.']);
  const s1 = makeState(3000, toasts);
  feat.onSnapshot(s1, {});
  obs.cb([{ type: 'characterData', target: { textContent: 'Action not legal.' } }]);
  assert.equal(toasts.length, 2);
  assert.equal(toasts[1], 'Not legal: That action is not allowed in this state.');
  const root = feat.panel(s1);
  assert.match(root.textContent, /Respawned — Old input was dropped after you respawned\. \(x1\)/);
  assert.match(root.textContent, /Not legal — That action is not allowed in this state\. \(x1\)/);
  assert.equal(feat.keys, undefined);
  cleanupGlobals();
});

test('null, document-less and menu/replay paths never throw', () => {
  cleanupGlobals();
  assert.doesNotThrow(() => baseFeature.onSnapshot(null, {}));
  assert.doesNotThrow(() => baseFeature.onSnapshot({ menu: true }, {}));
  assert.doesNotThrow(() => baseFeature.onSnapshot({ inGame: true }, {}));
  assert.equal(baseFeature.panel(null), null);
  assert.equal(baseFeature.panel({ menu: true }), null);
  assert.equal(baseFeature.panel({ replay: true }), null);
  assert.equal(baseFeature.panel({ inGame: true }), null);
  assert.equal(observeError(null, null), null);
  assert.equal(observeError('__proto__', undefined), null);
  assert.equal(observeError({ t: 'err' }, null), null);
  const doc = new Doc();
  globalThis.document = doc;
  assert.equal(baseFeature.panel({ menu: true }), null);
  assert.equal(baseFeature.panel({ replay: true }), null);
  const root = baseFeature.panel({ inGame: true, now: 0 });
  assert.equal(root.id, 'feat-input-errors');
  globalThis.localStorage = {
    getItem() {
      throw new Error('no');
    },
    setItem() {
      throw new Error('no');
    },
  };
  assert.doesNotThrow(() => baseFeature.panel({ inGame: true }));
  cleanupGlobals();
});
