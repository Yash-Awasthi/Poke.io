import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const paths = {
  parent: path.join(root, 'public/js/features/juice-pack.js'),
  options: path.join(root, 'public/js/features/parts/juice-pack/options.js'),
  hooks: path.join(root, 'public/js/features/parts/juice-pack/hooks.js'),
};
const src = Object.fromEntries(Object.entries(paths).map(([k, p]) => [k, readFileSync(p, 'utf8')]));

const byId = new Map();
const store = new Map();
const created = [];
function makeEl(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    id: '',
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    textContent: '',
    className: '',
    htmlFor: '',
    type: '',
    checked: false,
    hidden: false,
    onchange: null,
    appendChild(child) {
      child.parentNode = this;
      this.children.push(child);
      if (child.id) byId.set(child.id, child);
      return child;
    },
    insertBefore(child, ref) {
      child.parentNode = this;
      const i = this.children.indexOf(ref);
      if (i < 0) this.children.push(child);
      else this.children.splice(i, 0, child);
      if (child.id) byId.set(child.id, child);
      return child;
    },
    querySelector() {
      return null;
    },
  };
  created.push(el);
  return el;
}

const box = makeEl('div');
const documentElement = { dataset: {} };
const documentStub = {
  documentElement,
  querySelector: sel => (sel === '#settings .setBox' ? box : null),
  getElementById: id => byId.get(id) || null,
  createElement: tag => makeEl(tag),
  createTextNode: text => ({ nodeType: 3, textContent: text, parentNode: null }),
};
const storageStub = {
  getItem: k => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k),
};
globalThis.document = documentStub;
globalThis.localStorage = storageStub;

const mod = await import(pathToFileURL(paths.parent).href);
const options = await import(pathToFileURL(paths.options).href);
const hooks = await import(pathToFileURL(paths.hooks).href);

const fields = [
  ['hs', 'featJuiceHs'],
  ['kb', 'featJuiceKb'],
  ['mg', 'featJuiceMg'],
  ['lv', 'featJuiceBurst'],
];
const fs = byId.get('feat-juice-options');
const ctrls = Object.fromEntries(fields.map(([k, id]) => [k, byId.get(id)]));
const initialOnChange = ctrls.hs.onchange;

function count(hay, needle) {
  let n = 0;
  for (let i = 0; (i = hay.indexOf(needle, i)) !== -1; i += needle.length) n++;
  return n;
}

function onlyIn(needle, owner) {
  for (const k of ['options', 'hooks', 'parent']) {
    assert.equal(count(src[k], needle), k === owner ? 1 : 0, `${k}: ${needle}`);
  }
}

test('old line ranges land in options, hooks and parent exactly once', () => {
  const optionOnly = [
    "const KEY = 'juice';",
    'const DEFAULTS = Object.freeze',
    'const FIELDS = Object.freeze',
    'export const UI =',
    'let cfg = readCfg();',
    'let lastState = null;',
    'let dom = null;',
    "import { COLORS } from '../../../tokens.js';",
    'export function readCfg()',
    'export function applyDataset()',
    'export function applyCfgToDom()',
    'export function ensureDom()',
    'function readDomCfg()',
    'function writeCfg(next)',
    'function onToggle()',
  ];
  for (const needle of optionOnly) onlyIn(needle, 'options');
  for (const needle of ['function reflectIfVisible()', 'function noteT(state)', 'export function onSnapshot(state, f)', 'export function panel(state)']) onlyIn(needle, 'hooks');
  onlyIn('export { onSnapshot, panel };', 'parent');
  onlyIn('export default { id: ID, on: true, onSnapshot, panel };', 'parent');

  const boot = ["if (typeof document !== 'undefined') {", '  try {', '    ensureDom();', '    applyDataset();', '  } catch {}', '}'].join('\n');
  assert.equal(count(src.parent, boot), 1);
  assert.equal(count(src.options, boot), 0);
  assert.equal(count(src.hooks, boot), 0);
  assert.equal(count(src.parent, 'function '), 0);
  assert.ok(src.parent.split('\n').length <= 20, 'parent stays thin');
});

