import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modPath = path.join(root, 'public', 'js', 'features', 'coat-markings.js');
const source = fs.readFileSync(modPath, 'utf8');
const rewritten = source
  .replace("from '/shared/trainers.js'", `from '${pathToFileURL(path.join(root, 'shared', 'trainers.js')).href}'`)
  .replace("from '../tokens.js'", `from '${pathToFileURL(path.join(root, 'public', 'js', 'tokens.js')).href}'`);
const mod = await import('data:text/javascript;base64,' + Buffer.from(rewritten).toString('base64'));
const { MARK, SHAPE_NAMES, markingsFor, visibleMarks, markSignature } = mod;
const coat = mod.default;

function saveGlobal(key) {
  return Object.getOwnPropertyDescriptor(globalThis, key);
}
function restoreGlobal(key, desc) {
  if (desc) Object.defineProperty(globalThis, key, desc);
  else delete globalThis[key];
}
function makeStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
    },
    setItem(k, v) {
      data[k] = String(v);
    },
    get [MARK.storeKey]() {
      return Object.prototype.hasOwnProperty.call(data, MARK.storeKey) ? data[MARK.storeKey] : undefined;
    },
    set [MARK.storeKey](v) {
      data[MARK.storeKey] = String(v);
    },
    _data: data,
  };
}
function makeDom() {
  const byId = new Map();
  const hud = {
    id: 'hud',
    children: [],
    parentNode: null,
    appendChild(child) {
      this.children.push(child);
      child.parentNode = this;
      if (child.id) byId.set(child.id, child);
      return child;
    },
  };
  byId.set('hud', hud);
  const doc = {
    created: 0,
    createElement(tag) {
      doc.created++;
      return {
        tagName: String(tag).toUpperCase(),
        id: '',
        textContent: '',
        type: '',
        checked: false,
        hidden: false,
        children: [],
        parentNode: null,
        _listeners: Object.create(null),
        appendChild(child) {
          this.children.push(child);
          child.parentNode = this;
          if (child.id) byId.set(child.id, child);
          return child;
        },
        addEventListener(type, fn) {
          (this._listeners[type] ||= []).push(fn);
        },
        setAttribute(name, val) {
          this[name] = val;
        },
        dispatch(type) {
          for (const fn of this._listeners[type] || []) fn({ type, target: this });
        },
      };
    },
    getElementById(id) {
      return byId.get(id) || null;
    },
  };
  return { doc, hud, byId };
}
function findAll(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (pred(node)) out.push(node);
  for (const child of node.children || []) findAll(child, pred, out);
  return out;
}
function fakeCtx() {
  const calls = { save: 0, restore: 0, beginPath: 0, ellipse: 0, fill: 0, stroke: 0, moveTo: 0, lineTo: 0 };
  const styles = [];
  let fillStyle = '';
  let strokeStyle = '';
  const ctx = {
    globalAlpha: 0.4,
    lineWidth: 9,
    calls,
    styles,
    save() {
      calls.save++;
    },
    restore() {
      calls.restore++;
    },
    beginPath() {
      calls.beginPath++;
    },
    ellipse() {
      calls.ellipse++;
    },
    fill() {
      calls.fill++;
    },
    stroke() {
      calls.stroke++;
    },
    moveTo() {
      calls.moveTo++;
    },
    lineTo() {
      calls.lineTo++;
    },
    rect() {},
    roundRect() {},
    arc() {},
  };
  Object.defineProperty(ctx, 'fillStyle', {
    get() {
      return fillStyle;
    },
    set(v) {
      fillStyle = v;
      styles.push(v);
    },
  });
  Object.defineProperty(ctx, 'strokeStyle', {
    get() {
      return strokeStyle;
    },
    set(v) {
      strokeStyle = v;
      styles.push(v);
    },
  });
  return ctx;
}

test('markingsFor is deterministic, frozen, separated and bounded', () => {
  assert.ok(Object.isFrozen(MARK));
  assert.ok(Object.isFrozen(SHAPE_NAMES));
  assert.deepEqual([...SHAPE_NAMES], ['block', 'band', 'notch', 'speck']);
  const a = markingsFor(11, 42, 25, 1);
  const b = markingsFor(11, 42, 25, 1);
  assert.deepEqual(a, b);
  assert.ok(Object.isFrozen(a));
  assert.ok(Object.isFrozen(a[0]));
  for (const v of [markingsFor(12, 42, 25, 1), markingsFor(11, 43, 25, 1), markingsFor(11, 42, 26, 1), markingsFor(11, 42, 25, 2)]) {
    assert.notDeepEqual(a, v);
  }
  for (let s = 0; s < 20; s++) {
    for (let id = 1; id <= 10; id++) {
      const plan = markingsFor(s, id, ((id * 7) % 151) + 1, id % 3);
      assert.ok(plan.length >= MARK.min && plan.length <= MARK.max);
      for (const m of plan) {
        assert.ok(Number.isInteger(m.k) && m.k >= 0 && m.k < MARK.kinds);
        assert.ok(m.x >= 0.5 - MARK.spanX / 2 && m.x <= 0.5 + MARK.spanX / 2);
        assert.ok(m.y >= 0.16 && m.y <= 0.84);
        assert.ok(m.rx >= 0.07 * MARK.sizeMin - 1e-9 && m.rx <= 0.16 * MARK.sizeMax + 1e-9);
        assert.ok(m.ry >= 0.07 * MARK.sizeMin - 1e-9 && m.ry <= 0.16 * MARK.sizeMax + 1e-9);
        assert.ok(m.rot >= 0 && m.rot < 6.28);
        assert.ok(m.t === 0 || m.t === 1);
      }
    }
  }
  assert.deepEqual(markingsFor(NaN, undefined, Infinity, 'x'), markingsFor(0, 0, 0, 0));
});

