import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as kb from '../public/js/features/keyboard-nav.js';
import * as tt from '../public/js/features/touch-targets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const PART_FILES = {
  'keyboard-nav': ['model.js', 'nav.js', 'skip.js', 'hooks.js'],
  'touch-targets': ['model.js', 'dom.js', 'audit.js', 'hooks.js'],
};
const partRel = (feature, file) => `public/js/features/parts/${feature}/${file}`;
const count = (src, needle) => src.split(needle).length - 1;

function matchesCompound(el, sel) {
  let s = sel.trim();
  const nots = [];
  s = s.replace(/:not\(([^)]+)\)/g, (_, inner) => {
    nots.push(inner);
    return '';
  });
  if (nots.some(n => matchesCompound(el, n))) return false;
  const tag = s.match(/^[a-zA-Z][\w-]*/);
  if (tag) {
    if (el.tagName !== tag[0].toUpperCase()) return false;
    s = s.slice(tag[0].length);
  }
  const re = /#([\w-]+)|\.([\w-]+)|\[([^\]]+)\]/g;
  let m;
  while ((m = re.exec(s))) {
    if (m[1] !== undefined) {
      if (el.id !== m[1]) return false;
    } else if (m[2] !== undefined) {
      if (!el.classList.contains(m[2])) return false;
    } else {
      const body = m[3];
      const eq = body.indexOf('=');
      if (eq < 0) {
        if (!el.hasAttribute(body.trim())) return false;
      } else {
        const name = body.slice(0, eq).trim();
        const want = body
          .slice(eq + 1)
          .trim()
          .replace(/^["']|["']$/g, '');
        if (el.getAttribute(name) !== want) return false;
      }
    }
  }
  return true;
}

function matchesSelector(el, selector) {
  return selector.split(',').some(part => {
    const seq = part.trim().split(/\s+/);
    if (!matchesCompound(el, seq[seq.length - 1])) return false;
    let cur = el.parentElement;
    for (let i = seq.length - 2; i >= 0; i--) {
      while (cur && !matchesCompound(cur, seq[i])) cur = cur.parentElement;
      if (!cur) return false;
      cur = cur.parentElement;
    }
    return true;
  });
}

function descendants(root) {
  const out = [];
  const walk = node => {
    for (const child of node.children) {
      out.push(child);
      walk(child);
    }
  };
  walk(root);
  return out;
}

function queryAll(nodes, selector) {
  return nodes.filter(el => matchesSelector(el, selector));
}

const R = (w, h, left = 0, top = 0) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h });