test('parts graph is acyclic and parts never import the parent', () => {
  assert.match(src.parent, /from '\.\/parts\/juice-pack\/options\.js'/);
  assert.match(src.parent, /from '\.\/parts\/juice-pack\/hooks\.js'/);
  assert.match(src.hooks, /from '\.\/options\.js'/);
  assert.ok(!src.options.includes('./hooks.js'));
  for (const k of ['options', 'hooks']) {
    assert.doesNotMatch(src[k], /from\s+['"][^'"]*juice-pack\.js['"]/);
    assert.ok(!src[k].includes('features/juice-pack.js'));
  }
});

test('parent export surface matches the contract', () => {
  assert.deepEqual(Object.keys(mod).sort(), ['default', 'onSnapshot', 'panel']);
  assert.equal(mod.default.id, 'juice-pack');
  assert.equal(mod.default.on, true);
  assert.equal(mod.default.onSnapshot, mod.onSnapshot);
  assert.equal(mod.default.panel, mod.panel);
  assert.equal(mod.onSnapshot, hooks.onSnapshot);
  assert.equal(mod.panel, hooks.panel);
  for (const name of ['getCfg', 'setCfg', 'setLastState', 'getDom']) {
    assert.equal(typeof options[name], 'function', name);
  }
  assert.equal(options.ID, 'juice-pack');
});

test('document bootstrap builds the settings panel once in FIELDS order', () => {
  assert.ok(fs);
  assert.equal(fs.id, 'feat-juice-options');
  assert.equal(fs.tagName, 'FIELDSET');
  assert.equal(fs.children[0].tagName, 'LEGEND');
  assert.equal(fs.children[0].textContent, 'Juice');
  assert.equal(documentElement.dataset.juice, 'on');
  assert.ok(box.children.includes(fs));

  const inputs = created.filter(el => el.tagName === 'INPUT');
  assert.deepEqual(
    inputs.map(el => el.id),
    ['featJuiceHs', 'featJuiceKb', 'featJuiceMg', 'featJuiceBurst'],
  );
  const labels = created.filter(el => el.tagName === 'LABEL');
  assert.deepEqual(
    labels.map(el => el.htmlFor),
    ['featJuiceHs', 'featJuiceKb', 'featJuiceMg', 'featJuiceBurst'],
  );
  assert.deepEqual(
    labels.map(el => el.children[1].textContent),
    [' Hit-stop on heavy hits', ' Heavy-hit knockback accent', ' Pickup magnet', ' Level-up burst'],
  );
  for (const el of Object.values(ctrls)) {
    assert.equal(el.type, 'checkbox');
    assert.equal(el.checked, true);
    assert.equal(el.onchange, initialOnChange);
  }
});

test('toggles write localStorage, dataset and send the op:set payload', () => {
  const sent = [];
  const state = {
    me: { id: 'p1' },
    snap: { t: 1 },
    send(msg) {
      sent.push(msg);
    },
  };
  mod.onSnapshot(state, null);

  ctrls.hs.checked = false;
  ctrls.hs.onchange();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { f: 'juice-pack', op: 'set', hs: false, kb: true, mg: true, lv: true });
  assert.deepEqual(Object.keys(sent[0]), ['f', 'op', 'hs', 'kb', 'mg', 'lv']);
  assert.equal(store.get('juice'), '{"hs":false,"kb":true,"mg":true,"lv":true}');
  assert.equal(documentElement.dataset.juice, 'on');
  assert.deepEqual(options.getCfg(), { hs: false, kb: true, mg: true, lv: true });

  ctrls.mg.checked = false;
  ctrls.mg.onchange();
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], { f: 'juice-pack', op: 'set', hs: false, kb: true, mg: false, lv: true });
  assert.equal(store.get('juice'), '{"hs":false,"kb":true,"mg":false,"lv":true}');
  assert.equal(documentElement.dataset.juice, 'on');

  ctrls.kb.checked = false;
  ctrls.lv.checked = false;
  ctrls.lv.onchange();
  assert.equal(store.get('juice'), '{"hs":false,"kb":false,"mg":false,"lv":false}');
  assert.equal(documentElement.dataset.juice, 'off');
  assert.equal(sent.length, 3);
});