test('visibleMarks thins far crowds without mutation; markSignature names shapes', () => {
  const plan = markingsFor(5, 9, 44, 0);
  assert.ok(plan.length >= 3);
  const far = visibleMarks(plan, true);
  assert.equal(far.length, 2);
  assert.notEqual(far, plan);
  assert.equal(plan.length, markingsFor(5, 9, 44, 0).length);
  assert.equal(visibleMarks(plan, false), plan);
  assert.equal(markSignature(plan), plan.map(m => SHAPE_NAMES[m.k]).join(','));
  assert.equal(markSignature([]), 'none');
});

test('module source uses token styles and no raw hex literals', () => {
  assert.doesNotMatch(source, /#[0-9a-fA-F]{3,8}(?![0-9a-fA-F])/);
  assert.doesNotMatch(source, /Path2D|OffscreenCanvas|Math\.random|\bDate\b/);
});

test('entityTint gates and caches plans without mutating state', () => {
  const prevLs = saveGlobal('localStorage');
  globalThis.localStorage = makeStorage();
  try {
    const state = { seed: 77, id: 3, inGame: true, menu: false, replay: false, snap: { p: [] }, me: null };
    const p = { id: 3, sp: 25, f: 2 };
    const beforeState = JSON.stringify(state);
    const beforeP = JSON.stringify(p);
    const d1 = coat.entityTint(state, p);
    const d2 = coat.entityTint(state, p);
    assert.equal(typeof d1, 'function');
    assert.equal(d1, d2);
    assert.notEqual(coat.entityTint({ ...state, seed: 78 }, p), d1);
    assert.equal(coat.entityTint(null, p), null);
    assert.equal(coat.entityTint(state, null), null);
    assert.equal(coat.entityTint({ ...state, menu: true }, p), null);
    assert.equal(coat.entityTint({ ...state, replay: true }, p), null);
    assert.equal(coat.entityTint({ ...state, inGame: false }, p), null);
    assert.equal(coat.entityTint(state, { ...p, sp: NaN }), null);
    assert.equal(coat.entityTint(state, { ...p, id: undefined }), null);
    globalThis.localStorage = makeStorage({ [MARK.storeKey]: 'off' });
    assert.equal(coat.entityTint(state, p), null);
    globalThis.localStorage = makeStorage({ [MARK.storeKey]: 'on' });
    assert.equal(coat.entityTint(state, p), d1);
    assert.equal(JSON.stringify(state), beforeState);
    assert.equal(JSON.stringify(p), beforeP);
  } finally {
    restoreGlobal('localStorage', prevLs);
  }
});

test('draw balances save/restore, thins far marks, rejects bad input and uses token styles', () => {
  const prevLs = saveGlobal('localStorage');
  globalThis.localStorage = makeStorage({ [MARK.storeKey]: 'on' });
  try {
    const state = { seed: 44, id: 8, inGame: true, menu: false, replay: false };
    const p = { id: 8, sp: 12, f: 0 };
    const draw = coat.entityTint(state, p);
    assert.equal(typeof draw, 'function');
    const near = fakeCtx();
    draw(near, p, { w: 90, h: 90, z: 1, alpha: 1, now: 0, isMe: true, me: null });
    assert.equal(near.calls.save, 1);
    assert.equal(near.calls.restore, 1);
    assert.ok(near.calls.beginPath >= 3);
    assert.ok(near.styles.length > 0);
    for (const s of near.styles) {
      assert.match(s, /^rgba\(/);
      assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}/);
    }
    const far = fakeCtx();
    draw(far, p, { w: 90, h: 12, z: 1, alpha: 1 });
    assert.ok(far.calls.beginPath < near.calls.beginPath);
    assert.equal(far.calls.save, 1);
    assert.equal(far.calls.restore, 1);
    const noInfo = fakeCtx();
    draw(noInfo, p, null);
    assert.equal(noInfo.calls.save, 0);
    const badW = fakeCtx();
    draw(badW, p, { w: 0, h: 50, z: 1 });
    assert.equal(badW.calls.save, 0);
    assert.doesNotThrow(() => draw({ beginPath() {}, ellipse() {}, fill() {} }, p, { w: 60, h: 60, z: 1 }));
    assert.doesNotThrow(() => draw({}, p, { w: 60, h: 60, z: 1 }));
    assert.doesNotThrow(() => draw(null, p, { w: 60, h: 60, z: 1 }));
  } finally {
    restoreGlobal('localStorage', prevLs);
  }
});

