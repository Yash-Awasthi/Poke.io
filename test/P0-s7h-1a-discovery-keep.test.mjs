import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as mod from '../public/js/features/discovery-keep.js';
import * as model from '../public/js/features/parts/discovery-keep/model.js';
import * as store from '../public/js/features/parts/discovery-keep/store.js';
import * as hooks from '../public/js/features/parts/discovery-keep/hooks.js';
import * as hud from '../public/js/features/parts/discovery-keep/hud.js';
import * as panelPart from '../public/js/features/parts/discovery-keep/panel.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const featureDir = path.resolve(here, '../public/js/features');
const partDir = path.join(featureDir, 'parts/discovery-keep');
const partNames = ['model', 'store', 'hooks', 'hud', 'panel'];
const sources = Object.fromEntries(partNames.map(name => [name, fs.readFileSync(path.join(partDir, `${name}.js`), 'utf8')]));
const parentSource = fs.readFileSync(path.join(featureDir, 'discovery-keep.js'), 'utf8');

const symbols = {
  model: [
    'ID',
    'STORE_KEY',
    'CSS_ID',
    'ROOT_ID',
    'MAX_WORLDS',
    'MAX_DISC',
    'MAX_RELIC',
    'MAX_MYST',
    'MYST_MAX',
    'MAX_NAME',
    'FLASH_MS',
    'NOTE',
    'IDLE_TEXT',
    'UI',
    'ST',
    'CSS',
    'isObj',
    'hasOwn',
    'isInt',
    'emptyEntry',
    'emptyStore',
    'cleanArr',
    'unionArr',
    'sanitizeEntry',
    'hasPayload',
    'entryChanged',
    'mergeEntry',
    'arrEq',
    'entrySig',
    'sigOf',
  ],
  store: ['readStore', 'writeStore', 'keyFor', 'touchOrder', 'normalizeStore', 'reloadStore', 'curFor', 'readFrag', 'countOf', 'nameFor', 'writeEntry', 'saveOngoing'],
  hooks: ['onSnapshot'],
  hud: ['measureWidth', 'reducedMotion', 'drawHud'],
  panel: ['append', 'ensureDom', 'renderPanel', 'panel'],
};