test('panel re-reads stored settings after close/reopen without duplicating DOM', () => {
  store.set('juice', JSON.stringify({ hs: true, kb: true, mg: true, lv: true }));
  const sent = [];
  const state = {
    me: {},
    snap: { t: 20 },
    send(msg) {
      sent.push(msg);
    },
  };
  mod.panel(state);

  for (const el of Object.values(ctrls)) assert.equal(el.checked, true);
  assert.equal(documentElement.dataset.juice, 'on');
  assert.deepEqual(options.getCfg(), { hs: true, kb: true, mg: true, lv: true });
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { f: 'juice-pack', op: 'set', hs: true, kb: true, mg: true, lv: true });

  mod.panel(state);
  assert.equal(sent.length, 1);
  assert.equal(created.filter(el => el.tagName === 'FIELDSET').length, 1);
  assert.equal(ctrls.hs.onchange, initialOnChange);
});

test('panel resends set on rewind and stays silent while time advances', () => {
  const sent = [];
  const make = t => ({
    me: { id: 'p1' },
    snap: { t },
    send(msg) {
      sent.push(msg);
    },
  });

  mod.panel(make(5));
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { f: 'juice-pack', op: 'set', hs: true, kb: true, mg: true, lv: true });
  assert.equal(options.UI.reset, false);
  assert.equal(options.UI.syncedT, 5);

  mod.panel(make(6));
  assert.equal(sent.length, 1);

  mod.panel(make(3));
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], { f: 'juice-pack', op: 'set', hs: true, kb: true, mg: true, lv: true });
  assert.equal(options.UI.lastT, 3);
  assert.equal(options.UI.syncedT, 3);
  assert.equal(options.UI.reset, false);

  mod.panel({
    me: {},
    snap: { t: 2 },
    send() {
      throw new Error('send failed');
    },
  });
  assert.equal(sent.length, 2);
  assert.equal(options.UI.lastT, 2);
});

test('null state, attract shapes, throwing hooks and missing globals never throw', () => {
  assert.doesNotThrow(() => {
    mod.onSnapshot(null, null);
    mod.onSnapshot(undefined, {});
    mod.onSnapshot({ me: null, snap: null }, null);
    mod.onSnapshot(
      {
        get snap() {
          throw new Error('snap');
        },
      },
      null,
    );
    mod.panel(null);
    mod.panel(undefined);
    mod.panel({});
    mod.panel({ me: null, snap: null });
    mod.panel({ me: {}, snap: {} });
    mod.panel({
      get me() {
        throw new Error('me');
      },
    });
    mod.panel({
      me: {},
      snap: { t: 7 },
      get send() {
        throw new Error('send');
      },
    });
  });

  delete globalThis.document;
  try {
    assert.doesNotThrow(() => {
      options.ensureDom();
      options.applyDataset();
      mod.onSnapshot(null, null);
      mod.panel(null);
    });
  } finally {
    globalThis.document = documentStub;
  }

  delete globalThis.localStorage;
  try {
    assert.deepEqual(options.readCfg(), { hs: true, kb: true, mg: true, lv: true });
  } finally {
    globalThis.localStorage = storageStub;
  }

  store.set('juice', '{not json');
  assert.deepEqual(options.readCfg(), { hs: true, kb: true, mg: true, lv: true });
  store.set('juice', JSON.stringify({ hs: 0, kb: 'x', mg: false }));
  assert.deepEqual(options.readCfg(), { hs: true, kb: true, mg: false, lv: true });
  store.delete('juice');
});
