import test from 'node:test';
import assert from 'node:assert/strict';
import mod, { ID, UI, getCfg, readCfg, writeCfg, ensureDom, parseFragment, onSnapshot, drawHud, panel } from '../public/js/features/impact-stop.js';
import { COLORS } from '../public/js/tokens.js';

class MemStorage {
  constructor() {
    this.m = new Map();
  }
  getItem(k) {
    return this.m.has(k) ? this.m.get(k) : null;
  }
  setItem(k, v) {
    this.m.set(k, String(v));
  }
  removeItem(k) {
    this.m.delete(k);
  }
}

function makeEl(tag, text) {
  const el = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    id: '',
    className: '',
    style: {},
    dataset: {},
    attrs: {},
    children: [],
    parentNode: null,
    hidden: false,
    textContent: text || '',
    checked: false,
    value: '',
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
      return c;
    },
    insertBefore(c, ref) {
      c.parentNode = this;
      const i = this.children.indexOf(ref);
      if (i < 0) this.children.push(c);
      else this.children.splice(i, 0, c);
      return c;
    },
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    removeAttribute(k) {
      delete this.attrs[k];
    },
  };
  el.querySelector = function (sel) {
    if (sel.startsWith('#')) {
      const id = sel.slice(1);
      for (const c of this.children) {
        if (c.id === id) return c;
        if (c.querySelector) {
          const hit = c.querySelector(sel);
          if (hit) return hit;
        }
      }
      return null;
    }
    if (sel === '.actions') return this.children.find(c => c.className === 'actions') || null;
    return null;
  };
  return el;
}

function findById(root, id) {
  if (!root || !Array.isArray(root.children)) return null;
  for (const c of root.children) {
    if (c.id === id) return c;
    const hit = findById(c, id);
    if (hit) return hit;
  }
  return null;
}

function makeDocument() {
  const root = makeEl('div');
  root.dataset = {};
  const settings = makeEl('div');
  settings.id = 'settings';
  const box = makeEl('div');
  box.className = 'setBox';
  const actions = makeEl('div');
  actions.className = 'actions';
  box.appendChild(actions);
  settings.appendChild(box);
  root.appendChild(settings);
  const hud = makeEl('div');
  hud.id = 'hud';
  root.appendChild(hud);
  const doc = {
    documentElement: root,
    body: root,
    _box: box,
    _hud: hud,
    querySelector(sel) {
      if (sel === '#settings .setBox') return box;
      return null;
    },
    getElementById(id) {
      return findById(root, id);
    },
    createElement(tag) {
      return makeEl(tag);
    },
    createTextNode(t) {
      return { nodeType: 3, textContent: String(t) };
    },
  };
  return doc;
}

function makeWindow(events) {
  return {
    CustomEvent: class {
      constructor(type, init) {
        this.type = type;
        this.detail = init && init.detail;
      }
    },
    dispatchEvent(ev) {
      events.push(ev);
      return true;
    },
  };
}

function recordingCtx() {
  const ops = { rects: 0, texts: [] };
  return {
    ops,
    fillStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    fillRect() {
      ops.rects++;
    },
    fillText(t) {
      ops.texts.push(t);
    },
    measureText(t) {
      return { width: t.length * 6 };
    },
  };
}

test('default and malformed storage fall back to defaults', () => {
  delete globalThis.localStorage;
  assert.deepEqual(readCfg(), { on: true, mode: 'compose' });
  globalThis.localStorage = new MemStorage();
  localStorage.setItem('impactStop', '{broken');
  assert.deepEqual(readCfg(), { on: true, mode: 'compose' });
  localStorage.setItem('impactStop', JSON.stringify({ on: 'yes', mode: 'nope' }));
  assert.deepEqual(readCfg(), { on: true, mode: 'compose' });
  localStorage.setItem('impactStop', JSON.stringify({ on: false, mode: 'replace' }));
  assert.deepEqual(readCfg(), { on: false, mode: 'replace' });
  localStorage.removeItem('impactStop');
});

test('writeCfg persists, updates dataset, dispatches and sends once only in game', () => {
  globalThis.localStorage = new MemStorage();
  const doc = makeDocument();
  globalThis.document = doc;
  const events = [];
  globalThis.window = makeWindow(events);
  const sent = [];
  onSnapshot({ inGame: true, snap: { t: 1 }, now: 10, send: m => sent.push(m) }, {});
  assert.equal(writeCfg({ on: false, mode: 'replace' }), true);
  assert.deepEqual(getCfg(), { on: false, mode: 'replace' });
  assert.deepEqual(JSON.parse(localStorage.getItem('impactStop')), { on: false, mode: 'replace' });
  assert.equal(doc.documentElement.dataset.impactStop, 'off');
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'pk-impact-stop');
  assert.deepEqual(events[0].detail, { on: false, mode: 'replace' });
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { f: 'impact-stop', op: 'set', on: false, mode: 'replace' });
  assert.equal(writeCfg({ on: false, mode: 'replace' }), false);
  assert.equal(sent.length, 1);
  onSnapshot({ inGame: false, snap: { t: 2 }, send: m => sent.push(m) }, {});
  assert.equal(writeCfg({ on: true, mode: 'compose' }), true);
  assert.equal(doc.documentElement.dataset.impactStop, 'on');
  assert.equal(sent.length, 1);
  assert.equal(localStorage.length, undefined);
});