test('parts partition old source once and never import parent', () => {
  for (const [part, names] of Object.entries(symbols)) {
    for (const name of names) {
      const re = new RegExp(`(?:^|\\n)\\s*(?:export\\s+)?(?:const|let|var|function)\\s+${name}\\b`, 'g');
      assert.equal((sources[part].match(re) || []).length, 1, `${part}: ${name}`);
      const all = Object.values(sources).reduce((n, src) => n + (src.match(re) || []).length, 0);
      assert.equal(all, 1, `duplicate ${name}`);
      assert.doesNotMatch(parentSource, new RegExp(`\\bfunction\\s+${name}\\b`));
    }
    assert.doesNotMatch(sources[part], /discovery-keep\.js/, `${part} imports parent`);
  }
  for (const name of ['model', 'hooks', 'hud', 'panel']) {
    assert.match(parentSource, new RegExp(`parts/discovery-keep/${name}\\.js`));
  }
  assert.equal((parentSource.match(/parts\/discovery-keep\//g) || []).length, 4);
});

test('parent export surface exact', () => {
  assert.deepEqual(Object.keys(mod).sort(), ['default', 'drawHud', 'onSnapshot', 'panel']);
  assert.equal(mod.onSnapshot, hooks.onSnapshot);
  assert.equal(mod.drawHud, hud.drawHud);
  assert.equal(mod.panel, panelPart.panel);
  assert.deepEqual(Object.keys(mod.default).sort(), ['drawHud', 'id', 'on', 'onSnapshot', 'panel']);
  assert.equal(mod.default.id, 'discovery-keep');
  assert.equal(mod.default.on, true);
  assert.equal(mod.default.onSnapshot, mod.onSnapshot);
  assert.equal(mod.default.drawHud, mod.drawHud);
  assert.equal(mod.default.panel, mod.panel);
});

function reset() {
  Object.assign(model.UI, {
    seed: 0,
    name: '',
    key: '',
    sentFor: null,
    sentKey: '',
    myId: null,
    lastSig: '',
    restoredFlashAt: -1e9,
    applied: false,
    counts: [0, 0, 0],
    entries: {},
    order: [],
    open: true,
    els: null,
    domSig: '',
  });
  Object.assign(model.ST, { lastState: null, lastCur: null, prevApplied: false, forgotSig: '' });
}

function makeMem(initial = {}) {
  const map = new Map(Object.entries(initial));
  const mem = {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
  globalThis.localStorage = mem;
  return mem;
}

test('store sanitises, merges, caps and keeps touch order', () => {
  reset();
  const d55 = Array.from({ length: 55 }, (_, i) => i);
  const r30 = Array.from({ length: 30 }, (_, i) => i);
  const raw = {
    v: 1,
    order: ['a', 'a', 'missing', 5, 'b', 'c', 'd', 'e'],
    e: {
      a: { d: d55, r: r30, m: [5, -2, 1, 3, 2, 1.5] },
      b: { d: [3, 3, 4, 2, 3.5, -1, '9', 7], r: 'no', m: [] },
      c: {},
      d: null,
      e: { d: [99], r: [99], m: [9] },
    },
  };
  let mem = makeMem({ [model.STORE_KEY]: JSON.stringify(raw) });
  const disk = store.readStore();
  assert.deepEqual(disk.order, ['a', 'b', 'c', 'd']);
  assert.equal(disk.e.a.d.length, 50);
  assert.deepEqual(disk.e.a.d.slice(0, 3), [0, 1, 2]);
  assert.equal(disk.e.a.r.length, 25);
  assert.deepEqual(disk.e.a.m, [3, 1, 3, 2]);
  assert.deepEqual(disk.e.b, { d: [3, 4, 2, 7], r: [], m: [] });
  assert.deepEqual(disk.e.c, { d: [], r: [], m: [] });
  assert.deepEqual(disk.e.d, { d: [], r: [], m: [] });
  assert.equal(Object.hasOwn(disk.e, 'e'), false);
  mem.setItem(model.STORE_KEY, '{bad');
  assert.deepEqual(store.readStore(), { v: 1, order: [], e: {} });
  mem.setItem(model.STORE_KEY, JSON.stringify({ v: 2, order: ['x'], e: { x: {} } }));
  assert.deepEqual(store.readStore(), { v: 1, order: [], e: {} });
  mem.removeItem(model.STORE_KEY);
  assert.deepEqual(store.readStore(), { v: 1, order: [], e: {} });

  reset();
  mem = makeMem();
  for (const [k, e] of [
    ['k1', { d: [1, 2], r: [3], m: [1] }],
    ['k2', { d: [2], r: [], m: [] }],
    ['k3', { d: [3], r: [4], m: [0] }],
    ['k4', { d: [], r: [], m: [] }],
  ])
    assert.equal(store.writeEntry(k, e), true);
  assert.deepEqual(model.UI.order, ['k1', 'k2', 'k3', 'k4']);
  assert.equal(store.writeEntry('k1', { d: [9], r: [], m: [] }), true);
  assert.deepEqual(model.UI.order, ['k2', 'k3', 'k4', 'k1']);
  assert.equal(store.writeEntry('k1', { d: [9], r: [], m: [] }), false);
  assert.equal(store.writeEntry('k5', { d: [5], r: [], m: [] }), true);
  assert.deepEqual(model.UI.order, ['k3', 'k4', 'k1', 'k5']);
  assert.equal(Object.hasOwn(model.UI.entries, 'k2'), false);
  const persisted = JSON.parse(mem.getItem(model.STORE_KEY));
  assert.deepEqual(persisted.order, ['k3', 'k4', 'k1', 'k5']);
  assert.deepEqual(persisted.e.k1, { d: [9], r: [], m: [] });

  assert.deepEqual(model.mergeEntry({ d: [1, 2, 3], r: [9], m: [3, 0] }, { d: [3, 4], r: [8], m: [1, 2, 0] }), { d: [1, 2, 3, 4], r: [9, 8], m: [3, 2] });
  assert.equal(model.mergeEntry({ d: d55 }, { d: [0, 1, 99] }).d.length, 50);
  assert.equal(model.entryChanged({ d: [1], r: [], m: [] }, { d: [1, 2], r: [], m: [] }), false);
  assert.equal(model.entryChanged({ d: [1], r: [], m: [] }, { d: [2], r: [], m: [] }), true);
  assert.deepEqual(model.cleanArr([3, 3, 1, 2, 2], 3, 0), [3, 1, 2]);
});

test('onSnapshot merges, restores on reconnect and resets flash state', () => {
  reset();
  const mem = makeMem();
  let sent = null;
  const s1 = {
    id: 1,
    now: 100,
    snap: { p: [{ id: 1, n: 'Ash' }] },
    f: { [model.ID]: { sd: 42, r: [[1, 1, 3, 1, 2]] } },
    me: { disc: [5, 2, 5, 3.5], relics: [7], myst: [1, 2, 4] },
    send() {
      throw new Error('unexpected first send');
    },
  };
  mod.onSnapshot(s1, s1.f);
  assert.equal(model.UI.seed, 42);
  assert.equal(model.UI.name, 'Ash');
  assert.equal(model.UI.key, '42|Ash');
  assert.equal(model.UI.applied, true);
  assert.deepEqual(model.UI.counts, [3, 1, 2]);
  assert.equal(model.UI.restoredFlashAt, 100);
  const key = model.UI.key;
  assert.deepEqual(model.UI.entries[key], { d: [5, 2], r: [7], m: [1, 2, 3] });
  assert.equal(JSON.parse(mem.getItem(model.STORE_KEY)).e[key].d[0], 5);

  const sOff = { ...s1, now: 200, f: { [model.ID]: { sd: 42, r: [[1, 0, 0, 0, 0]] } } };
  mod.onSnapshot(sOff, sOff.f);
  assert.equal(model.UI.applied, false);
  assert.equal(model.ST.prevApplied, false);
  mod.onSnapshot({ ...s1, now: 300 }, s1.f);
  assert.equal(model.UI.restoredFlashAt, 300);

  const s2 = {
    id: 2,
    now: 400,
    snap: { p: [{ id: 2, n: 'Ash' }] },
    f: { [model.ID]: { sd: 42, r: [[2, 1, 4, 2, 1]] } },
    me: { disc: [9], relics: [7, 8], myst: [0, 2] },
    send(msg) {
      sent = msg;
    },
  };
  mod.onSnapshot(s2, s2.f);
  assert.deepEqual(sent, { f: 'discovery-keep', op: 'restore', disc: [5, 2], relics: [7], myst: [1, 2, 3] });
  assert.deepEqual(model.UI.entries[key], { d: [5, 2, 9], r: [7, 8], m: [1, 2, 3] });

  reset();
  sent = null;
  const s3 = {
    id: 3,
    now: 500,
    snap: { p: [{ id: 3, n: 'Ash' }] },
    f: { [model.ID]: { sd: 42, r: [[3, 1, 3, 1, 3]] } },
    me: { disc: [], relics: [], myst: [] },
    send(msg) {
      sent = msg;
    },
  };
  mod.onSnapshot(s3, s3.f);
  assert.equal(model.UI.key, key);
  assert.deepEqual(sent, { f: model.ID, op: 'restore', disc: [5, 2, 9], relics: [7, 8], myst: [1, 2, 3] });
  assert.deepEqual(model.UI.entries[key], { d: [5, 2, 9], r: [7, 8], m: [1, 2, 3] });

  reset();
  mod.onSnapshot(null, null);
  mod.onSnapshot({ ...s1, me: null }, s1.f);
  assert.equal(model.UI.key, '');
  assert.deepEqual(model.UI.counts, [3, 1, 2]);
});

function makeDom() {
  class El {
    constructor(tag) {
      this.tagName = tag;
      this.children = [];
      this.attrs = {};
      this.style = {};
      this.listeners = {};
      this.id = '';
      this.className = '';
      this.disabled = false;
      this.type = '';
      this._text = '';
      Object.defineProperty(this, 'textContent', {
        get: () => this._text,
        set: v => {
          this._text = String(v);
        },
      });
    }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    }
    getAttribute(k) {
      return k in this.attrs ? this.attrs[k] : null;
    }
    appendChild(child) {
      this.children.push(child);
      child.parent = this;
      return child;
    }
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    }
    click() {
      for (const fn of this.listeners.click || []) fn();
    }
  }
  const head = new El('head');
  const body = new El('body');
  const hudEl = new El('div');
  hudEl.id = 'hud';
  const search = (node, pred) => {
    if (pred(node)) return node;
    for (const c of node.children) {
      const hit = search(c, pred);
      if (hit) return hit;
    }
    return null;
  };
  const document = {
    head,
    body,
    documentElement: body,
    createElement(tag) {
      return new El(tag);
    },
    getElementById(id) {
      if (id === 'hud') return hudEl;
      return search(head, n => n.id === id) || search(hudEl, n => n.id === id) || search(body, n => n.id === id);
    },
  };
  return { document, head, body, hud: hudEl };
}

test('panel renders counts, memoises and wires toggle and forget', () => {
  reset();
  const mem = makeMem();
  const dom = makeDom();
  const prevDoc = globalThis.document;
  globalThis.document = dom.document;
  try {
    const state = {
      id: 1,
      now: 50,
      snap: { p: [{ id: 1, n: 'Ash' }] },
      f: { [model.ID]: { sd: 7, r: [[1, 1, 2, 1, 2]] } },
      me: { disc: [4, 5], relics: [6], myst: [1] },
      send() {},
    };
    mod.onSnapshot(state, state.f);
    mod.panel(state);
    const root = dom.document.getElementById(model.ROOT_ID);
    assert.ok(root);
    assert.equal(root.getAttribute('aria-live'), 'polite');
    assert.ok(dom.document.getElementById(model.CSS_ID));
    const nodes = [];
    const walk = n => {
      nodes.push(n);
      n.children.forEach(walk);
    };
    walk(root);
    const text = nodes.map(n => n.textContent);
    assert.ok(text.includes('Discovery Keep'));
    assert.ok(text.includes(model.IDLE_TEXT));
    assert.ok(text.includes(model.NOTE));
    const seedEl = nodes.find(n => n.className === 'dk-line dk-seed');
    const savedEl = nodes.find(n => n.className === 'dk-line dk-saved');
    const liveEl = nodes.find(n => n.className === 'dk-line dk-live');
    const statusEl = nodes.find(n => n.className === 'dk-line dk-status');
    const forget = dom.document.getElementById('feat-keep-forget');
    assert.equal(seedEl.textContent, 'Seed 7 - Ash');
    assert.equal(savedEl.textContent, 'Saved: 2 sites, 1 relics, 1 mystery steps');
    assert.equal(liveEl.textContent, 'Live: 2 sites, 1 relics, 1 mystery steps');
    assert.equal(statusEl.textContent, 'Restored this session');
    assert.equal(forget.disabled, false);
    assert.equal(forget.textContent, 'Forget saved ledger');

    savedEl.textContent = 'sentinel';
    mod.panel(state);
    assert.equal(savedEl.textContent, 'sentinel');

    const state2 = { ...state, me: { disc: [4, 5, 9], relics: [6], myst: [1] } };
    mod.panel(state2);
    assert.equal(savedEl.textContent, 'Saved: 2 sites, 1 relics, 1 mystery steps');
    assert.equal(liveEl.textContent, 'Live: 3 sites, 1 relics, 1 mystery steps');

    const headEl = root.children[0];
    const toggle = headEl.children[1];
    const bodyEl = root.children[1];
    assert.equal(toggle.textContent, 'Hide');
    toggle.click();
    assert.equal(model.UI.open, false);
    assert.equal(toggle.textContent, 'Show');
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(bodyEl.style.display, 'none');
    toggle.click();
    assert.equal(model.UI.open, true);
    assert.equal(bodyEl.style.display, '');

    const key = model.UI.key;
    assert.equal(key, '7|Ash');
    forget.click();
    assert.equal(Object.hasOwn(model.UI.entries, key), false);
    assert.equal(model.UI.order.includes(key), false);
    assert.equal(forget.disabled, true);
    const disk = JSON.parse(mem.getItem(model.STORE_KEY));
    assert.equal(disk.order.includes(key), false);
    assert.equal(Object.hasOwn(disk.e, key), false);
    const forgotSig = key + '#' + model.entrySig(store.curFor(state2));
    assert.equal(model.ST.forgotSig, forgotSig);

    mod.onSnapshot(state2, state2.f);
    assert.equal(Object.hasOwn(model.UI.entries, key), false);
    assert.equal(model.ST.forgotSig, forgotSig);
    const state3 = { ...state2, me: { disc: [4, 5, 9, 10], relics: [6], myst: [1] } };
    mod.onSnapshot(state3, state3.f);
    assert.equal(model.ST.forgotSig, '');
    assert.deepEqual(model.UI.entries[key], { d: [4, 5, 9, 10], r: [6], m: [1] });
    assert.ok(mem.getItem(model.STORE_KEY).includes('10'));
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

function recCtx() {
  const ctx = {
    canvas: { width: 800, height: 600 },
    calls: [],
    measureText(text) {
      return { width: String(text).length * 7 };
    },
    save() {
      this.calls.push(['save']);
    },
    restore() {
      this.calls.push(['restore']);
    },
    fillRect(...a) {
      this.calls.push(['fillRect', ...a]);
    },
    strokeRect(...a) {
      this.calls.push(['strokeRect', ...a]);
    },
    fillText(...a) {
      this.calls.push(['fillText', ...a]);
    },
  };
  for (const prop of ['fillStyle', 'strokeStyle', 'lineWidth', 'font', 'textBaseline', 'textAlign', 'globalAlpha']) {
    let value;
    Object.defineProperty(ctx, prop, {
      enumerable: true,
      get() {
        return value;
      },
      set(v) {
        value = v;
        this.calls.push(['set', prop, v]);
      },
    });
  }
  return ctx;
}

test('drawHud draws strip and flashes with reduced-motion parity', () => {
  reset();
  makeMem();
  const prevDoc = globalThis.document;
  delete globalThis.document;
  try {
    const state = {
      id: 1,
      now: 100,
      snap: { p: [{ id: 1, n: 'Ash' }] },
      f: { [model.ID]: { sd: 5, r: [[1, 1, 2, 1, 1]] } },
      me: { disc: [4, 5], relics: [6], myst: [1] },
      send() {},
    };
    mod.onSnapshot(state, state.f);
    const ctx = recCtx();
    mod.drawHud(ctx, { ...state, now: 200 });
    const texts = ctx.calls.filter(c => c[0] === 'fillText').map(c => c[1]);
    assert.deepEqual(texts, ['KEPT 2s 1r 1m', 'KEEP RESTORED']);
    const alpha = ctx.calls.find(c => c[0] === 'set' && c[1] === 'globalAlpha')[2];
    assert.ok(Math.abs(alpha - (1 - 100 / model.FLASH_MS)) < 1e-9);
    assert.equal(ctx.calls.filter(c => c[0] === 'save').length, 1);
    assert.equal(ctx.calls.filter(c => c[0] === 'restore').length, 1);

    globalThis.document = { documentElement: { dataset: { motion: 'reduce' } } };
    const ctx2 = recCtx();
    mod.drawHud(ctx2, { ...state, now: 200 });
    assert.equal(ctx2.calls.find(c => c[0] === 'set' && c[1] === 'globalAlpha')[2], 1);

    const ctx3 = recCtx();
    mod.drawHud(ctx3, { ...state, now: 100 + model.FLASH_MS });
    assert.ok(!ctx3.calls.some(c => c[0] === 'fillText' && c[1] === 'KEEP RESTORED'));
    assert.ok(!ctx3.calls.some(c => c[0] === 'set' && c[1] === 'globalAlpha'));

    const tiny = recCtx();
    tiny.canvas = { width: 200, height: 100 };
    mod.drawHud(tiny, state);
    assert.equal(tiny.calls.length, 0);
    mod.drawHud(null, state);
    mod.drawHud(ctx, null);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
