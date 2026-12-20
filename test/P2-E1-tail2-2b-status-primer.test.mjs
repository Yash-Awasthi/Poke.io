import test from 'node:test';
import assert from 'node:assert/strict';
import * as shared from '../shared/features/status-primer.js';
import * as client from '../public/js/features/status-primer.js';
import { COLORS } from '../public/js/tokens.js';

const KEY = 'pk_status_primer_v1';

function makeEl(tag) {
  return {
    tag,
    id: '',
    className: '',
    attrs: {},
    children: [],
    style: {},
    listeners: {},
    _text: '',
    get textContent() {
      return this.children.length ? this.children.map(c => c.textContent).join('') : this._text;
    },
    set textContent(v) {
      this._text = String(v);
    },
    type: '',
    onclick: null,
    parentNode: null,
    setAttribute(k, v) {
      this.attrs[k] = String(v);
    },
    getAttribute(k) {
      return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null;
    },
    appendChild(c) {
      c.parentNode = this;
      this.children.push(c);
      return c;
    },
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
      c.parentNode = null;
      return c;
    },
    addEventListener(t, fn) {
      (this.listeners[t] ||= []).push(fn);
    },
    get firstChild() {
      return this.children[0] || null;
    },
  };
}
const hud = makeEl('div');
hud.id = 'hud';
const body = makeEl('body');
const doc = {
  body,
  createElement: tag => makeEl(tag),
  getElementById(id) {
    const walk = el => {
      if (!el) return null;
      if (el.id === id) return el;
      for (const c of el.children) {
        const hit = walk(c);
        if (hit) return hit;
      }
      return null;
    };
    return walk(hud) || walk(body);
  },
};
Object.defineProperty(globalThis, 'document', { value: doc, configurable: true, writable: true });
const store = new Map();
const ls = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });

function find(el, pred, out = []) {
  if (!el) return out;
  if (pred(el)) out.push(el);
  for (const c of el.children || []) find(c, pred, out);
  return out;
}
const byClass = cls => find(hud, e => e.className === cls);

const ME = { x: 100, y: 100, d: 0 };
function st(now, rows, opt = {}) {
  const toasts = [];
  return {
    id: 'me',
    me: ME,
    now,
    snap: { p: rows },
    _toasts: toasts,
    presentationQueue: { toast: t => toasts.push(t) },
    ...opt,
  };
}
const self = (s, d = 0) => ({ id: 'me', s, x: 900, y: 900, d });
const near = (id, s, x = 110, y = 100, d = 0) => ({ id, s, x, y, d });

test('shared table covers all five statuses with palette tokens and plain copy', () => {
  assert.deepEqual([...shared.STATUS_IDS], ['burn', 'poison', 'sleep', 'freeze', 'paralysis']);
  assert.equal(shared.THROTTLE_MS, 4000);
  assert.equal(shared.SEEN_MAX, 16);
  assert.ok(Object.isFrozen(shared.PRIMER));
  assert.equal(shared.default.id, 'status-primer');
  assert.equal(shared.default.on, true);
  for (const hook of ['init', 'tick', 'playerTick', 'input', 'snapshot', 'onEvent']) {
    assert.equal(shared.default[hook], undefined);
  }
  for (const id of shared.STATUS_IDS) {
    const row = shared.PRIMER[id];
    assert.equal(row.id, id);
    assert.ok(Object.isFrozen(row));
    assert.ok(row.n.length > 0 && row.n.length <= 12);
    assert.ok(row.what.length > 0 && row.what.length <= 70);
    assert.ok(row.clear.length > 0 && row.clear.length <= 70);
    assert.ok(typeof COLORS[row.color] === 'string' && !row.color.startsWith('#'));
    assert.strictEqual(shared.primerFor(id), row);
    const text = shared.primerText(id);
    assert.equal(text, row.n + ': ' + row.what + ' ' + row.clear);
    assert.ok(text.length <= 120);
  }
  for (const bad of [null, undefined, 7, '', 'confused', 'toString', '__proto__', 'constructor', 'hasOwnProperty']) {
    assert.equal(shared.primerFor(bad), null);
    assert.equal(shared.primerText(bad), '');
  }
});

test('statusIdsOf filters self, nearby, dead, radius, unknown and duplicates in order', () => {
  const rows = [
    { id: 'me', s: 'poison', x: 0, y: 0, d: 1 },
    { id: 'near', s: 'burn', x: 420, y: 0, d: 0 },
    { id: 'dead', s: 'sleep', x: 10, y: 10, d: 1 },
    { id: 'far', s: 'freeze', x: 421, y: 0, d: 0 },
    { id: 'dup', s: 'burn', x: 5, y: 5, d: 0 },
    { id: 'odd', s: 'confused', x: 1, y: 1, d: 0 },
  ];
  assert.deepEqual(shared.statusIdsOf(rows, 'me', 420, { x: 0, y: 0 }), ['poison', 'burn']);
  assert.deepEqual(shared.statusIdsOf(rows, 'me', undefined, { x: 0, y: 0 }), ['poison', 'burn']);
  assert.deepEqual(shared.statusIdsOf(rows, 'me', 500, { x: 0, y: 0 }), ['poison', 'burn', 'freeze']);
  assert.deepEqual(shared.statusIdsOf([null, 5, {}], 'me'), []);
  assert.deepEqual(shared.statusIdsOf(null, 'me'), []);
  const five = shared.STATUS_IDS.map((s, i) => ({ id: 'm' + i, s, x: 1, y: 1, d: 0 }));
  const out = shared.statusIdsOf(five, 'me', 420, { x: 0, y: 0 });
  assert.equal(out.length, shared.STATUS_IDS.length);
  assert.equal(new Set(out).size, out.length);
});

