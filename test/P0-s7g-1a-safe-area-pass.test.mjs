import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as mod from '../public/js/features/safe-area-pass.js';
const { initSafeArea, onSnapshot, panel } = mod;
import * as state from '../public/js/features/parts/safe-area-pass/state.js';
import * as hint from '../public/js/features/parts/safe-area-pass/rotate-hint.js';
import * as hooks from '../public/js/features/parts/safe-area-pass/hooks.js';

const src = rel => readFileSync(new URL('../public/js/features/' + rel, import.meta.url), 'utf8');

function makeEl(tag) {
  const el = {
    tag,
    _id: '',
    className: '',
    type: '',
    textContent: '',
    hidden: true,
    children: [],
    attrs: {},
    listeners: {},
    get id() {
      return this._id;
    },
    set id(v) {
      this._id = v;
      if (this._owner && v) this._owner._els.set(v, this);
    },
    style: {
      cssText: '',
      props: {},
      setProperty(k, val) {
        this.props[k] = val;
      },
    },
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    appendChild(c) {
      this.children.push(c);
      return c;
    },
    addEventListener(ev, fn) {
      (this.listeners[ev] = this.listeners[ev] || []).push(fn);
    },
    querySelector(sel) {
      const id = sel.startsWith('#') ? sel.slice(1) : sel;
      const walk = n => {
        for (const c of n.children || []) {
          if (c.id === id) return c;
          const hit = walk(c);
          if (hit) return hit;
        }
        return null;
      };
      return walk(this);
    },
    click() {
      for (const fn of this.listeners.click || []) fn();
    },
  };
  return el;
}

function makeDoc() {
  const _els = new Map();
  const root = makeEl('html');
  root._owner = { _els };
  const head = makeEl('head');
  const body = makeEl('body');
  const doc = {
    _els,
    documentElement: root,
    head,
    body,
    defaultView: null,
    createElement(tag) {
      const el = makeEl(tag);
      el._owner = doc;
      return el;
    },
    getElementById(id) {
      return _els.get(id) || null;
    },
  };
  root.appendChild(head);
  root.appendChild(body);
  return doc;
}

function makeWin(computed, opts = {}) {
  const listeners = {};
  const win = {
    innerWidth: opts.w ?? 400,
    innerHeight: opts.h ?? 800,
    coarse: opts.coarse ?? true,
    listeners,
    addEventListener(ev, fn) {
      (listeners[ev] = listeners[ev] || []).push(fn);
    },
    matchMedia(q) {
      return {
        matches: q.includes('coarse') ? win.coarse : false,
        addEventListener() {},
      };
    },
    getComputedStyle() {
      return computed;
    },
  };
  return win;
}

function resetST() {
  state.ST.initialized = false;
  state.ST.lastRefresh = 0;
  state.ST.lastKey = '';
  state.ST.currentInsets = state.zeroInsets();
  state.ST.latestState = null;
  state.ST.dismissedMemory = false;
  state.ST.boundWin = null;
  state.ST.boundHints = new WeakSet();
}