function makeEl(doc, tag, opts = {}) {
  const upper = tag.toUpperCase();
  const el = {
    nodeType: 1,
    tagName: upper,
    id: opts.id || '',
    className: opts.className || '',
    hidden: !!opts.hidden,
    disabled: !!opts.disabled,
    isContentEditable: !!opts.editable,
    style: { ...(opts.style || {}) },
    attrs: { ...(opts.attrs || {}) },
    dataset: {},
    children: [],
    parentElement: null,
    listeners: {},
    textContent: '',
    tabIndex: opts.tabIndex !== undefined ? opts.tabIndex : /^(BUTTON|A|INPUT|SELECT|TEXTAREA)$/.test(upper) ? 0 : -1,
    _rect: opts.rect === null ? null : opts.rect || R(10, 10),
    _rects: opts.rects,
    get firstChild() {
      return this.children[0] || null;
    },
    get isConnected() {
      let cur = this;
      while (cur) {
        if (cur === doc.body) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    getAttribute(name) {
      if (name === 'id') return this.id || null;
      if (name === 'class') return this.className || null;
      if (name.startsWith('data-')) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (Object.prototype.hasOwnProperty.call(this.dataset, key)) return this.dataset[key];
      }
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    hasAttribute(name) {
      return this.getAttribute(name) !== null;
    },
    setAttribute(name, value) {
      this.attrs[name] = String(value);
      if (name === 'id') this.id = String(value);
      if (name === 'class') this.className = String(value);
    },
    appendChild(child) {
      child.parentElement = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentElement = this;
      const i = ref ? this.children.indexOf(ref) : -1;
      if (i < 0) this.children.push(child);
      else this.children.splice(i, 0, child);
      return child;
    },
    remove() {
      if (!this.parentElement) return;
      const i = this.parentElement.children.indexOf(this);
      if (i >= 0) this.parentElement.children.splice(i, 1);
      this.parentElement = null;
    },
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSelector(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(selector) {
      return queryAll(descendants(this), selector);
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
    getBoundingClientRect() {
      return this._rect || R(0, 0);
    },
    getClientRects() {
      if (this._rects !== undefined) return this._rects;
      return this._rect ? [this._rect] : [];
    },
    focus() {
      doc.activeElement = this;
    },
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
  };
  if (el.hidden) el.attrs.hidden = '';
  if (el.disabled) el.attrs.disabled = '';
  if (opts.tabIndex !== undefined) el.attrs.tabindex = String(opts.tabIndex);
  el.classList = {
    add(name) {
      const set = new Set((el.className || '').split(/\s+/).filter(Boolean));
      set.add(name);
      el.className = [...set].join(' ');
    },
    remove(name) {
      const set = new Set((el.className || '').split(/\s+/).filter(Boolean));
      set.delete(name);
      el.className = [...set].join(' ');
    },
    contains(name) {
      return (el.className || '').split(/\s+/).includes(name);
    },
  };
  return el;
}

function makeEnv() {
  const doc = { nodeType: 9, listeners: {}, documentElement: null, head: null, body: null, activeElement: null, defaultView: null };
  const win = {
    listeners: {},
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
  };
  doc.defaultView = win;
  const root = makeEl(doc, 'html');
  const head = makeEl(doc, 'head');
  const body = makeEl(doc, 'body');
  root.appendChild(head);
  root.appendChild(body);
  doc.documentElement = root;
  doc.head = head;
  doc.body = body;
  doc.activeElement = body;
  doc.createElement = tag => makeEl(doc, tag);
  doc.getElementById = id => descendants(root).find(el => el.id === id) || null;
  doc.querySelectorAll = selector => queryAll(descendants(root), selector);
  doc.querySelector = selector => doc.querySelectorAll(selector)[0] || null;
  doc.addEventListener = (type, fn) => {
    (doc.listeners[type] ||= []).push(fn);
  };
  const el = (tag, opts) => makeEl(doc, tag, opts);
  const add = (parent, ...children) => {
    for (const child of children) parent.appendChild(child);
    return children[0] || null;
  };
  return { doc, win, el, add };
}

function useGlobals(env, extra = {}) {
  const keys = ['document', 'window', 'getComputedStyle', 'MutationObserver'];
  const saved = {};
  for (const k of keys) saved[k] = Object.prototype.hasOwnProperty.call(globalThis, k) ? globalThis[k] : undefined;
  globalThis.document = env.doc;
  globalThis.window = env.win;
  globalThis.getComputedStyle = el => ({ display: el.style && el.style.display === 'none' ? 'none' : 'block' });
  Object.assign(globalThis, extra);
  return () => {
    for (const k of keys) {
      if (saved[k] === undefined) delete globalThis[k];
      else globalThis[k] = saved[k];
    }
  };
}

test('parts partition, imports and public surfaces are exact', () => {
  const owned = [
    'public/js/features/keyboard-nav.js',
    'public/js/features/touch-targets.js',
    ...PART_FILES['keyboard-nav'].map(f => partRel('keyboard-nav', f)),
    ...PART_FILES['touch-targets'].map(f => partRel('touch-targets', f)),
  ].map(rel => ({ rel, src: read(rel) }));
  const markers = [
    [partRel('keyboard-nav', 'model.js'), "const CSS_ID = 'feat-kbnav-css';"],
    [partRel('keyboard-nav', 'model.js'), 'function chatTarget(t)'],
    [partRel('keyboard-nav', 'nav.js'), 'function activeElement()'],
    [partRel('keyboard-nav', 'nav.js'), 'function hudKey(ev, t)'],
    [partRel('keyboard-nav', 'skip.js'), 'function skipTarget()'],
    [partRel('keyboard-nav', 'skip.js'), 'function install()'],
    [partRel('keyboard-nav', 'hooks.js'), 'export function keys(state, ev)'],
    [partRel('keyboard-nav', 'hooks.js'), 'export function panel(state)'],
    [partRel('touch-targets', 'model.js'), "const STYLE_ID = 'feat-touch-css';"],
    [partRel('touch-targets', 'model.js'), 'const STYLE_TEXT = ['],
    [partRel('touch-targets', 'model.js'), 'const ROOTS = ['],
    [partRel('touch-targets', 'dom.js'), 'styleReady: false'],
    [partRel('touch-targets', 'dom.js'), 'function collectRoots(doc)'],
    [partRel('touch-targets', 'audit.js'), 'export function audit(root)'],
    [partRel('touch-targets', 'audit.js'), 'function bindObserver()'],
    [partRel('touch-targets', 'hooks.js'), 'export function initTouch()'],
    [partRel('touch-targets', 'hooks.js'), 'export function panel(state)'],
  ];
  for (const [rel, marker] of markers) {
    const target = owned.find(o => o.rel === rel);
    assert.equal(count(target.src, marker), 1, `${marker} once in ${rel}`);
    const feature = rel.includes('/keyboard-nav/') ? 'keyboard-nav' : 'touch-targets';
    const siblings = owned.filter(o => o.rel !== rel && (o.rel.includes(`/parts/${feature}/`) || o.rel.endsWith(`/features/${feature}.js`)));
    for (const other of siblings) assert.equal(count(other.src, marker), 0, `${marker} absent from ${other.rel}`);
  }
  const expectedImports = {
    'keyboard-nav/model.js': [],
    'keyboard-nav/nav.js': ['./model.js'],
    'keyboard-nav/skip.js': ['./model.js', './nav.js'],
    'keyboard-nav/hooks.js': ['./model.js', './nav.js', './skip.js'],
    'touch-targets/model.js': [],
    'touch-targets/dom.js': ['./model.js'],
    'touch-targets/audit.js': ['./dom.js', './model.js'],
    'touch-targets/hooks.js': ['./audit.js', './dom.js'],
  };
  for (const [feature, files] of Object.entries(PART_FILES)) {
    for (const file of files) {
      const rel = partRel(feature, file);
      const src = read(rel);
      const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map(m => m[1]).sort();
      assert.deepEqual(imports, expectedImports[`${feature}/${file}`], rel);
      assert.ok(!imports.some(s => s.includes(`../../${feature}.js`)), `${rel} never imports its parent`);
    }
  }
  assert.deepEqual(Object.keys(kb).sort(), ['default', 'keys', 'panel']);
  assert.equal(kb.default.id, 'keyboard-nav');
  assert.equal(kb.default.on, true);
  assert.equal(kb.default.keys, kb.keys);
  assert.equal(kb.default.panel, kb.panel);
  assert.equal(kb.keys.length, 2);
  assert.equal(kb.panel.length, 1);
  assert.deepEqual(Object.keys(tt).sort(), ['audit', 'default', 'initTouch', 'panel']);
  assert.equal(tt.default.id, 'touch-targets');
  assert.equal(tt.default.on, true);
  assert.equal(tt.default.panel, tt.panel);
  assert.equal(tt.audit.length, 1);
  assert.equal(tt.initTouch.length, 0);
  assert.equal(tt.panel.length, 1);
  assert.equal(kb.keys(null, null), false);
  assert.doesNotThrow(() => kb.panel(null));
  assert.doesNotThrow(() => tt.panel(null));
  const savedDoc = globalThis.document;
  delete globalThis.document;
  try {
    assert.equal(tt.initTouch(), false);
  } finally {
    if (savedDoc !== undefined) globalThis.document = savedDoc;
  }
});

test('keyboard-nav dialog, menu, hud and editable guard behave identically', () => {
  {
    const env = makeEnv();
    const restore = useGlobals(env);
    try {
      const dialog = env.el('div', { attrs: { role: 'dialog' } });
      const b1 = env.el('button');
      const b2 = env.el('button');
      const b3 = env.el('button');
      env.add(dialog, b1, b2, b3);
      env.add(env.doc.body, dialog);
      env.doc.activeElement = b1;
      const press = (key, extra = {}) => kb.keys(null, { key, target: env.doc.activeElement, ...extra });
      assert.equal(press('ArrowRight'), true);
      assert.equal(env.doc.activeElement, b2);
      assert.equal(press('ArrowDown'), true);
      assert.equal(env.doc.activeElement, b3);
      assert.equal(press('ArrowDown'), true);
      assert.equal(env.doc.activeElement, b1);
      assert.equal(press('End'), true);
      assert.equal(env.doc.activeElement, b3);
      assert.equal(press('ArrowLeft'), true);
      assert.equal(env.doc.activeElement, b2);
      assert.equal(press('Home'), true);
      assert.equal(env.doc.activeElement, b1);
      assert.equal(press('ArrowUp'), true);
      assert.equal(env.doc.activeElement, b3);
      assert.equal(press('Tab'), true);
      assert.equal(env.doc.activeElement, b1);
      assert.equal(press('Tab', { shiftKey: true }), true);
      assert.equal(env.doc.activeElement, b3);
      assert.equal(press('ArrowRight', { ctrlKey: true }), false);
      assert.equal(env.doc.activeElement, b3);
      assert.equal(press('x'), false);
      assert.equal(env.doc.activeElement, b3);
      env.doc.activeElement = env.doc.body;
      assert.equal(press('ArrowRight'), true);
      assert.equal(env.doc.activeElement, b1);
      const input = env.el('input', { attrs: { type: 'text' } });
      env.add(dialog, input);
      env.doc.activeElement = input;
      assert.equal(press('ArrowRight'), false);
      assert.equal(env.doc.activeElement, input);
    } finally {
      restore();
    }
  }
  {
    const env = makeEnv();
    const restore = useGlobals(env);
    try {
      const menu = env.el('div', { id: 'menu' });
      const wrap = env.el('div', { className: 'actions3' });
      const m1 = env.el('button');
      const m2 = env.el('button');
      const m3 = env.el('button');
      env.add(wrap, m1, m2, m3);
      env.add(menu, wrap);
      env.add(env.doc.body, menu);
      env.doc.activeElement = m1;
      const press = key => kb.keys(null, { key, target: env.doc.activeElement });
      assert.equal(press('ArrowRight'), true);
      assert.equal(env.doc.activeElement, m2);
      assert.equal(press('End'), true);
      assert.equal(env.doc.activeElement, m3);
      assert.equal(press('ArrowDown'), true);
      assert.equal(env.doc.activeElement, m1);
      assert.equal(press('ArrowUp'), true);
      assert.equal(env.doc.activeElement, m3);
      assert.equal(press('Home'), true);
      assert.equal(env.doc.activeElement, m1);
      env.doc.activeElement = env.doc.body;
      assert.equal(press('ArrowRight'), false);
      assert.equal(env.doc.activeElement, env.doc.body);
    } finally {
      restore();
    }
  }
  {
    const env = makeEnv();
    const restore = useGlobals(env);
    try {
      const tools = env.el('div', { id: 'tools' });
      const t1 = env.el('button');
      const t2 = env.el('button');
      const t3 = env.el('button');
      env.add(tools, t1, t2, t3);
      env.add(env.doc.body, tools);
      env.doc.activeElement = t1;
      const press = key => kb.keys(null, { key, target: env.doc.activeElement });
      assert.equal(press('ArrowRight'), true);
      assert.equal(env.doc.activeElement, t2);
      assert.equal(press('End'), true);
      assert.equal(env.doc.activeElement, t3);
      assert.equal(press('ArrowLeft'), true);
      assert.equal(env.doc.activeElement, t2);
      assert.equal(press('Home'), true);
      assert.equal(env.doc.activeElement, t1);
      const input = env.el('input', { attrs: { type: 'text' } });
      env.add(env.doc.body, input);
      env.doc.activeElement = input;
      assert.equal(press('ArrowRight'), false);
      assert.equal(env.doc.activeElement, input);
    } finally {
      restore();
    }
  }
});

test('keyboard-nav skip link installs once and focuses the first control', () => {
  const env = makeEnv();
  const restore = useGlobals(env);
  try {
    const tools = env.el('div', { id: 'tools' });
    env.add(env.doc.body, tools);
    const menu = env.el('div', { id: 'menu' });
    const wrap = env.el('div', { className: 'actions3' });
    const m1 = env.el('button');
    const m2 = env.el('button');
    env.add(wrap, m1, m2);
    env.add(menu, wrap);
    env.add(env.doc.body, menu);
    assert.doesNotThrow(() => kb.panel(null));
    assert.doesNotThrow(() => kb.panel({}));
    const links = env.doc.querySelectorAll('.feat-kbnav-skip');
    assert.equal(links.length, 1);
    const link = links[0];
    assert.equal(link.textContent, 'Skip to controls');
    assert.equal(link.getAttribute('href'), '#menu');
    assert.equal(link.getAttribute('data-kbnav-skip'), '1');
    assert.equal(env.doc.querySelectorAll('#feat-kbnav-css').length, 1);
    assert.equal(env.doc.documentElement.getAttribute('data-kbnav'), '1');
    assert.equal(tools.getAttribute('data-kbnav-group'), '1');
    let prevented = false;
    link.listeners.click[0]({
      preventDefault() {
        prevented = true;
      },
    });
    assert.equal(prevented, true);
    assert.equal(env.doc.activeElement, m1);
  } finally {
    restore();
  }
});

test('touch-targets audit respects threshold, gap, cleanup and coarse gating', () => {
  const env = makeEnv();
  let coarse = false;
  const mq = {
    listeners: {},
    get matches() {
      return coarse;
    },
    addEventListener(type, fn) {
      (this.listeners[type] ||= []).push(fn);
    },
  };
  const win = env.win;
  let mediaCalls = 0;
  win.matchMedia = query => {
    assert.equal(query, '(pointer: coarse)');
    mediaCalls++;
    return mq;
  };
  const observed = [];
  class FakeMO {
    constructor(cb) {
      this.cb = cb;
    }
    observe(target, options) {
      observed.push({ target, options });
    }
  }
  const restore = useGlobals(env, { MutationObserver: FakeMO });
  try {
    assert.equal(tt.initTouch(), true);
    assert.equal(tt.initTouch(), true);
    assert.equal(win.listeners.resize.length, 1);
    assert.equal(win.listeners.orientationchange.length, 1);
    assert.equal(mq.listeners.change.length, 1);
    assert.equal(observed.length, 1);
    assert.equal(observed[0].target, env.doc.body);
    assert.equal(mediaCalls, 1);
    assert.equal(env.doc.querySelectorAll('#feat-touch-css').length, 1);
    assert.ok(env.doc.getElementById('feat-touch-css').textContent.includes('.feat-hit44'));

    const root = env.el('div', { id: 'test-root' });
    env.add(env.doc.body, root);
    const wrap = (...kids) => {
      const w = env.el('div');
      env.add(w, ...kids);
      env.add(root, w);
      return w;
    };
    const small = env.el('button', { rect: R(20, 20) });
    const input = env.el('input', { rect: R(30, 30) });
    const threshold = env.el('button', { rect: R(43.5, 43.5) });
    const large = env.el('button', { rect: R(44, 44) });
    const denseA = env.el('button', { rect: R(20, 20, 0, 0) });
    const denseB = env.el('button', { rect: R(20, 20, 21, 0) });
    const disabled = env.el('button', { disabled: true, rect: R(20, 20) });
    const ariaDisabled = env.el('button', { attrs: { 'aria-disabled': 'true' }, rect: R(20, 20) });
    const game = env.el('button', { id: 'game', rect: R(20, 20) });
    const hidden = env.el('button', { hidden: true, rect: R(20, 20) });
    wrap(small);
    wrap(input);
    wrap(threshold);
    wrap(large);
    wrap(denseA, denseB);
    wrap(disabled);
    wrap(ariaDisabled);
    wrap(game);
    wrap(hidden);

    coarse = false;
    assert.equal(tt.audit(root), 0);
    assert.equal(small.classList.contains('feat-hit44'), false);

    coarse = true;
    assert.equal(tt.audit(root), 10);
    assert.equal(small.classList.contains('feat-hit44'), true);
    assert.equal(small.dataset.featHit, '1');
    assert.equal(input.classList.contains('feat-hit44'), true);
    for (const el of [threshold, large, denseA, denseB, disabled, ariaDisabled, game, hidden]) {
      assert.equal(el.classList.contains('feat-hit44'), false);
      assert.equal(el.dataset.featHit, undefined);
    }

    small._rect = R(60, 60);
    assert.equal(tt.audit(root), 10);
    assert.equal(small.classList.contains('feat-hit44'), false);
    assert.equal(small.dataset.featHit, undefined);
    assert.equal(input.classList.contains('feat-hit44'), true);

    coarse = false;
    assert.equal(tt.audit(root), 0);
    assert.equal(input.classList.contains('feat-hit44'), false);
    assert.equal(input.dataset.featHit, undefined);
    assert.doesNotThrow(() => tt.panel(null));
  } finally {
    restore();
  }
});