test('ensureDom injects one fieldset with expected ids and tokens; controls update cfg', () => {
  globalThis.localStorage = new MemStorage();
  const doc = makeDocument();
  globalThis.document = doc;
  onSnapshot({ inGame: false, snap: { t: 1 } }, {});
  ensureDom();
  ensureDom();
  const box = doc._box;
  const fs = doc.getElementById('feat-impact-stop-options');
  assert.ok(fs);
  assert.equal(fs.tagName, 'FIELDSET');
  assert.equal(box.children.filter(c => c.id === 'feat-impact-stop-options').length, 1);
  assert.ok(box.children.indexOf(fs) < box.children.indexOf(box.querySelector('.actions')));
  assert.equal(fs.style.background, COLORS.sunken);
  assert.equal(fs.style.border, `1px solid ${COLORS.trim}`);
  const cb = doc.getElementById('featImpactStopOn');
  const sel = doc.getElementById('featImpactStopMode');
  assert.ok(cb && sel);
  assert.equal(cb.type, 'checkbox');
  assert.deepEqual(
    sel.children.map(o => o.value),
    ['compose', 'replace'],
  );
  cb.checked = false;
  sel.value = 'replace';
  cb.onchange();
  assert.deepEqual(getCfg(), { on: false, mode: 'replace' });
  sel.value = 'compose';
  cb.checked = true;
  sel.onchange();
  assert.deepEqual(getCfg(), { on: true, mode: 'compose' });
});

test('remote fragment sync adopts once without sending and does not mutate state/f', () => {
  const doc = makeDocument();
  globalThis.document = doc;
  ensureDom();
  const sent = [];
  const f = { 'impact-stop': { s: [0, 1, 500, 3] } };
  const before = JSON.stringify(f);
  const state = { inGame: true, snap: { t: 10 }, now: 50, f, send: m => sent.push(m) };
  onSnapshot(state, f);
  assert.deepEqual(getCfg(), { on: false, mode: 'replace' });
  assert.equal(sent.length, 0);
  assert.equal(UI.left, 500);
  assert.equal(UI.count, 3);
  assert.equal(UI.has, true);
  assert.equal(doc.getElementById('featImpactStopOn').checked, false);
  assert.equal(doc.getElementById('featImpactStopMode').value, 'replace');
  onSnapshot(state, f);
  assert.equal(sent.length, 0);
  assert.equal(JSON.stringify(f), before);
  onSnapshot({ inGame: true, snap: { t: 11 }, f: { 'impact-stop': { s: [1, 0, 200, 1] } }, send: m => sent.push(m) }, {});
  assert.deepEqual(getCfg(), { on: true, mode: 'compose' });
  assert.equal(sent.length, 0);
});

test('HUD chip threshold, reduced motion, stale reset and malformed guards', () => {
  const frag = { 'impact-stop': { s: [1, 0, 400, 2] } };
  onSnapshot({ inGame: true, snap: { t: 20 }, settings: { motion: false } }, frag);
  const ctx = recordingCtx();
  drawHud(ctx, { me: { id: 1 }, W: 800, H: 600, settings: { motion: false }, inGame: true });
  assert.ok(ctx.ops.rects >= 3);
  assert.deepEqual(ctx.ops.texts, ['STOP']);
  const ctxMotion = recordingCtx();
  drawHud(ctxMotion, { me: { id: 1 }, W: 800, H: 600, settings: { motion: true } });
  assert.equal(ctxMotion.ops.rects, 0);
  const ctxNoMe = recordingCtx();
  drawHud(ctxNoMe, { me: null, W: 800, H: 600 });
  assert.equal(ctxNoMe.ops.rects, 0);
  const ctxZero = recordingCtx();
  onSnapshot({ inGame: true, snap: { t: 21 } }, { 'impact-stop': { s: [1, 0, 0, 1] } });
  drawHud(ctxZero, { me: { id: 1 }, W: 800, H: 600 });
  assert.equal(ctxZero.ops.rects, 0);
  onSnapshot({ inGame: true, snap: { t: 22 } }, frag);
  assert.equal(UI.left, 400);
  onSnapshot({ inGame: true, snap: { t: 5 } }, frag);
  assert.equal(UI.left, 0);
  assert.equal(UI.has, false);
  assert.equal(parseFragment(null), null);
  assert.equal(parseFragment({ 'impact-stop': { s: [1] } }), null);
  assert.equal(parseFragment({ 'impact-stop': { s: ['x', 0, 1, 1] } }), null);
  assert.doesNotThrow(() => drawHud(null, null));
  assert.doesNotThrow(() => onSnapshot(null, null));
  assert.doesNotThrow(() => drawHud({}, { me: {} }));
});

test('panel root is direct #hud child with overlay attr; degrade without document/state', () => {
  const doc = makeDocument();
  globalThis.document = doc;
  const state = { inGame: true, snap: { t: 30 }, f: { 'impact-stop': { s: [1, 0, 300, 2] } } };
  onSnapshot(state, state.f);
  const root = panel(state);
  assert.ok(root);
  assert.equal(root.id, 'feat-impact-stop');
  assert.equal(root.parentNode, doc._hud);
  assert.equal(root.attrs['data-feat-overlay'], '1');
  assert.equal(root.hidden, false);
  assert.ok(root.textContent.includes('compose'));
  assert.ok(root.textContent.includes('300'));
  assert.ok(root.textContent.includes('2'));
  assert.equal(root.tagName, 'DIV');
  assert.equal(panel(null), null);
  delete globalThis.document;
  assert.doesNotThrow(() => ensureDom());
  assert.equal(panel(state), null);
  assert.doesNotThrow(() => writeCfg({ on: true, mode: 'compose' }));
});

test('module shape has no keys hook and exports expected hooks', () => {
  assert.equal(mod.id, ID);
  assert.equal(ID, 'impact-stop');
  assert.equal(mod.on, true);
  assert.equal(typeof mod.onSnapshot, 'function');
  assert.equal(typeof mod.drawHud, 'function');
  assert.equal(typeof mod.panel, 'function');
  assert.equal('keys' in mod, false);
  assert.equal(mod.keys, undefined);
});