test('first-seen toast survives corrupt storage, persists seen ids, renders overlay and memoises', () => {
  store.set(KEY, '{not json');
  const a = st(1000, [self('burn'), self(null)]);
  assert.doesNotThrow(() => client.onSnapshot(a, null));
  assert.deepEqual(a._toasts, [shared.primerText('burn')]);
  assert.equal(store.get(KEY), JSON.stringify(['burn']));
  const again = st(2000, [self('burn')]);
  client.onSnapshot(again, null);
  assert.equal(again._toasts.length, 0);

  const root = client.panel(a);
  assert.equal(root.id, 'feat-status-primer');
  assert.ok(hud.children.includes(root));
  assert.equal(root.attrs['data-feat-overlay'], '1');
  const toasts = byClass('sp-toast');
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].attrs['data-feat-overlay'], '1');
  assert.match(toasts[0].textContent, /Burn/);
  const badge = find(toasts[0], e => e.className === 'sp-badge')[0];
  assert.equal(badge.style.background, COLORS.amber);
  assert.strictEqual(client.panel(a), root);
  assert.strictEqual(byClass('sp-body')[0], find(root, e => e.className === 'sp-body')[0]);
  client.panel(st(5000, [self('burn')]));
  assert.equal(byClass('sp-toast').length, 0);
  assert.equal(byClass('sp-row').length, 1);
});

test('throttle allows one toast per 4 s in STATUS_IDS order and guards a throwing queue', () => {
  const a = st(7000, [self('poison'), near('p1', 'poison'), near('p2', 'sleep')]);
  client.onSnapshot(a, null);
  assert.deepEqual(a._toasts, [shared.primerText('poison')]);
  assert.equal(store.get(KEY), JSON.stringify(['burn', 'poison']));
  const blocked = st(8000, [near('p2', 'sleep')]);
  client.onSnapshot(blocked, null);
  assert.equal(blocked._toasts.length, 0);
  assert.ok(!JSON.parse(store.get(KEY)).includes('sleep'));
  const allowed = st(11000, [near('p2', 'sleep')]);
  client.onSnapshot(allowed, null);
  assert.deepEqual(allowed._toasts, [shared.primerText('sleep')]);
  assert.ok(JSON.parse(store.get(KEY)).includes('sleep'));
  const bad = st(15000, [near('f1', 'freeze')], {
    presentationQueue: {
      toast() {
        throw new Error('boom');
      },
    },
  });
  assert.doesNotThrow(() => client.onSnapshot(bad, null));
  assert.ok(JSON.parse(store.get(KEY)).includes('freeze'));
  const root = client.panel(bad);
  assert.equal(byClass('sp-toast').length, 1);
  assert.match(find(root, e => e.className === 'sp-toast')[0].textContent, /Freeze/);
});

test('null, menu, replay and malformed snapshots are safe no-ops', () => {
  const before = byClass('sp-row').length;
  assert.doesNotThrow(() => client.onSnapshot(null, null));
  assert.doesNotThrow(() => client.onSnapshot(undefined, null));
  const menu = st(20000, [self('paralysis')], { menu: true });
  client.onSnapshot(menu, null);
  assert.equal(menu._toasts.length, 0);
  const replay = st(20000, [self('paralysis')], { replay: true });
  client.onSnapshot(replay, null);
  assert.equal(replay._toasts.length, 0);
  const junk = st(20000, [null, 5, 'x', {}, { id: 'me', s: 12 }, { id: 'm2', s: 'unknown' }]);
  assert.doesNotThrow(() => client.onSnapshot(junk, null));
  assert.equal(junk._toasts.length, 0);
  assert.doesNotThrow(() => client.onSnapshot(st(20000, null, { snap: {} }), null));
  assert.doesNotThrow(() => client.panel(null));
  assert.doesNotThrow(() => client.panel({ menu: true, now: 0 }));
  assert.equal(find(hud, e => e.className === 'sp-row').length, before);
});

test('Reset primers clears seen ids and storage so a status can toast again', () => {
  const atNow = st(15000, [near('f1', 'freeze')]);
  const root = client.panel(atNow);
  const btn = find(root, e => e.className === 'sp-reset')[0];
  assert.equal(btn.textContent, 'Reset primers');
  btn.onclick();
  assert.equal(store.has(KEY), false);
  const after = client.panel(atNow);
  assert.equal(find(after, e => e.className === 'sp-row').length, 0);
  assert.equal(byClass('sp-empty').length, 1);
  assert.equal(byClass('sp-toast').length, 0);
  const fresh = st(20000, [self('burn')]);
  client.onSnapshot(fresh, null);
  assert.deepEqual(fresh._toasts, [shared.primerText('burn')]);
  assert.equal(store.get(KEY), JSON.stringify(['burn']));
});

test('seen ids load from localStorage on a fresh module instance and suppress repeats', async () => {
  store.set(KEY, JSON.stringify(['freeze']));
  const mod = await import('../public/js/features/status-primer.js?reload=1');
  const again = st(5000, [near('f1', 'freeze')]);
  mod.onSnapshot(again, null);
  assert.equal(again._toasts.length, 0);
  const poison = st(6000, [near('p1', 'poison')]);
  mod.onSnapshot(poison, null);
  assert.deepEqual(poison._toasts, [shared.primerText('poison')]);
  assert.equal(store.get(KEY), JSON.stringify(['freeze', 'poison']));
});