function withGlobals(doc, win, storage, fn) {
  const oldDoc = globalThis.document;
  const oldWin = globalThis.window;
  const oldStore = globalThis.sessionStorage;
  const oldUI = globalThis.UI;
  if (doc === undefined) delete globalThis.document;
  else globalThis.document = doc;
  if (win === undefined) delete globalThis.window;
  else globalThis.window = win;
  if (storage === undefined) delete globalThis.sessionStorage;
  else globalThis.sessionStorage = storage;
  try {
    return fn();
  } finally {
    if (oldDoc === undefined) delete globalThis.document;
    else globalThis.document = oldDoc;
    if (oldWin === undefined) delete globalThis.window;
    else globalThis.window = oldWin;
    if (oldStore === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = oldStore;
    if (oldUI === undefined) delete globalThis.UI;
    else globalThis.UI = oldUI;
  }
}

test('partition: old line ranges land in exactly one part and parts never import parent', () => {
  const st = src('parts/safe-area-pass/state.js');
  const rh = src('parts/safe-area-pass/rotate-hint.js');
  const hk = src('parts/safe-area-pass/hooks.js');
  const parent = src('safe-area-pass.js');

  assert.equal(st.includes('export const SAFE_CSS = `'), true);
  assert.equal(st.includes('export const ST = {'), true);
  assert.equal(st.includes('export function measureInsets'), true);
  assert.equal(rh.includes('export function loadDismissed'), true);
  assert.equal(rh.includes('export function updateHint'), true);
  assert.equal(hk.includes('export function initSafeArea'), true);
  assert.equal(hk.includes('export function onSnapshot'), true);

  assert.equal(hk.includes('SAFE_CSS'), false);
  assert.equal(rh.includes('measureInsets'), false);
  assert.equal(rh.includes('function initSafeArea'), false);
  assert.equal(hk.includes('function loadDismissed'), false);
  assert.equal(hk.includes('function ensureHint'), false);

  for (const part of [st, rh, hk]) {
    assert.equal(/safe-area-pass\.js['"]/.test(part), false);
    assert.equal(/import[^;]*\.\.\/safe-area-pass/.test(part), false);
  }
  assert.equal(/const SAFE_CSS/.test(parent), false);
  assert.equal(/function loadDismissed/.test(parent), false);
  assert.equal(/function initSafeArea/.test(parent), false);
  assert.equal(st.includes('function loadDismissed'), false);
  assert.equal(rh.includes('const ST = {'), false);
  assert.equal(hk.includes('const ST = {'), false);
});

test('exports: parent surface is exactly three named exports plus default with id/on/hooks', () => {
  assert.deepEqual(
    Object.keys(mod)
      .filter(k => k !== 'default')
      .sort(),
    ['initSafeArea', 'onSnapshot', 'panel'],
  );
  assert.equal(mod.default.id, 'safe-area-pass');
  assert.equal(mod.default.on, true);
  assert.equal(mod.default.onSnapshot, onSnapshot);
  assert.equal(mod.default.panel, panel);
  assert.equal(mod.initSafeArea, initSafeArea);
  assert.deepEqual(Object.keys(hooks).sort(), ['initSafeArea', 'onSnapshot', 'panel']);
  assert.equal(state.ID, 'safe-area-pass');
  assert.deepEqual(state.SIDES, ['top', 'right', 'bottom', 'left']);
  assert.equal(state.MAX_INSET, 64);
  assert.equal(state.REFRESH_MS, 500);
  assert.equal(state.NARROW_MAX, 900);
  assert.equal(state.DISMISS_KEY, 'rotateHintDismissed');
  assert.equal(state.ST.boundHints instanceof WeakSet, true);
});

test('ensureStyle/ensureProbe are idempotent by id and never duplicate nodes', () => {
  const doc = makeDoc();
  const s1 = state.ensureStyle(doc);
  const s2 = state.ensureStyle(doc);
  assert.ok(s1);
  assert.equal(s1, s2);
  assert.equal(s1.id, state.STYLE_ID);
  assert.equal(s1.textContent, state.SAFE_CSS);
  assert.equal(doc.head.children.filter(c => c.id === state.STYLE_ID).length, 1);

  const p1 = state.ensureProbe(doc);
  const p2 = state.ensureProbe(doc);
  assert.ok(p1);
  assert.equal(p1, p2);
  assert.equal(p1.id, state.PROBE_ID);
  assert.equal(p1.attrs['aria-hidden'], 'true');
  assert.equal(p1.style.cssText, state.PROBE_CSS);
  assert.equal(doc.body.children.filter(c => c.id === state.PROBE_ID).length, 1);
});

test('measureInsets/applyInsets clamp math and expose UI insets', () => {
  const doc = makeDoc();
  const win = makeWin({ paddingTop: '20px', paddingRight: '100px', paddingBottom: '12.345px', paddingLeft: '-5px' });
  const insets = state.measureInsets(doc, win);
  assert.deepEqual(insets, { top: 20, right: 64, bottom: 12.35, left: 0 });
  assert.deepEqual(state.copyInsets({ top: 999, right: -1, bottom: 'abc', left: undefined }), {
    top: 64,
    right: 0,
    bottom: 0,
    left: 0,
  });
  assert.equal(state.parsePx('8.5px'), 8.5);
  assert.equal(state.parsePx('bad'), 0);
  assert.equal(state.clampInset(0), 0);
  assert.equal(state.clampInset(63.999), 64);
  assert.equal(state.clampInset(1.236), 1.24);

  withGlobals(doc, win, undefined, () => {
    state.applyInsets(doc, insets);
    const props = doc.documentElement.style.props;
    assert.equal(props['--feat-sat'], '20px');
    assert.equal(props['--feat-sar'], '64px');
    assert.equal(props['--feat-sab'], '12.35px');
    assert.equal(props['--feat-sal'], '0px');
    assert.deepEqual(globalThis.UI.insets, insets);
  });
});

test('hint show/hide, GOT IT dismissal persistence and reload memory', () => {
  resetST();
  const doc = makeDoc();
  const computed = { paddingTop: '0px', paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px' };
  const win = makeWin(computed, { w: 400, h: 800, coarse: true });
  doc.defaultView = win;
  const store = new Map();
  const storage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      store.set(k, String(v));
    },
  };

  withGlobals(doc, win, storage, () => {
    assert.equal(hint.shouldShowHint(win), true);
    assert.equal(hint.shouldShowHint({ innerWidth: 1200, innerHeight: 800, matchMedia: () => ({ matches: true }) }), false);
    assert.equal(hint.shouldShowHint({ innerWidth: 400, innerHeight: 400, matchMedia: () => ({ matches: true }) }), false);
    assert.equal(initSafeArea(), true);
    const el = doc.getElementById(state.HINT_ID);
    assert.ok(el);
    assert.equal(el.hidden, false);
    assert.equal(el.attrs.role, 'status');
    assert.equal(el.attrs['aria-live'], 'polite');
    const btn = el.querySelector('#' + state.DISMISS_ID);
    assert.ok(btn);
    assert.equal(btn.textContent, 'GOT IT');
    assert.equal(btn.attrs['aria-label'], state.DISMISS_LABEL);
    assert.equal(btn.className, 'btn small');
    assert.equal(hint.ensureHint(doc), el);
    assert.equal(doc.body.children.filter(c => c.id === state.HINT_ID).length, 1);

    btn.click();
    assert.equal(el.hidden, true);
    assert.equal(store.get(state.DISMISS_KEY), '1');
    assert.equal(hint.loadDismissed(), true);

    // Simulated reload: memory flag cleared, storage survives.
    state.ST.dismissedMemory = false;
    assert.equal(hint.loadDismissed(), true);
    hint.updateHint(doc, win);
    assert.equal(el.hidden, true);
  });

  // Memory fallback when storage throws.
  resetST();
  const doc2 = makeDoc();
  const win2 = makeWin(computed, { w: 400, h: 800, coarse: true });
  doc2.defaultView = win2;
  const broken = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  withGlobals(doc2, win2, broken, () => {
    assert.equal(hint.loadDismissed(), false);
    hint.rememberDismissed();
    assert.equal(state.ST.dismissedMemory, true);
    assert.equal(hint.loadDismissed(), true);
    assert.equal(hint.shouldShowHint(win2), false);
  });
});

test('trigger: portrait coarse viewport shows hint, rotation refresh recomputes insets, panel never throws', () => {
  resetST();
  const doc = makeDoc();
  const computed = { paddingTop: '12px', paddingRight: '0px', paddingBottom: '8px', paddingLeft: '4px' };
  const win = makeWin(computed, { w: 400, h: 800, coarse: true });
  doc.defaultView = win;

  withGlobals(doc, win, undefined, () => {
    assert.equal(initSafeArea(), true);
    assert.equal(state.ST.initialized, true);
    assert.equal(state.ST.boundWin, win);
    assert.equal(doc.getElementById(state.HINT_ID).hidden, false);
    assert.equal(doc.documentElement.style.props['--feat-sat'], '12px');
    assert.deepEqual(state.ST.currentInsets, { top: 12, right: 0, bottom: 8, left: 4 });

    // Rotate to landscape: no hint, new viewport key refreshes insets.
    win.innerWidth = 800;
    win.innerHeight = 400;
    computed.paddingTop = '24px';
    computed.paddingLeft = '70px';
    assert.equal(win.listeners.resize.length >= 1, true);
    win.listeners.resize[0]();
    assert.equal(doc.getElementById(state.HINT_ID).hidden, true);
    assert.deepEqual(state.ST.currentInsets, { top: 24, right: 0, bottom: 8, left: 64 });
    assert.equal(doc.documentElement.style.props['--feat-sat'], '24px');
    assert.equal(doc.documentElement.style.props['--feat-sal'], '64px');

    onSnapshot({ me: null }, null);
    assert.deepEqual(state.ST.latestState, { me: null });
    assert.equal(panel({}), undefined);
    assert.deepEqual(state.ST.latestState, {});
    assert.equal(panel(null), undefined);
    assert.equal(panel(), undefined);
  });

  // No document/window at all: init returns false, panel still returns undefined and does not throw.
  resetST();
  withGlobals(undefined, undefined, undefined, () => {
    assert.equal(initSafeArea(), false);
    assert.equal(panel({ me: null }), undefined);
    assert.equal(panel(), undefined);
    assert.equal(onSnapshot(null, null), undefined);
  });
});