test('panel builds one dock root, toggles storage, hides in menu/replay and tolerates bad states', () => {
  const prevDoc = saveGlobal('document');
  const prevLs = saveGlobal('localStorage');
  const dom = makeDom();
  globalThis.document = dom.doc;
  globalThis.localStorage = makeStorage({ [MARK.storeKey]: 'on' });
  try {
    const rows = [
      { id: 7, sp: 25, f: 1, d: 0 },
      { id: 8, sp: 25, f: 0, d: 0 },
      { id: 9, sp: 18, f: 2, d: 1 },
      { id: 10, sp: 13, f: 0 },
    ];
    const state = { id: 7, seed: 123, inGame: true, menu: false, replay: false, snap: { p: rows }, me: null };
    const beforeState = JSON.stringify(state);
    const root = coat.panel(state);
    assert.ok(root);
    assert.equal(root.id, 'feat-coat-markings');
    assert.equal(root.parentNode, dom.hud);
    assert.ok(dom.hud.children.includes(root));
    assert.equal(root['data-feat-overlay'], undefined);
    const texts = findAll(root, el => typeof el.textContent === 'string' && el.textContent.length > 0).map(el => el.textContent);
    assert.ok(texts.includes('Coat Markings'));
    assert.ok(texts.includes('Show coat markings'));
    assert.ok(texts.some(t => t.startsWith('Species #25:') && t.includes('shapes —')));
    assert.ok(texts.includes('Shape key: block, band, notch, speck — marks differ by shape and position, not colour alone.'));
    const countText = texts.find(t => t.startsWith('Distinct patterns among nearby creatures:'));
    assert.ok(countText);
    assert.ok(Number(countText.split(': ').pop()) >= 1);
    const box = findAll(root, el => el.type === 'checkbox')[0];
    assert.ok(box);
    assert.equal(box.checked, true);
    const created = dom.doc.created;
    assert.equal(coat.panel(state), root);
    assert.equal(dom.doc.created, created);
    assert.equal(JSON.stringify(state), beforeState);
    box.checked = false;
    box.dispatch('change');
    assert.equal(globalThis.localStorage.getItem(MARK.storeKey), 'off');
    assert.equal(globalThis.localStorage[MARK.storeKey], 'off');
    assert.equal(coat.entityTint({ seed: 123, id: 7, inGame: true }, { id: 7, sp: 25, f: 1 }), null);
    coat.panel(state);
    assert.equal(box.checked, false);
    box.checked = true;
    box.dispatch('change');
    assert.equal(globalThis.localStorage[MARK.storeKey], 'on');
    assert.equal(typeof coat.entityTint({ seed: 123, id: 7, inGame: true }, { id: 7, sp: 25, f: 1 }), 'function');
    assert.equal(coat.panel({ ...state, menu: true }), null);
    assert.equal(root.hidden, true);
    assert.equal(coat.panel({ ...state, replay: true }), null);
    assert.equal(coat.panel(null), null);
    assert.ok(coat.panel({ ...state, snap: undefined, me: { id: 7, sp: 25, f: 1 } }));
    delete globalThis.document;
    assert.doesNotThrow(() => coat.panel(state));
  } finally {
    restoreGlobal('document', prevDoc);
    restoreGlobal('localStorage', prevLs);
  }
});

test('storage failures fall back to the in-memory switch', () => {
  const prevDoc = saveGlobal('document');
  const prevLs = saveGlobal('localStorage');
  const dom = makeDom();
  globalThis.document = dom.doc;
  globalThis.localStorage = {
    get [MARK.storeKey]() {
      throw new Error('blocked');
    },
    set [MARK.storeKey](v) {
      throw new Error('blocked');
    },
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  try {
    const state = { id: 7, seed: 1, inGame: true, menu: false, replay: false, snap: { p: [{ id: 7, sp: 25, f: 0 }] } };
    const root = coat.panel(state);
    assert.ok(root);
    const box = findAll(root, el => el.type === 'checkbox')[0];
    box.checked = false;
    box.dispatch('change');
    assert.equal(coat.entityTint({ seed: 1, id: 7, inGame: true }, { id: 7, sp: 25, f: 0 }), null);
    box.checked = true;
    box.dispatch('change');
    assert.equal(typeof coat.entityTint({ seed: 1, id: 7, inGame: true }, { id: 7, sp: 25, f: 0 }), 'function');
  } finally {
    restoreGlobal('document', prevDoc);
    restoreGlobal('localStorage', prevLs);
  }
});
